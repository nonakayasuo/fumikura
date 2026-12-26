// 候補（未処理の論文）のつながりの点と理由。papers/affinity.json に置き、収集のたびに計算し直す。
// 計算は network/affinity.ts、材料の取得は discover/affinity.ts

import fs from "node:fs";
import type { Affinity } from "../network/affinity.js";
import { AFFINITY_JSON } from "../paths.js";
import { writeJsonFile } from "./merge.js";

export type AffinityMap = Record<string, Affinity>;
type AffinityFile = { schemaVersion: 1; papers: AffinityMap };

/** 無い・壊れているときは空（点が無くても、優先度の順で届けられる） */
export function loadAffinity(file = AFFINITY_JSON): AffinityMap {
  try {
    return (JSON.parse(fs.readFileSync(file, "utf8")) as Partial<AffinityFile>).papers ?? {};
  } catch {
    return {};
  }
}

export function saveAffinity(papers: AffinityMap, file = AFFINITY_JSON): void {
  writeJsonFile(file, { schemaVersion: 1, papers } satisfies AffinityFile);
}
