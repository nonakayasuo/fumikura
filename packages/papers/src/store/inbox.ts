/**
 * 論文アプリ（web の /papers）が読む一覧データ。
 * 状態の変更とメモの追記は store/status.ts の updatePaper が担う。
 */
import fs from "node:fs";
import { PAPERS_JSON } from "../paths.js";
import type { Affinity } from "../network/affinity.js";
import { loadAffinity } from "./affinity.js";
import { loadPapersFile } from "./merge.js";
import { loadLibrary, shelfOf, type Collection } from "./collections.js";
import { loadReadings, type Reading } from "./readings.js";
import { loadTranslations, type Translations } from "./translations.js";
import { openAccessPdf, pdfOf } from "./pdf.js";
import { classifyVenue } from "../validate/venue-tier.js";
import { isBlocklisted } from "../validate/preprint.js";
import { loadGuardrails } from "../config.js";
import { normalizePaper } from "../types.js";
import type { Paper } from "../types.js";

export type PaperView = Paper & {
  /** 文献庫とのつながりの点と理由（papers/affinity.json）。未処理の論文だけ。無ければ null */
  affinity: Affinity | null;
  /** 査読の有無と掲載先の水準 */
  venueVerdict: ReturnType<typeof classifyVenue>;
  /** guardrails.yaml の blocklist に該当する。未処理には出さない */
  blocked: boolean;
  /** 入れたコレクションの ID（papers/library.json） */
  collections: string[];
  /** 付けたタグ */
  tags: string[];
  /** 関連付けた手元の PDF（絶対パス）。無ければ null */
  pdf: string | null;
  /** 関連付けた PDF がいまその場所にあるか（動かした・消したら false） */
  pdfFound: boolean;
  /** オープンアクセスで読める版（oaUrl、arXiv の論文は arXiv の PDF） */
  openPdf: string | null;
  /** 翻訳した要旨（言語 → 訳文）。日本語は abstractJa と同じ */
  translations: Translations;
  /** 本文を読んだ要点と質問。まだなら null */
  reading: Reading | null;
};

export type PapersState = {
  papers: PaperView[];
  /** コレクション（作った順） */
  collections: Collection[];
  /** 手元の PDF を探すフォルダ（papers/library.json）。無ければ null */
  pdfFolder: string | null;
};

/** 壊れていても一覧は開けるようにする（書き込むときは、上書きしないよう load… が止める） */
function orEmpty<T>(load: () => Record<string, T>): Record<string, T> {
  try {
    return load();
  } catch {
    return {};
  }
}

export function buildPapersState(): PapersState {
  const guardrails = loadGuardrails();
  const lib = loadLibrary();
  const affinity = loadAffinity();
  const translations = orEmpty(loadTranslations);
  const readings = orEmpty(loadReadings);
  const papers = loadPapersFile(PAPERS_JSON).papers.map((raw): PaperView => {
    const p = normalizePaper(raw);
    const pdf = pdfOf(lib, p.id);
    return {
      ...p,
      affinity: p.status === "new" ? (affinity[p.id] ?? null) : null,
      venueVerdict: classifyVenue(p, guardrails),
      blocked: isBlocklisted(p, guardrails),
      ...shelfOf(lib, p.id),
      pdf,
      pdfFound: pdf ? fs.existsSync(pdf) : false,
      openPdf: openAccessPdf(p),
      translations: { ...translations[p.id], ...(p.abstractJa ? { ja: p.abstractJa } : {}) },
      reading: readings[p.id] ?? null,
    };
  });
  return { papers, collections: lib.collections, pdfFolder: lib.pdfFolder ?? null };
}
