import { afterEach, beforeEach, expect, test } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { dataPath } from "@fumikura/shared";
import { NETWORK_CACHE_JSON, NETWORK_JSON, PAPERS_JSON } from "../paths.js";
import { buildNetwork, loadNetwork, staleNetworkKey } from "./fetch.js";

const realFetch = globalThis.fetch;
const clean = () => [PAPERS_JSON, NETWORK_JSON, NETWORK_CACHE_JSON].forEach((f) => fs.rmSync(f, { force: true }));
const save = (papers: { id: string; status: string }[]) => {
  fs.mkdirSync(path.dirname(PAPERS_JSON), { recursive: true });
  fs.writeFileSync(PAPERS_JSON, JSON.stringify({ updatedAt: "", papers: papers.map((p) => ({ title: `Paper ${p.id}`, year: 2024, doi: `10.5555/${p.id}`, url: "", category: "main", source: "openalex", authors: "A. Author", ...p })) }));
};
let down = false;
let asked = 0;

beforeEach(() => {
  clean();
  down = false;
  asked = 0;
  globalThis.fetch = (async (input: unknown) => {
    asked++;
    if (down) return new Response("{}", { status: 403 });
    const id = decodeURIComponent(String(input)).match(/10\.5555\/(\w+)/)?.[1];
    if (!id || id === "none") return id ? new Response("{}", { status: 404 }) : Response.json({ results: [] });
    return Response.json({ id: `https://openalex.org/W${id}`, title: `Paper ${id}`, publication_year: 2024, authorships: [], referenced_works: ["https://openalex.org/X1", "https://openalex.org/X2"], primary_topic: null });
  }) as unknown as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
  clean();
});

test("収集のあとで採用した論文があれば、図が古いと分かり、作り直すとつながりが出る", async () => {
  expect(dataPath()).toContain("fumikura-test-");
  save([{ id: "a", status: "new" }, { id: "b", status: "new" }]);
  await buildNetwork({ log: () => {} });
  expect(staleNetworkKey()).toBeNull();
  save([{ id: "a", status: "queued" }, { id: "b", status: "queued" }]);
  expect(staleNetworkKey()).toBe("a:queued|b:queued");
  await buildNetwork({ log: () => {} });
  expect(loadNetwork()?.links.filter((l) => l.k === "share")).toHaveLength(1);
  expect(staleNetworkKey()).toBeNull();
});

test("読了にした・却下したときも作り直す。調べ終えた論文は問い合わせ直さない", async () => {
  save([{ id: "a", status: "queued" }, { id: "b", status: "queued" }]);
  await buildNetwork({ log: () => {} });
  const n = asked;
  save([{ id: "a", status: "reviewed" }, { id: "b", status: "rejected" }]);
  expect(staleNetworkKey()).toBe("a:reviewed");
  await buildNetwork({ log: () => {} });
  expect(asked).toBe(n);
  expect(staleNetworkKey()).toBeNull();
  save([{ id: "a", status: "rejected" }]);
  expect(staleNetworkKey()).toBe("none");
  await buildNetwork({ log: () => {} });
  expect(staleNetworkKey()).toBeNull();
});

test("問い合わせに失敗した論文は古いまま扱い、OpenAlex に無いと分かった論文は調べ直さない", async () => {
  save([{ id: "a", status: "queued" }]);
  down = true;
  await buildNetwork({ log: () => {} });
  expect(staleNetworkKey()).not.toBeNull();
  down = false;
  await buildNetwork({ log: () => {} });
  expect(staleNetworkKey()).toBeNull();
  save([{ id: "none", status: "queued" }]);
  await buildNetwork({ log: () => {} });
  expect(staleNetworkKey()).toBeNull();
}, 20_000);
