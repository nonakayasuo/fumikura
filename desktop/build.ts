/**
 * アプリに入れるもの（dist/）を作る。このあと electron-builder が .app にする（package.json の build）。
 *
 *   dist/main.cjs                     アプリの本体（src/main.ts）
 *   dist/server/entry.cjs             画面のサーバーの入り口（src/server-entry.ts）
 *   dist/server/app・node_modules     Next.js の standalone
 *   dist/server/packages/…/*.mjs      仕事から動かす CLI（リポジトリと同じ場所に置く。shared の scriptPath）
 *   dist/server/examples              設定の雛形と見本のデータ
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as esbuild from "esbuild";

const DESKTOP = import.meta.dir;
const ROOT = path.resolve(DESKTOP, "..");
const DIST = path.join(DESKTOP, "dist");
const SERVER = path.join(DIST, "server");
const CLIS = ["packages/jobs/src/run-job", "packages/candidates/src/send", "packages/papers/src/cli"];

fs.rmSync(DIST, { recursive: true, force: true });

// 組み立てのあいだに自分のデータを読み書きしないよう、空の置き場所を渡す
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "fumikura-build-"));
// Next.js は os.homedir() を見つけると、使うファイルを探してホームの中まで読む。Windows では読めないフォルダに当たって止まるので、空のホームを渡す
// （Mac では、HOME を変えると版の管理ツール経由の node が動かなくなるので変えない）
const home = path.join(tmp, "home");
fs.mkdirSync(home);
// 設定の雛形は先に写しておく（Next.js の並列の処理が同時に写そうとして、Windows ではぶつかって止まる）
fs.cpSync(path.join(ROOT, "examples", "config"), path.join(tmp, "data", "config"), { recursive: true });
try {
  const r = spawnSync(process.execPath, ["run", "build"], {
    cwd: path.join(ROOT, "app"),
    stdio: "inherit",
    env: { ...process.env, NODE_ENV: "production", ...(process.platform === "win32" ? { USERPROFILE: home } : {}), FUMIKURA_STANDALONE: "1", FUMIKURA_DATA: path.join(tmp, "data"), FUMIKURA_SETTINGS: path.join(tmp, "settings.json"), NEXT_TELEMETRY_DISABLED: "1" },
  });
  if (r.status !== 0) process.exit(r.status ?? 1);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

const next = path.join(ROOT, "app", ".next");
const standalone = path.join(next, "standalone");
// Next.js は使うファイルを広めに拾うので、要るものだけを選んで写す（.env や手元の data/ を入れない）
for (const p of ["node_modules", "app/node_modules", "app/.next", "app/server.js", "app/package.json"]) {
  if (fs.existsSync(path.join(standalone, p))) fs.cpSync(path.join(standalone, p), path.join(SERVER, p), { recursive: true, verbatimSymlinks: true, filter: (src) => src !== path.join(standalone, "app", ".next", "cache") });
}
fs.cpSync(path.join(next, "static"), path.join(SERVER, "app", ".next", "static"), { recursive: true });
fs.cpSync(path.join(ROOT, "examples"), path.join(SERVER, "examples"), { recursive: true });
// 「AI に聞く」が使い方を答えるときに読む
fs.cpSync(path.join(ROOT, "docs", "guide.md"), path.join(SERVER, "docs", "guide.md"));
// 書体のライセンス（SIL Open Font License は、書体と一緒に配ることを求めている）
const FONTS = path.join(ROOT, "app", "app", "fonts");
for (const f of fs.readdirSync(FONTS).filter((f) => f.startsWith("OFL-"))) fs.cpSync(path.join(FONTS, f), path.join(SERVER, "licenses", f));

await esbuild.build({
  absWorkingDir: ROOT,
  entryPoints: CLIS.map((c) => `${c}.ts`),
  outdir: SERVER,
  outbase: ROOT,
  outExtension: { ".js": ".mjs" },
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  // どれも入り口としてだけ動かす（import.meta.main は Node の版によって無い）
  define: { "import.meta.main": "true" },
  // CommonJS のライブラリが中で require("fs") などを呼ぶ
  banner: { js: 'import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);' },
  logLevel: "warning",
});
await esbuild.build({ entryPoints: [path.join(DESKTOP, "src/main.ts")], outfile: path.join(DIST, "main.cjs"), bundle: true, platform: "node", format: "cjs", target: "node22", external: ["electron"], logLevel: "warning" });
await esbuild.build({ entryPoints: [path.join(DESKTOP, "src/server-entry.ts")], outfile: path.join(SERVER, "entry.cjs"), bundle: true, platform: "node", format: "cjs", target: "node22", logLevel: "warning" });

for (const f of ["trayTemplate.png", "trayTemplate@2x.png", "tray-win.png"]) fs.copyFileSync(path.join(DESKTOP, "build", f), path.join(DIST, f));

// 要らないもの：束ねたワークスペースへのリンクと、画像の縮小（next/image を使っていない。パソコンの種類ごとの部品なので入れると大きい）
for (const f of fs.readdirSync(SERVER, { recursive: true, withFileTypes: true })) {
  if (path.basename(f.parentPath) !== "node_modules") continue;
  if (["@fumikura", "@img", "sharp"].includes(f.name)) fs.rmSync(path.join(f.parentPath, f.name), { recursive: true, force: true });
}

// 鍵が紛れ込んでいないか、切れたリンクが無いかを最後に確かめる
const bad: string[] = [];
for (const f of fs.readdirSync(SERVER, { recursive: true, withFileTypes: true })) {
  const full = path.join(f.parentPath, f.name);
  if (f.name === "cache" && path.basename(f.parentPath) === ".next") bad.push(`組み立ての取り置き: ${full}`);
  if (/^\.env/.test(f.name)) bad.push(`鍵のファイル: ${full}`);
  if (f.isSymbolicLink() && !fs.existsSync(full)) {
    // 束ねたので要らないワークスペースへのリンクなど。署名の確かめで止まるので外す
    fs.unlinkSync(full);
  } else if (f.isSymbolicLink() && process.platform === "win32") bad.push(`リンク（bun install --linker hoisted で入れ直す）: ${full}`);
  else if (f.isSymbolicLink() && path.isAbsolute(fs.readlinkSync(full))) bad.push(`絶対パスのリンク: ${full}`);
}
if (bad.length) {
  console.error(`アプリに入れてはいけないものがあります:\n${bad.join("\n")}`);
  process.exit(1);
}
console.log(`dist/ を作りました: ${DIST}`);
