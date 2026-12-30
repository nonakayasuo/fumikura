// 画面の「翻訳」ボタン：論文 1 本の要旨を、選んだ言語に翻訳して保存する。

import { missingKeys, providerOf } from "@fumikura/shared/llm";
import { loadConfig } from "../config.js";
import { loadRootEnv } from "../env.js";
import { PAPERS_JSON } from "../paths.js";
import { loadPapersFile, savePapersFile } from "../store/merge.js";
import { loadTranslations, saveTranslation } from "../store/translations.js";
import { DEFAULT_MODEL, translateAbstract } from "./client.js";
import type { LangCode } from "./languages.js";

const findPaper = (id: string) => {
  const file = loadPapersFile(PAPERS_JSON);
  const paper = file.papers.find((p) => p.id === id);
  if (!paper) throw new Error("その論文は文献庫にありません");
  return { file, paper };
};

export async function translatePaper(id: string, lang: LangCode, translate: typeof translateAbstract = translateAbstract): Promise<string> {
  const { paper } = findPaper(id);
  const abstract = paper.abstract?.trim();
  if (!abstract) throw new Error("要旨がないため翻訳できません");
  // 翻訳済みなら、もう一度送らない（別のタブで翻訳していたときなど）
  const have = lang === "ja" ? paper.abstractJa?.trim() : loadTranslations()[id]?.[lang];
  if (have) return have;

  loadRootEnv();
  const model = loadConfig().translate?.model ?? DEFAULT_MODEL;
  if (translate === translateAbstract && missingKeys(model).length) {
    const name = providerOf(model) === "workers-ai" ? "Cloudflare Workers AI" : "OpenRouter";
    throw new Error(`翻訳には ${name} の API キーが必要です。「設定」で入力してください`);
  }
  // 画面で待っているので、失敗したときの再試行は 1 回にとどめる
  const { text } = await translate(abstract, { model, title: paper.title, lang, retries: 1, timeoutMs: 60_000 });

  if (lang === "ja") {
    // 待っているあいだに採用・却下されているかもしれないので、読み直してから書く
    const { file, paper: latest } = findPaper(id);
    latest.abstractJa = text;
    savePapersFile(PAPERS_JSON, file.papers);
  } else {
    saveTranslation(id, lang, text);
  }
  return text;
}
