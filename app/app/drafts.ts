// メモの書きかけ。論文ごとにブラウザに取っておき、別の論文や画面に移っても、戻れば続きから書けるようにする。
// メモに入れる（papers.json に追記する）のは、採用・却下・保留・「メモだけ保存」を押したとき。
// 自動でメモに入れないのは、追記しかできず、書きかけの断片が残ると画面から直せないため

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const KEY = "fumikura-drafts";
/** サンプルの書きかけは分けて持ち、サンプルを閉じたら捨てる（開き直すと元の状態に戻る、に合わせる） */
const DEMO_KEY = "fumikura-drafts-demo";

function readAll(store: Store, key: string): Record<string, string> {
  try {
    const v: unknown = JSON.parse(store.getItem(key) ?? "{}");
    if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, string>;
  } catch {
    // 壊れている・使えない
  }
  return {};
}

export function draftStore(demo: boolean, open: () => Store = () => window.localStorage) {
  const key = demo ? DEMO_KEY : KEY;
  return {
    read(id: string): string {
      try {
        const v = readAll(open(), key)[id];
        return typeof v === "string" ? v : "";
      } catch {
        return "";
      }
    },
    /** 空なら消す。残せたら true。ほかのタブの書きかけを消さないよう、毎回読み直して足す */
    write(id: string, text: string): boolean {
      try {
        const store = open();
        const { [id]: _, ...rest } = readAll(store, key);
        const next = text.trim() ? { ...rest, [id]: text } : rest;
        if (Object.keys(next).length) store.setItem(key, JSON.stringify(next));
        else store.removeItem(key);
        return true;
      } catch {
        return false;
      }
    },
    /** サンプルを閉じていたら、サンプルの書きかけを捨てる */
    dropDemo(): void {
      if (demo) return;
      try {
        open().removeItem(DEMO_KEY);
      } catch {
        // 使えない
      }
    },
  };
}
