// データの保存先（docs/gui-design.md §2.3）。
// 画面で選んだ場所は ~/.fumikura/settings.json に書き、画面を起動し直したときから使う。
// 環境変数（.env を含む）の FUMIKURA_DATA があれば、そちらが決める（画面では変えない）。

import fs from "node:fs";
import path from "node:path";
import { appSettingsFile, dataDir, dataDirSource, envSource, expandHome, loadAppSettings, saveAppSettings } from "@fumikura/shared";

export type DataDirView = {
  /** 現在の保存先 */
  current: string;
  source: ReturnType<typeof dataDirSource>;
  /** 環境変数で決まっているとき、それを書いた .env（プロセスの環境変数なら null） */
  envFile: string | null;
  /** 画面の設定に書いてある場所（起動し直すと使う） */
  saved: string | null;
  settingsFile: string;
};

export function dataDirView(): DataDirView {
  const source = dataDirSource();
  const s = envSource("FUMIKURA_DATA");
  return {
    current: dataDir(),
    source,
    envFile: source === "env" && s && s !== "process" ? s : null,
    saved: loadAppSettings().dataDir ?? null,
    settingsFile: appSettingsFile(),
  };
}

/** 置き場所を確かめて、画面の設定に書く。無ければ作る。書いた絶対パスを返す */
export function saveDataDir(input: string): string {
  if (dataDirSource() === "demo") throw new Error("サンプルの表示中は保存先を変えられません。サンプルを閉じてから変えてください");
  if (dataDirSource() === "env") throw new Error("データの保存先は環境変数（.env）の FUMIKURA_DATA で指定されているため、ここでは変えられません");
  const raw = input.trim();
  if (!raw) throw new Error("保存先を入力してください");
  const dir = expandHome(raw);
  if (!path.isAbsolute(dir)) throw new Error("「/」（Windows は「C:\\」など）か「~/」から始まるパスを入力してください");
  if (fs.existsSync(dir)) {
    if (!fs.statSync(dir).isDirectory()) throw new Error("その場所はフォルダではありません");
  } else {
    if (!fs.existsSync(path.dirname(dir))) throw new Error(`親フォルダ（${path.dirname(dir)}）がありません`);
    fs.mkdirSync(dir);
  }
  try {
    fs.accessSync(dir, fs.constants.W_OK);
  } catch {
    throw new Error("そのフォルダには書き込めません");
  }
  const abs = path.resolve(dir);
  saveAppSettings({ ...loadAppSettings(), dataDir: abs });
  return abs;
}
