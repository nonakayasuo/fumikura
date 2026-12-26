import { afterEach, beforeEach, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { REPO_ROOT } from "@fumikura/shared";

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "fumikura-send-"));
  fs.mkdirSync(path.join(dir, "config"));
  fs.writeFileSync(path.join(dir, "config", "candidates.json"), JSON.stringify({ max_papers: 10, adopt_window_days: 28, min_days_between_runs: 6 }));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const env = () => ({ ...process.env, FUMIKURA_DATA: dir, FUMIKURA_SETTINGS: path.join(dir, "settings.json"), FUMIKURA_ENV_FILE: path.join(dir, "none.env") });

const LIMITS = "limits: { per_query: 5, min_relevance_score: 2 }\n";

/** 外に問い合わせずに動かす。どの問い合わせにも「0 件」と返す偽の fetch を、子プロセスにも読み込ませる */
function send(limits: string, query = "openalex: [x]") {
  const stub = path.join(dir, "stub.ts");
  fs.writeFileSync(stub, `globalThis.fetch = (async () => { console.log("偽の問い合わせ"); return Response.json({ results: [] }); }) as unknown as typeof fetch;`);
  fs.writeFileSync(
    path.join(dir, "config", "papers.yaml"),
    `categories:\n  main: { label: メイン }\nqueries:\n  main: { ${query}, category: main }\nsources:\n  arxiv: { enabled: false }\n${limits}`,
  );
  const r = spawnSync(process.execPath, [path.join(REPO_ROOT, "packages/candidates/src/send.ts"), "--force"], {
    encoding: "utf8",
    env: { ...env(), BUN_OPTIONS: `--preload=${stub.replaceAll("\\", "/")}` },
  });
  return { code: r.status, out: r.stdout, err: r.stderr, delivered: fs.existsSync(path.join(dir, "candidates", "state.json")) };
}

test("収集に失敗したら、失敗で終え、届け済みにしない", () => {
  const r = send(""); // limits が無いので、収集は問い合わせる前に落ちる
  expect(r.code).toBe(1);
  expect(r.err).toContain("論文の収集に失敗しました（届けた候補はありません）");
  expect(r.err).not.toContain("ENOENT");
  expect(r.delivered).toBe(false);
}, 30_000);

test("収集に失敗したら、手元の候補を届けても届け済みにしない（次の起動で取り直せる）", () => {
  fs.mkdirSync(path.join(dir, "papers"));
  const paper = { id: "p1", title: "A", authors: [], year: 2025, url: "https://example.com/a", source: "openalex", status: "new", category: "main" };
  fs.writeFileSync(path.join(dir, "papers", "papers.json"), JSON.stringify({ papers: [paper] }));
  const r = send("");
  expect(r.code).toBe(1);
  expect(r.err).toContain("手元にあった 1 本だけ届けました");
  expect(r.delivered).toBe(false);
}, 30_000);

test("収集はできて 0 本だったときは、失敗にしない", () => {
  const r = send(LIMITS);
  expect(r.out).toContain("偽の問い合わせ");
  expect(r.code).toBe(0);
  expect(r.delivered).toBe(true);
}, 30_000);

test("検索語のある収集元をすべて切っていたら、0 本の成功にせず、直し方を言って失敗で終える", () => {
  const r = send(LIMITS, "arxiv: [x]");
  expect(r.code).toBe(1);
  expect(r.err).toContain("使う収集元の検索語がありません");
  expect(r.delivered).toBe(false);
}, 30_000);

test("検証は、papers.json が無い・壊れているときは失敗のまま（0 本とは分ける）", () => {
  const validate = () => spawnSync(process.execPath, [path.join(REPO_ROOT, "packages/papers/src/cli.ts"), "validate"], { encoding: "utf8", env: env() }).status;
  const file = path.join(dir, "papers", "papers.json");
  expect(validate()).toBe(1);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ papers: {} }));
  expect(validate()).toBe(1);
  fs.writeFileSync(file, JSON.stringify({ papers: [] }));
  expect(validate()).toBe(0);
}, 30_000);

/** 偽の OpenAlex。1 ページ 5 本で、page ごとに題名の違う論文を返す */
const work = (page: number, i: number, title: string) => ({ id: `https://openalex.org/W${page}${i}`, display_name: title, publication_year: 2024, doi: `https://doi.org/10.5555/p${page}-${i}`, cited_by_count: 10 * i });
const PAGES = [1, 2, 3].map((page) => [1, 2, 3, 4, 5].map((i) => work(page, i, `Page ${page} paper ${i}`)));
const read = (...p: string[]) => JSON.parse(fs.readFileSync(path.join(dir, ...p), "utf8"));
const inboxTitles = () => (read("candidates", "inbox.json").entries as { title: string }[]).map((e) => e.title);

function sendWorks(relevance = "") {
  const stub = path.join(dir, "stub.ts");
  fs.writeFileSync(
    stub,
    `const PAGES = ${JSON.stringify(PAGES)};
globalThis.fetch = (async (input: unknown) => {
  const u = new URL(String(input));
  if (u.searchParams.get("filter")?.startsWith("doi:")) return Response.json({ results: PAGES[0] });
  if (u.pathname !== "/works" || !u.searchParams.get("filter")?.endsWith(",title_and_abstract.search:x")) return u.pathname === "/works" ? Response.json({ results: [] }) : new Response("{}", { status: 404 });
  console.log("検索 " + u.searchParams.get("page") + " " + u.searchParams.get("sort"));
  return Response.json({ results: PAGES[Number(u.searchParams.get("page")) - 1] ?? [] });
}) as unknown as typeof fetch;`,
  );
  fs.writeFileSync(path.join(dir, "config", "candidates.json"), JSON.stringify({ max_papers: 2, adopt_window_days: 28, min_days_between_runs: 6 }));
  fs.writeFileSync(
    path.join(dir, "config", "papers.yaml"),
    `categories:\n  main: { label: メイン${relevance} }\nqueries:\n  main: { openalex: [x], category: main }\nsources:\n  arxiv: { enabled: false }\n${LIMITS}`,
  );
  const r = spawnSync(process.execPath, [path.join(REPO_ROOT, "packages/candidates/src/send.ts"), "--force"], { encoding: "utf8", env: { ...env(), BUN_OPTIONS: `--preload=${stub.replaceAll("\\", "/")}` } });
  expect(r.status).toBe(0);
  return r.stdout;
}

test("届けなかった候補は捨てず、次の収集で届ける", () => {
  const first = sendWorks();
  expect(first).toContain("検索 1 relevance_score:desc");
  expect(first).toContain("今回は届けなかった候補: 3 本");
  expect(inboxTitles()).toHaveLength(2);
  expect(fs.existsSync(path.join(dir, "papers", "dismissed.json"))).toBe(false);
  sendWorks();
  expect(new Set(inboxTitles()).size).toBe(4);
}, 60_000);

test("届けたのに期限までに選ばなかった候補は、記録して二度と届けず、届ける数の枠も使わない", () => {
  sendWorks();
  const old = inboxTitles();
  const inbox = read("candidates", "inbox.json");
  for (const e of inbox.entries) e.at = "2020-01-01T00:00:00.000Z";
  fs.writeFileSync(path.join(dir, "candidates", "inbox.json"), JSON.stringify(inbox));
  expect(sendWorks()).toContain("期限が過ぎたので外しました: 2 本");
  expect(read("papers", "dismissed.json").keys.length).toBeGreaterThan(0);
  const now = inboxTitles();
  expect(now).toHaveLength(2);
  expect(now.some((t) => old.includes(t))).toBe(false);
}, 60_000);

test("先頭のページに条件に合う新しい論文が無ければ、次のページへ進む", () => {
  const out = sendWorks(`, relevance: { groups: [["page 2"]], min_groups: 1 }`);
  expect(out).toContain("検索 2 ");
  expect(out).not.toContain("検索 3 ");
  expect(inboxTitles().every((t) => t.startsWith("Page 2"))).toBe(true);
}, 60_000);

test("文献庫とつながりのある候補を先に届け、理由をログに出す", () => {
  // 採用した 10 本は、どれも p1-1 の論文（被引用が最も少なく、優先度だけなら選ばれない）を引用している
  const mine = Array.from({ length: 10 }, (_, i) => ({ id: `lib${i}`, title: `Library ${i}`, authors: null, year: 2020, url: "", doi: `10.5555/lib${i}`, source: "openalex", status: "queued", category: "main" }));
  fs.mkdirSync(path.join(dir, "papers"));
  fs.writeFileSync(path.join(dir, "papers", "papers.json"), JSON.stringify({ papers: mine }));
  const works = Object.fromEntries(mine.map((p) => [p.id, { id: `W${p.id}`, title: p.title, year: 2020, venue: null, citedBy: 0, authors: [], refs: ["W11"], topic: null }]));
  fs.writeFileSync(path.join(dir, "papers", "network-cache.json"), JSON.stringify({ works, roots: {} }));
  const out = sendWorks();
  expect(out).toContain("- Page 1 paper 1（採用・読了した 10 本が引用している）");
  expect(inboxTitles()).toContain("Page 1 paper 1");
}, 60_000);
