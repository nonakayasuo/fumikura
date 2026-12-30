import { beforeEach, describe, expect, test } from "bun:test";
import fs from "node:fs";
import { loadAppSettings, saveAppSettings } from "@fumikura/shared";
import { PAPERS_JSON, READINGS_JSON } from "../paths.js";
import { savePapersFile } from "../store/merge.js";
import { buildPapersState } from "../store/inbox.js";
import { loadReadings } from "../store/readings.js";
import { normalizePaper } from "../types.js";
import { dropReferences, unsureNumbers, verifyQuotes } from "./check.js";
import { DEFAULT_READ_MODEL, readModel, thinkingOptions, askPaper, bodyOf, giveConsent, MAX_CHARS, needsConsent, readPaper, type Complete } from "./reader.js";
import { hasTitle, paperText, type PaperText } from "./text.js";

const PAGES = [
  "A Study of Leaks\nWe find 20 papers from 17 fields that out-\nline errors in ML-based science, collectively affecting 329 papers.",
  "We used about 890K univariate time series with approximately 84B observations in total. The last sentence of this page continues",
  "on the following page without any break at all.",
];
const q = (text: string, page = 1) => ({ page, text });

describe("verifyQuotes：本文にそのままある引用だけを残す", () => {
  test("改行・ハイフン・大小の違いは無視し、ページは実際の場所に直す", () => {
    expect(verifyQuotes([q("we find 20 papers from 17 fields that outline errors", 9)], PAGES)).toEqual([q("we find 20 papers from 17 fields that outline errors", 1)]);
  });
  test("言い換え・継ぎはぎ・短すぎるものは外し、同じ引用は 1 つにする", () => {
    const same = "affecting 329 papers and errors in science";
    expect(verifyQuotes([q("We found 20 articles in 17 different fields"), q("We find 20 papers ... affecting 329 papers"), q("329 papers"), q(same)], PAGES)).toEqual([]);
    expect(verifyQuotes([q("collectively affecting 329 papers"), q("Collectively affecting 329 papers.")], PAGES)).toHaveLength(1);
  });
  test("ページをまたぐ文は、始まりのページにする", () => {
    expect(verifyQuotes([q("sentence of this page continues on the following page", 3)], PAGES)[0].page).toBe(2);
  });
});

describe("unsureNumbers：本文に見当たらない数を拾う", () => {
  const big = ["about 890K univariate time series with approximately 84B observations"];
  test("84B を 84 億と訳した間違いを拾い、840 億・89 万は通す", () => {
    expect(unsureNumbers("約89万本、84億の観測です。", big)).toEqual(["84億"]);
    expect(unsureNumbers("約89万本、840億の観測です。", big)).toEqual([]);
    expect(unsureNumbers("890K 本、84B の観測です。", big)).toEqual([]);
  });
  test("小数・桁区切り・百分率", () => {
    const e = ["drops from 0.14 to 0.01 (45%) over 1,234 runs in 2019"];
    expect(unsureNumbers("2019年に1234回で、0.14から0.01に、45%下がりました。", e)).toEqual([]);
    expect(unsureNumbers("0.15から0.01に下がりました。", e)).toEqual(["0.15"]);
  });
  test("名前の一部・ページ・10 以下の数え方は見ない", () => {
    expect(unsureNumbers("GPT-2 と T5 と L1.3 を使い、3つの限界を挙げています（p.18）。", big)).toEqual([]);
  });
});

describe("dropReferences", () => {
  const main = "Body text. ".repeat(100);
  test("年が並ぶ参考文献から後ろを落とす", () => {
    const refs = "\nReferences\nA. 2001. B. 2002. C. 2003. D. 2004. E. 2005.";
    expect(dropReferences(main + refs)).toBe(main);
  });
  test("表の見出しなど、参考文献でない References では切らない", () => {
    const t = `${main}\nReferences column shows the source. ${main}`;
    expect(dropReferences(t)).toBe(t);
  });
});

describe("本文を読むモデル", () => {
  test("read.model → 初期設定。翻訳が OpenRouter なら同じモデルにして、API キーを増やさない", () => {
    expect(readModel({})).toBe(DEFAULT_READ_MODEL);
    expect(readModel({ translate: { model: "@cf/openai/gpt-oss-120b" } })).toBe(DEFAULT_READ_MODEL);
    expect(readModel({ translate: { model: "anthropic/claude-haiku-4.5" } })).toBe("anthropic/claude-haiku-4.5");
    expect(readModel({ read: { model: "x/y" }, translate: { model: "a/b" } })).toBe("x/y");
  });
  test("Workers AI のモデルは考える機能を切り、OpenRouter には余計な指定を送らない", () => {
    expect(thinkingOptions(DEFAULT_READ_MODEL)).toHaveProperty("chat_template_kwargs");
    expect(thinkingOptions("@cf/openai/gpt-oss-120b")).toEqual({ reasoning_effort: "medium" });
    expect(thinkingOptions("anthropic/claude-haiku-4.5")).toEqual({});
  });
});

test("長すぎる本文は後ろを落とし、落としたことを返す", () => {
  const { body, truncated } = bodyOf(["x".repeat(MAX_CHARS + 10)]);
  expect(body.length).toBe(MAX_CHARS);
  expect(truncated).toBe(true);
});

const text: PaperText = { source: { kind: "web", url: "https://e.org/a.pdf" }, pages: PAGES };
const getText = (async () => text) as typeof paperText;
const good = JSON.stringify({ found: true, quotes: [q("collectively affecting 329 papers")], text: "329本に影響しています。" });

describe("readPaper・askPaper", () => {
  beforeEach(() => {
    fs.rmSync(READINGS_JSON, { force: true });
    savePapersFile(PAPERS_JSON, [normalizePaper({ id: "a", category: "c", title: "A Study of Leaks", url: "https://e.org", source: "openalex" })]);
  });

  test("5 項目を別々に聞いて保存し、画面に渡る。質問は後ろに足される", async () => {
    const prompts: string[] = [];
    const complete: Complete = async (p) => (prompts.push(p), good);
    const r = await readPaper("a", { complete, getText });
    expect(prompts).toHaveLength(5);
    expect(Object.keys(r.points)).toEqual(["question", "method", "data", "results", "limitations"]);
    const asked = await askPaper("a", " 何本？ ", { complete, getText });
    expect(asked.questions[0]).toMatchObject({ question: "何本？", source: text.source, answer: { quotes: [{ page: 1 }], unsureNumbers: [] } });
    expect(buildPapersState().papers[0].reading?.questions).toHaveLength(1);
    // 読み直しても質問は残る
    expect((await readPaper("a", { complete, getText })).questions).toHaveLength(1);
  });

  test("引用を確かめられなければ一度だけ聞き直し、それでも無ければ根拠なしのまま返す", async () => {
    await readPaper("a", { complete: async () => good, getText });
    let n = 0;
    const bad = JSON.stringify({ found: true, quotes: [q("this sentence is not in the paper at all")], text: "作り話です。" });
    const r = await askPaper("a", "?", { complete: async () => (n++, bad), getText });
    expect(n).toBe(2);
    expect(r.questions[0].answer).toMatchObject({ found: true, quotes: [] });
  });

  test("書かれていないと答えたら、余計な文や引用を出さない", async () => {
    await readPaper("a", { complete: async () => good, getText });
    const r = await askPaper("a", "平均年齢は？", { complete: async () => JSON.stringify({ found: false, quotes: [q("collectively affecting 329 papers")], text: "たぶん30歳" }), getText });
    expect(r.questions[0].answer).toEqual({ found: false, text: "論文には書かれていません。", quotes: [], unsureNumbers: [] });
  });

  test("一部の項目だけ失敗したら取れた分を残し、全部失敗したら保存しない", async () => {
    const some: Complete = async (p) => {
      if (p.includes("limitations do the authors")) throw new Error("混雑");
      return good;
    };
    const r = await readPaper("a", { complete: some, getText });
    expect(r.points.limitations).toBeUndefined();
    expect(r.points.results?.found).toBe(true);
    fs.rmSync(READINGS_JSON);
    await expect(readPaper("a", { complete: async () => Promise.reject(new Error("混雑")), getText })).rejects.toThrow("混雑");
    expect(loadReadings()).toEqual({});
  });

  test("送り先の確認は、画面に出した名前と同じときだけ覚える", () => {
    saveAppSettings({ ...loadAppSettings(), sendFullTextTo: undefined });
    const name = needsConsent();
    expect(name).toBe("Cloudflare Workers AI");
    giveConsent("OpenRouter");
    expect(needsConsent()).toBe(name);
    giveConsent(name as string);
    expect(needsConsent()).toBeNull();
  });
});

describe("本文の入手", () => {
  test("別の論文・リポジトリの表紙を、この論文として読まない", () => {
    expect(hasTitle(PAGES, "A study of leaks")).toBe(true);
    expect(hasTitle(PAGES, "Another Paper Entirely")).toBe(false);
    // 公開前の版でタイトルが少し違うもの
    const arxiv = ["Leakage and the Reproducibility Crisis in ML-based Science\nAbstract. The use of machine learning (ML) methods ..."];
    expect(hasTitle(arxiv, "Leakage and the reproducibility crisis in machine-learning-based science")).toBe(true);
    expect(hasTitle(arxiv, "Evaluation metrics and statistical tests for machine learning")).toBe(false);
    // 同じ話題の別の論文は、語が重なっていても通さない
    const survey = ["Bias and Fairness in Large Language Models: A Survey\nWe present metrics for bias evaluation, datasets and mitigation for large language models."];
    expect(hasTitle(survey, "A Survey on Evaluation of Large Language Models")).toBe(false);
  });

  test("断られたら OpenAlex の別の版を順に試し、どれも駄目なら手元の PDF を案内する", async () => {
    const p = normalizePaper({ id: "z", category: "c", title: "T", url: "https://e.org", source: "openalex", doi: "10.1/x", oaUrl: "https://pub.example/a.pdf" });
    const urls: string[] = [];
    const fetchFn = async (u: string) => (urls.push(u), new Response("denied", { status: 403 }));
    const openAlex = async () => Response.json({ locations: [{ landing_page_url: "https://arxiv.org/abs/2207.07048" }, { landing_page_url: "https://pub.example", pdf_url: "https://pub.example/a.pdf" }] });
    await expect(paperText(p, { fetchFn, openAlex })).rejects.toThrow("手元に保存し");
    expect(urls).toEqual(["https://pub.example/a.pdf", "https://arxiv.org/pdf/2207.07048"]);
  });
});
