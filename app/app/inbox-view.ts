import type { InboxInfo } from "@fumikura/candidates/inbox";

// 受信箱（候補が届く「未処理」）の表示。サーバーでもブラウザでも使う

export type { InboxInfo };

export const NO_INBOX: InboxInfo = { windowDays: 28, until: {} };

/** 候補が外れるまでの日数の一言。受信箱の候補でなければ null */
export function inboxLeft(info: InboxInfo, id: string, now = Date.now()): string | null {
  const until = info.until[id];
  if (!until) return null;
  const days = Math.ceil((Date.parse(until) - now) / 86400_000);
  return days <= 1 ? "今日まで" : `あと ${days} 日`;
}

/** 未処理がゼロのときの一言 */
export function inboxEmptyText(info: InboxInfo): string {
  return `未処理の論文はありません。「収集」で候補を集めると、ここに届きます。届いてから ${info.windowDays} 日たった候補は、自動で外れます。`;
}
