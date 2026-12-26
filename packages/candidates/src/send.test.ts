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

/** 外に問い合わせない設定（OpenAlex の語が無く、arXiv は使わない）で動かす */
function send(limits: string) {
  fs.writeFileSync(
    path.join(dir, "config", "papers.yaml"),
    `categories:\n  main: { label: メイン }\nqueries:\n  main: { arxiv: [x], category: main }\nsources:\n  arxiv: { enabled: false }\n${limits}`,
  );
  const r = spawnSync(process.execPath, [path.join(REPO_ROOT, "packages/candidates/src/send.ts"), "--force"], {
    encoding: "utf8",
    env: env(),
  });
  return { code: r.status, err: r.stderr, delivered: fs.existsSync(path.join(dir, "candidates", "state.json")) };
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
  const r = send("limits: { per_query: 5, min_relevance_score: 2 }\n");
  expect(r.code).toBe(0);
  expect(r.delivered).toBe(true);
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
