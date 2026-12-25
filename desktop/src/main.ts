// research desk を Mac のアプリとして開く（docs/gui-design.md §3）。
// 画面のサーバーを 127.0.0.1 で起動し、応答を待って窓に出す。窓を閉じてもアプリは残り、予定の仕事を続ける。

import { type ChildProcess, spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { app, BrowserWindow, dialog, Menu, session, shell } from "electron";
import { linkTarget } from "./links";

/** 配色などの覚え（localStorage）は住所ごとなので、なるべく毎回同じポートを使う。8770 は `bun run dev` が使う */
const PREFERRED_PORT = 18770;
const SERVER_DIR = app.isPackaged ? path.join(process.resourcesPath, "server") : path.join(__dirname, "server");

let server: ChildProcess | null = null;
let origin = "";
let win: BrowserWindow | null = null;
let quitting = false;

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

function openWindow(): void {
  if (win) {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    return;
  }
  win = new BrowserWindow({ width: 1360, height: 900, minWidth: 720, minHeight: 480, title: "Research Desk", show: false });
  win.once("ready-to-show", () => win?.show());
  win.on("closed", () => (win = null));
  void win.loadURL(origin);
}

function buildMenu(): Menu {
  return Menu.buildFromTemplate([
    { role: "appMenu" },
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
  app.on("second-instance", () => origin && openWindow());
  app.on("activate", () => origin && openWindow());
  // 窓を閉じてもアプリは残す（Dock から開き直せて、予定の仕事も続く）
  app.on("window-all-closed", () => {});
  app.on("browser-window-created", (_e, w) => guardLinks(w));
  app.on("before-quit", () => (quitting = true));
  app.on("will-quit", () => server?.kill());
  void app.whenReady().then(async () => {
    Menu.setApplicationMenu(buildMenu());
    // 画面が使うのはクリップボードへの書き込みだけ
    session.defaultSession.setPermissionRequestHandler((_wc, permission, done) => done(permission === "clipboard-sanitized-write"));
    try {
      await startServer();
      openWindow();
    } catch (e) {
      fail((e as Error).message);
    }
  });
}
