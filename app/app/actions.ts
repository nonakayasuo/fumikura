"use server";

import { restorePaper, updatePaper, type PaperSnapshot } from "@fumikura/papers/store/status";
import {
  buildPapersState,
  previewPriority,
  saveCollectorSettings,
  type CollectorSettings,
} from "@fumikura/papers/store/inbox";
import type { PaperStatus } from "@fumikura/papers/types";
import { loadConfig } from "@fumikura/papers/config";
import { describeImport, importToLibrary } from "@fumikura/papers/import/library";
import { addSnowballPicks, snowball, type Direction, type SnowballResult } from "@fumikura/papers/discover/snowball";
import { addCommon, followFromNetwork, type FollowRequest } from "@fumikura/papers/discover/common";
import { followTargets, type FollowTarget } from "@fumikura/papers/discover/follow";
import { addFollow, loadFollows, removeFollow, type Follow, type FollowKind } from "@fumikura/papers/store/follows";
import {
  createCollection,
  deleteCollection,
  deleteTag,
  renameCollection,
  renameTag,
  setShelf,
  type Collection,
  type Shelf,
} from "@fumikura/papers/store/collections";
import { setPdf, setPdfFolder, suggestPdfs, type PdfCandidate } from "@fumikura/papers/store/pdf";
import { loadPapersFile } from "@fumikura/papers/store/merge";
import { PAPERS_JSON } from "@fumikura/papers/paths";
import { isDemo } from "@fumikura/shared";

const STATUSES: PaperStatus[] = ["new", "queued", "reviewed", "rejected"];

/** 状態の変更とメモの追記。status を省くとメモだけ足す */
export async function updatePaperAction(id: string, change: { status?: PaperStatus; memo?: string }) {
  if (change.status !== undefined && !STATUSES.includes(change.status)) {
    throw new Error(`invalid status: ${change.status}`);
  }
  return updatePaper(id, change);
}

/** 「元に戻す」。変更の後（after）から動いていたら断る */
export async function restorePaperAction(id: string, prev: PaperSnapshot, after: PaperSnapshot) {
  for (const s of [prev.status, after.status]) {
    if (!STATUSES.includes(s)) throw new Error(`invalid status: ${s}`);
  }
  return restorePaper(id, prev, after);
}

/** 画面を保ったまま取り直す（CLI で収集した後の反映用） */
export async function getPapersStateAction() {
  return buildPapersState();
}

export async function previewPriorityAction(minPriority: number) {
  return previewPriority(minPriority);
}

export async function saveSettingsAction(patch: Partial<CollectorSettings>) {
  return saveCollectorSettings(patch);
}

/** 文献庫に取り込む（DOI・arXiv ID を貼る、RIS・BibTeX のファイルを読む）。docs/library-design.md §3 */
export async function importPapersAction(input: { ids: string; files: { name: string; text: string }[]; category: string; collection?: string | null }): Promise<{ ok: boolean; message: string; added: number; moved: number }> {
  // サンプルの写しに本物の論文を混ぜない・外に問い合わせない
  if (isDemo()) return { ok: false, message: "サンプルの表示中は取り込めません。サンプルを閉じてから取り込んでください", added: 0, moved: 0 };
  try {
    const config = loadConfig();
    const category = config.categories && input.category in config.categories ? input.category : (Object.keys(config.categories ?? {})[0] ?? "main");
    // 分類の名前は書き出しのキーワードに入っているので、読み戻したときにタグにしない
    const skipTags = Object.values(config.categories ?? {}).flatMap((c) => [c.label, c.label_en]).filter((x): x is string => !!x);
    const r = await importToLibrary({ ids: input.ids, files: input.files, category, mailto: config.contact_email ?? "", collection: input.collection ?? null, skipTags });
    return { ok: r.ok, message: r.message, added: r.result.added.length, moved: r.result.moved.length };
  } catch (e) {
    return { ok: false, message: `取り込めませんでした（${(e as Error).message}）`, added: 0, moved: 0 };
  }
}

/* ───────── コレクションとタグ（docs/library-design.md §3） ───────── */

type ShelfResult<T> = { ok: true; value: T } | { ok: false; message: string };
const shelfTry = <T>(f: () => T): ShelfResult<T> => {
  try {
    return { ok: true, value: f() };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
};

export async function createCollectionAction(name: string): Promise<ShelfResult<Collection>> {
  return shelfTry(() => createCollection(String(name)));
}

export async function renameCollectionAction(id: string, name: string): Promise<ShelfResult<Collection>> {
  return shelfTry(() => renameCollection(String(id), String(name)));
}

export async function deleteCollectionAction(id: string): Promise<ShelfResult<null>> {
  return shelfTry(() => (deleteCollection(String(id)), null));
}

export async function setShelfAction(paperId: string, change: Partial<Shelf>): Promise<ShelfResult<Shelf>> {
  const clean: Partial<Shelf> = {};
  if (Array.isArray(change.collections)) clean.collections = change.collections.map(String);
  if (Array.isArray(change.tags)) clean.tags = change.tags.map(String);
  return shelfTry(() => setShelf(String(paperId), clean));
}

export async function renameTagAction(from: string, to: string): Promise<ShelfResult<number>> {
  return shelfTry(() => renameTag(String(from), String(to)));
}

export async function deleteTagAction(tag: string): Promise<ShelfResult<number>> {
  return shelfTry(() => deleteTag(String(tag)));
}

/* ───────── PDF（docs/library-design.md §3） ───────── */

/** 手元の PDF を関連付ける（path が空なら外す）。ファイルはコピーせず、場所だけ覚える */
export async function setPdfAction(paperId: string, input: string | null): Promise<ShelfResult<{ pdf: string | null; pdfFound: boolean }>> {
  return shelfTry(() => {
    const pdf = setPdf(String(paperId), input == null ? null : String(input));
    return { pdf, pdfFound: !!pdf };
  });
}

/** 手元の PDF を探すフォルダを決める（空なら外す） */
export async function setPdfFolderAction(input: string | null): Promise<ShelfResult<string | null>> {
  return shelfTry(() => setPdfFolder(input == null ? null : String(input)));
}

/** 決めたフォルダから、論文に合いそうな PDF を探す */
export async function suggestPdfsAction(paperId: string): Promise<ShelfResult<{ folder: string | null; candidates: PdfCandidate[] }>> {
  return shelfTry(() => {
    const p = loadPapersFile(PAPERS_JSON).papers.find((x) => x.id === String(paperId));
    if (!p) throw new Error("その論文は文献庫にありません");
    return suggestPdfs(p);
  });
}

/* ───────── たどる（docs/library-design.md §4） ───────── */

/** 起点の論文から、参考文献か被引用をたどる（OpenAlex。7 日取り置く） */
export async function snowballAction(paperId: string, direction: Direction, refresh = false): Promise<ShelfResult<SnowballResult>> {
  if (isDemo()) return { ok: false, message: "サンプルの表示中は、外部に問い合わせないため引用をたどれません。サンプルを閉じてから使ってください" };
  if (direction !== "references" && direction !== "citations") return { ok: false, message: "たどる方向の指定が正しくありません" };
  try {
    return { ok: true, value: await snowball(String(paperId), direction, { refresh: !!refresh }) };
  } catch (e) {
    return { ok: false, message: `引用をたどれませんでした（${(e as Error).message}）` };
  }
}

/** たどった候補のうち選んだものを文献庫に入れる（起点と同じコレクションに入れる） */
export async function addSnowballAction(paperId: string, direction: Direction, ids: string[]): Promise<ShelfResult<string>> {
  if (isDemo()) return { ok: false, message: "サンプルの表示中は文献庫に追加できません" };
  return shelfTry(() => describeImport(addSnowballPicks(String(paperId), direction, (ids ?? []).map(String))));
}

/* ───────── フォロー（docs/library-design.md §4） ───────── */

/** 論文の著者と掲載誌（フォロー中のかの印つき） */
export async function followTargetsAction(paperId: string): Promise<ShelfResult<{ notFound: boolean; targets: FollowTarget[] }>> {
  if (isDemo()) return { ok: false, message: "サンプルの表示中は、外部に問い合わせないため使えません" };
  try {
    return { ok: true, value: await followTargets(String(paperId)) };
  } catch (e) {
    return { ok: false, message: `著者と掲載誌を取得できませんでした（${(e as Error).message}）` };
  }
}

/** フォロー・やめる */
export async function setFollowAction(t: { kind: FollowKind; id: string; name: string; category: string }, on: boolean): Promise<ShelfResult<null>> {
  return shelfTry(() => {
    if (on) addFollow({ kind: t.kind === "venue" ? "venue" : "author", id: String(t.id), name: String(t.name), category: String(t.category) });
    else removeFollow(String(t.id));
    return null;
  });
}

/** 「つながり」の「次に読む候補」を文献庫に入れる */
export async function addCommonAction(id: string): Promise<ShelfResult<string>> {
  if (isDemo()) return { ok: false, message: "サンプルの表示中は文献庫に追加できません" };
  try {
    return { ok: true, value: describeImport(await addCommon(String(id))) };
  } catch (e) {
    return { ok: false, message: `追加できませんでした（${(e as Error).message}）` };
  }
}

/** 「つながり」から著者・掲載誌をフォローする・やめる */
export async function followFromNetworkAction(t: FollowRequest, on: boolean): Promise<ShelfResult<null>> {
  if (isDemo()) return { ok: false, message: "サンプルの表示中はフォローできません" };
  try {
    await followFromNetwork({ kind: t.kind === "venue" ? "venue" : "author", key: String(t.key), name: String(t.name), paperId: String(t.paperId) }, on);
    return { ok: true, value: null };
  } catch (e) {
    return { ok: false, message: `フォローを変更できませんでした（${(e as Error).message}）` };
  }
}

export async function listFollowsAction(): Promise<Follow[]> {
  return loadFollows();
}
