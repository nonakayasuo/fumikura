import { afterEach, describe, expect, test } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { dataDir } from "@fumikura/shared";
import { activeKeys, addToInbox, inboxInfo, loadInbox, pruneInbox, saveInbox, type InboxFile } from "./inbox.js";

const DAY = 86400_000;
const NOW = new Date("2026-12-13T07:30:00+09:00");
const ago = (d: number) => new Date(NOW.getTime() - d * DAY);

afterEach(() => {
  fs.rmSync(path.join(dataDir(), "candidates"), { recursive: true, force: true });
  fs.rmSync(path.join(dataDir(), "config", "candidates.json"), { force: true });
});

describe("受信箱", () => {
  test("同じ候補は二度入れず、期限の内のものだけを残す", () => {
    const f: InboxFile = { schemaVersion: 1, entries: [] };
    expect(addToInbox(f, [{ key: "doi:10.1/a", id: "p1", title: "A" }], ago(30))).toBe(1);
    expect(addToInbox(f, [{ key: "doi:10.1/a", id: "p1", title: "A" }, { key: "doi:10.1/b", id: "p2", title: "B" }], ago(1))).toBe(1);
    const active = activeKeys(f, 28, NOW);
    expect([...active]).toEqual(["doi:10.1/b"]);
  });

  test("片付け：期限切れと、もう未処理でない（採用・却下した）候補の記録を消す", () => {
    const f: InboxFile = {
      schemaVersion: 1,
      entries: [
        { key: "a", id: "p1", title: "", at: ago(30).toISOString() },
        { key: "b", id: "p2", title: "", at: ago(2).toISOString() },
        { key: "c", id: "p3", title: "", at: ago(2).toISOString() },
      ],
    };
    pruneInbox(f, new Set(["a", "b"]), 28, NOW);
    expect(f.entries.map((e) => e.id)).toEqual(["p2"]);
  });

  test("画面に出す情報：期限・候補ごとの外れる日時", () => {
    const cfgFile = path.join(dataDir(), "config", "candidates.json");
    fs.mkdirSync(path.dirname(cfgFile), { recursive: true });
    fs.writeFileSync(cfgFile, JSON.stringify({ adopt_window_days: 7 }));
    const f = loadInbox();
    addToInbox(f, [{ key: "doi:10.1/b", id: "p2", title: "B" }], ago(2));
    addToInbox(f, [{ key: "old", id: "p9", title: "古い" }], ago(10));
    saveInbox(f);
    const info = inboxInfo(NOW);
    expect(info.windowDays).toBe(7);
    expect(info.until).toEqual({ p2: new Date(ago(2).getTime() + 7 * DAY).toISOString() });
  });
});
