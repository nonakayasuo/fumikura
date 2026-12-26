import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { REPO_ROOT } from "@fumikura/shared";

test("受信箱の記録が壊れていても、届いていた未処理の論文を外さない", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fumikura-repair-"));
  try {
    for (const d of ["config", "papers", "candidates"]) fs.mkdirSync(path.join(dir, d));
    for (const f of ["papers.yaml", "guardrails.yaml"]) fs.copyFileSync(path.join(REPO_ROOT, "examples/config", f), path.join(dir, "config", f));
    fs.writeFileSync(path.join(dir, "config", "candidates.json"), JSON.stringify({ max_papers: 1, adopt_window_days: 28, min_days_between_runs: 6 }));
    const papers = [1, 2, 3].map((i) => ({ id: `p${i}`, title: `Paper ${i}`, authors: [], year: 2025, url: "https://example.com", source: "openalex", status: "new", category: "main" }));
    fs.writeFileSync(path.join(dir, "papers", "papers.json"), JSON.stringify({ papers }));
    fs.writeFileSync(path.join(dir, "candidates", "inbox.json"), "{ 途中で切れた");
    const stub = path.join(dir, "stub.ts");
    fs.writeFileSync(stub, "globalThis.fetch = (async () => Response.json({ results: [] })) as unknown as typeof fetch;");
    const r = spawnSync(process.execPath, [path.join(REPO_ROOT, "packages/candidates/src/send.ts"), "--force", "--no-collect"], {
      encoding: "utf8",
      env: { ...process.env, FUMIKURA_DATA: dir, FUMIKURA_SETTINGS: path.join(dir, "settings.json"), FUMIKURA_ENV_FILE: path.join(dir, "none.env"), BUN_OPTIONS: `--preload=${stub.replaceAll("\\", "/")}` },
    });
    expect(r.stderr).toContain("未処理の論文 3 本から作り直しました");
    expect(r.status).toBe(0);
    const read = (...p: string[]) => JSON.parse(fs.readFileSync(path.join(dir, ...p), "utf8"));
    expect(read("papers", "papers.json").papers).toHaveLength(3);
    expect(read("candidates", "inbox.json").entries).toHaveLength(3);
    expect(fs.existsSync(path.join(dir, "papers", "dismissed.json"))).toBe(false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}, 30_000);
