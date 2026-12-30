// AI の答えを、本文と突き合わせて確かめる（通信もファイルも使わない計算だけ）。
// - 引用：本文にそのままある文だけを残す。言い換え・継ぎはぎは根拠にしない
// - 数：答えにある数が、引用した文にもあるか。84B（840 億）を「84 億」と訳すような間違いを拾う

import type { Quote } from "../store/readings.js";

/** 記号・空白・大小・合字の違いを無視して比べる（PDF から取った文字は、改行やハイフンの入り方が違う） */
export const squash = (s: string): string => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** 短すぎる引用は、どこにでも当たるので根拠にしない */
const MIN_QUOTE = 20;

/** 本文にそのままある引用だけを、実際のページを付けて返す */
export function verifyQuotes(quotes: Quote[], pages: string[]): Quote[] {
  const flat = pages.map(squash);
  const out: Quote[] = [];
  for (const q of quotes) {
    const h = squash(q.text);
    if (h.length < MIN_QUOTE) continue;
    let i = flat.findIndex((p) => p.includes(h));
    // ページをまたぐ文
    if (i < 0) i = flat.findIndex((p, k) => k + 1 < flat.length && (p.slice(-h.length) + flat[k + 1].slice(0, h.length)).includes(h));
    if (i >= 0 && !out.some((o) => squash(o.text) === h)) out.push({ page: i + 1, text: q.text.trim() });
  }
  return out;
}

const EN_UNIT: Record<string, number> = { k: 1e3, thousand: 1e3, m: 1e6, million: 1e6, b: 1e9, bn: 1e9, billion: 1e9, t: 1e12, trillion: 1e12 };
const JA_UNIT: Record<string, number> = { 千: 1e3, 万: 1e4, 億: 1e8, 兆: 1e12 };
const num = (s: string) => Number(s.replace(/,/g, ""));

/** 引用した文にある数（単位を掛けた値と、書かれたままの値） */
function numbersIn(text: string): number[] {
  const out: number[] = [];
  for (const m of text.normalize("NFKC").matchAll(/(\d[\d,]*(?:\.\d+)?|\.\d+)\s*(thousand|million|billion|trillion|bn|[kmbt])?(?![\p{L}])/giu)) {
    const n = num(m[1]);
    const unit = m[2] ? EN_UNIT[m[2].toLowerCase()] : undefined;
    out.push(unit ? n * unit : n);
  }
  // 単位ではない文字が続く数（5th・10x など）
  for (const m of text.normalize("NFKC").matchAll(/\d[\d,]*(?:\.\d+)?(?=\p{L})/gu)) if (!/^\s*(thousand|million|billion|trillion|bn|[kmbt])(?!\p{L})/iu.test(text.slice((m.index ?? 0) + m[0].length))) out.push(num(m[0]));
  return out;
}

/** 答えにあるのに、引用した文に見当たらない数。「3 つ」のような 10 以下の数え方は見ない */
export function unsureNumbers(answer: string, quotes: Quote[]): string[] {
  const have = numbersIn(quotes.map((q) => q.text).join("\n"));
  const text = answer.normalize("NFKC").replace(/(?:p\.|ページ|pp\.)\s*\d+(?:\s*[-–]\s*\d+)?/gi, " ");
  const out: string[] = [];
  // GPT-2・T5・L1.3 のような名前の一部は数として見ない
  for (const m of text.matchAll(/(?<![\p{Script=Latin}\d.,]|\p{Script=Latin}[-‑])(\d[\d,]*(?:\.\d+)?)(?:\s*([千万億兆])|([KMBT])(?!\p{Script=Latin}))?/gu)) {
    const raw = m[1].replace(/[,.]$/, "");
    const value = num(raw) * (m[2] ? JA_UNIT[m[2]] : m[3] ? EN_UNIT[m[3].toLowerCase()] : 1);
    if (!m[2] && !m[3] && Number.isInteger(value) && value <= 10) continue;
    // 約 89 万（890K）のような丸めは、近ければよしとする
    const near = m[2] ? 0.02 : 1e-9;
    if (have.some((h) => Math.abs(h - value) <= Math.abs(value) * near)) continue;
    const label = raw + (m[2] ?? m[3] ?? "");
    if (!out.includes(label)) out.push(label);
  }
  return out;
}

/** 参考文献から後ろを落とす。見出しの後ろに年がいくつも並ぶところを参考文献とみなす */
export function dropReferences(body: string): string {
  for (const m of body.matchAll(/(?:^|\s)(?:References|REFERENCES|Bibliography|BIBLIOGRAPHY|Works Cited)(?=\s)/g)) {
    const at = m.index ?? 0;
    if (at < body.length * 0.25) continue;
    if ((body.slice(at, at + 1500).match(/\b(?:19|20)\d\d\b/g) ?? []).length >= 5) return body.slice(0, at);
  }
  return body;
}
