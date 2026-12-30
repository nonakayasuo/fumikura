// 論文の PDF を手に入れて、ページごとの文字にする。
// 手元の PDF → オープンアクセス版 → OpenAlex が知っているほかの公開版（arXiv・大学のリポジトリ）の順に試す。
// 出版社が自動の取得を断る（403）ことが多いので、断られたら回り込まずに次の公開版へ進む

import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { writeFileAtomic } from "@fumikura/shared";
import { extractText, getDocumentProxy } from "unpdf";
import { OPENALEX_ROOT, openAlexFetch } from "../sources/openalex-auth.js";
import { loadLibrary } from "../store/collections.js";
import { openAccessPdf, pdfOf, words } from "../store/pdf.js";
import type { ReadingSource } from "../store/readings.js";
import type { Paper } from "../types.js";
import { squash } from "./check.js";

export type PaperText = { source: ReadingSource; pages: string[] };

const MAX_BYTES = 60 * 1024 * 1024;
/** これより少なければ、画像だけの PDF（スキャン）とみなす */
const MIN_LETTERS = 1500;
const MAX_OTHER = 5;

export async function pdfPages(data: Uint8Array): Promise<string[]> {
  const { text } = await extractText(await getDocumentProxy(data, { verbosity: 0 }), { mergePages: false });
  return text;
}

const isPdf = (b: Uint8Array) => new TextDecoder("latin1").decode(b.slice(0, 1024)).includes("%PDF-");
const letters = (pages: string[]) => pages.reduce((n, p) => n + squash(p).length, 0);

/**
 * 最初の数ページにタイトルがあるか。別の論文を、この論文として読まないように確かめる。
 * 公開前の版はタイトルが少し違うことがある（ML-based と machine-learning-based など）ので、
 * そのままの形が無くても、ページの初めのほうに、タイトルの隣り合う語の組が 6 割以上同じ並びであればよしとする。
 * 語があるかだけを見ると、同じ話題の別の論文（「…of Large Language Models: A Survey」どうし）も通ってしまう
 */
export function hasTitle(pages: string[], title: string): boolean {
  const t = squash(title);
  if (!t) return true;
  const pairs = (s: string) => words(s).map((w, i, all) => `${w} ${all[i + 1] ?? ""}`).slice(0, -1);
  const want = [...new Set(pairs(title))];
  return pages.slice(0, 3).some((p) => {
    if (squash(p).includes(t)) return true;
    const have = new Set(pairs(p.slice(0, 2500)));
    return want.length >= 4 && want.filter((w) => have.has(w)).length >= want.length * 0.6;
  });
}

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

/** OpenAlex が知っている公開版の PDF（arXiv は PDF の住所に直す） */
async function otherVersions(p: Paper, openAlex: Fetch): Promise<string[]> {
  const doi = p.doi?.replace(/^https?:\/\/(dx\.)?doi\.org\//i, "");
  if (!doi) return [];
  try {
    const res = await openAlex(`${OPENALEX_ROOT}/works/doi:${encodeURIComponent(doi)}?select=locations`, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) return [];
    const w = (await res.json()) as { locations?: { landing_page_url?: string | null; pdf_url?: string | null }[] };
    return (w.locations ?? []).flatMap((l) => {
      const arxiv = l.landing_page_url?.match(/arxiv\.org\/abs\/(.+)$/i) ?? l.landing_page_url?.match(/10\.48550\/arxiv\.(.+)$/i);
      return arxiv ? [`https://arxiv.org/pdf/${arxiv[1]}`] : l.pdf_url ? [l.pdf_url] : [];
    });
  } catch {
    return [];
  }
}

async function download(url: string, fetchFn: Fetch): Promise<Uint8Array | null> {
  if (!/^https?:\/\//i.test(url)) return null;
  try {
    const res = await fetchFn(url, { headers: { "user-agent": "Mozilla/5.0 (compatible; Fumikura)", accept: "application/pdf" }, signal: AbortSignal.timeout(30_000) });
    if (!res.ok || Number(res.headers.get("content-length") ?? 0) > MAX_BYTES) return null;
    const b = new Uint8Array(await res.arrayBuffer());
    return b.length <= MAX_BYTES && isPdf(b) ? b : null;
  } catch {
    return null;
  }
}

/** 取り出した文字の取り置き。質問のたびに取り直さないため。データの保存先（同期・公開されることがある）には置かない */
function cacheFile(key: string): string {
  const dir = process.env.FUMIKURA_CACHE ?? path.join(os.tmpdir(), "fumikura-cache");
  return path.join(dir, "paper-text", `${createHash("sha256").update(key).digest("hex").slice(0, 32)}.json`);
}

function readCache(key: string): PaperText | null {
  try {
    return JSON.parse(fs.readFileSync(cacheFile(key), "utf8")) as PaperText;
  } catch {
    return null;
  }
}

const NO_PDF = "本文を取得できませんでした。PDF を手元に保存し、「PDF」の欄で関連付けると読めます";

/** 論文の本文。prefer を渡すと、その版だけを使う（要点と同じ版に質問するため） */
export async function paperText(p: Paper, opts: { prefer?: ReadingSource; fetchFn?: Fetch; openAlex?: Fetch } = {}): Promise<PaperText> {
  const fetchFn = opts.fetchFn ?? fetch;
  const local = opts.prefer?.kind === "web" ? null : pdfOf(loadLibrary(), p.id);
  if (local && fs.existsSync(local)) {
    const st = fs.statSync(local);
    const key = `${local}|${st.size}|${st.mtimeMs}`;
    const hit = readCache(key);
    if (hit) return hit;
    let pages: string[];
    try {
      pages = await pdfPages(new Uint8Array(fs.readFileSync(local)));
    } catch {
      throw new Error("関連付けた PDF を読めませんでした。壊れているか、パスワードが付いている可能性があります");
    }
    if (letters(pages) < MIN_LETTERS) throw new Error("関連付けた PDF から文字を取り出せませんでした。画像だけの PDF（スキャン）は読めません");
    return keep(key, { source: { kind: "local" }, pages });
  }
  const tried = new Set<string>();
  const attempt = async (url: string): Promise<PaperText | null> => {
    if (tried.has(url)) return null;
    tried.add(url);
    const hit = readCache(url);
    if (hit) return hit;
    const b = await download(url, fetchFn);
    if (!b) return null;
    const pages = await pdfPages(b).catch((e: Error) => {
      // 壊れた PDF なら次の版へ進む。部品の不具合だったときに気づけるよう、理由は記録に残す
      console.error(`[read] PDF から文字を取り出せません: ${url}: ${e.message}`);
      return [] as string[];
    });
    if (letters(pages) < MIN_LETTERS || !hasTitle(pages, p.title)) return null;
    return keep(url, { source: { kind: "web", url }, pages });
  };
  const first = opts.prefer?.kind === "web" ? opts.prefer.url : openAccessPdf(p);
  const got = first ? await attempt(first) : null;
  if (got) return got;
  if (!opts.prefer) {
    for (const url of (await otherVersions(p, opts.openAlex ?? openAlexFetch)).slice(0, MAX_OTHER)) {
      const t = await attempt(url);
      if (t) return t;
    }
  }
  throw new Error(NO_PDF);
}

function keep(key: string, t: PaperText): PaperText {
  try {
    writeFileAtomic(cacheFile(key), JSON.stringify(t));
  } catch {
    // 取り置けなくても読める
  }
  return t;
}
