import type { InboxInfo } from "@fumikura/candidates/inbox";

// 受信箱（候補が届く「未処理」）の表示。サーバーでもブラウザでも使う

export type { InboxInfo };

export const NO_INBOX: InboxInfo = { windowDays: 28, until: {} };

/** 候補が外れるまでの日数の一言。受信箱の候補でなければ null */
export function inboxLeft(info: InboxInfo, kind: "paper" | "news", id: string, now = Date.now()): string | null {
  const until = info.until[`${kind}:${id}`];
  if (!until) return null;
  const days = Math.ceil((Date.parse(until) - now) / 86400_000);
  return days <= 1 ? "受信箱 今日まで" : `受信箱 あと ${days} 日`;
}

/** 未処理がゼロのときの一言 */
export function inboxEmptyText(info: InboxInfo): string {
  return `未処理はゼロです。候補は週 1 回の「候補を集めて届ける」（画面の「仕事」）でここに届きます。${info.windowDays} 日のうちに採用・却下しなかった候補は外れます。`;
}
