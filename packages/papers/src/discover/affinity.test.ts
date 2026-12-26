import { afterEach, beforeEach, expect, test } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { AFFINITY_JSON, NETWORK_CACHE_JSON, PAPERS_JSON } from "../paths.js";
import { loadAffinity, saveAffinity } from "../store/affinity.js";
import { updateAffinity } from "./affinity.js";

const realFetch = globalThis.fetch;
const FILES = [PAPERS_JSON, NETWORK_CACHE_JSON, AFFINITY_JSON];
const clean = () => FILES.forEach((f) => fs.rmSync(f, { force: true }));
const paper = (id: string, status: string, over = {}) => ({ id, status, title: `Paper ${id}`, year: 2024, doi: `10.5555/${id}`, url: "", category: "main", source: "openalex", authors: "A. Author", ...over });
const REFS = ["R1", "R2", "R3", "R4", "R5"];
const quiet = () => {};
let asked: string[] = [];
let down = false;

function setup(library: number, candidates: ReturnType<typeof paper>[]) {
  const mine = Array.from({ length: library }, (_, i) => paper(`lib${i}`, "queued"));
  fs.mkdirSync(path.dirname(PAPERS_JSON), { recursive: true });
  fs.writeFileSync(PAPERS_JSON, JSON.stringify({ updatedAt: "", papers: [...mine, ...candidates] }));
  const works = Object.fromEntries(mine.map((p) => [p.id, { id: `W${p.id}`, title: p.title, year: 2024, venue: null, citedBy: 0, authors: [], refs: REFS, topic: null }]));
  fs.writeFileSync(NETWORK_CACHE_JSON, JSON.stringify({ works, roots: {} }));
}

beforeEach(() => {
  clean();
  asked = [];
  down = false;
  globalThis.fetch = (async (u: unknown) => {
    const url = decodeURIComponent(String(u));
    asked.push(url);
    if (down) return new Response("{}", { status: 403 });
    // OpenAlex は、DOI を URL の形・小文字で返す
    return Response.json({ results: [{ id: "https://openalex.org/WC1", doi: "https://doi.org/10.5555/near", title: "Near", authorships: [], referenced_works: REFS.map((r) => `https://openalex.org/${r}`) }] });
  }) as unknown as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
  clean();
});

test("候補をまとめて 1 回で引き、つながりのあるものだけに点と理由を残す", async () => {
  setup(10, [paper("near", "new", { doi: "10.5555/NEAR" }), paper("far", "new"), paper("nodoi", "new", { doi: null }), paper("odd", "new", { doi: "10.5555/a,b" })]);
  const cache = fs.readFileSync(NETWORK_CACHE_JSON, "utf8");
  await updateAffinity(quiet);
  expect(asked).toHaveLength(1);
  expect(asked[0]).toContain("doi:10.5555/near|10.5555/far&");
  expect(Object.keys(loadAffinity())).toEqual(["near"]);
  expect(loadAffinity().near.reasons[0]).toMatchObject({ kind: "refs", n: 10 });
  // 図の取り置きには混ぜない（採用したときに、そのときの記録を引けるように）
  expect(fs.readFileSync(NETWORK_CACHE_JSON, "utf8")).toBe(cache);
});

test("文献庫が少ないあいだは、問い合わせず、点も付けない", async () => {
  setup(9, [paper("near", "new")]);
  await updateAffinity(quiet);
  expect(asked).toEqual([]);
  expect(loadAffinity()).toEqual({});
});

test("問い合わせに失敗したら、未処理の論文に前に付けた点を残す", async () => {
  setup(10, [paper("near", "new")]);
  const old = { points: 9, reasons: [{ kind: "venue" as const, name: "J" }] };
  saveAffinity({ near: old, gone: old });
  down = true;
  await updateAffinity(quiet);
  expect(loadAffinity()).toEqual({ near: old });
}, 20_000);
