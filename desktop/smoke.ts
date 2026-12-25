/**
 * 組み立てたアプリを空のデータで起動し、画面・見本のもと・仕事（束ねた CLI）が動いて、終わるとサーバーも止まることを確かめる。
 *
 *   bun desktop/smoke.ts
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const RELEASE = path.join(import.meta.dir, "release");
const MAC = process.platform === "darwin";
const APP = MAC ? path.join(RELEASE, process.arch === "arm64" ? "mac-arm64" : "mac", "Research Desk.app", "Contents") : path.join(RELEASE, "win-unpacked");
const EXE = MAC ? path.join(APP, "MacOS", "Research Desk") : path.join(APP, "Research Desk.exe");
const SERVER = path.join(APP, MAC ? "Resources" : "resources", "server");
const URL = "http://127.0.0.1:18770";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "research-desk-smoke-"));
const data = path.join(tmp, "data");
const env = { ...process.env, RESEARCH_DESK_SETTINGS: path.join(tmp, "settings.json"), RESEARCH_DESK_DEFAULT_DATA: data, RESEARCH_DESK_ENV_FILE: path.join(tmp, ".env"), RESEARCH_DESK_SCHEDULER: "off" };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const get = (p: string) => fetch(URL + p, { signal: AbortSignal.timeout(5000) }).catch(() => null);
function check(ok: unknown, what: string): void {
  console.log(`${ok ? "OK" : "NG"}  ${what}`);
  if (!ok) process.exitCode = 1;
}

if (await get("/")) throw new Error(`${URL} がもう使われています。開いている Research Desk を終了してください`);
const app = spawn(EXE, [`--user-data-dir=${path.join(tmp, "user")}`], { env, stdio: "inherit" });
try {
  let res: Response | null = null;
  for (let i = 0; i < 90 && !res; i++) {
    await sleep(500);
    res = await get("/welcome");
  }
  check(res?.status === 200 && (await res.text()).includes("ようこそ"), "はじめかたの画面が開く");
  const css = (await (await get("/welcome"))?.text())?.match(/\/_next\/static\/[^"]+\.css/)?.[0];
  check(css && (await get(css))?.status === 200, "見た目（CSS）が読める");
  check(fs.existsSync(path.join(SERVER, "examples", "demo", "papers", "papers.json")), "見本のデータが入っている");

  // 検索語が無いので、集めずに理由を言って止まるのが正しい（外には問い合わせない）
  const job = spawnSync(EXE, [path.join(SERVER, "packages", "jobs", "src", "run-job.mjs"), "candidates"], {
    env: { ...env, ELECTRON_RUN_AS_NODE: "1", RESEARCH_DESK_APP_ROOT: SERVER, RESEARCH_DESK_DATA: data },
    encoding: "utf8",
    timeout: 30_000,
  });
  check(`${job.stdout}${job.stderr}`.includes("検索語がまだありません"), "仕事の CLI が動く");
  if (process.exitCode) console.log(job.stdout, job.stderr, job.error ?? "");
} finally {
  app.kill();
}
await sleep(3000);
check(!(await get("/")), "終わるとサーバーも止まる");
fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
process.exit();
