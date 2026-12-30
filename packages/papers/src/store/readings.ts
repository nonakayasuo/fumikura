// AI が本文を読んで作った要点と、質問への答え（read/reader.ts）。papers/readings.json に置く。
// 本文そのものは保存しない（引用した短い文だけ）

import fs from "node:fs";
import { READINGS_JSON } from "../paths.js";
import { writeJsonFile } from "./merge.js";

/** 本文で実在を確かめた引用。page は PDF の何ページ目か（1 から） */
export type Quote = { page: number; text: string };

export type Answer = {
  /** 論文に書かれていたか */
  found: boolean;
  text: string;
  quotes: Quote[];
  /** 答えにあるのに、本文のどこにも見当たらない数 */
  unsureNumbers: string[];
};

export const POINTS = ["question", "method", "data", "results", "limitations"] as const;
export type PointKey = (typeof POINTS)[number];

/** 読んだ PDF。手元のファイルか、公開されている版の URL */
export type ReadingSource = { kind: "local" } | { kind: "web"; url: string };

export type Reading = {
  source: ReadingSource;
  pages: number;
  /** 長すぎて、後ろのほうを読んでいない */
  truncated: boolean;
  model: string;
  readAt: string;
  /** 項目ごとの答え。取れなかった項目は無い */
  points: Partial<Record<PointKey, Answer>>;
  /** source は答えたときに読んだ PDF（読み直して版が変わっても、引用のページがずれないように） */
  questions: { question: string; askedAt: string; source: ReadingSource; answer: Answer }[];
};
type ReadingsFile = { schemaVersion: 1; papers: Record<string, Reading> };

export function loadReadings(file = READINGS_JSON): Record<string, Reading> {
  if (!fs.existsSync(file)) return {};
  // 壊れているときは止める。空とみなすと、次の保存で今までの分をすべて消してしまう
  return (JSON.parse(fs.readFileSync(file, "utf8")) as Partial<ReadingsFile>).papers ?? {};
}

/** 保存の直前に読み直して、その論文の分だけを書き換える */
export function updateReading(paperId: string, change: (now: Reading | null) => Reading, file = READINGS_JSON): Reading {
  const papers = loadReadings(file);
  const next = change(papers[paperId] ?? null);
  papers[paperId] = next;
  writeJsonFile(file, { schemaVersion: 1, papers } satisfies ReadingsFile);
  return next;
}
