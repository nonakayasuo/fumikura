/**
 * 設定の雛形（examples/config/）を、データの保存先の config/ に写す。
 * 既にあるファイルは触らない。
 *
 *   bun run init
 */
import fs from "node:fs";
import path from "node:path";
import { dataPath, EXAMPLES_CONFIG_DIR } from "@fumikura/shared";

function copyMissing(from: string, to: string): void {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const src = path.join(from, entry.name);
    const dst = path.join(to, entry.name);
    if (entry.isDirectory()) {
      copyMissing(src, dst);
      continue;
    }
    if (fs.existsSync(dst)) {
      console.log(`そのまま: ${dst}`);
      continue;
    }
    fs.copyFileSync(src, dst);
    console.log(`写した:   ${dst}`);
  }
}

copyMissing(EXAMPLES_CONFIG_DIR, dataPath("config"));
console.log("\n次は画面の「設定 → 研究テーマ」（または papers.yaml）で、研究研究テーマを入力（README の「はじめかた」）");
