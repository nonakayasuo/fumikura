// 論文の候補を集め、画面の受信箱（「未処理」）に届ける。採用・却下は画面で決める（docs/gui-design.md §2.4）。
//
//   bun run candidates                # 収集 → 受信箱に入れる → 手元の未処理を外す（週 1 回）
//   bun run candidates --dry-run      # 何も書き換えず、届ける候補と件数だけ表示（外部の API も呼ばない）
//   bun run candidates --force        # 今週すでに届けていても実行する
//   bun run candidates --no-collect   # 収集を飛ばす（手元の未処理だけ届ける）
//   bun run candidates --clear        # 届けずに、手元の未処理を外すだけ（外したものは、すべて dismissed.json に記録する）
//
// 流れ:
//   1. 論文を収集する（papers:collect）
//   2. 未処理（status: new）を、優先度と文献庫とのつながりの点の合計の順に、上限まで受信箱に入れる
//   3. 残りの未処理は手元から外す（手で papers.manual.json に入れた論文と、受信箱に入れて adopt_window_days 日以内のものは外さない）
//      届けたのに期限までに選ばれなかったものは、dismissed.json に記録して二度と取り込まない。
//      上限からあふれて届けなかったものは、まだ見てもらっていないので記録しない（次の収集で、また候補になる）

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { configPath, dataPath, loadEnv, REPO_ROOT, scriptPath, writeFileAtomic } from "@fumikura/shared";
import { hasActiveQueries, hasPaperQueries, loadGuardrails, loadConfig as loadPapersConfig } from "@fumikura/papers/config";
import { reasonText } from "@fumikura/papers/network/affinity";
import { byPriority } from "@fumikura/papers/order";
import { loadAffinity } from "@fumikura/papers/store/affinity";
import { addDismissed } from "@fumikura/papers/store/dismissed";
import { loadFollows } from "@fumikura/papers/store/follows";
import { loadPapersFile, paperKey, savePapersFile } from "@fumikura/papers/store/merge";
import { isBlocklisted } from "@fumikura/papers/validate/preprint";
import { PAPERS_JSON } from "@fumikura/papers/paths";
import { activeKeys, addToInbox, loadInbox, pruneInbox, repairInbox, saveInbox } from "./inbox.js";

const STATE = dataPath("candidates", "state.json");

type Config = { max_papers: number; adopt_window_days: number; min_days_between_runs: number };
/** 最後に届けた日（日本時間の YYYY-MM-DD） */
type State = { lastRun: string | null };

const args = new Set(process.argv.slice(2));
const dryRun = args.has("--dry-run");
const clearOnly = args.has("--clear");

function todayJST(): string {
  return new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
}

function loadState(): State {
  if (!fs.existsSync(STATE)) return { lastRun: null };
  return JSON.parse(fs.readFileSync(STATE, "utf8")) as State;
}

// ---------- 1. 収集 ----------

/** package.json の同じ名前の scripts と同じ中身。アプリの中には bun も package.json の scripts も無いので、CLI を直接動かす */
const SCRIPTS = {
  "papers:collect": { cli: "packages/papers/src/cli.ts", steps: ["collect", "validate", "export"] },
  "papers:export": { cli: "packages/papers/src/cli.ts", steps: ["export"] },
  "papers:affinity": { cli: "packages/papers/src/cli.ts", steps: ["affinity"] },
  "papers:network": { cli: "packages/papers/src/cli.ts", steps: ["network"] },
};

function run(script: keyof typeof SCRIPTS, next = "すでにある未処理の論文だけで続けます"): boolean {
  const { cli, steps } = SCRIPTS[script];
  for (const step of steps) {
    console.log(`> ${script}（${step}）`);
    const r = spawnSync(process.execPath, [scriptPath(cli), step], { cwd: REPO_ROOT, stdio: "inherit", windowsHide: true });
    if (r.status !== 0) {
      console.error(`${script} が失敗しました（${r.error?.message ?? `exit ${r.status}`}）。${next}`);
      return false;
    }
  }
  return true;
}

// ---------- 2. 手元の未処理を外す ----------

/** 手元の未処理を外す。受信箱に入れて期限の内にある候補は残し、受信箱の記録も片付ける。
 * 外した論文のうち、dismissed.json に記録する本数（dismissed）と、しない本数（unsent：届けていない）を返す */
function clearLocal(cfg: Config, opts: { dismissAll?: boolean } = {}): { dismissed: number; unsent: number } {
  const now = new Date();
  const inbox = loadInbox();
  const active = activeKeys(inbox, cfg.adopt_window_days, now);
  const papersFile = loadPapersFile(PAPERS_JSON);
  const drop = papersFile.papers.filter((p) => p.status === "new" && p.source !== "manual" && !active.has(paperKey(p)));
  // 期限を過ぎた候補も、下で片付けるまでは受信箱の記録に残っている
  const delivered = new Set(inbox.entries.map((e) => e.key));
  const dismiss = opts.dismissAll ? drop : drop.filter((p) => delivered.has(paperKey(p)));
  if (!dryRun) {
    const kept = papersFile.papers.filter((p) => !drop.includes(p));
    const before = inbox.entries.length;
    pruneInbox(inbox, new Set(kept.filter((p) => p.status === "new").map(paperKey)), cfg.adopt_window_days, now);
    if (inbox.entries.length !== before) saveInbox(inbox);
    if (drop.length) {
      if (dismiss.length) addDismissed(dismiss);
      savePapersFile(PAPERS_JSON, kept);
    }
  }
  return { dismissed: dismiss.length, unsent: drop.length - dismiss.length };
}

function main() {
  loadEnv();
  const cfg = JSON.parse(fs.readFileSync(configPath("candidates.json"), "utf8")) as Config;
  const state = loadState();
  const date = todayJST();

  if (!dryRun) {
    const unread = loadPapersFile(PAPERS_JSON).papers.filter((p) => p.status === "new" && p.source !== "manual");
    const backup = repairInbox(unread.map((p) => ({ key: paperKey(p), id: p.id, title: p.title })), new Date());
    if (backup) console.warn(`受信箱の記録が壊れていたので、未処理の論文 ${unread.length} 本から作り直しました。元の記録：${backup}`);
  }

  if (clearOnly) {
    const c = clearLocal(cfg, { dismissAll: true }).dismissed;
    console.log(`${date} 未処理から外しました: 論文 ${c} 本${dryRun ? "（dry-run）" : ""}`);
    return;
  }

  // 週 1 回。朝に失敗したときのため昼・夕方にも起動するが、届けていれば何もしない
  if (!args.has("--force") && state.lastRun && Date.parse(date) - Date.parse(state.lastRun) < cfg.min_days_between_runs * 86400_000) {
    console.log(`${date} 今週の候補は ${state.lastRun} に届いています`);
    return;
  }

  let collectFailed = false;
  if (!args.has("--no-collect") && !dryRun) {
    // 検索語がまだ無いまま集めると、何も集まらずに失敗したように見えるので、先に言う
    const papersConfig = loadPapersConfig();
    if (!hasPaperQueries(papersConfig)) {
      console.error("論文の検索語がまだありません。画面の「設定 → 研究テーマ」で入力してから実行してください");
      process.exit(1);
    }
    // 語はあっても、その収集元を切っていると、どこにも問い合わせない（フォロー中の著者・掲載誌があれば、それは引く）
    if (!hasActiveQueries(papersConfig) && loadFollows().length === 0) {
      console.error("使う収集元の検索語がありません。画面の「設定 → 研究テーマ」で、検索語のある収集元を「使う」にするか、OpenAlex の検索語を入力してください");
      process.exit(1);
    }
    if (!run("papers:collect")) collectFailed = true;
  }

  // 文献庫とのつながりの点を付ける（取れなくても、優先度の順で届ける）
  if (!dryRun) run("papers:affinity", "前に付けた点と優先度の順で続けます");
  const affinity = loadAffinity();

  // 一度届けた候補は選び直さない（期限を過ぎたものも。届ける数の枠を使ってしまうため）
  const inbox = loadInbox();
  const inInbox = new Set(inbox.entries.map((e) => e.key));
  const guard = loadGuardrails();
  const papers = loadPapersFile(PAPERS_JSON)
    .papers.filter((p) => p.status === "new" && p.source !== "manual" && !isBlocklisted(p, guard) && !inInbox.has(paperKey(p)))
    .map((p) => ({ ...p, affinity: affinity[p.id] ?? null }))
    .sort(byPriority)
    .slice(0, cfg.max_papers);
  addToInbox(inbox, papers.map((p) => ({ key: paperKey(p), id: p.id, title: p.title })), new Date());
  if (!dryRun) saveInbox(inbox);
  for (const p of papers) console.log(`- ${p.title}${p.affinity ? `（${p.affinity.reasons.map(reasonText).join("、")}）` : ""}`);

  const cleared = clearLocal(cfg);
  if (!dryRun) {
    // 画面で採用した分も含めて、書き出しと「つながり」の図を作り直す（新しく入った論文の分だけ OpenAlex に問い合わせる）
    run("papers:export");
    run("papers:network");
    // 収集に失敗した週は、手元の分を届けられても届け済みにしない。
    // 届け済みにすると、次の起動が何もせずに「成功」で終わり、失敗が隠れる（昼・夕方の起動で取り直す）
    if (!collectFailed) writeFileAtomic(STATE, `${JSON.stringify({ lastRun: date } satisfies State, null, 2)}\n`);
  }
  console.log(
    `${date} 未処理に届けました: 論文 ${papers.length} 本（${cfg.adopt_window_days} 日以内に採用・却下してください）${cleared.dismissed ? ` / 期限が過ぎたので外しました: ${cleared.dismissed} 本` : ""}${cleared.unsent ? ` / 今回は届けなかった候補: ${cleared.unsent} 本（次の収集で、また候補になります）` : ""}${dryRun ? "（dry-run）" : ""}`,
  );
  // 手元の分を届けられても、収集の失敗は失敗として終える（画面の「収集」に「成功」と出さない）
  if (collectFailed) {
    console.error(`論文の収集に失敗しました（${papers.length ? `手元にあった ${papers.length} 本だけ届けました` : "届けた候補はありません"}）。ログを確認してください`);
    process.exitCode = 1;
  }
}

try {
  main();
} catch (e) {
  console.error(e);
  process.exit(1);
}
