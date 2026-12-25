// アプリの中で画面のサーバー（Next.js の standalone）を起動する。Electron の Node（ELECTRON_RUN_AS_NODE）で動く。
// アプリの本体が落ちたら、サーバーだけが残らないように自分も終わる（動いている仕事は別のプロセスなので最後まで動く）
import path from "node:path";
import { createRequire } from "node:module";

process.on("disconnect", () => process.exit(0));
createRequire(__filename)(path.join(__dirname, "app", "server.js"));
