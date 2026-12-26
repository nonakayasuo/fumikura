// 候補の論文が、採用・読了した論文とどれだけつながっているかの点（docs/library-design.md §5）。
// 「未処理」の並びで優先度に足し、理由も画面に出す。通信もファイルの読み書きもしない純粋な計算。
//
//   参考文献のつながり … つながる論文の重み（読了 2・採用 1）× つながりの強さの合計
//     直接の引用（どちら向きでも）は 1。参考文献の重なりは 2 本から数え、5 本で 1（1 本だけの重なりは偶然と区別できない）
//     参考文献が 100 本を超える論文（総説など）は、どの論文とも重なりやすいので、重なりを本数に応じて軽くする
//   著者・掲載誌 … score.ts の点数（よく読む著者・掲載誌、却下が多いほど低い）。参考文献より効かないように上限を付ける
//
// 足す点には上限（MAX_POINTS）がある。つながりの無い論文も、優先度が高ければ届くようにするため。
// 被引用数は使わない（優先度のほうに入っている）

import type { NetworkPaper, Work } from "./graph.js";
import { authorKey } from "./people.js";
import { nameKey, scoreAuthors, scoreVenues, weight, type RejectedPaper } from "./score.js";

export type AffinityReason =
  /** cites：候補が引用している／citedBy：候補を引用している／refs：参考文献が重なる。n は文献庫の論文の本数、titles はつながりの強い順に 3 本まで */
  | { kind: "cites" | "citedBy" | "refs"; n: number; titles: string[] }
  | { kind: "author" | "venue"; name: string };
export type Affinity = { points: number; reasons: AffinityReason[] };

/** 採用・読了がこの本数になるまでは、点を付けない（少ないうちは、たまたま選んだ論文に引っ張られる） */
export const MIN_LIBRARY = 10;
export const MAX_POINTS = 60;
/** つながりの合計がこの値のとき、上限の半分になる */
const HALF = 4;
const MIN_SHARED = 2;
const FULL_SHARED = 5;
const LONG_REFS = 100;
const MAX_AUTHOR = 4;
const MAX_VENUE = 2;
const MAX_TITLES = 3;

/** 文献庫（採用・読了）を受け取り、候補 1 本の点を出す関数を返す。文献庫が少なければ null */
export function affinityScorer(papers: NetworkPaper[], works: Map<string, Work | null>, rejected: RejectedPaper[] = []): ((w: Work) => Affinity | null) | null {
  if (papers.length < MIN_LIBRARY) return null;
  const library = papers.flatMap((p) => {
    const w = works.get(p.id);
    return w ? [{ p, id: w.id, refs: new Set(w.refs) }] : [];
  });
  const authors = new Map(scoreAuthors(papers, rejected).map((a) => [a.key, a]));
  const venues = new Map(scoreVenues(papers, rejected).map((v) => [v.key, v]));

  return (c) => {
    const refs = new Set(c.refs);
    const long = Math.min(1, LONG_REFS / Math.max(1, refs.size));
    const hits = { cites: [], citedBy: [], refs: [] } as Record<"cites" | "citedBy" | "refs", { title: string; s: number }[]>;
    let sum = 0;
    for (const l of library) {
      if (l.id === c.id) continue; // 同じ論文（別の DOI で手元にあるもの）
      let shared = 0;
      for (const r of refs) if (l.refs.has(r)) shared++;
      const direct = refs.has(l.id) ? "cites" : l.refs.has(c.id) ? "citedBy" : null;
      const kind = direct ?? (shared >= MIN_SHARED ? "refs" : null);
      if (!kind) continue;
      const s = weight(l.p) * (direct ? 1 : Math.min(1, shared / FULL_SHARED) * long);
      sum += s;
      hits[kind].push({ title: l.p.title, s });
    }
    // 点に効いている順に並べる（一覧には先頭の 1 つだけを出す）
    const total = (kind: keyof typeof hits) => hits[kind].reduce((n, h) => n + h.s, 0);
    const reasons: AffinityReason[] = (["cites", "citedBy", "refs"] as const)
      .filter((kind) => hits[kind].length)
      .sort((a, b) => total(b) - total(a))
      .map((kind) => {
        const hs = hits[kind].sort((a, b) => b.s - a.s || a.title.localeCompare(b.title));
        return { kind, n: hs.length, titles: hs.slice(0, MAX_TITLES).map((h) => h.title) };
      });

    const author = c.authors.flatMap((a) => authors.get(authorKey(a)) ?? []).sort((a, b) => b.score - a.score)[0];
    if (author?.score) {
      sum += Math.min(MAX_AUTHOR, author.score);
      reasons.push({ kind: "author", name: author.name });
    }
    const venue = c.venue ? venues.get(nameKey(c.venue)) : undefined;
    if (venue?.score) {
      sum += Math.min(MAX_VENUE, venue.score);
      reasons.push({ kind: "venue", name: venue.name });
    }
    const points = Math.round((MAX_POINTS * sum) / (sum + HALF));
    return points > 0 ? { points, reasons } : null;
  };
}

/** 理由の一文（画面と収集のログで使う） */
export function reasonText(r: AffinityReason): string {
  switch (r.kind) {
    case "cites":
      return `採用・読了した ${r.n} 本を引用している`;
    case "citedBy":
      return `採用・読了した ${r.n} 本が引用している`;
    case "refs":
      return `採用・読了した ${r.n} 本と参考文献が重なる`;
    case "author":
      return `よく読む著者：${r.name}`;
    case "venue":
      return `よく読む掲載誌：${r.name}`;
  }
}
