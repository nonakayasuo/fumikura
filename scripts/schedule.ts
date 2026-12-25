/**
 * 定期実行を macOS の launchd に登録する。
 *
 *   - 毎週の候補の収集（bun run candidates）: 日曜 7:30（失敗時のため 12:30・18:30 にも）
 *
 *   bun run schedule:install                  # 登録
 *   bun run schedule:install --weekday 1      # 曜日を変える（0=日 1=月 … 6=土）
 *   bun run schedule:uninstall                # 外す
 *
 * 届けたかどうかは candidates/state.json の lastRun で判定するので、同じ週に何度起動しても二重には届けない。
 *
 * packages/jobs/src/run-job.ts で包んで動かす。画面の「仕事」に結果とログが出て、画面の中の予定と重なっても同時に一つだけ動く。
 * 画面の中の予定（「仕事」の画面）だけで足りるなら、launchd は入れなくてよい（Windows はそちら）。
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { JobId } from "../packages/jobs/src/registry.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const uid = process.getuid?.() ?? 501;
const RUN_JOB = path.join(ROOT, "packages", "jobs", "src", "run-job.ts");
const WEEKDAY_NAMES = ["日", "月", "火", "水", "木", "金", "土"];
const wdArg = process.argv.indexOf("--weekday");
const WEEKDAY = wdArg >= 0 ? Number(process.argv[wdArg + 1]) : 0;
if (!Number.isInteger(WEEKDAY) || WEEKDAY < 0 || WEEKDAY > 6) {
  console.error("--weekday は 0（日）〜 6（土）で指定してください");
  process.exit(1);
}

if (process.platform !== "darwin") {
  console.error("launchd は macOS だけ。ほかの OS では cron などで `bun run candidates` を週 1 回呼んでください");
  process.exit(1);
}

type Job = { id: JobId; label: string; args: string[]; times: { weekday?: number; hour: number; minute: number }[]; log: string; describe: string };

const JOBS: Job[] = [
  {
    id: "candidates",
    label: "dev.fumikura.candidates",
    args: [RUN_JOB, "candidates", "--trigger", "launchd"],
    times: [7, 12, 18].map((hour) => ({ weekday: WEEKDAY, hour, minute: 30 })),
    log: path.join(ROOT, "candidates.log"),
    describe: `毎週${WEEKDAY_NAMES[WEEKDAY]}曜 7:30（12:30・18:30 は失敗時の再試行）`,
  },
];

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const plistPath = (job: Job) => path.join(os.homedir(), "Library", "LaunchAgents", `${job.label}.plist`);

function bootout(job: Job) {
  try {
    execFileSync("launchctl", ["bootout", `gui/${uid}/${job.label}`], { stdio: "ignore" });
  } catch {
    // 未登録なら何もしない
  }
}

function plist(job: Job): string {
  const times = job.times
    .map(
      (t) =>
        `    <dict>${t.weekday === undefined ? "" : `<key>Weekday</key><integer>${t.weekday}</integer>`}<key>Hour</key><integer>${t.hour}</integer><key>Minute</key><integer>${t.minute}</integer></dict>`,
    )
    .join("\n");
  const args = [process.execPath, ...job.args].map((a) => `    <string>${esc(a)}</string>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${job.label}</string>
  <key>ProgramArguments</key>
  <array>
    <string>/usr/bin/caffeinate</string>
    <string>-i</string>
${args}
  </array>
  <key>WorkingDirectory</key><string>${esc(ROOT)}</string>
  <key>StartCalendarInterval</key>
  <array>
${times}
  </array>
  <key>StandardOutPath</key><string>${esc(job.log)}</string>
  <key>StandardErrorPath</key><string>${esc(job.log)}</string>
</dict>
</plist>
`;
}

for (const job of JOBS) {
  // 名前を変える前（research desk）のラベルで登録したものは外す（二重に動かさない）
  const old: Job = { ...job, label: `dev.research-desk.${job.id}` };
  if (fs.existsSync(plistPath(old))) {
    bootout(old);
    fs.unlinkSync(plistPath(old));
    console.log(`前の名前の登録を外しました: ${plistPath(old)}`);
  }
  const file = plistPath(job);
  if (process.argv.includes("--uninstall")) {
    bootout(job);
    if (fs.existsSync(file)) {
      fs.unlinkSync(file);
      console.log(`外しました: ${file}`);
    }
    continue;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  bootout(job);
  fs.writeFileSync(file, plist(job));
  execFileSync("launchctl", ["bootstrap", `gui/${uid}`, file]);
  console.log(`登録しました: ${job.describe} ${file}（ログ: ${job.log}）`);
}
