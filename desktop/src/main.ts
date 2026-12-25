// research desk を Mac のアプリとして開く（docs/gui-design.md §3）。
// 画面のサーバーを 127.0.0.1 で起動し、応答を待って窓に出す。窓を閉じてもメニューバー（Windows はタスクトレイ）に残り、予定の仕事を続ける。

import { type ChildProcess, spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { app, BrowserWindow, dialog, Menu, nativeImage, Notification, session, shell, Tray } from "electron";
import { linkTarget } from "./links";
import { checkUpdate, RELEASES_URL } from "./update";

/** 配色などの覚え（localStorage）は住所ごとなので、なるべく毎回同じポートを使う。8770 は `bun run dev` が使う */
const PREFERRED_PORT = 18770;
const SERVER_DIR = app.isPackaged ? path.join(process.resourcesPath, "server") : path.join(__dirname, "server");

let server: ChildProcess | null = null;
let origin = "";
let win: BrowserWindow | null = null;
let quitting = false;
let tray: Tray | null = null;
/** GitHub Releases に出ている、いまより新しい版 */
let update: string | null = null;

const MAC = process.platform === "darwin";
/** ログイン時に開かれたとき、窓を出さずにメニューバーだけで始める（Windows は登録するときにこの引数を付ける） */
const HIDDEN_ARG = "--hidden";

function logFile(): string {
  return path.join(app.getPath("logs"), "server.log");
}

function tryPort(port: number): Promise<number | null> {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once("error", () => resolve(null));
    s.listen(port, "127.0.0.1", () => {
      const p = (s.address() as net.AddressInfo).port;
      s.close(() => resolve(p));
    });
  });
}

async function startServer(): Promise<void> {
  const port = (await tryPort(PREFERRED_PORT)) ?? (await tryPort(0));
  if (!port) throw new Error("空いているポートがありません");
  fs.mkdirSync(path.dirname(logFile()), { recursive: true });
  const log = fs.openSync(logFile(), "w");
  const child = spawn(process.execPath, [path.join(SERVER_DIR, "entry.cjs")], {
    cwd: SERVER_DIR,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: "1",
      NODE_ENV: "production",
      HOSTNAME: "127.0.0.1",
      PORT: String(port),
      RESEARCH_DESK_APP_ROOT: SERVER_DIR,
      RESEARCH_DESK_DEFAULT_DATA: process.env.RESEARCH_DESK_DEFAULT_DATA ?? path.join(app.getPath("documents"), "Research Desk"),
      // アプリの中には書けないので、鍵と取り置きは外に置く
      RESEARCH_DESK_ENV_FILE: process.env.RESEARCH_DESK_ENV_FILE ?? path.join(os.homedir(), ".research-desk", ".env"),
      RESEARCH_DESK_CACHE: path.join(app.getPath("userData"), "research-desk-cache"),
    },
    stdio: ["ignore", log, log, "ipc"],
  });
  fs.closeSync(log);
  server = child;
  let failed: string | null = null;
  child.once("error", (e) => (failed = e.message));
  child.once("exit", (code, signal) => {
    failed ??= `画面のサーバーが止まりました（${signal ?? `exit ${code}`}）`;
    if (server === child) server = null;
    if (!quitting && origin) fail(failed);
  });

  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 300; i++) {
    if (failed) throw new Error(failed);
    try {
      await fetch(url, { method: "HEAD", redirect: "manual" });
      if (failed) throw new Error(failed);
      origin = url;
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  throw new Error("画面のサーバーが 30 秒たっても応答しません");
}

function fail(message: string): void {
  quitting = true;
  dialog.showErrorBox("research desk を開けませんでした", `${message}\n\nくわしい記録：${logFile()}`);
  app.quit();
}

function guardLinks(w: BrowserWindow): void {
  const open = (url: string) => {
    const t = linkTarget(url, origin);
    if (t === "browser") void shell.openExternal(url);
    return t;
  };
  w.webContents.setWindowOpenHandler(({ url }) => (open(url) === "app" ? { action: "allow", overrideBrowserWindowOptions: { width: 1000, height: 900 } } : { action: "deny" }));
  const stay = (e: { preventDefault: () => void }, url: string) => {
    if (open(url) !== "app") e.preventDefault();
  };
  w.webContents.on("will-navigate", (e) => stay(e, e.url));
  w.webContents.on("will-redirect", (e) => {
    if (e.isMainFrame) stay(e, e.url);
  });
}

function openWindow(page = ""): void {
  if (MAC) void app.dock?.show();
  if (win) {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    if (page) void win.loadURL(origin + page);
    return;
  }
  win = new BrowserWindow({ width: 1360, height: 900, minWidth: 720, minHeight: 480, title: "Research Desk", show: false });
  win.once("ready-to-show", () => win?.show());
  win.on("closed", () => (win = null));
  void win.loadURL(origin + page);
}

function startedHidden(): boolean {
  return MAC ? app.getLoginItemSettings().wasOpenedAtLogin : process.argv.includes(HIDDEN_ARG);
}

function opensAtLogin(): boolean {
  return app.getLoginItemSettings(MAC ? {} : { args: [HIDDEN_ARG] }).openAtLogin;
}

function setOpenAtLogin(on: boolean): void {
  app.setLoginItemSettings({ openAtLogin: on, ...(MAC ? {} : { args: [HIDDEN_ARG] }) });
  // 許可が要るなど、OS が受け付けないことがある。印だけ付いて動かない、とならないように確かめる
  if (on && !opensAtLogin()) {
    dialog.showErrorBox(
      "ログイン時に開くようにできませんでした",
      MAC ? "アプリを「アプリケーション」に入れてからやり直すか、「システム設定 → 一般 → ログイン項目」で Research Desk を許可してください。" : "Windows の「設定 → アプリ → スタートアップ」で Research Desk を確かめてください。",
    );
  }
  tray?.setContextMenu(trayMenu());
}

function trayMenu(): Menu {
  return Menu.buildFromTemplate([
    ...(update ? [{ label: `新しい版（${update}）をダウンロード`, click: () => void shell.openExternal(RELEASES_URL) }, { type: "separator" as const }] : []),
    { label: "research desk を開く", click: () => openWindow() },
    { label: "仕事と予定を見る", click: () => openWindow("/jobs") },
    { type: "separator" },
    // 組み立て前の開発中に登録すると、Electron そのものが登録されてしまう
    { label: "ログイン時に開く", type: "checkbox", checked: opensAtLogin(), enabled: app.isPackaged, click: (item) => setOpenAtLogin(item.checked) },
    { type: "separator" },
    { label: "終了", click: () => app.quit() },
  ]);
}

function startTray(): void {
  // macOS は名前が Template で終わる絵を、メニューバーの明るさに合わせて塗り替える
  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, MAC ? "trayTemplate.png" : "tray-win.png")));
  tray.setToolTip("research desk");
  const refresh = () => tray?.setContextMenu(trayMenu());
  refresh();
  // 「ログイン時に開く」は OS の設定でも変わるので、メニューを開く前に作り直す
  tray.on("mouse-enter", refresh);
  if (!MAC) tray.on("click", () => openWindow());
}

/** 起動したときと 1 日ごとに、新しい版が出ていないかを見る。同じ版は一度だけ知らせる */
async function lookForUpdate(): Promise<void> {
  const v = await checkUpdate(app.getVersion());
  if (!v || v === update) return;
  update = v;
  tray?.setContextMenu(trayMenu());
  const n = new Notification({ title: "research desk の新しい版があります", body: `${v} をダウンロードできます` });
  n.on("click", () => void shell.openExternal(RELEASES_URL));
  n.show();
}

function buildMenu(): Menu {
  return Menu.buildFromTemplate([
    ...(MAC ? [{ role: "appMenu" as const }] : []),
    { role: "fileMenu" },
    { role: "editMenu" },
    { role: "viewMenu" },
    { role: "windowMenu" },
    { role: "help", submenu: [{ label: "起動の記録を見る", click: () => void shell.openPath(logFile()) }] },
  ]);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  // Windows の通知に要る（electron-builder.yml の appId と同じ）
  app.setAppUserModelId("dev.research-desk.app");
  app.on("second-instance", () => origin && openWindow());
  app.on("activate", () => origin && openWindow());
  // 窓を閉じてもアプリは残し、メニューバーだけにする（予定の仕事が続く）
  app.on("window-all-closed", () => {
    if (MAC && !quitting) app.dock?.hide();
  });
  app.on("browser-window-created", (_e, w) => guardLinks(w));
  app.on("before-quit", () => (quitting = true));
  app.on("will-quit", () => server?.kill());
  void app.whenReady().then(async () => {
    Menu.setApplicationMenu(buildMenu());
    // 画面が使うのはクリップボードへの書き込みだけ
    session.defaultSession.setPermissionRequestHandler((_wc, permission, done) => done(permission === "clipboard-sanitized-write"));
    const hidden = startedHidden();
    if (hidden && MAC) app.dock?.hide();
    try {
      await startServer();
      startTray();
      if (!hidden) openWindow();
      if (app.isPackaged) {
        void lookForUpdate();
        setInterval(() => void lookForUpdate(), 24 * 60 * 60_000);
      }
    } catch (e) {
      fail((e as Error).message);
    }
  });
}
