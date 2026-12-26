import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { jobsView, launchdInstalled } from "@fumikura/jobs/launch";
import { loadSchedule } from "@fumikura/jobs/schedule";
import { SERVICES } from "@fumikura/settings/keys";
import { keyWhere } from "@fumikura/settings/env-file";
import { isExampleTopic, loadTheme } from "@fumikura/settings/theme";
import { dataDir, dataDirSource, dataPath, isDemo, loadAppSettings } from "@fumikura/shared";

// 初めて開いたときの案内（docs/gui-design.md §2.5）

/** まだ何も集めていなくて、案内も済ませていなければ、案内を出す */
export function needsWelcome(): boolean {
  if (isDemo() || loadAppSettings().welcomed) return false;
  return !fs.existsSync(dataPath("papers", "papers.json"));
}

/** ホームの下なら ~/… と短く見せる */
function tildify(p: string): string {
  const home = os.homedir();
  return p === home || p.startsWith(home + path.sep) ? `~${p.slice(home.length)}` : p;
}

export type WelcomeStep = { key: string; title: string; status: string; done: boolean; optional?: boolean; href: string; linkLabel: string };

/** 自分のテーマで始めるまでの手順と、いまどこまで済んでいるか */
export function welcomeSteps(): WelcomeStep[] {
  const source = dataDirSource();
  let topic = "";
  let queries = 0;
  try {
    const t = loadTheme();
    topic = t.papers.topic;
    queries = t.papers.queries.reduce((n, q) => n + q.openalex.length + q.arxiv.length, 0);
  } catch {
    // 設定がまだ読めない
  }
  const keys = SERVICES.flatMap((s) => s.fields).filter((f) => keyWhere(f.name).state !== "unset").length;
  const sched = loadSchedule();
  const scheduled = Object.values(sched.jobs).some((j) => j?.enabled) || launchdInstalled("candidates");
  const last = jobsView().find((j) => j.id === "candidates")?.last ?? null;
  return [
    {
      key: "data",
      title: "データの保存先を決める",
      status: `現在：${tildify(dataDir())}${source === "default" ? "（初期設定。このままでも使えます）" : ""}`,
      done: source !== "default",
      optional: true,
      href: "/settings?tab=data",
      linkLabel: "保存先を選ぶ",
    },
    {
      key: "theme",
      title: "研究テーマを登録する",
      status: isExampleTopic(topic)
        ? "まだ登録していません。研究テーマ（英語で 1〜2 文）と論文の検索語を入力します"
        : queries === 0
          ? `テーマ：${topic}（論文の検索語がまだありません）`
          : `テーマ：${topic}（論文の検索語 ${queries} 個）`,
      done: !isExampleTopic(topic) && queries > 0,
      href: "/settings?tab=theme",
      linkLabel: "研究テーマを入力",
    },
    {
      key: "keys",
      title: "API キーを設定する",
      status: keys ? `設定済みの API キー：${keys} 個` : "API キーがなくても論文は集められます",
      done: keys > 0,
      optional: true,
      href: "/settings",
      linkLabel: "API キーを設定",
    },
    {
      key: "first",
      title: "最初の候補を集める",
      status: last ? `前回の実行：${new Date(last.startedAt).toLocaleString("ja-JP")}（${last.status === "success" ? "成功" : last.status === "running" ? "実行中" : "失敗しました"}）` : "まだ実行していません。数分かかります",
      done: last?.status === "success",
      href: "/jobs",
      linkLabel: "「収集」で進み具合を見る",
    },
    {
      key: "schedule",
      title: "毎週の定期実行を設定する",
      status: scheduled ? "設定済みです" : "まだ設定していません",
      done: scheduled,
      href: "/jobs",
      linkLabel: "定期実行を設定",
    },
  ];
}
