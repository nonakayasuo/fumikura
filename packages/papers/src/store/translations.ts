// 日本語以外に翻訳した要旨。papers/translations.json に、論文の ID → 言語 → 訳文 の形で置く。
// 日本語だけは papers.json の abstractJa に入れる（一括の papers:translate・画像・検索が読むため）

import fs from "node:fs";
import { TRANSLATIONS_JSON } from "../paths.js";
import { isLang, type LangCode } from "../translate/languages.js";
import { writeJsonFile } from "./merge.js";

export type Translations = Partial<Record<LangCode, string>>;
type TranslationsFile = { schemaVersion: 1; papers: Record<string, Translations> };

export function loadTranslations(file = TRANSLATIONS_JSON): Record<string, Translations> {
  if (!fs.existsSync(file)) return {};
  // 壊れているときは空にせず止める。空とみなすと、次の保存で今までの訳をすべて消してしまう
  return (JSON.parse(fs.readFileSync(file, "utf8")) as Partial<TranslationsFile>).papers ?? {};
}

export function saveTranslation(paperId: string, lang: LangCode, text: string, file = TRANSLATIONS_JSON): void {
  if (!isLang(lang)) throw new Error(`対応していない言語です：${String(lang)}`);
  const papers = loadTranslations(file);
  papers[paperId] = { ...papers[paperId], [lang]: text };
  writeJsonFile(file, { schemaVersion: 1, papers } satisfies TranslationsFile);
}
