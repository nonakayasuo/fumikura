import { afterEach, describe, expect, test } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { explainFailure, explainSuccess } from "./explain.js";
import { plistRunsHere, tick } from "./launch.js";
import { jobDef, type JobDef } from "./registry.js";
import { runJob } from "./run-job.js";
import { dueSlot, latestSlot, MAX_ATTEMPTS, RETRY_AFTER_MS, saveSchedule, scheduleFile, type JobSchedule } from "./schedule.js";
import { emptyJob, jobsDir, loadState, logFile, LOGS_MAX, readLogTail, saveState, settleInterrupted, type JobsFile, type JobState } from "./state.js";

const weekly = jobDef("candidates")!;
const daily: JobDef = { ...weekly, every: "daily", defaultTime: { hour: 6, minute: 45 } };
const H = 3600_000;
// 2026-12-09（水）の 12:00（このパソコンの時計）
const WED = new Date(2026, 11, 9, 12, 0);
const at = (d: Date, ms: number) => new Date(d.getTime() + ms);
const sched = (over: Partial<JobSchedule> = {}): JobSchedule => ({ enabled: true, since: new Date(2026, 0, 1).toISOString(), weekday: 0, hour: 7, minute: 30, ...over });

afterEach(() => {
  fs.rmSync(jobsDir(), { recursive: true, force: true });
  fs.rmSync(scheduleFile(), { force: true });
});

describe("予定の時刻", () => {
  test("毎週・毎日の、いちばん新しい回", () => {
    expect(latestSlot(weekly, { weekday: 0, hour: 7, minute: 30 }, WED)).toEqual(new Date(2026, 11, 6, 7, 30));
    expect(latestSlot(weekly, { weekday: 3, hour: 13, minute: 0 }, WED)).toEqual(new Date(2026, 11, 2, 13, 0));
    expect(latestSlot(weekly, { weekday: 3, hour: 12, minute: 0 }, WED)).toEqual(new Date(2026, 11, 9, 12, 0));
    expect(latestSlot(daily, { hour: 6, minute: 45 }, WED)).toEqual(new Date(2026, 11, 9, 6, 45));
    expect(latestSlot(daily, { hour: 13, minute: 0 }, WED)).toEqual(new Date(2026, 11, 8, 13, 0));
  });

  test("逃した回は 1 回だけ取り戻し、定期実行を設定する前の回は取り戻さない", () => {
    const s = sched();
    const due = dueSlot(weekly, s, undefined, WED);
    expect(due).toEqual({ slot: new Date(2026, 11, 6, 7, 30).toISOString(), retry: false });
    const j: JobState = { ...emptyJob(), lastSlot: due!.slot, slotAttempts: 1, last: { runId: "r", trigger: "schedule", startedAt: WED.toISOString(), finishedAt: WED.toISOString(), pid: null, exitCode: 0, status: "success", summary: null, log: "x" } };
    expect(dueSlot(weekly, s, j, at(WED, H))).toBeNull();
    expect(dueSlot(weekly, sched({ since: WED.toISOString() }), undefined, WED)).toBeNull();
    expect(dueSlot(weekly, sched({ enabled: false }), undefined, WED)).toBeNull();
  });

  test("予定で失敗したら 5 時間あけてやり直し、3 回で止める。手で動かした失敗ではやり直さない", () => {
    const slot = new Date(2026, 11, 9, 7, 30);
    const s = sched({ weekday: 3 });
    const failed = (trigger: "schedule" | "manual", attempts: number, finished: Date): JobState => ({
      ...emptyJob(),
      lastSlot: slot.toISOString(),
      slotAttempts: attempts,
      last: { runId: "r", trigger, startedAt: finished.toISOString(), finishedAt: finished.toISOString(), pid: null, exitCode: 1, status: "failed", summary: null, log: "x" },
    });
    const f1 = failed("schedule", 1, at(slot, 0));
    expect(dueSlot(weekly, s, f1, at(slot, RETRY_AFTER_MS - 1))).toBeNull();
    expect(dueSlot(weekly, s, f1, at(slot, RETRY_AFTER_MS))).toEqual({ slot: slot.toISOString(), retry: true });
    expect(dueSlot(weekly, s, failed("schedule", MAX_ATTEMPTS, at(slot, 0)), at(slot, 10 * H))).toBeNull();
    expect(dueSlot(weekly, s, failed("manual", 1, at(slot, 0)), at(slot, 10 * H))).toBeNull();
    expect(dueSlot(weekly, s, f1, at(slot, 25 * H))).toBeNull();
  });
});

describe("予定の起動（tick）", () => {
  test("予定のファイルが無ければ何も起動しない。入れたら 1 回だけ起動する", () => {
    const started: string[] = [];
    expect(tick(WED, (id) => started.push(id))).toEqual([]);
    saveSchedule({ schemaVersion: 1, jobs: { candidates: { enabled: true, since: new Date(2026, 0, 1).toISOString(), weekday: 3, hour: 6, minute: 45 } } });
    expect(tick(WED, (id) => started.push(id))).toEqual(["candidates"]);
    expect(tick(at(WED, 60_000), (id) => started.push(id))).toEqual([]);
    expect(started).toEqual(["candidates"]);
    expect(loadState().jobs.candidates?.lastSlot).toBe(new Date(2026, 11, 9, 6, 45).toISOString());
  });

  test("動いているあいだは起動せず、回も使わない", () => {
    saveSchedule({ schemaVersion: 1, jobs: { candidates: { enabled: true, since: new Date(2026, 0, 1).toISOString(), weekday: 3, hour: 6, minute: 45 } } });
    saveState({
      schemaVersion: 1,
      jobs: { candidates: { ...emptyJob(), last: { runId: "r", trigger: "manual", startedAt: WED.toISOString(), finishedAt: null, pid: process.pid, exitCode: null, status: "running", summary: null, log: "x" } } },
    });
    expect(tick(WED, () => {})).toEqual([]);
    expect(loadState().jobs.candidates?.lastSlot).toBeNull();
  });
});

describe("仕事を包んで動かす（run-job）", () => {
  const fake = (code: number, out: string): { bin: string; args: string[]; echo: false } => ({
    bin: process.execPath,
    args: ["-e", `console.log(${JSON.stringify(out)}); process.exit(${code})`],
    echo: false,
  });

  test("ログを書き、成功・失敗と一言を残す", async () => {
    const ok = await runJob(daily, "manual", fake(0, "[maintain] expire: 投稿 3"));
    expect(ok.record?.status).toBe("success");
    expect(ok.record?.summary).toBe("[maintain] expire: 投稿 3");
    expect(readLogTail(ok.record!.log)).toContain("expire: 投稿 3");
    const ng = await runJob(daily, "manual", fake(1, "Error: OPENROUTER_API_KEY が .env に無い"));
    expect(ng.record?.status).toBe("failed");
    expect(ng.record?.summary).toBe("API キー（OPENROUTER_API_KEY）が設定されていません。「設定」で入力してください");
    const j = loadState().jobs.candidates!;
    expect(j.last?.runId).toBe(ng.record!.runId);
    expect(j.history.map((r) => r.status)).toEqual(["failed", "success"]);
  });

  test("同じ仕事は同時に一つだけ", async () => {
    const slow: JobDef = daily;
    const a = runJob(slow, "manual", { bin: process.execPath, args: ["-e", "await Bun.sleep(400)"], echo: false });
    await Bun.sleep(100);
    const b = await runJob(slow, "manual", fake(0, "二つ目"));
    expect(b.skipped).toBe("すでに実行中です");
    expect((await a).record?.status).toBe("success");
  });

  test("持ち主のプロセスが消えた回は「中断」にする", () => {
    const f: JobsFile = { schemaVersion: 1, jobs: { candidates: { ...emptyJob(), last: { runId: "r", trigger: "launchd", startedAt: WED.toISOString(), finishedAt: null, pid: 2 ** 22 + 12345, exitCode: null, status: "running", summary: null, log: "x" } } } };
    expect(settleInterrupted(f, WED)).toBe(true);
    expect(f.jobs.candidates?.last?.status).toBe("interrupted");
  });

  test("ログは仕事ごとに上限まで。ログの外のファイルは読まない", async () => {
    for (let i = 0; i < LOGS_MAX + 2; i++) await runJob(daily, "manual", fake(0, `回 ${i}`));
    expect(fs.readdirSync(`${jobsDir()}/logs/candidates`)).toHaveLength(LOGS_MAX);
    expect(logFile("../state.json")).toBeNull();
    expect(readLogTail("../../config/schedule.json")).toBeNull();
  });
});

describe("結果の一言", () => {
  test("よくある失敗は言い換え、それ以外は最後の行", () => {
    expect(explainFailure("…\nHTTP 401 Unauthorized")).toContain("API キーが間違っている");
    expect(explainFailure("TypeError: fetch failed\n  at x")).toContain("インターネット");
    expect(explainFailure("error: Unable to connect. Is the computer able to access the url?")).toContain("インターネット");
    expect(explainFailure("The socket connection was closed unexpectedly.")).toContain("インターネット");
    // 仕事の名前の network を、通信の失敗と取り違えない
    expect(explainFailure("> papers:network（network）\n[network] 論文 0\n論文の収集に失敗しました")).toBe("論文の収集に失敗しました");
    // 論文の題名の語を、失敗の原因と取り違えない。後ろに別の行が来ても、失敗の一言を出す
    expect(explainFailure("- Forbidden Knowledge: 429 cases of 通信\n論文の収集に失敗しました（手元にあった 1 本だけ届けました）。ログを確認してください\n2026-12-09 受信箱に入れた: 論文 1 本")).toBe(
      "論文の収集に失敗しました（手元にあった 1 本だけ届けました）。ログを確認してください",
    );
    expect(explainFailure("[collect] skip \"x\": The operation timed out.")).toContain("インターネット");
    expect(explainFailure("論文の検索語がまだありません。画面の…\nerror: script \"candidates\" exited with code 1")).toContain("「設定」の「研究テーマ」");
    expect(explainFailure("\u001b[31m何かが壊れた\u001b[0m\n")).toBe("何かが壊れた");
    expect(explainSuccess("a\n\n2026-12-09 受信箱に入れた: 論文 5 本\n")).toBe("2026-12-09 受信箱に入れた: 論文 5 本");
  });
});

describe("検索語・題名・名前を、失敗の原因と取り違えない", () => {
  const fail = "論文の収集に失敗しました（届けた候補はありません）。ログを確認してください";
  test.each([
    ["[collect] OpenAlex: 通信", fail],
    ["[collect] フォロー（著者）: Forbidden", fail],
    ["OK Forbidden Knowledge", fail],
    ['[collect] skip "通信" (page 1): OpenAlex error 429', "利用回数が上限"],
    ['[collect] skip "認証 "x": y": Unable to connect. Is the computer able to access the url?', "インターネット"],
    ['[collect] 429 for "認証" — 2000ms 待って再試行 (1/4)', "利用回数が上限"],
    ["[collect] skip フォロー 通信学会誌: OpenAlex error 401", "API キーが間違っている"],
    ["!! 401: 認証 and trust: fetch failed", "インターネット"],
  ])("%s", (line, want) => expect(explainFailure(`${line}\n${fail}`)).toContain(want));
});

describe("launchd の登録", () => {
  const plist = (file: string) => `<?xml version="1.0"?><plist><dict><key>ProgramArguments</key><array><string>/usr/bin/caffeinate</string><string>/opt/bun</string><string>${file}</string><string>candidates</string></array></dict></plist>`;
  test("このフォルダの run-job.ts を動かす plist だけを数える", () => {
    expect(plistRunsHere(plist("/home/a/fumikura/packages/jobs/src/run-job.ts"), "/home/a/fumikura")).toBe(true);
    // 別のフォルダに置いた Fumikura（名前の頭が同じものも）
    expect(plistRunsHere(plist("/home/a/fumikura-old/packages/jobs/src/run-job.ts"), "/home/a/fumikura")).toBe(false);
    expect(plistRunsHere(plist("/home/b/fumikura/packages/jobs/src/run-job.ts"), "/home/a/fumikura")).toBe(false);
  });
  test("パスの & は XML の書き方（&amp;）で比べる", () => {
    expect(plistRunsHere(plist("/home/a/R&amp;D/fumikura/packages/jobs/src/run-job.ts"), "/home/a/R&D/fumikura")).toBe(true);
  });
});
