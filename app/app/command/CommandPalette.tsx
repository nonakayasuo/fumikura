"use client";

import { Command } from "cmdk";
import {
  ArrowLeft,
  Folder,
  FileText,
  Inbox,
  ListFilter,
  Monitor,
  Moon,
  Network,
  Search,
  Settings,
  Sparkles,
  Sprout,
  Sun,
  Timer,
  type LucideIcon,
} from "lucide-react";
import { Dialog, VisuallyHidden } from "radix-ui";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useCategoryLabel, useCategoryOrder } from "../CategoryLabels";
import { BADGE, STATUS_LABEL } from "../paper-view";
import { setThemeMode, THEME_LABEL, type ThemeMode } from "../ui/theme-toggle";
import { getCommandIndexAction, type CommandIndex } from "./actions";
import { AskView, type Asked } from "./AskView";

const OPEN_EVENT = "rd-open-command";

/** 何も打っていないときに出す質問の例 */
const EXAMPLES = ["次に読むなら、どの論文がよいですか？", "採用した論文には、どんなテーマがありますか？", "スマホから開くには、どうすればよいですか？"];
const AI_VALUE = "ask-ai";

/** 上のタブの「探す」ボタンから開く */
export function openCommandPalette() {
  window.dispatchEvent(new Event(OPEN_EVENT));
}

const PAGES: { href: string; label: string; icon: LucideIcon; keywords: string[] }[] = [
  { href: "/", label: "論文", icon: FileText, keywords: ["papers", "ronbun"] },
  { href: "/network", label: "つながり（論文どうしの図）", icon: Network, keywords: ["network", "graph", "引用"] },
  { href: "/jobs", label: "収集（実行・定期実行）", icon: Timer, keywords: ["jobs", "schedule", "予定", "実行"] },
  { href: "/welcome", label: "はじめかた（サンプル・最初の手順）", icon: Sprout, keywords: ["welcome", "demo", "サンプル", "はじめ"] },
  { href: "/settings", label: "設定（API キー・研究テーマ・データの保存先）", icon: Settings, keywords: ["settings", "API キー", "鍵", "api key", "テーマ", "設定"] },
];

const PAPER_TABS: { tab: string; label: string }[] = [
  { tab: "new", label: "未処理" },
  { tab: "queued", label: "採用" },
  { tab: "reviewed", label: "読了" },
  { tab: "rejected", label: "却下" },
];

const THEMES: { mode: ThemeMode; icon: LucideIcon }[] = [
  { mode: "system", icon: Monitor },
  { mode: "light", icon: Sun },
  { mode: "dark", icon: Moon },
];

/**
 * 絞り込み。打った語（空白で区切る）がすべて、見えている文字か別名（keywords）に含まれるものだけを残し、
 * 頭から一致するものを上に出す。cmdk 既定のあいまい一致は、長い英語の題や内部の ID に1文字でも当たって散らかるので使わない
 */
function filterItems(value: string, search: string, keywords?: string[]): number {
  // 「AI に聞く」は、いつも最後に残す（ほかに当たるものがなければ、これが選ばれる）
  if (value === AI_VALUE) return 0.01;
  const hay = (keywords ?? []).join(" ").toLowerCase();
  const terms = search.toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.every((t) => hay.includes(t))) return 0;
  return hay.startsWith(terms[0]) ? 1 : 0.5;
}

/**
 * ⌘K（Windows・Linux は Ctrl+K）で開く、どの画面からでも使える移動と操作の窓。
 * 画面の移動・論文のタブ・分野で絞り込む・配色はいつでも出し、論文・コレクションの名前は何か打ったときだけ出す
 * （空のまま何百件も並べると、目当ての操作が埋もれるため）。
 */
export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [index, setIndex] = useState<CommandIndex | null>(null);
  /** 直前の「AI に聞く」。窓を閉じても残し、論文を開いたあとで答えに戻れるようにする */
  const [asked, setAsked] = useState<Asked | null>(null);
  const [showAnswer, setShowAnswer] = useState(false);
  const askNo = useRef(0);
  const router = useRouter();
  const pathname = usePathname();
  const catOrder = useCategoryOrder();
  const catLabel = useCategoryLabel();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    const onOpen = () => setOpen(true);
    document.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => {
      document.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_EVENT, onOpen);
    };
  }, []);

  // 開くたびに読み直す（ほかの画面で採用・却下した結果や、CLI で集めた分を拾う）
  useEffect(() => {
    if (!open) return;
    setSearch("");
    setShowAnswer(false);
    let alive = true;
    getCommandIndexAction()
      .then((r) => {
        if (alive) setIndex(r);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [open]);

  function run(f: () => void) {
    setOpen(false);
    f();
  }
  const go = (href: string) => run(() => router.push(href));

  /** 分野で絞り込む。論文の画面にいればそのタブのまま、ほかの画面からは「採用」（読む一覧）で開く */
  function filterCategory(cat: string) {
    const tab = pathname === "/" ? (new URLSearchParams(window.location.search).get("tab") ?? "") : "queued";
    go(`/?${tab ? `tab=${tab}&` : ""}cat=${encodeURIComponent(cat)}`);
  }

  const q = search.trim();
  const blocked = index?.ai.blocked ?? null;

  async function ask(question: string) {
    const no = ++askNo.current;
    const done = (a: Partial<Asked>) => {
      if (no === askNo.current) setAsked({ question, busy: false, ...a });
    };
    setAsked({ question, busy: true });
    setSearch("");
    setShowAnswer(true);
    try {
      const res = await fetch("/ask", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ question }) });
      const r = await readLines(res, (partial) => {
        if (no === askNo.current) setAsked({ question, busy: true, partial });
      });
      done(r?.ok ? { answer: r.answer } : { error: r?.message ?? "AI に聞けませんでした" });
    } catch {
      done({ error: "Fumikura と通信できませんでした。もう一度試してください" });
    }
  }

  const paperHref = (p: CommandIndex["papers"][number]) => `/?${p.tab === "new" ? "" : `tab=${p.tab}&`}id=${encodeURIComponent(p.id)}`;
  /** 答えを見ているあいだに次を打ち始めたら、検索に戻す */
  const answering = showAnswer && asked !== null && !q;

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-overlay data-[state=open]:animate-[rd-fade_160ms_ease-out]" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed top-[12vh] left-1/2 z-50 w-[min(640px,calc(100%-2rem))] -translate-x-1/2 overflow-hidden rounded-card border border-border bg-surface shadow-modal outline-none data-[state=open]:animate-[rd-pop_160ms_ease-out]"
        >
          <VisuallyHidden.Root>
            <Dialog.Title>移動と操作</Dialog.Title>
          </VisuallyHidden.Root>
          <Command
            label="移動と操作"
            loop
            shouldFilter={!answering}
            filter={filterItems}
            className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:pt-2.5 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-[0.72rem] [&_[cmdk-group-heading]]:font-bold [&_[cmdk-group-heading]]:tracking-[0.06em] [&_[cmdk-group-heading]]:text-ink3"
          >
            <div className="flex items-center gap-2.5 border-b border-border px-4">
              <Search className="size-[18px] shrink-0 text-ink3" aria-hidden />
              <Command.Input
                value={search}
                onValueChange={setSearch}
                maxLength={500}
                placeholder={answering ? "続けて検索、または AI に質問" : "検索、または AI に質問"}
                className="h-13 w-full bg-transparent text-[0.95rem] text-ink outline-none placeholder:text-ink3"
              />
              <kbd className="shrink-0 rounded border border-border px-1.5 font-sans text-[0.7rem] text-ink3">Esc</kbd>
            </div>
            {answering ? (
              <Command.List className="max-h-[min(520px,64vh)] overflow-y-auto overscroll-contain p-1.5">
                <AskView
                  asked={asked}
                  papers={index?.papers ?? []}
                  renderPaper={(p, why) => (
                    <Item key={p.id} value={`answer ${p.id}`} keywords={[]} icon={FileText} onSelect={() => go(paperHref(p))} hint={<StatusBadge status={p.status} />} note={why}>
                      {p.title}
                    </Item>
                  )}
                  renderScreen={(href) => {
                    const page = PAGES.find((x) => x.href === href);
                    return page ? (
                      <Item key={href} value={`answer ${href}`} keywords={[]} icon={page.icon} onSelect={() => go(href)}>
                        {page.label}
                      </Item>
                    ) : null;
                  }}
                />
                {/* 考えているあいだは出さない（先に選ばれてしまい、答えの最初の論文が選ばれなくなる） */}
                {!asked.busy && (
                  <Item value="answer back" keywords={[]} icon={ArrowLeft} onSelect={() => setShowAnswer(false)}>
                    検索に戻る
                  </Item>
                )}
              </Command.List>
            ) : (
            <Command.List className="max-h-[min(440px,60vh)] overflow-y-auto overscroll-contain p-1.5">
              <Command.Group heading="画面">
                {PAGES.map((p) => (
                  <Item key={p.href} value={`page ${p.label}`} keywords={[p.label, ...p.keywords]} icon={p.icon} onSelect={() => go(p.href)}>
                    {p.label}
                  </Item>
                ))}
              </Command.Group>

              {/* 開いてすぐの Enter で送ってしまわないよう、先頭には置かない */}
              {!q && (
                <Command.Group heading="AI に聞く">
                  {asked && (
                    <Item value="ask-last" keywords={[]} icon={Sparkles} onSelect={() => setShowAnswer(true)}>
                      {asked.busy ? "考えています" : "前の答え"}：{asked.question}
                    </Item>
                  )}
                  {blocked ? (
                    <Item value="ask-blocked" keywords={[]} icon={Sparkles} onSelect={() => go(blocked === "key" ? "/settings" : "/welcome")}>
                      {blocked === "key" ? "使うには、「設定」で API キーを入力してください" : "サンプルの表示中は使えません"}
                    </Item>
                  ) : (
                    EXAMPLES.map((x) => (
                      <Item key={x} value={`example ${x}`} keywords={[]} icon={Sparkles} onSelect={() => void ask(x)}>
                        {x}
                      </Item>
                    ))
                  )}
                </Command.Group>
              )}

              <Command.Group heading="論文のタブ">
                {PAPER_TABS.map((t) => (
                  <Item key={t.tab} value={`tab ${t.label}`} keywords={[`論文の「${t.label}」を開く`, t.tab]} icon={Inbox} onSelect={() => go(t.tab === "new" ? "/" : `/?tab=${t.tab}`)}>
                    論文の「{t.label}」を開く
                  </Item>
                ))}
              </Command.Group>

              {catOrder.length > 0 && (
                <Command.Group heading="分野で絞り込む">
                  {catOrder.map((c) => (
                    <Item key={c} value={`cat ${catLabel(c)}`} keywords={[`分野「${catLabel(c)}」で絞り込む`, c]} icon={ListFilter} onSelect={() => filterCategory(c)}>
                      分野「{catLabel(c)}」で絞り込む
                    </Item>
                  ))}
                </Command.Group>
              )}

              <Command.Group heading="配色">
                {THEMES.map((t) => (
                  <Item key={t.mode} value={`theme ${THEME_LABEL[t.mode]}`} keywords={[`${THEME_LABEL[t.mode]}に切り替える`, "配色", "テーマ", t.mode]} icon={t.icon} onSelect={() => run(() => setThemeMode(t.mode))}>
                    {THEME_LABEL[t.mode]}にする
                  </Item>
                ))}
              </Command.Group>

              {q && !index && <Command.Loading className="px-3 py-3 text-[0.84rem] text-ink3">論文を読み込んでいます…</Command.Loading>}

              {q && index && index.papers.length > 0 && (
                <Command.Group heading="論文">
                  {index.papers.map((p) => (
                    <Item
                      key={p.id}
                      value={`paper ${p.id}`}
                      keywords={[p.title, String(p.year ?? "")]}
                      icon={FileText}
                      onSelect={() => go(paperHref(p))}
                      hint={<StatusBadge status={p.status} />}
                    >
                      {p.title}
                    </Item>
                  ))}
                </Command.Group>
              )}

              {q && index && index.collections.length > 0 && (
                <Command.Group heading="コレクション">
                  {index.collections.map((c) => (
                    <Item key={c.id} value={`collection ${c.id}`} keywords={[c.name, "コレクション"]} icon={Folder} onSelect={() => go(`/?tab=all&col=${encodeURIComponent(c.id)}`)}>
                      {c.name}
                    </Item>
                  ))}
                </Command.Group>
              )}

              {q && (
                <Command.Group heading="AI に聞く">
                  <Item value={AI_VALUE} keywords={[]} icon={Sparkles} onSelect={() => (blocked ? go(blocked === "key" ? "/settings" : "/welcome") : void ask(q))}>
                    {blocked === "key" ? "AI に聞くには、「設定」で API キーを入力してください" : blocked === "demo" ? "サンプルの表示中は、AI に聞けません" : `「${q}」を AI に聞く`}
                  </Item>
                </Command.Group>
              )}
            </Command.List>
            )}
            <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-border px-4 py-2 text-[0.74rem] text-ink3">
              <span>↑ ↓ で選択</span>
              <span>Enter で開く</span>
              <span>Esc で閉じる</span>
              {index && !blocked && (
                <span className="basis-full leading-[1.6]">
                  AI に聞くと、質問と、集めた論文のタイトル・著者・掲載誌・状態・被引用数・要旨を {index.ai.provider} に送ります。メモとタグは送りません。
                </span>
              )}
            </div>
          </Command>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

type AskLine = { partial?: Asked["partial"]; ok?: boolean; message?: string; answer?: Asked["answer"] };

/** /ask の応答（1 行に 1 つの JSON）を読む。書きかけは onPartial に渡し、最後の結果を返す */
async function readLines(res: Response, onPartial: (p: NonNullable<Asked["partial"]>) => void): Promise<AskLine | undefined> {
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let rest = "";
  let last: AskLine | undefined;
  for (;;) {
    const { done, value } = await reader.read();
    const lines = (rest + dec.decode(value, { stream: !done })).split("\n");
    rest = done ? "" : lines.pop()!;
    for (const l of lines.filter(Boolean)) {
      const x = JSON.parse(l) as AskLine;
      if (x.partial) onPartial(x.partial);
      else last = x;
    }
    if (done) return last;
  }
}

function Item({
  value,
  keywords,
  icon: Icon,
  onSelect,
  hint,
  note,
  children,
}: {
  value: string;
  keywords: string[];
  icon: LucideIcon;
  onSelect: () => void;
  hint?: ReactNode;
  /** 2 行目に出す説明 */
  note?: string;
  children: ReactNode;
}) {
  return (
    <Command.Item
      value={value}
      keywords={keywords}
      onSelect={onSelect}
      className="flex min-h-10 cursor-pointer items-center gap-2.5 rounded-card-sm px-2.5 py-2 text-[0.88rem] text-ink select-none data-[selected=true]:bg-accent-soft data-[selected=true]:text-accent"
    >
      <Icon className="size-4 shrink-0 text-ink3" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block truncate">{children}</span>
        {note && <span className="mt-0.5 block text-[0.8rem] leading-[1.6] text-ink2">{note}</span>}
      </span>
      {hint}
    </Command.Item>
  );
}

function StatusBadge({ status }: { status: string }) {
  const s = STATUS_LABEL[status as keyof typeof STATUS_LABEL];
  return s ? <span className={`${BADGE} shrink-0 ${s.cls}`}>{s.label}</span> : null;
}
