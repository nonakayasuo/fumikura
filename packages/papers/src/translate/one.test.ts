import { beforeEach, describe, expect, test } from "bun:test";
import fs from "node:fs";
import { PAPERS_JSON, TRANSLATIONS_JSON } from "../paths.js";
import { buildPapersState } from "../store/inbox.js";
import { loadPapersFile, savePapersFile } from "../store/merge.js";
import { loadTranslations } from "../store/translations.js";
import { updatePaper } from "../store/status.js";
import { normalizePaper } from "../types.js";
import { systemPrompt, type translateAbstract } from "./client.js";
import { translatePaper } from "./one.js";

const paper = (id: string, abstract: string | null) => normalizePaper({ id, category: "c", title: `T ${id}`, url: "https://e.org", source: "openalex", abstract });

let calls: string[] = [];
const fake = (async (abstract: string, o: { lang?: string }) => {
  calls.push(`${o.lang}`);
  return { text: `[${o.lang}] ${abstract}`, cost: null, ms: 1 };
}) as typeof translateAbstract;

describe("translatePaper（画面の「翻訳」）", () => {
  beforeEach(() => {
    calls = [];
    fs.rmSync(TRANSLATIONS_JSON, { force: true });
    savePapersFile(PAPERS_JSON, [paper("a", "An abstract."), paper("none", null)]);
  });

  test("日本語は abstractJa に、ほかの言語は translations.json に入り、画面にはまとめて渡る", async () => {
    await translatePaper("a", "ja", fake);
    await translatePaper("a", "zh-Hans", fake);
    await translatePaper("a", "fr", fake);
    expect(loadPapersFile(PAPERS_JSON).papers[0].abstractJa).toBe("[ja] An abstract.");
    expect(loadTranslations().a).toEqual({ "zh-Hans": "[zh-Hans] An abstract.", fr: "[fr] An abstract." });
    expect(Object.keys(buildPapersState().papers[0].translations).sort()).toEqual(["fr", "ja", "zh-Hans"]);
  });

  test("翻訳済みなら、もう一度送らない", async () => {
    for (const lang of ["ja", "ko"] as const) {
      const first = await translatePaper("a", lang, fake);
      expect(await translatePaper("a", lang, fake)).toBe(first);
    }
    expect(calls).toEqual(["ja", "ko"]);
  });

  test("翻訳を待つあいだに採用しても、採用とメモは消えない", async () => {
    const slow = (async (...args: Parameters<typeof translateAbstract>) => {
      updatePaper("a", { status: "queued", memo: "読む" });
      return fake(...args);
    }) as typeof translateAbstract;
    await translatePaper("a", "ja", slow);
    expect(loadPapersFile(PAPERS_JSON).papers[0]).toMatchObject({ status: "queued", memo: "読む", abstractJa: "[ja] An abstract." });
  });

  test("要旨が無い・文献庫に無い論文は断る", async () => {
    expect(translatePaper("none", "ja", fake)).rejects.toThrow("要旨がない");
    expect(translatePaper("x", "ja", fake)).rejects.toThrow("文献庫にありません");
  });

  test("壊れた translations.json を空として上書きしない", async () => {
    fs.writeFileSync(TRANSLATIONS_JSON, "{");
    expect(translatePaper("a", "fr", fake)).rejects.toThrow();
    expect(fs.readFileSync(TRANSLATIONS_JSON, "utf8")).toBe("{");
  });

  test("指示に翻訳先の言語が入る", () => {
    expect(systemPrompt("zh-Hant")).toContain("into Traditional Chinese");
    expect(systemPrompt("ja")).toContain("into Japanese");
  });
});
