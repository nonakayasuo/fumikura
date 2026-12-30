"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ImportButton } from "./ImportButton";
import { LibraryManager } from "./LibraryManager";
import { AbstractSection, useTranslateLang } from "./AbstractSection";
import { ConsentDialog, ReaderSection, type ReadRequest } from "./ReaderSection";
import { language } from "@fumikura/papers/translate/languages";
import { ShelfEditor } from "./ShelfEditor";
import { PdfEditor } from "./PdfEditor";
import { SnowballButton } from "./SnowballButton";
import { FollowButton } from "./FollowButton";
import { ExportMenu, PAPER_EXPORTS, type ExportItem } from "./ui/export-menu";
import type { Reading } from "@fumikura/papers/store/readings";
import type { Collection, Shelf } from "@fumikura/papers/store/collections";
import { RotateCw } from "lucide-react";
import { toast } from "sonner";
import type {
  PaperView,
  PapersState,
} from "@fumikura/papers/store/inbox";
import { getPapersStateAction, restorePaperAction, setPdfAction, setShelfAction, updatePaperAction } from "./actions";
import { PaperDetail, actionsFor, type PaperAction } from "./PaperDetail";
import { draftStore } from "./drafts";
import { useCategoryLabel } from "./CategoryLabels";
import { BADGE, STATUS_LABEL, TABS, TIER_CLS, inTab, type Tab } from "./paper-view";
import { Button } from "./ui/button";
import { EmptyState, StartActions } from "./ui/empty-state";
import { isOwnedByControl } from "./ui/keys";
import { detailMotion, rowVariants } from "./ui/motion";
import { inboxEmptyText, inboxLeft, type InboxInfo } from "./inbox-view";
import { PageHeader } from "./ui/page-header";
import { refreshMessage } from "./ui/refresh";
import { SearchInput } from "./ui/search-input";
import { FilterSelect } from "./ui/select";
import { reasonText } from "@fumikura/papers/network/affinity";
import { byPriority, totalPriority } from "@fumikura/papers/order";

type TierFilter = "all" | "reviewed" | "notable";
type SortKey = "priority" | "year" | "citations";

/** トリアージは5件で1セット。区切りで「今日の5件が終わりました」を出す */
const SET_SIZE = 5;

const SORTERS: Record<SortKey, (a: PaperView, b: PaperView) => number> = {
  priority: byPriority,
  year: (a, b) => (b.year ?? 0) - (a.year ?? 0),
  citations: (a, b) => (b.citedByCount ?? 0) - (a.citedByCount ?? 0),
};

type Snapshot = Pick<PaperView, "status" | "readAt" | "memo">;
const snap = (p: Snapshot): Snapshot => ({ status: p.status, readAt: p.readAt, memo: p.memo });

function emptyMessage(tab: Tab, filtered: boolean, inbox: InboxInfo): string {
  if (filtered) return "条件に合う論文がありません。";
  if (tab === "new") return inboxEmptyText(inbox);
  if (tab === "check") return "確認が必要な論文はありません。";
  return "該当する論文がありません。";
}

/**
 * 論文の受信箱。上の状態タブで切り替え、左に一覧・右に選んだ論文の詳細を出す。
 * 候補は「未処理」に届き、ここで採用・却下する。
 */
export function PapersApp({
  initialState,
  inbox,
  demo,
  initialTab,
  initialId,
  initialCategory = "all",
  initialCollection = "all",
  initialTag = "all",
}: {
  inbox: InboxInfo;
  /** サンプルの表示中か（書きかけのメモを分けて持つ） */
  demo: boolean;
  initialState: PapersState;
  initialTab: Tab;
  initialId: string | null;
  /** 分野の絞り込み（⌘K の「分野で絞る」から URL の cat で渡る） */
  initialCategory?: string;
  /** コレクション・タグの絞り込み（URL の col・tag） */
  initialCollection?: string;
  initialTag?: string;
}) {
  const catLabel = useCategoryLabel();
  const [papers, setPapers] = useState<PaperView[]>(initialState.papers);
  const [tab, setTab] = useState<Tab>(initialTab);
  const [query, setQuery] = useState("");
  const [tier, setTier] = useState<TierFilter>("all");
  const [category, setCategory] = useState(initialCategory);
  const [collections, setCollections] = useState<Collection[]>(initialState.collections);
  const [collection, setCollection] = useState(initialCollection);
  const [pdfFolder, setPdfFolder] = useState<string | null>(initialState.pdfFolder);
  const [tagFilter, setTagFilter] = useState(initialTag);
  const [sort, setSort] = useState<SortKey>("priority");
  const [selectedId, setSelectedId] = useState<string | null>(initialId);
  // スマホは一覧と詳細を切り替えて出す（デスクトップは常に両方）
  const [showDetail, setShowDetail] = useState(initialId !== null);
  const [draft, setDraft] = useState("");
  /** 書きかけをブラウザに残せたか（残せないときに「残しています」と出さない） */
  const [draftKept, setDraftKept] = useState(false);
  const drafts = useMemo(() => draftStore(demo), [demo]);
  const [error, setError] = useState<string | null>(null);
  const [lang, setLang] = useTranslateLang();
  /** 翻訳している途中のもの（論文の ID と言語）。待つあいだに別の論文へ移ってもよい */
  const [translating, setTranslating] = useState<string[]>([]);
  /** 本文を読ませている途中の論文 */
  const [reading, setReading] = useState<string[]>([]);
  /** 本文を送ってよいかの確認（送る先ごとに一度だけ） */
  const [consent, setConsent] = useState<{ paper: PaperView; req: ReadRequest; provider: string } | null>(null);
  const [session, setSession] = useState(0);
  const [ackedAt, setAckedAt] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [startNew] = useState(() => initialState.papers.filter((p) => inTab("new", p)).length);

  const searchRef = useRef<HTMLInputElement>(null);
  const detailRef = useRef<HTMLElement>(null);
  const rowRefs = useRef(new Map<string, HTMLLIElement>());
  // 保存の通信中にキーを連打すると、同じ論文に判定とメモが二重に書き込まれるので弾く。
  // 保存後の描画が終わってから解除する
  const busy = useRef(false);
  const selectedRef = useRef(selectedId);
  selectedRef.current = selectedId;
  const [settled, setSettled] = useState(0);
  useEffect(() => {
    busy.current = false;
  }, [settled]);
  // 一覧の行を動かすのは、採用・却下・元に戻すで出入りしたときだけ（rowVariants）。
  // 出入りの動きが終わるまで立てておき、そのあとの絞り込み・検索では動かさない
  const animateRows = useRef(false);
  const animateNext = (on: boolean) => {
    animateRows.current = on;
    if (on) setTimeout(() => (animateRows.current = false), 400);
  };
  /** 直前の状態の変更を取り消す（トーストのボタンと z キー）。取り消せるのは最後の1回だけ */
  const lastUndo = useRef<(() => void) | null>(null);

  const counts = useMemo(() => {
    const c = {} as Record<Tab, number>;
    for (const t of TABS) c[t.key] = papers.filter((p) => inTab(t.key, p)).length;
    return c;
  }, [papers]);

  const inCurrentTab = useMemo(() => papers.filter((p) => inTab(tab, p)), [papers, tab]);

  // 分野はいまのタブに実際にある分だけ、多い順に出す（9割が2分野に偏っているため）
  const categories = useMemo(() => {
    const n = new Map<string, number>();
    for (const p of inCurrentTab) n.set(p.category, (n.get(p.category) ?? 0) + 1);
    if (category !== "all" && !n.has(category)) n.set(category, 0);
    return [...n.entries()].sort((a, b) => b[1] - a[1]);
  }, [inCurrentTab, category]);

  // コレクションはいまのタブの本数を添えて作った順に、タグは多い順に出す
  const collectionCounts = useMemo(() => {
    const n: Record<string, number> = {};
    for (const p of inCurrentTab) for (const c of p.collections) n[c] = (n[c] ?? 0) + 1;
    return n;
  }, [inCurrentTab]);
  const tagCounts = useMemo(() => {
    const n = new Map<string, number>();
    for (const p of inCurrentTab) for (const t of p.tags) n.set(t, (n.get(t) ?? 0) + 1);
    if (tagFilter !== "all" && !n.has(tagFilter)) n.set(tagFilter, 0);
    return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [inCurrentTab, tagFilter]);
  // 整理の窓と、タグの入力の候補は、タブによらず全部の論文から
  const allTagCounts = useMemo(() => {
    const n = new Map<string, number>();
    for (const p of papers) for (const t of p.tags) n.set(t, (n.get(t) ?? 0) + 1);
    return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [papers]);
  const allCollectionCounts = useMemo(() => {
    const n: Record<string, number> = {};
    for (const p of papers) for (const c of p.collections) n[c] = (n[c] ?? 0) + 1;
    return n;
  }, [papers]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return inCurrentTab
      .filter((p) => {
        if (category !== "all" && p.category !== category) return false;
        if (collection === "none" ? p.collections.length > 0 : collection !== "all" && !p.collections.includes(collection)) return false;
        if (tagFilter !== "all" && !p.tags.includes(tagFilter)) return false;
        if (tier === "reviewed" && p.venueVerdict.tier === "preprint") return false;
        if (tier === "notable" && p.venueVerdict.tier !== "notable") return false;
        if (!q) return true;
        return [p.title, p.authors, p.venue, p.memo, p.abstract, ...Object.values(p.translations), ...p.tags]
          .filter(Boolean)
          .join(" ")
          .toLowerCase()
          .includes(q);
      })
      .sort(SORTERS[sort]);
  }, [inCurrentTab, category, collection, tagFilter, tier, query, sort]);

  const selected = visible.find((p) => p.id === selectedId) ?? null;
  const filtered = query.trim() !== "" || tier !== "all" || category !== "all" || collection !== "all" || tagFilter !== "all";
  const setDone = tab === "new" && session > 0 && session % SET_SIZE === 0 && ackedAt !== session;

  // 選択中の論文が一覧から消えたら（タブや絞り込みの変更）、先頭を選び直す
  useEffect(() => {
    if (!visible.some((p) => p.id === selectedId)) setSelectedId(visible[0]?.id ?? null);
  }, [visible, selectedId]);

  useEffect(() => drafts.dropDemo(), [drafts]);

  // 論文が変わったら、その論文の書きかけのメモを出し、エラーを消して、詳細を先頭から見せる
  useEffect(() => {
    const kept = selectedId ? drafts.read(selectedId) : "";
    setDraft(kept);
    setDraftKept(kept !== "");
    setError(null);
    detailRef.current?.scrollTo({ top: 0 });
    if (selectedId) rowRefs.current.get(selectedId)?.scrollIntoView({ block: "nearest" });
  }, [selectedId, drafts]);

  // 再読み込みしても同じタブ・同じ論文に戻れるよう URL に残す
  useEffect(() => {
    const params = new URLSearchParams();
    if (tab !== "new") params.set("tab", tab);
    if (selectedId) params.set("id", selectedId);
    if (category !== "all") params.set("cat", category);
    if (collection !== "all") params.set("col", collection);
    if (tagFilter !== "all") params.set("tag", tagFilter);
    const qs = params.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${qs ? `?${qs}` : ""}`);
  }, [tab, selectedId, category, collection, tagFilter]);

  /** コレクション・タグを変える。先に画面を変え、保存できなかったら戻す */
  async function changeShelf(id: string, next: Shelf) {
    const before = papers.find((p) => p.id === id);
    if (!before) return;
    setPapers((ps) => ps.map((p) => (p.id === id ? { ...p, ...next } : p)));
    const r = await setShelfAction(id, next);
    if (!r.ok) {
      setPapers((ps) => ps.map((p) => (p.id === id ? { ...p, collections: before.collections, tags: before.tags } : p)));
      toast.error(`保存できませんでした（${r.message}）`);
      return;
    }
    setPapers((ps) => ps.map((p) => (p.id === id ? { ...p, ...r.value } : p)));
  }

  /** 要旨を、選んでいる言語に翻訳する */
  async function translate(p: PaperView) {
    const key = `${p.id}|${lang}`;
    if (translating.includes(key)) return;
    setTranslating((ks) => [...ks, key]);
    try {
      const res = await fetch("/translate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: p.id, lang }),
      });
      const r = (await res.json()) as { ok: true; text: string } | { ok: false; message: string };
      if (!r.ok) throw new Error(r.message);
      setPapers((ps) =>
        ps.map((x) => (x.id === p.id ? { ...x, translations: { ...x.translations, [lang]: r.text }, ...(lang === "ja" ? { abstractJa: r.text } : {}) } : x)),
      );
    } catch (e) {
      toast.error(`${language(lang).label}に翻訳できませんでした（${(e as Error).message}）`, { description: p.title });
    } finally {
      setTranslating((ks) => ks.filter((k) => k !== key));
    }
  }

  /** 本文を読ませる・質問する。初めて送る先なら確認を出す。できたら true */
  async function readBody(p: PaperView, req: ReadRequest): Promise<boolean> {
    if (reading.includes(p.id)) return false;
    setReading((ids) => [...ids, p.id]);
    try {
      const res = await fetch("/read", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: p.id, ...req }),
      });
      const r = (await res.json()) as { ok: true; reading: Reading } | { ok: false; message?: string; needConsent?: string };
      if (r.ok) {
        setPapers((ps) => ps.map((x) => (x.id === p.id ? { ...x, reading: r.reading } : x)));
        return true;
      }
      if (r.needConsent) setConsent({ paper: p, req, provider: r.needConsent });
      else throw new Error(r.message);
    } catch (e) {
      toast.error((e as Error).message, { description: p.title });
    } finally {
      setReading((ids) => ids.filter((x) => x !== p.id));
    }
    return false;
  }

  /** 手元の PDF を関連付ける・外す */
  async function changePdf(id: string, input: string | null): Promise<boolean> {
    const r = await setPdfAction(id, input);
    if (!r.ok) {
      toast.error(r.message);
      return false;
    }
    setPapers((ps) => ps.map((p) => (p.id === id ? { ...p, ...r.value } : p)));
    return true;
  }

  /** 取り込み・整理のあとに取り直す */
  async function reloadLibrary() {
    const st = await getPapersStateAction();
    setPapers(st.papers);
    setCollections(st.collections);
    setPdfFolder(st.pdfFolder);
    // 消したコレクション・タグで絞っていたら外す
    if (collection !== "all" && collection !== "none" && !st.collections.some((c) => c.id === collection)) setCollection("all");
    if (tagFilter !== "all" && !st.papers.some((p) => p.tags.includes(tagFilter))) setTagFilter("all");
  }

  function changeDraft(id: string, text: string) {
    setDraft(text);
    setDraftKept(drafts.write(id, text));
  }

  function changeTab(t: Tab) {
    setTab(t);
    setShowDetail(false);
  }

  function open(id: string) {
    setSelectedId(id);
    setShowDetail(true);
    // スマホは詳細に切り替わるので、ページの先頭から読ませる
    if (window.matchMedia("(max-width: 1023px)").matches) requestAnimationFrame(() => detailRef.current?.scrollIntoView({ block: "start" }));
  }

  function move(delta: number) {
    if (!visible.length) return;
    const i = visible.findIndex((p) => p.id === selectedId);
    setSelectedId(visible[Math.min(Math.max(i + delta, 0), visible.length - 1)].id);
  }

  async function runAction(p: PaperView, a: PaperAction) {
    if (busy.current) return;
    const sent = draft;
    const memo = sent.trim();
    if (a.to === null && !a.advance && !memo) return;
    busy.current = true;

    const i = visible.findIndex((x) => x.id === p.id);
    const leaves = a.to !== null && !inTab(tab, { ...p, status: a.to });
    try {
      const counted = p.status === "new" && (a.to !== null || a.advance === true);
      if (a.to !== null || memo) {
        const before = snap(p);
        const updated = await updatePaperAction(p.id, { status: a.to ?? undefined, memo });
        animateNext(leaves);
        setPapers((prev) => prev.map((x) => (x.id === p.id ? { ...x, ...snap(updated) } : x)));
        if (a.to !== null) {
          const undo = () => void undoChange(p, before, snap(updated), counted, sent);
          lastUndo.current = undo;
          toast(`「${STATUS_LABEL[a.to].label}」に変更しました`, {
            id: "paper-status",
            description: p.title,
            action: { label: "元に戻す（z）", onClick: undo },
          });
        }
      }
      // メモに入れた分だけ消す（保存を待つあいだに書き足していたら、書きかけとして残す）
      if (drafts.read(p.id) === sent) drafts.write(p.id, "");
      setDraft((cur) => (cur === sent ? "" : cur));
      if (counted) setSession((n) => n + 1);
      // 今のタブから外れたら次（末尾なら前）の論文へ。保留は次へ進むだけ
      if (leaves) setSelectedId((visible[i + 1] ?? visible[i - 1])?.id ?? null);
      else if (a.advance && visible[i + 1]) setSelectedId(visible[i + 1].id);
    } catch (e) {
      setError(`保存できませんでした（${(e as Error).message}）`);
    } finally {
      setSettled((n) => n + 1);
    }
  }

  async function undoChange(p: PaperView, before: Snapshot, after: Snapshot, counted: boolean, sent: string) {
    if (busy.current) return;
    busy.current = true;
    lastUndo.current = null;
    toast.dismiss("paper-status");
    try {
      const restored = await restorePaperAction(p.id, before, after);
      animateNext(true);
      setPapers((prev) => prev.map((x) => (x.id === p.id ? { ...x, ...snap(restored) } : x)));
      if (counted) setSession((n) => Math.max(0, n - 1));
      // メモも変更の前に戻るので、そのとき書いた文は書きかけに戻す（新しい書きかけがあれば、その前に足す）
      if (sent.trim()) {
        const now = drafts.read(p.id);
        const text = now ? `${sent}\n${now}` : sent;
        const kept = drafts.write(p.id, text);
        if (selectedRef.current === p.id) {
          setDraft(text);
          setDraftKept(kept);
        }
      }
      setSelectedId(p.id);
      toast("元に戻しました", { id: "paper-undone", description: p.title, duration: 2500 });
    } catch (e) {
      toast.error(`戻せませんでした（${(e as Error).message}）`, { id: "paper-undone" });
    } finally {
      setSettled((n) => n + 1);
    }
  }

  /** 画面を保ったまま取り直す（CLI で収集した後の反映用） */
  async function refresh() {
    if (refreshing) return;
    setRefreshing(true);
    try {
      const before = new Map(papers.map((p) => [p.id, p.status]));
      const st = await getPapersStateAction();
      setPapers(st.papers);
      setCollections(st.collections);
      toast(refreshMessage(st.papers, before), { id: "refresh", duration: 2500 });
    } catch (e) {
      toast.error(`読み込めませんでした（${(e as Error).message}）`, { id: "refresh" });
    } finally {
      setRefreshing(false);
    }
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      // 窓・選択肢の Esc は Radix が閉じる。ここでは入力欄から抜けるだけ
      if (e.key === "Escape") {
        if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) t.blur();
        return;
      }
      // 入力中の数字や j / k は文字として打たせる。開いている選択肢・窓の中のキーもその部品に任せる
      if (isOwnedByControl(t)) return;
      if (e.key === "z" && !e.repeat && lastUndo.current) {
        e.preventDefault();
        lastUndo.current();
      } else if (e.key === "/") {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key === "j" || e.key === "ArrowDown") {
        e.preventDefault();
        move(1);
      } else if (e.key === "k" || e.key === "ArrowUp") {
        e.preventDefault();
        move(-1);
      } else if (!e.repeat && !setDone && selected) {
        const a = actionsFor(selected.status).find((x) => x.key === e.key);
        if (a) {
          e.preventDefault();
          void runAction(selected, a);
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  return (
    <div className="mx-auto max-w-[1360px] px-5 pb-6 lg:flex lg:h-full lg:min-h-[560px] lg:flex-col lg:pb-3">
      <PageHeader
        title="論文"
        actions={
          <>
            <Button onClick={() => void refresh()} disabled={refreshing} aria-busy={refreshing}>
              <RotateCw aria-hidden className={refreshing ? "animate-spin" : undefined} />
              {refreshing ? "読み込み中" : "再読み込み"}
            </Button>
            <ImportButton
              collections={collections}
              onImported={async () => {
                await reloadLibrary();
                changeTab("queued");
              }}
            />
            <ExportMenu
              items={collectionExports(collections.find((c) => c.id === collection) ?? null)}
              note="メモは RIS の N1 と BibTeX の note に、タグは RIS の KW と BibTeX の keywords に書き出します。"
            />
          </>
        }
      />

      <nav role="tablist" aria-label="状態" className="mt-3 flex shrink-0 gap-1 overflow-x-auto border-b border-border">
        {TABS.filter((t) => t.key !== "check" || counts.check > 0 || tab === "check").map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => changeTab(t.key)}
            className={`-mb-px min-h-11 shrink-0 cursor-pointer border-b-2 px-3.5 text-[0.9rem] font-semibold transition-colors ${
              tab === t.key ? "border-accent text-accent" : "border-transparent text-ink2 hover:text-accent"
            }`}
          >
            {t.label}
            <span className="ml-1.5 text-[0.78rem] font-normal tabular-nums opacity-80">{counts[t.key]}</span>
          </button>
        ))}
      </nav>

      <div className="flex flex-wrap items-center gap-2 py-3">
        <SearchInput
          inputRef={searchRef}
          label="検索"
          shortcut="/"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="タイトル・著者・要約・メモで検索"
          className="w-full sm:w-auto sm:min-w-[220px] sm:flex-1"
        />
        <FilterSelect
          label="査読で絞り込む"
          prefix="査読"
          value={tier}
          onValueChange={(v) => setTier(v as TierFilter)}
          options={[
            { value: "all", label: "すべて" },
            { value: "reviewed", label: "査読ありのみ" },
            { value: "notable", label: "上位誌のみ" },
          ]}
        />
        <FilterSelect
          label="分野で絞り込む"
          prefix="分野"
          value={category}
          onValueChange={setCategory}
          options={[
            { value: "all", label: "すべて" },
            ...categories.map(([key, n]) => ({ value: key, label: `${catLabel(key)}（${n}）` })),
          ]}
        />
        <FilterSelect
          label="コレクションで絞り込む"
          prefix="コレクション"
          value={collection}
          onValueChange={setCollection}
          options={[
            { value: "all", label: "すべて" },
            ...collections.map((c) => ({ value: c.id, label: `${c.name}（${collectionCounts[c.id] ?? 0}）` })),
            { value: "none", label: "コレクションなし" },
          ]}
        />
        {tagCounts.length > 0 && (
          <FilterSelect
            label="タグで絞り込む"
            prefix="タグ"
            value={tagFilter}
            onValueChange={setTagFilter}
            options={[{ value: "all", label: "すべて" }, ...tagCounts.map(([t, n]) => ({ value: t, label: `${t}（${n}）` }))]}
          />
        )}
        <LibraryManager collections={collections} tagCounts={allTagCounts} collectionCounts={allCollectionCounts} onChanged={reloadLibrary} />
        <FilterSelect
          label="並び替え"
          prefix="並び順"
          value={sort}
          onValueChange={(v) => setSort(v as SortKey)}
          options={[
            { value: "priority", label: "優先度" },
            { value: "year", label: "発行年" },
            { value: "citations", label: "被引用数" },
          ]}
        />
        {filtered && (
          <Button
            variant="text"
            size="md"
            onClick={() => {
              setQuery("");
              setTier("all");
              setCategory("all");
              setCollection("all");
              setTagFilter("all");
            }}
          >
            条件を解除
          </Button>
        )}
        {tab === "new" && (
          <span className="ml-auto text-[0.84rem] font-semibold whitespace-nowrap text-ink2">
            今日 {session} 件
          </span>
        )}
      </div>

      {papers.length === 0 ? (
        <EmptyState title="まだ論文がありません" actions={<StartActions />}>
          「設定」で登録した研究テーマに合う論文を、OpenAlex と arXiv から集めます。
          集めた候補は「未処理」に届きます。
        </EmptyState>
      ) : (
      <div className="grid gap-4 lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(290px,370px)_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)]">
        <section
          aria-label="論文一覧"
          className={`${showDetail ? "hidden lg:block" : ""} overflow-hidden rounded-card border border-border bg-surface lg:overflow-y-auto`}
        >
          {visible.length === 0 ? (
            <p className="px-5 py-12 text-center text-[0.88rem] text-ink3">{emptyMessage(tab, filtered, inbox)}</p>
          ) : (
            // タブを替えたら一覧ごと作り直す（行の出入りの動きを出さない）
            <ul key={tab}>
              <AnimatePresence initial={false} custom={animateRows.current}>
                {visible.map((p) => (
                  <PaperRow
                    key={p.id}
                    p={p}
                    inboxLabel={p.status === "new" ? inboxLeft(inbox, p.id) : null}
                    selected={p.id === selectedId}
                    showStatus={tab === "all"}
                    animate={animateRows.current}
                    onOpen={() => open(p.id)}
                    rowRef={(el) => {
                      if (el) rowRefs.current.set(p.id, el);
                      else rowRefs.current.delete(p.id);
                    }}
                  />
                ))}
              </AnimatePresence>
            </ul>
          )}
        </section>

        <section
          ref={detailRef}
          aria-label="論文の詳細"
          className={`${showDetail ? "" : "hidden lg:block"} rounded-card border border-border bg-surface lg:overflow-y-auto`}
        >
          <Button variant="text" size="lg" className="ml-3 font-semibold text-accent lg:hidden" onClick={() => setShowDetail(false)}>
            ← 一覧に戻る
          </Button>
          {setDone ? (
            <SetDone start={startNew} remaining={counts.new} onAgain={() => setAckedAt(session)} />
          ) : selected ? (
            <motion.div key={selected.id} {...detailMotion}>
              <PaperDetail
                p={selected}
                draft={draft}
                draftKept={draftKept}
                onDraft={(v) => changeDraft(selected.id, v)}
                shelf={
                  <>
                    <ShelfEditor
                      shelf={{ collections: selected.collections, tags: selected.tags }}
                      collections={collections}
                      allTags={allTagCounts.map(([t]) => t)}
                      onChange={(next) => void changeShelf(selected.id, next)}
                      onCollectionCreated={(c) => setCollections((cs) => [...cs, c])}
                    />
                    <PdfEditor
                      key={selected.id}
                      paperId={selected.id}
                      pdf={selected.pdf}
                      pdfFound={selected.pdfFound}
                      openPdf={selected.openPdf}
                      pdfFolder={pdfFolder}
                      onLink={(path) => changePdf(selected.id, path)}
                      onFolderChange={setPdfFolder}
                    />
                  </>
                }
                tools={
                  <>
                    <FollowButton paperId={selected.id} category={selected.category} />
                    <SnowballButton paperId={selected.id} onAdded={reloadLibrary} />
                  </>
                }
                abstractSection={
                  <AbstractSection
                    abstract={(selected.abstract ?? "").trim()}
                    translations={selected.translations}
                    lang={lang}
                    onLang={setLang}
                    translating={translating.includes(`${selected.id}|${lang}`)}
                    onTranslate={() => void translate(selected)}
                  />
                }
                reader={
                  <ReaderSection
                    key={selected.id}
                    paperId={selected.id}
                    openPdf={selected.openPdf}
                    reading={selected.reading}
                    busy={reading.includes(selected.id)}
                    onRead={(req) => readBody(selected, req)}
                  />
                }
                error={error}
                onAction={(a) => void runAction(selected, a)}
              />
            </motion.div>
          ) : (
            <p className="px-5 py-12 text-center text-[0.88rem] text-ink3">
              {visible.length ? "一覧から論文を選んでください。" : emptyMessage(tab, filtered, inbox)}
            </p>
          )}
        </section>
      </div>

      )}

      <ConsentDialog
        provider={consent?.provider ?? null}
        onClose={() => setConsent(null)}
        onAgree={() => {
          if (!consent) return;
          setConsent(null);
          void readBody(consent.paper, { ...consent.req, consent: consent.provider });
        }}
      />

      <footer className="mt-6 hidden shrink-0 text-[0.75rem] text-ink3 sm:block lg:mt-2.5">
        キーボード：<Kbd>j</Kbd> <Kbd>k</Kbd> で移動、<Kbd>1</Kbd> <Kbd>2</Kbd> <Kbd>3</Kbd> で選別、<Kbd>z</Kbd> で元に戻す、<Kbd>/</Kbd> で一覧を検索
      </footer>
    </div>
  );
}

function Kbd({ children }: { children: string }) {
  return <kbd className="rounded-[4px] border border-border bg-surface px-1.5 font-sans text-[0.7rem] text-ink2">{children}</kbd>;
}

function PaperRow({
  p,
  inboxLabel,
  selected,
  showStatus,
  animate,
  onOpen,
  rowRef,
}: {
  p: PaperView;
  /** 受信箱の候補なら、外れるまでの日数 */
  inboxLabel: string | null;
  selected: boolean;
  showStatus: boolean;
  animate: boolean;
  onOpen: () => void;
  rowRef: (el: HTMLLIElement | null) => void;
}) {
  const status = STATUS_LABEL[p.status];
  return (
    <motion.li
      ref={rowRef}
      custom={animate}
      variants={rowVariants}
      initial="hidden"
      animate="shown"
      exit="gone"
      className="overflow-hidden border-b border-border last:border-b-0"
    >
      <button
        type="button"
        aria-current={selected ? "true" : undefined}
        onClick={onOpen}
        className={`block w-full cursor-pointer px-4 py-3 text-left transition-colors ${
          selected ? "bg-accent-soft shadow-[inset_3px_0_0_var(--accent)]" : "hover:bg-surface2"
        }`}
      >
        <span className="line-clamp-2 text-[0.9rem] leading-[1.45] font-semibold text-pretty text-ink">{p.title}</span>
        <span className="mt-1.5 flex items-center gap-x-2 text-[0.74rem] whitespace-nowrap text-ink3 [&>*]:shrink-0">
          {showStatus && <span className={`${BADGE} ${status.cls}`}>{status.label}</span>}
          <span className={`${BADGE} border ${TIER_CLS[p.venueVerdict.tier]}`}>{p.venueVerdict.label}</span>
          {p.year != null && <span>{p.year}</span>}
          {p.venue && <span className="min-w-0 flex-1 truncate shrink!">{p.venue}</span>}
          <span title="優先度" className={p.venue ? undefined : "ml-auto"}>優先度 {totalPriority(p) ?? "—"}</span>
          {p.memo && <span className="font-semibold text-accent">メモあり</span>}
          {inboxLabel && <span>{inboxLabel}</span>}
        </span>
        {p.affinity && <span className="mt-1 block truncate text-[0.74rem] text-accent">{reasonText(p.affinity.reasons[0])}</span>}
      </button>
    </motion.li>
  );
}

function SetDone({ start, remaining, onAgain }: { start: number; remaining: number; onAgain: () => void }) {
  return (
    <div className="px-6 py-16 text-center">
      <h2 className="mb-3 font-serif text-[1.5rem] font-bold">今日の {SET_SIZE} 件が終わりました</h2>
      <p className="text-ink2">
        未処理 <span className="text-[2rem] font-bold text-accent">{start}</span> →{" "}
        <span className="text-[2rem] font-bold text-accent">{remaining}</span> 件
      </p>
      <p className="mt-1.5 text-[0.84rem] text-ink2">あと {Math.ceil(remaining / SET_SIZE)} 回で、すべて見終わります。</p>
      <Button variant="primary" size="lg" className="mt-6 px-7" onClick={onAgain}>
        次の {SET_SIZE} 件へ
      </Button>
    </div>
  );
}

/** 書き出し。コレクションで絞っていれば、そのコレクションの論文（却下以外）も選べる */
function collectionExports(c: Collection | null): ExportItem[] {
  if (!c) return PAPER_EXPORTS;
  const q = `scope=all&collection=${encodeURIComponent(c.id)}`;
  return [
    { href: `/export/papers?format=ris&${q}`, label: `「${c.name}」の論文（RIS）`, hint: "却下した論文を除く" },
    { href: `/export/papers?format=bibtex&${q}`, label: `「${c.name}」の論文（BibTeX）` },
    ...PAPER_EXPORTS,
  ];
}
