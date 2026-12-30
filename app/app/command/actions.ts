"use server";

import { askTarget } from "@fumikura/papers/ask/ask";
import { isDemo } from "@fumikura/shared";
import { buildPapersState } from "@fumikura/papers/store/inbox";
import { loadLibrary } from "@fumikura/papers/store/collections";
import { inTab, TABS, type Tab } from "../paper-view";

/** ⌘K で探す相手。画面に出す最小限の欄だけを渡す */
export type CommandIndex = {
  papers: { id: string; title: string; status: string; year: number | null; tab: Tab }[];
  collections: { id: string; name: string }[];
  /** 「AI に聞く」の送り先と、使えないときの理由 */
  ai: { provider: string; blocked: "demo" | "key" | null };
};

export async function getCommandIndexAction(): Promise<CommandIndex> {
  const papers = safe(() =>
    buildPapersState().papers.map((p) => ({
      id: p.id,
      title: p.title,
      status: p.status,
      year: p.year,
      // 未処理でも除外対象・書誌情報の誤りのものは「未処理」タブに出ないので、出るタブを選んで開く
      tab: TABS.find((t) => t.key !== "all" && inTab(t.key, p))?.key ?? ("all" as Tab),
    })),
  );
  const collections = safe(() => loadLibrary().collections.map((c) => ({ id: c.id, name: c.name })));
  let ai: CommandIndex["ai"] = { provider: "AI のサービス", blocked: null };
  try {
    const t = askTarget();
    ai = { provider: t.provider, blocked: isDemo() ? "demo" : t.ready ? null : "key" };
  } catch (e) {
    console.warn(`[command] AI の設定を読めませんでした: ${(e as Error).message}`);
  }
  return { papers, collections, ai };
}

/** どれかが読めなくても（設定やデータがまだ無いなど）、ほかは探せるようにする */
function safe<T>(f: () => T[]): T[] {
  try {
    return f();
  } catch (e) {
    console.warn(`[command] 読めませんでした: ${(e as Error).message}`);
    return [];
  }
}
