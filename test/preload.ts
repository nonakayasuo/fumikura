// テストの前に必ず読み込まれる（bunfig.toml の [test] preload）。
// データの置き場所を一時フォルダにして、どこから bun test を起動しても本物のデータに触れないようにする
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.FUMIKURA_DATA = fs.mkdtempSync(path.join(os.tmpdir(), "fumikura-test-"));
// 画面の設定（データの置き場所など）も、ホームの本物ではなく一時フォルダのものを読む
process.env.FUMIKURA_SETTINGS = path.join(process.env.FUMIKURA_DATA, "app-settings.json");
