// 画面のサーバーを Resources/server に写す。node_modules の中は相対のリンクでつながっているので、リンクのまま写す
// （electron-builder の extraResources は node_modules を選り分けるので使わない）
const fs = require("node:fs");
const path = require("node:path");

exports.default = async function afterPack(context) {
  const app = `${context.packager.appInfo.productFilename}.app`;
  const to = path.join(context.appOutDir, app, "Contents", "Resources", "server");
  fs.cpSync(path.join(__dirname, "dist", "server"), to, { recursive: true, verbatimSymlinks: true });
};
