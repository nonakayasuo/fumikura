"use server";

import { launchdInstalled, startJob } from "@fumikura/jobs/launch";
import { jobDef } from "@fumikura/jobs/registry";
import { loadSchedule, saveSchedule, scheduleFor } from "@fumikura/jobs/schedule";
import { endDemo, loadAppSettings, saveAppSettings, startDemo } from "@fumikura/shared";
import { redirect } from "next/navigation";
import { welcomeView, type WelcomeView } from "./state";

export async function startDemoAction(): Promise<void> {
  startDemo();
  redirect("/");
}

export async function endDemoAction(): Promise<void> {
  endDemo();
  redirect("/welcome");
}

/** 案内を済ませた（自分のテーマで始める）。以後、空のときも案内に飛ばさない */
export async function markWelcomedAction(): Promise<void> {
  saveAppSettings({ ...loadAppSettings(), welcomed: true });
}

export async function getWelcomeAction(): Promise<WelcomeView> {
  return welcomeView();
}

/** 最初の収集を始める。weekly なら、初期設定の曜日と時刻で定期実行も入れる（もう入っていれば変えない） */
export async function runFirstAction(weekly: boolean): Promise<{ ok: boolean; message: string }> {
  // 検索語が無いまま動かしても何も集まらないので、先に言う（仕事のほうでも止める）
  if (!welcomeView().themeDone) return { ok: false, message: "先に、研究テーマと検索語を入力してください" };
  saveAppSettings({ ...loadAppSettings(), welcomed: true });
  const r = startJob("candidates");
  const def = jobDef("candidates")!;
  const f = loadSchedule();
  if (r.ok && weekly && !scheduleFor(def, f).enabled && !launchdInstalled(def.id)) {
    f.jobs[def.id] = { ...scheduleFor(def, f), enabled: true, since: new Date().toISOString() };
    saveSchedule(f);
  }
  return r;
}
