"use client";

import type { ThemeDraft } from "@fumikura/papers/ask/theme-draft";
import type { ThemeForm } from "@fumikura/settings/theme";
import { CheckCircle2, Play, Sparkles } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import { toast } from "sonner";
import { saveThemeAction } from "../settings/actions";
import { areaCls, Field, ServiceCard } from "../settings/SettingsApp";
import { Button } from "../ui/button";
import { cn } from "../ui/cn";
import { endDemoAction, getWelcomeAction, markWelcomedAction, runFirstAction, startDemoAction } from "./actions";
import type { WelcomeView } from "./state";

type StepKey = "theme" | "ai" | "first";

/** 次に開く手順。AI は任意なので、テーマを保存した直後にだけ開く（ここでは飛ばす） */
const firstOpen = (v: WelcomeView): StepKey | null => (!v.themeDone ? "theme" : v.run === "none" || v.run === "failed" ? "first" : null);

/** 初めての案内。入力欄は「設定」と同じ部品を使い、画面を移らずに終えられるようにする */
export function WelcomeApp({ initial, demo }: { initial: WelcomeView; demo: boolean }) {
  const [view, setView] = useState(initial);
  const [open, setOpen] = useState<StepKey | null>(demo ? null : firstOpen(initial));
  const [weekly, setWeekly] = useState(true);
  const [pending, start] = useTransition();
  const router = useRouter();
  const reload = async () => setView(await getWelcomeAction());
  const toggle = (k: StepKey) => setOpen((o) => (o === k ? null : k));

  const runFirst = () =>
    start(async () => {
      const r = await runFirstAction(weekly);
      (r.ok ? toast.success : toast.error)(r.message, { id: "first-run" });
      if (r.ok) router.push("/jobs");
    });
  const close = () =>
    start(async () => {
      await markWelcomedAction();
      router.push("/");
    });

  const queries = view.theme?.papers.queries.reduce((n, q) => n + q.openalex.length + q.arxiv.length, 0) ?? 0;
  const collected = view.run === "success" || view.run === "running";

  return (
    <div className="mt-6 grid gap-4 *:min-w-0">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-card border border-border bg-surface px-5 py-3.5">
        <p className="min-w-0 flex-1 basis-[16em] text-[0.86rem] leading-[1.7] text-ink2">
          {demo ? "サンプルを表示しています。閉じると、自分のテーマで始められます。" : "先に画面を見てみたいときは、架空の論文で試せます。自分のデータは変わりません。"}
        </p>
        <Button onClick={() => start(() => (demo ? endDemoAction() : startDemoAction()))} disabled={pending}>
          {demo ? "サンプルを閉じる" : "サンプルを開く"}
        </Button>
      </div>

      {!demo && (
        <>
          <ol className="grid gap-4 *:min-w-0">
            <Step
              n={1}
              title="研究テーマを決める"
              done={view.themeDone}
              status={view.themeDone ? `${view.theme?.papers.topic}（検索語 ${queries} 個）` : "何の論文を集めるかを決めます"}
              open={open === "theme"}
              onToggle={() => toggle("theme")}
            >
              {view.theme && view.themeSimple ? (
                <QuickTheme
                  initial={view.theme}
                  ai={view.ai}
                  onNeedKey={() => setOpen("ai")}
                  onSaved={async () => {
                    await reload();
                    setOpen(view.ai.ready ? "first" : "ai");
                  }}
                />
              ) : (
                <div className="grid justify-items-start gap-3 text-[0.86rem] leading-[1.75] text-ink2">
                  <p>{view.theme ? "分類や検索語を細かく設定しているので、「設定」で編集してください。" : "研究テーマの設定を読めませんでした。「設定」で理由を確認してください。"}</p>
                  <Button asChild size="md">
                    <Link href="/settings?tab=theme">「設定」で編集</Link>
                  </Button>
                </div>
              )}
            </Step>

            <Step
              n={2}
              title="AI を使えるようにする"
              optional
              done={view.ai.ready}
              status={view.ai.ready ? `${view.ai.provider} の API キーを設定済みです` : "要旨の翻訳・本文の要点・AI への質問に使います。あとからでも設定できます"}
              open={open === "ai"}
              onToggle={() => toggle("ai")}
            >
              <ServiceCard s={view.aiService} onChanged={reload} />
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                <Button size="md" variant={view.ai.ready ? "primary" : "outline"} onClick={() => setOpen(view.themeDone ? "first" : "theme")}>
                  {view.ai.ready ? "次へ" : "あとで設定する"}
                </Button>
                <Link href="/settings" className="text-[0.82rem]">
                  ほかの API キー
                </Link>
              </div>
            </Step>

            <Step
              n={3}
              title="最初の候補を集める"
              done={collected}
              status={view.run === "running" ? "いま集めています" : view.run === "success" ? "集めました" : view.run === "failed" ? "前回は失敗しました。もう一度試してください" : "テーマに合う論文を探します。数分かかります"}
              open={open === "first"}
              onToggle={() => toggle("first")}
            >
              {view.schedule.enabled ? (
                <p className="text-[0.86rem] text-ink2">定期実行は設定済みです（{view.schedule.time}）。</p>
              ) : (
                <label className="flex items-start gap-2.5 text-[0.88rem] leading-[1.7]">
                  <input type="checkbox" checked={weekly} onChange={(e) => setWeekly(e.target.checked)} className="mt-[0.35em] size-4 accent-[var(--accent)]" />
                  <span>
                    これからも自動で集める（{view.schedule.time}）
                    <span className="block text-[0.8rem] text-ink3">Fumikura の起動中に動きます。曜日と時刻は「収集」で変えられます。</span>
                  </span>
                </label>
              )}
              <div className="mt-4 flex flex-wrap items-center gap-3">
                <Button variant="primary" size="lg" onClick={runFirst} disabled={pending || !view.themeDone || view.run === "running"}>
                  <Play aria-hidden />
                  {collected ? "もう一度集める" : "集め始める"}
                </Button>
                {!view.themeDone && <span className="text-[0.82rem] text-ink3">先に「研究テーマを決める」を済ませてください。</span>}
              </div>
            </Step>
          </ol>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[0.82rem] text-ink3">
            <span className="min-w-0 [overflow-wrap:anywhere]">
              データの保存先：{view.dataDir}　<Link href="/settings?tab=data">変更</Link>
            </span>
            <Button className="ml-auto" variant={collected ? "primary" : "text"} onClick={close} disabled={pending}>
              {collected ? "論文を開く" : "案内を閉じる"}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

function Step({ n, title, status, done, optional, open, onToggle, children }: { n: number; title: string; status: string; done: boolean; optional?: boolean; open: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <li className={cn("rounded-card border bg-surface", open ? "border-accent" : "border-border")}>
      <h2>
        <button type="button" aria-expanded={open} aria-controls={`step-${n}`} onClick={onToggle} className="flex w-full cursor-pointer items-start gap-3.5 rounded-card p-5 text-left outline-none focus-visible:ring-2 focus-visible:ring-accent">
          {done ? (
            <CheckCircle2 className="mt-0.5 size-6 shrink-0 text-accent" aria-label="済み" />
          ) : (
            <span aria-hidden className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full border border-current text-[0.8rem] font-bold text-ink3">
              {n}
            </span>
          )}
          <span className="min-w-0 flex-1">
            <span className="font-serif text-[1.1rem] font-bold">{title}</span>
            {optional && <span className="ml-2 text-[0.78rem] text-ink3">任意</span>}
            <span className={cn("mt-0.5 block text-[0.84rem] leading-[1.65] font-normal [overflow-wrap:anywhere] text-ink2", !open && "line-clamp-2")}>{status}</span>
          </span>
          {!open && <span className="mt-1 shrink-0 text-[0.82rem] font-semibold text-accent">{done ? "変更" : "開く"}</span>}
        </button>
      </h2>
      <div id={`step-${n}`} hidden={!open} className="px-5 pb-5">
        {children}
      </div>
    </li>
  );
}

/** 研究テーマの短い欄。分類は 1 つだけ作る。細かい条件は「設定」で足す */
function QuickTheme({ initial, ai, onNeedKey, onSaved }: { initial: ThemeForm; ai: WelcomeView["ai"]; onNeedKey: () => void; onSaved: () => Promise<void> }) {
  const [interest, setInterest] = useState("");
  const [topic, setTopic] = useState(initial.papers.topic);
  const [queries, setQueries] = useState((initial.papers.queries[0]?.openalex ?? []).join("\n"));
  const [name, setName] = useState<{ label: string; labelEn: string } | null>(null);
  const [drafting, setDrafting] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [pending, start] = useTransition();

  const draft = async () => {
    setDrafting(true);
    setErrors([]);
    try {
      const res = await fetch("/draft", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ interest }) });
      const r = (await res.json()) as { ok: boolean; message?: string; draft?: ThemeDraft };
      if (r.ok && r.draft) {
        setTopic(r.draft.topic);
        setQueries(r.draft.queries.join("\n"));
        setName(r.draft.label ? { label: r.draft.label, labelEn: r.draft.labelEn } : null);
      } else setErrors([r.message ?? "下書きを作れませんでした"]);
    } catch {
      setErrors(["Fumikura と通信できませんでした。もう一度試してください"]);
    } finally {
      setDrafting(false);
    }
  };

  const save = () =>
    start(async () => {
      const p = initial.papers;
      const cat = p.categories[0] ?? { id: "", label: "メイン", labelEn: "Main", advanced: false, groups: [] };
      const q = p.queries[0] ?? { id: "", category: cat.id || "#0", openalex: [], arxiv: [] };
      const r = await saveThemeAction({
        ...initial,
        papers: { ...p, topic, categories: [{ ...cat, ...name }], queries: [{ ...q, openalex: queries.split("\n") }] },
      });
      if (!r.ok) return setErrors(r.errors);
      setErrors([]);
      toast.success("研究テーマを保存しました", { id: "theme" });
      await onSaved();
    });

  return (
    <div className="grid gap-4">
      <div className="rounded-card-sm bg-accent-soft p-4">
        <Field
          label="どんな論文を読みたいですか？（日本語で書けます）"
          htmlFor="interest"
          hint={ai.ready ? `入力した文を ${ai.provider} に送り、下の英語の欄を下書きします。保存するまで、設定は変わりません。` : `AI が下の英語の欄を下書きします。${ai.provider} の API キーが必要です。なくても、下の欄に直接入力できます。`}
        >
          <textarea id="interest" rows={2} maxLength={1000} value={interest} onChange={(e) => setInterest(e.target.value)} placeholder="例：高校生の睡眠不足が、成績や気分にどう影響するか" className={areaCls} />
        </Field>
        <div className="mt-2.5">
          {ai.ready ? (
            <Button size="md" onClick={() => void draft()} disabled={drafting || pending || !interest.trim()}>
              <Sparkles aria-hidden className={drafting ? "animate-pulse" : undefined} />
              {drafting ? "下書きしています" : "AI で下書き"}
            </Button>
          ) : (
            <Button size="md" onClick={onNeedKey}>
              API キーを設定する
            </Button>
          )}
        </div>
      </div>
      <Field label="研究テーマ（英語で 1〜2 文）" htmlFor="quick-topic">
        <textarea id="quick-topic" rows={2} value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="How sleep loss affects grades and mood in high school students" className={areaCls} />
      </Field>
      <Field label="論文の検索語（英語で、1 行に 1 つ）" htmlFor="quick-queries" hint="論文のタイトルや要旨に出てきそうな言葉を、3〜6 個ほど入力します。">
        <textarea id="quick-queries" rows={5} value={queries} onChange={(e) => setQueries(e.target.value)} placeholder={"adolescent sleep deprivation\nsleep duration academic performance"} className={areaCls} />
      </Field>
      {errors.length > 0 && (
        <ul role="alert" className="grid gap-0.5 text-[0.84rem] text-danger">
          {errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button variant="primary" size="lg" onClick={save} disabled={pending || drafting || !topic.trim() || !queries.trim()}>
          保存して次へ
        </Button>
        <Link href="/settings?tab=theme" className="text-[0.82rem]">
          収集元や分類を細かく設定する
        </Link>
      </div>
    </div>
  );
}
