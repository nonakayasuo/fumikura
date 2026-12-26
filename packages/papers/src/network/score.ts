// 採用・読了した論文から、文献・著者・掲載誌に点数を付ける（docs/library-design.md §5）。
// 点数は「自分がどれだけ読んでいるか」を表すだけで、文献や著者の良し悪しではない。被引用数は使わない（有名な論文に偏るため）。
// 通信もファイルの読み書きもしない純粋な計算なので、画面でも動かす。
//
//   論文 1 本の重み … 読了 2、採用 1
//   文献   … 引用している論文の重みの合計。文献庫に無く、2 本以上が引用しているもの
//   著者   … 書いた論文の重みの合計（著者が 6 人以上の論文は人数に応じて軽くする）× 採用した割合
//   掲載誌 … 載った論文の重みの合計 × 採用した割合。arXiv などのリポジトリは数えない
//   採用した割合 … 採用・読了 ÷（採用・読了 + 却下）。期限切れは「見なかった」だけかもしれないので数えない
//
// 1 本だけでは偶然と区別できないので、どれも 2 本以上あるものだけを出す。
// 著者と掲載誌は、丸めて 0 点になるもの（著者が数百人いる論文の共著者など）も出さない

import type { Paper } from "../types.js";
import { isRepository } from "../validate/venue-tier.js";
import type { NetworkCommon, NetworkFile, NetworkPaper } from "./graph.js";
import { authorKey, authorStats, venueStats } from "./people.js";

export type Counts = { reviewed: number; queued: number; rejected: number };
export type Scored = { key: string; name: string; score: number; counts: Counts; papers: string[] };
export type ScoredCommon = NetworkCommon & { score: number; counts: Counts };
/** 却下した論文（papers.json から。著者は先頭の数人の名前だけが残っている） */
export type RejectedPaper = { authors: string[]; venue: string | null };

/** papers.json から却下した論文を取り出す（著者は「A, B 他」の形の文字列なので、名前に分ける） */
export function rejectedOf(papers: Pick<Paper, "status" | "authors" | "venue">[]): RejectedPaper[] {
  return papers
    .filter((p) => p.status === "rejected")
    .map((p) => ({ venue: p.venue ?? null, authors: (p.authors ?? "").replace(/\s*他$/, "").split(/,|、/).map((s) => s.trim()).filter(Boolean) }));
}

const MIN = 2;
/** この人数までの論文は、著者の全員に重みをそのまま付ける */
const TEAM = 5;

export const weight = (p: Pick<NetworkPaper, "status">) => (p.status === "reviewed" ? 2 : 1);
const round = (n: number) => Math.round(n * 10) / 10;
/** 題名の照合用。記号と空白の違いを無視する（OpenAlex と手元で、引用符やコロンの表記がゆれるため） */
const titleKey = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
export const nameKey = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

function countOf(papers: NetworkPaper[], rejected = 0): Counts {
  const reviewed = papers.filter((p) => p.status === "reviewed").length;
  return { reviewed, queued: papers.length - reviewed, rejected };
}
const rate = (c: Counts) => (c.reviewed + c.queued) / (c.reviewed + c.queued + c.rejected);

function tally(values: string[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const v of values) m.set(v, (m.get(v) ?? 0) + 1);
  return m;
}

const byScore = (a: Scored, b: Scored) => b.score - a.score || b.papers.length - a.papers.length || a.name.localeCompare(b.name);

export function scoreAuthors(papers: NetworkPaper[], rejected: RejectedPaper[] = []): Scored[] {
  const byId = new Map(papers.map((p) => [p.id, p]));
  const no = tally(rejected.flatMap((r) => [...new Set(r.authors.map(nameKey))]));
  return authorStats(papers)
    .filter((a) => a.papers.length >= MIN)
    .map((a) => {
      const ps = a.papers.map((id) => byId.get(id)!);
      const counts = countOf(ps, no.get(nameKey(a.name)) ?? 0);
      const sum = ps.reduce((s, p) => s + weight(p) * Math.min(1, TEAM / new Set(p.authors.map(authorKey)).size), 0);
      return { key: a.key, name: a.name, score: round(sum * rate(counts)), counts, papers: a.papers };
    })
    .filter((s) => s.score > 0)
    .sort(byScore);
}

export function scoreVenues(papers: NetworkPaper[], rejected: RejectedPaper[] = []): Scored[] {
  const byId = new Map(papers.map((p) => [p.id, p]));
  const no = tally(rejected.flatMap((r) => (r.venue ? [nameKey(r.venue)] : [])));
  return venueStats(papers)
    .filter((v) => v.papers.length >= MIN && !isRepository(v.name))
    .map((v) => {
      const ps = v.papers.map((id) => byId.get(id)!);
      const counts = countOf(ps, no.get(nameKey(v.name)) ?? 0);
      return { key: nameKey(v.name), name: v.name, score: round(ps.reduce((s, p) => s + weight(p), 0) * rate(counts)), counts, papers: v.papers };
    })
    .filter((s) => s.score > 0)
    .sort(byScore);
}

/** 図のデータから、2 本以上が引用している文献庫に無い文献を取り出す。古い network.json には 3 本以上のもの（roots）しか無い */
export function commonOf(data: Pick<NetworkFile, "common" | "roots" | "links">): NetworkCommon[] {
  if (data.common) return data.common;
  const by = new Map<string, string[]>();
  for (const l of data.links) if (l.k === "root") by.set(l.t, [...(by.get(l.t) ?? []), l.s]);
  return data.roots.map((r) => ({ id: r.id, label: r.label, title: r.title, year: r.year, by: by.get(r.id) ?? [] }));
}

/** knownTitles は、手元にある（却下も含む）論文の題名。図を作ったあとに足した論文や、OpenAlex に二重に載っている論文を除く */
export function scoreCommon(common: NetworkCommon[], papers: NetworkPaper[], knownTitles: Iterable<string> = []): ScoredCommon[] {
  const byId = new Map(papers.map((p) => [p.id, p]));
  const known = new Set([...knownTitles].map(titleKey));
  return common
    .flatMap((c) => {
      const ps = c.by.flatMap((id) => byId.get(id) ?? []);
      if (ps.length < MIN || !c.title || known.has(titleKey(c.title))) return [];
      // 点数が同じなら、参考文献を絞って挙げている論文から引用されているものを先にする
      const focus = ps.reduce((s, p) => s + weight(p) / Math.sqrt(Math.max(1, p.refs ?? 1)), 0);
      return [{ item: { ...c, by: ps.map((p) => p.id), score: ps.reduce((s, p) => s + weight(p), 0), counts: countOf(ps) }, focus }];
    })
    .sort((a, b) => b.item.score - a.item.score || b.focus - a.focus || (b.item.year ?? 0) - (a.item.year ?? 0) || a.item.id.localeCompare(b.item.id))
    .map((x) => x.item);
}
