// 論文の「優先度の順」。候補を選ぶとき（candidates）と、画面の「並び 優先度」で同じ順にする。
// 未処理の論文は、文献庫とのつながりの点（network/affinity.ts）を優先度に足して並べる。
// 被引用の多い論文は優先度が上限（guardrails の max_priority_score）に並びやすいので、
// 同じ点なら関連度（集めたときの判定の点）の高いもの、次に新しいものを先にする

import type { Affinity } from "./network/affinity.js";
import type { Paper } from "./types.js";

type Orderable = Pick<Paper, "priorityScore" | "relevanceScore" | "year"> & { affinity?: Affinity | null };

/** 並べるときの優先度（つながりの点を足したもの）。どちらも無ければ null */
export function totalPriority(p: Pick<Orderable, "priorityScore" | "affinity">): number | null {
  return p.affinity ? (p.priorityScore ?? 0) + p.affinity.points : p.priorityScore;
}

export function byPriority(a: Orderable, b: Orderable): number {
  return (totalPriority(b) ?? 0) - (totalPriority(a) ?? 0) || (b.relevanceScore ?? 0) - (a.relevanceScore ?? 0) || (b.year ?? 0) - (a.year ?? 0);
}
