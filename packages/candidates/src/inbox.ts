// 候補を画面の受信箱に届ける（docs/gui-design.md §2.4）。
// 候補の仕事は、選んだ候補を受信箱（「未処理」）に残す。
// どれを受信箱に入れたかは candidates/inbox.json に持つ（論文のファイルは収集のたびに作り直されるので、そこには書かない）。
// 期限（adopt_window_days）を過ぎても選ばなかった候補は、dismissed.json に記録して外す。

import fs from "node:fs";
import { configPath, dataPath, writeFileAtomic } from "@fumikura/shared";

export type InboxEntry = {
  /** paperKey（収集し直しても変わらない鍵） */
  key: string;
  id: string;
  title: string;
  /** 受信箱に入れた日時 */
  at: string;
};
export type InboxFile = { schemaVersion: 1; entries: InboxEntry[] };

const DAY = 86400_000;

export const inboxFile = () => dataPath("candidates", "inbox.json");

/**
 * 受信箱の記録を読む。まだ無ければ空。壊れているときは空とみなさずに失敗する
 * （空とみなすと、届いていた候補がすべて「受信箱にない未処理」になり、まとめて外れてしまう）
 */
export function loadInbox(): InboxFile {
  const file = inboxFile();
  if (!fs.existsSync(file)) return { schemaVersion: 1, entries: [] };
  let f: Partial<InboxFile> | null = null;
  try {
    f = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (e) {
    // 読めない（権限・ほかの処理が使用中など）のは、中身が壊れているのとは違う
    if (!(e instanceof SyntaxError)) throw e;
  }
  if (typeof f?.schemaVersion === "number" && f.schemaVersion > 1) throw new Error(`受信箱の記録（${file}）は、新しい版の Fumikura で作られています。Fumikura を最新版にしてください`);
  const ok = f?.schemaVersion === 1 && Array.isArray(f.entries) && f.entries.every((e) => typeof e?.key === "string" && typeof e.id === "string" && !Number.isNaN(Date.parse(e.at)));
  if (!ok) throw new BrokenInboxError(file);
  return f as InboxFile;
}

export class BrokenInboxError extends Error {
  constructor(file: string) {
    super(`受信箱の記録（${file}）が壊れています`);
  }
}

/**
 * 受信箱の記録が壊れていたら、手元の未処理の論文から作り直す。期限は now から数え直す。壊れた記録は名前を変えて残す。
 * 収集の前に呼ぶ（収集のあとだと、まだ届けていない候補まで届いたことになる）。作り直したら、残した記録の場所を返す
 */
export function repairInbox(unread: Omit<InboxEntry, "at">[], now: Date): string | null {
  try {
    loadInbox();
    return null;
  } catch (e) {
    if (!(e instanceof BrokenInboxError)) throw e;
  }
  const backup = inboxFile().replace(/\.json$/, `.broken-${now.toISOString().replace(/\D/g, "").slice(0, 14)}.json`);
  fs.copyFileSync(inboxFile(), backup);
  const f: InboxFile = { schemaVersion: 1, entries: [] };
  addToInbox(f, unread, now);
  saveInbox(f);
  return backup;
}

export function saveInbox(f: InboxFile): void {
  writeFileAtomic(inboxFile(), `${JSON.stringify(f, null, 2)}\n`);
}

/** 期限の内にある受信箱の候補の鍵 */
export function activeKeys(f: InboxFile, windowDays: number, now: Date): Set<string> {
  const since = now.getTime() - windowDays * DAY;
  return new Set(f.entries.filter((e) => Date.parse(e.at) >= since).map((e) => e.key));
}

/** 受信箱に入れる（もう入っているものは入れ直さない）。入れた数を返す */
export function addToInbox(f: InboxFile, items: Omit<InboxEntry, "at">[], now: Date): number {
  const have = new Set(f.entries.map((e) => e.key));
  let n = 0;
  for (const it of items) {
    if (have.has(it.key)) continue;
    f.entries.push({ ...it, at: now.toISOString() });
    have.add(it.key);
    n++;
  }
  return n;
}

/**
 * 受信箱の記録を片付ける：期限を過ぎたもの、もう「未処理」でないもの（採用・却下した・外した）を消す。
 * stillNew は、いま未処理の候補の鍵
 */
export function pruneInbox(f: InboxFile, stillNew: Set<string>, windowDays: number, now: Date): void {
  const active = activeKeys(f, windowDays, now);
  f.entries = f.entries.filter((e) => active.has(e.key) && stillNew.has(e.key));
}

/** 画面に出す受信箱の情報。until は候補の id ごとの「外れる日時」 */
export type InboxInfo = { windowDays: number; until: Record<string, string> };

export function inboxInfo(now = new Date()): InboxInfo {
  let cfg: { adopt_window_days?: number } = {};
  try {
    cfg = JSON.parse(fs.readFileSync(configPath("candidates.json"), "utf8"));
  } catch {
    // 設定がまだ無い
  }
  const windowDays = Number(cfg.adopt_window_days ?? 28);
  const since = now.getTime() - windowDays * DAY;
  const until: Record<string, string> = {};
  let entries: InboxEntry[] = [];
  try {
    entries = loadInbox().entries;
  } catch {
    // 壊れていても一覧は開く（期限だけ出さない）。次の収集のときに直す
  }
  for (const e of entries) {
    const at = Date.parse(e.at);
    if (at >= since) until[e.id] = new Date(at + windowDays * DAY).toISOString();
  }
  return { windowDays, until };
}
