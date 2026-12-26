// 「つながり」の「次に読む候補」から、選んだ文献を文献庫に入れ、著者・掲載誌をフォローする（docs/library-design.md §5）

import { addToLibrary, type ImportResult } from "../import/library.js";
import { loadNetwork } from "../network/fetch.js";
import { commonOf } from "../network/score.js";
import { mapOpenAlexWork } from "../sources/openalex.js";
import { addFollow, loadFollows, removeFollow } from "../store/follows.js";
import { followTargets } from "./follow.js";
import { worksByIds } from "./snowball.js";

/** 採用した論文が引用している文献を「採用」に入れる。分類は、引用している論文に最も多いもの */
export async function addCommon(id: string): Promise<ImportResult> {
  const data = loadNetwork();
  const c = data && commonOf(data).find((x) => x.id === id);
  if (!data || !c) throw new Error("その文献は、いまの図のデータにありません。画面を開き直してください");
  const n = new Map<string, number>();
  for (const p of data.papers) if (c.by.includes(p.id)) n.set(p.category, (n.get(p.category) ?? 0) + 1);
  const category = [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "main";
  const [work] = await worksByIds([id]);
  if (!work) throw new Error("OpenAlex で見つかりませんでした");
  const paper = mapOpenAlexWork(work as Parameters<typeof mapOpenAlexWork>[0], category, new Date().toISOString());
  return addToLibrary([{ ...paper, memo: `文献庫の ${c.by.length} 本が引用している文献として追加` }]);
}

export type FollowRequest = { kind: "author" | "venue"; key: string; name: string; /** その著者・掲載誌の論文 */ paperId: string };

/** フォローする・やめる。掲載誌の OpenAlex の ID は図のデータに無いので、その掲載誌の論文から引く */
export async function followFromNetwork(t: FollowRequest, on: boolean): Promise<void> {
  if (!on) {
    for (const f of loadFollows()) if (isFollowing(f, t)) removeFollow(f.id);
    return;
  }
  const category = loadNetwork()?.papers.find((p) => p.id === t.paperId)?.category ?? "main";
  if (t.kind === "author") {
    addFollow({ kind: "author", id: t.key, name: t.name, category });
    return;
  }
  const venue = (await followTargets(t.paperId)).targets.find((x) => x.kind === "venue");
  if (!venue || venue.name.trim().toLowerCase() !== t.key) throw new Error("この掲載誌は OpenAlex で見つからないため、フォローできません");
  addFollow({ kind: "venue", id: venue.id, name: venue.name, category });
}

export const isFollowing = (f: { kind: string; id: string; name: string }, t: Pick<FollowRequest, "kind" | "key">) =>
  f.kind === t.kind && (t.kind === "author" ? f.id === t.key : f.name.trim().toLowerCase() === t.key);
