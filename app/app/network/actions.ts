"use server";

import { buildNetwork } from "@fumikura/papers/network/fetch";
import { isDemo } from "@fumikura/shared";

export type RefreshResult = { ok: boolean; message: string };

// 画面を二つ開いていても、同時に作り直すのは一つだけにする
const running = globalThis as typeof globalThis & { __fumikuraNetwork?: Promise<RefreshResult> };

/** 採用・読了の論文から図を作り直す。新しく入った論文の分だけ OpenAlex に問い合わせる */
export async function refreshNetworkAction(): Promise<RefreshResult> {
  if (isDemo()) return { ok: false, message: "サンプルの表示中は更新できません。サンプルを閉じてから使ってください" };
  running.__fumikuraNetwork ??= build().finally(() => {
    running.__fumikuraNetwork = undefined;
  });
  return running.__fumikuraNetwork;
}

async function build(): Promise<RefreshResult> {
  let failed = 0;
  try {
    await buildNetwork({
      log: (s) => {
        if (s.startsWith("!!")) failed++;
        console.error(s);
      },
    });
  } catch (e) {
    console.error("[network]", e);
    return { ok: false, message: "図を更新できませんでした。時間をおいてやり直してください" };
  }
  if (failed) return { ok: false, message: `OpenAlex に問い合わせできなかったものが ${failed} 件あり、つながりの一部が出ていません。時間をおいてやり直してください` };
  return { ok: true, message: "図を更新しました" };
}
