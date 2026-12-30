import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { jobsView, launchdInstalled } from "@fumikura/jobs/launch";
import { jobDef } from "@fumikura/jobs/registry";
import { describeTime, loadSchedule, scheduleFor } from "@fumikura/jobs/schedule";
import { askTarget } from "@fumikura/papers/ask/ask";
import { serviceStatus, SERVICES } from "@fumikura/settings/keys";
import { isExampleTopic, loadTheme, type ThemeForm } from "@fumikura/settings/theme";
import { dataDir, dataPath, isDemo, loadAppSettings } from "@fumikura/shared";
import type { ServiceView } from "../settings/view";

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

export type WelcomeView = {
  /** 研究テーマ。読めなければ null（設定の画面が理由を出す） */
  theme: ThemeForm | null;
  themeDone: boolean;
  /** 分類と検索語が 1 組までなら、案内の中の短い欄で書ける。それより細かく書いてあれば「設定」で直す */
  themeSimple: boolean;
  ai: { provider: string; ready: boolean };
  /** 案内の中で入れられる API キー（要旨の翻訳・要点・AI への質問に使うもの） */
  aiService: ServiceView;
  run: "none" | "running" | "success" | "failed";
  schedule: { enabled: boolean; time: string };
  dataDir: string;
};

export function welcomeView(): WelcomeView {
  let theme: ThemeForm | null = null;
  try {
    theme = loadTheme();
    if (isExampleTopic(theme.papers.topic)) theme.papers.topic = "";
  } catch {
    // 設定がまだ読めない
  }
  let ai = { provider: "AI のサービス", ready: false };
  try {
    ai = askTarget();
  } catch {
    // 同上
  }
  const p = theme?.papers;
  const def = jobDef("candidates")!;
  const sched = scheduleFor(def, loadSchedule());
  const last = jobsView().find((j) => j.id === def.id)?.last ?? null;
  const service = SERVICES.find((s) => s.id === (ai.provider === "OpenRouter" ? "openrouter" : "workers-ai"))!;
  return {
    theme,
    themeDone: !!p?.topic && p.queries.some((q) => q.openalex.length + q.arxiv.length > 0),
    themeSimple: !!p && p.categories.length <= 1 && p.queries.length <= 1 && !p.categories.some((c) => c.advanced || c.groups.length),
    ai,
    aiService: { ...service, status: serviceStatus(service) },
    run: !last ? "none" : last.status === "running" || last.status === "success" ? last.status : "failed",
    schedule: { enabled: sched.enabled || launchdInstalled("candidates"), time: describeTime(def, sched) },
    dataDir: tildify(dataDir()),
  };
}
