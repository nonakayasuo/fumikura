// 論文とニュースの候補を集め、画面の受信箱（論文・ニュースの「未処理」）に届ける。採用・却下は画面で決める（docs/gui-design.md §2.4）。
//
//   bun run candidates                # 収集 → 受信箱に入れる → 手元の未処理を外す（週 1 回）
//   bun run candidates --dry-run      # 何も書き換えず、届ける候補と件数だけ表示（外部の API も呼ばない）
//   bun run candidates --force        # 今週すでに届けていても実行する
//   bun run candidates --no-collect   # 収集を飛ばす（手元の未処理だけ届ける）
//   bun run candidates --clear        # 届けずに、手元の未処理を外すだけ
//
// 流れ:
//   1. 論文とニュースを収集する（papers:collect / news:collect）
//   2. 未処理（status: new）を優先度順に、論文・ニュースそれぞれ上限まで受信箱に入れる
//   3. 残りの未処理は手元から外し、dismissed.json に記録して二度と取り込まない
//      （手で papers.manual.json に入れた論文と、受信箱に入れて adopt_window_days 日以内のものは外さない）

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { configPath, dataPath, loadEnv, loadModules, REPO_ROOT, scriptPath, writeFileAtomic } from "@fumikura/shared";
import { hasPaperQueries, loadGuardrails, loadConfig as loadPapersConfig } from "@fumikura/papers/config";
import { byPriority } from "@fumikura/papers/order";
import { addDismissed as dismissPapers } from "@fumikura/papers/store/dismissed";
import { loadPapersFile, paperKey, savePapersFile } from "@fumikura/papers/store/merge";
import { isBlocklisted } from "@fumikura/papers/validate/preprint";
import { PAPERS_JSON } from "@fumikura/papers/paths";
import { addDismissed as dismissNews, articleKey, loadArticlesFile, saveArticlesFile } from "@fumikura/news/store";
import { ARTICLES_JSON } from "@fumikura/news/paths";
import { activeRefs, addToInbox, inboxRef, loadInbox, pruneInbox, saveInbox, shouldDrop } from "./inbox.js";

const STATE = dataPath("candidates", "state.json");

type Config = { max_papers: number; max_news: number; adopt_window_days: number; min_days_between_runs: number };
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
  "papers:network": { cli: "packages/papers/src/cli.ts", steps: ["network"] },
  "news:collect": { cli: "packages/news/src/cli.ts", steps: ["collect"] },
};

function run(script: keyof typeof SCRIPTS): boolean {
  const { cli, steps } = SCRIPTS[script];
  for (const step of steps) {
    console.log(`> ${script}（${step}）`);
    const r = spawnSync(process.execPath, [scriptPath(cli), step], { cwd: REPO_ROOT, stdio: "inherit", windowsHide: true });
    if (r.status !== 0) {
      console.error(`${script} が失敗した (${r.error?.message ?? `exit ${r.status}`})。手元にある未処理だけで続ける`);
      return false;
    }
  }
  return true;
}

// ---------- 2. 手元の未処理を外す ----------

/** 手元の未処理を外す。受信箱に入れて期限の内にある候補は残し、受信箱の記録も片付ける */
function clearLocal(cfg: Config): { papers: number; news: number } {
  const now = new Date();
  const inbox = loadInbox();
  const active = activeRefs(inbox, cfg.adopt_window_days, now);
  const papersFile = loadPapersFile(PAPERS_JSON);
  const dropP = papersFile.papers.filter((p) => p.status === "new" && p.source !== "manual" && shouldDrop("paper", paperKey(p), active));
  const articles = loadArticlesFile().articles;
  const dropN = articles.filter((a) => a.status === "new" && shouldDrop("news", articleKey(a), active));
  if (!dryRun) {
    const stillNew = new Set([
      ...papersFile.papers.filter((p) => p.status === "new" && !dropP.includes(p)).map((p) => inboxRef("paper", paperKey(p))),
      ...articles.filter((a) => a.status === "new" && !dropN.includes(a)).map((a) => inboxRef("news", articleKey(a))),
    ]);
    const before = inbox.entries.length;
    pruneInbox(inbox, stillNew, cfg.adopt_window_days, now);
    if (inbox.entries.length !== before) saveInbox(inbox);
    if (dropP.length) {
      dismissPapers(dropP);
      savePapersFile(PAPERS_JSON, papersFile.papers.filter((p) => !dropP.includes(p)));
    }
    if (dropN.length) {
      dismissNews(dropN);
      saveArticlesFile(ARTICLES_JSON, articles.filter((a) => !dropN.includes(a)));
    }
  }
  return { papers: dropP.length, news: dropN.length };
}

function main() {
  loadEnv();
  const cfg = JSON.parse(fs.readFileSync(configPath("candidates.json"), "utf8")) as Config;
  const state = loadState();
  const date = todayJST();

  if (clearOnly) {
    const c = clearLocal(cfg);
    console.log(`${date} 手元の未処理を外した: 論文 ${c.papers} 本・ニュース ${c.news} 本${dryRun ? "（dry-run）" : ""}`);
    return;
  }

  // 週 1 回。朝に失敗したときのため昼・夕方にも起動するが、届けていれば何もしない
  if (!args.has("--force") && state.lastRun && Date.parse(date) - Date.parse(state.lastRun) < cfg.min_days_between_runs * 86400_000) {
    console.log(`${date} 今週は ${state.lastRun} に届け済み`);
    return;
  }

  // ニュースは追加の機能。切っていれば集めず、候補にもしない（docs/library-design.md §2）
  const modules = loadModules();
  let collectFailed = false;
  if (!args.has("--no-collect") && !dryRun) {
    // 検索語がまだ無いまま集めると、何も集まらずに失敗したように見えるので、先に言う
    if (!hasPaperQueries(loadPapersConfig())) {
      console.error("論文の検索語がまだありません。画面の「設定 → 研究テーマ」で、研究テーマと論文の検索語を書いてから動かしてください");
      process.exit(1);
    }
    if (!run("papers:collect")) collectFailed = true;
    if (modules.news && !run("news:collect")) collectFailed = true;
  }

  // 受信箱に入っている候補は選び直さない（同じ候補が二度入らないように）
  const inbox = loadInbox();
  const inInbox = activeRefs(inbox, cfg.adopt_window_days, new Date());
  const guard = loadGuardrails();
  const papers = loadPapersFile(PAPERS_JSON)
    .papers.filter((p) => p.status === "new" && p.source !== "manual" && !isBlocklisted(p, guard) && !inInbox.has(inboxRef("paper", paperKey(p))))
    .sort(byPriority)
    .slice(0, cfg.max_papers);
  const news = (modules.news ? loadArticlesFile().articles : [])
    .filter((a) => a.status === "new" && !inInbox.has(inboxRef("news", articleKey(a))))
    .sort((a, b) => (b.priorityScore ?? 0) - (a.priorityScore ?? 0))
    .slice(0, cfg.max_news);

  addToInbox(
    inbox,
    [...papers.map((p) => ({ kind: "paper" as const, key: paperKey(p), id: p.id, title: p.title })), ...news.map((a) => ({ kind: "news" as const, key: articleKey(a), id: a.id, title: a.title }))],
    new Date(),
  );
  if (!dryRun) saveInbox(inbox);
  for (const p of papers) console.log(`- [paper] ${p.title}`);
  for (const a of news) console.log(`- [news] ${a.title}`);

  const cleared = clearLocal(cfg);
  if (!dryRun) {
    // 画面で採用した分も含めて、書き出しと「つながり」の図を作り直す（新しく入った論文の分だけ OpenAlex に問い合わせる）
    run("papers:export");
    run("papers:network");
    // 収集に失敗して何も届けられなかった週は、届け済みにしない（昼・夕方の起動で取り直す）
    if (collectFailed && papers.length + news.length === 0) console.error("収集に失敗し、届ける候補もなかった。次の起動で取り直す");
    else writeFileAtomic(STATE, `${JSON.stringify({ lastRun: date } satisfies State, null, 2)}\n`);
  }
  console.log(
    `${date} 受信箱に入れた: 論文 ${papers.length}・ニュース ${news.length}（${cfg.adopt_window_days} 日のうちに画面で採用・却下する） / 手元から外した: 論文 ${cleared.papers}・ニュース ${cleared.news}${dryRun ? "（dry-run）" : ""}`,
  );
}

try {
  main();
} catch (e) {
  console.error(e);
  process.exit(1);
}
