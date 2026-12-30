"use server";

import { dataDirView, saveDataDir, type DataDirView } from "@fumikura/settings/data-dir";
import { writeEnvKey } from "@fumikura/settings/env-file";
import { checkKeyValue, service, testService, type TestResult } from "@fumikura/settings/keys";
import { saveTheme, type SaveThemeResult, type ThemeForm } from "@fumikura/settings/theme";
import { settingsView, type SettingsView } from "./view";

export async function getSettingsAction(): Promise<SettingsView> {
  return settingsView();
}

type Result = { ok: boolean; message: string };

/** 入れた欄だけ書く。値は返さない */
export async function saveKeysAction(id: string, values: Record<string, string>): Promise<Result> {
  const s = service(id);
  if (!s) return { ok: false, message: "そのサービスには対応していません" };
  const entries = s.fields.filter((f) => values[f.name]?.trim());
  if (!entries.length) return { ok: false, message: "新しい値を入力してください" };
  for (const f of entries) {
    const bad = checkKeyValue(f.name, values[f.name]);
    if (bad) return { ok: false, message: bad };
  }
  try {
    const files = new Set(entries.map((f) => writeEnvKey(f.name, values[f.name])));
    return { ok: true, message: `保存しました（${[...files].join("・")}）` };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}

export async function clearKeysAction(id: string): Promise<Result> {
  const s = service(id);
  if (!s) return { ok: false, message: "そのサービスには対応していません" };
  try {
    for (const f of s.fields) writeEnvKey(f.name, null);
    return { ok: true, message: `「${s.label}」の API キーを削除しました` };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}

export async function testKeysAction(id: string, values: Record<string, string>): Promise<TestResult> {
  return testService(id, values);
}

export async function saveThemeAction(form: ThemeForm): Promise<SaveThemeResult> {
  try {
    return saveTheme(form);
  } catch (e) {
    return { ok: false, errors: [(e as Error).message] };
  }
}

export async function saveDataDirAction(dir: string): Promise<Result & { view?: DataDirView }> {
  try {
    const saved = saveDataDir(dir);
    return { ok: true, message: `保存しました。次の起動から ${saved} を使います`, view: dataDirView() };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}
