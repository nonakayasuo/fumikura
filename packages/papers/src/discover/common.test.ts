import { afterEach, beforeEach, expect, test } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { CONFIG_YAML, FOLLOWS_JSON, NETWORK_JSON, PAPERS_JSON, PAPERS_MANUAL_JSON } from "../paths.js";
import { loadFollows } from "../store/follows.js";
import { loadPapersFile } from "../store/merge.js";
import { addCommon, followFromNetwork } from "./common.js";

const realFetch = globalThis.fetch;
const NP = (id: string, category: string) => ({ id, label: id, title: id, year: 2024, venue: "J", cited: 0, status: "queued", category, url: "", authors: [], matched: true });
let asked: string[] = [];
// 設定のファイルはほかのテストと共用なので、終わったら元に戻す
let config: string | null = null;

beforeEach(() => {
  asked = [];
  config = fs.existsSync(CONFIG_YAML) ? fs.readFileSync(CONFIG_YAML, "utf8") : null;
  for (const f of [PAPERS_JSON, PAPERS_MANUAL_JSON, FOLLOWS_JSON]) fs.rmSync(f, { force: true });
  for (const f of [NETWORK_JSON, CONFIG_YAML]) fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(CONFIG_YAML, "categories: { x: { label: X }, y: { label: Y } }\nlimits: { per_query: 5, min_relevance_score: 2 }\n");
  fs.writeFileSync(NETWORK_JSON, JSON.stringify({ generatedAt: "", papers: [NP("a", "x"), NP("b", "y"), NP("c", "y")], institutions: [], roots: [], links: [], common: [{ id: "W7", label: "R", title: "Found", year: 2018, by: ["a", "b", "c"] }] }));
  globalThis.fetch = (async (u: unknown) => {
    asked.push(decodeURIComponent(String(u)));
    return Response.json({ results: [{ id: "https://openalex.org/W7", display_name: "Found", publication_year: 2018, doi: "https://doi.org/10.5555/found" }] });
  }) as unknown as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
  for (const f of [NETWORK_JSON, PAPERS_JSON, PAPERS_MANUAL_JSON, FOLLOWS_JSON]) fs.rmSync(f, { force: true });
  if (config === null) fs.rmSync(CONFIG_YAML, { force: true });
  else fs.writeFileSync(CONFIG_YAML, config);
});

test("選んだ文献を「採用」に入れる。分類は引用している論文に多いもの", async () => {
  const r = await addCommon("W7");
  expect(asked[0]).toContain("openalex_id:W7");
  expect(r.added).toHaveLength(1);
  expect(loadPapersFile(PAPERS_JSON).papers).toMatchObject([{ title: "Found", status: "queued", category: "y", memo: "文献庫の 3 本が引用している文献として追加" }]);
  await expect(addCommon("W8")).rejects.toThrow("画面を開き直してください");
});

test("著者は OpenAlex の ID でフォローし、同じ操作でやめられる", async () => {
  const t = { kind: "author" as const, key: "A12", name: "Hana Tanaka", paperId: "b" };
  await followFromNetwork(t, true);
  expect(loadFollows()).toMatchObject([{ kind: "author", id: "A12", category: "y" }]);
  await followFromNetwork(t, false);
  expect(loadFollows()).toEqual([]);
});
