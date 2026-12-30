"use client";

import type { Answer, PointKey, Reading, ReadingSource } from "@fumikura/papers/store/readings";
import { BookOpenCheck, TriangleAlert } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Button } from "./ui/button";
import { Modal } from "./ui/dialog";

export type ReadRequest = { question?: string; consent?: string };

const LABELS: [PointKey, string][] = [
  ["question", "問い"],
  ["method", "方法"],
  ["data", "データ"],
  ["results", "結果"],
  ["limitations", "限界"],
];

/** 本文を AI が読んだ要点（5 項目）と、本文への質問。どの答えにも、本文で実在を確かめた引用を付ける */
export function ReaderSection({
  paperId,
  openPdf,
  reading,
  busy,
  onRead,
}: {
  paperId: string;
  /** 論文に登録されているオープンアクセス版。読んだのがこれと違えば、別の版だと知らせる */
  openPdf: string | null;
  reading: Reading | null;
  /** 読んでいる途中か（要点・質問のどちらか） */
  busy: boolean;
  /** 質問を渡さなければ要点を読む。できたら true */
  onRead: (req: ReadRequest) => Promise<boolean>;
}) {
  const [question, setQuestion] = useState("");
  const ask = async (e: FormEvent) => {
    e.preventDefault();
    const q = question.trim();
    // 失敗したときは、書いた質問を残す
    if (q && !busy && (await onRead({ question: q }))) setQuestion("");
  };

  return (
    <section className="mt-4 max-w-[74ch] border-t border-border pt-4" aria-busy={busy}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="mr-auto text-[0.8rem] font-bold text-ink3">本文の要点</h3>
        <Button variant={reading ? "text" : "outline"} disabled={busy} onClick={() => void onRead({})}>
          <BookOpenCheck aria-hidden className={busy ? "animate-pulse" : undefined} />
          {busy ? "本文を読んでいます" : reading ? "読み直す" : "要点を読む"}
        </Button>
      </div>
      {!reading && (
        <p className="mt-1.5 text-[0.82rem] leading-[1.7] text-ink3">
          {busy ? "長い論文では 1 分ほどかかります。ほかの論文に移っても続きます。" : "AI が本文の PDF を読み、問い・方法・データ・結果・限界を、根拠の引用と一緒にまとめます。"}
        </p>
      )}
      {reading && (
        <>
          <p className="mt-1 text-[0.78rem] leading-[1.6] text-ink3">
            {reading.source.kind === "local" ? "手元の PDF" : hostOf(reading.source.url)}・{reading.pages} ページを AI が読んだものです。大事な点は原文で確かめてください。
            {otherVersion(reading.source, openPdf) && " 掲載版とは別の公開版のため、数や結論が掲載版と違うことがあります。"}
            {reading.truncated && " 長い論文のため、後半は読んでいません。"}
          </p>
          <dl className="mt-2">
            {LABELS.map(([key, label]) => (
              <div key={key} className="grid gap-x-4 gap-y-0.5 border-t border-border py-3 first:border-t-0 sm:grid-cols-[4.5em_1fr]">
                <dt className="text-[0.84rem] font-bold text-ink2">{label}</dt>
                <dd className="min-w-0">
                  {reading.points[key] ? (
                    <AnswerView a={reading.points[key]} paperId={paperId} source={reading.source} />
                  ) : (
                    <p className="text-[0.86rem] text-ink3">取得できませんでした。「読み直す」を押すと、もう一度試します。</p>
                  )}
                </dd>
              </div>
            ))}
          </dl>
          {reading.questions.map((q) => (
            <div key={q.askedAt} className="border-t border-border py-3">
              <p className="mb-1 text-[0.86rem] font-bold text-ink2">{q.question}</p>
              <AnswerView a={q.answer} paperId={paperId} source={q.source} />
            </div>
          ))}
          <form onSubmit={(e) => void ask(e)} className="flex gap-2 border-t border-border pt-3">
            <input
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              maxLength={500}
              aria-label="本文への質問"
              placeholder="本文について質問する"
              className="min-h-9 min-w-0 flex-1 rounded-card-sm border border-border bg-surface px-3 text-[0.88rem] text-ink outline-none focus:border-accent"
            />
            <Button type="submit" disabled={busy || !question.trim()}>
              質問
            </Button>
          </form>
        </>
      )}
    </section>
  );
}

function AnswerView({ a, paperId, source }: { a: Answer; paperId: string; source: ReadingSource }) {
  if (!a.found) return <p className="text-[0.88rem] text-ink3">{a.text}</p>;
  return (
    <>
      <p className="text-[0.9rem] leading-[1.85] whitespace-pre-line text-ink">{a.text}</p>
      {a.quotes.length === 0 ? (
        <Warn>根拠を確認できません。本文と一致する引用がありませんでした</Warn>
      ) : (
        <>
          {a.unsureNumbers.length > 0 && <Warn>原文で確認してください：{a.unsureNumbers.join("、")}（下の引用に見当たらない数です）</Warn>}
          <details className="mt-1.5">
            <summary className="cursor-pointer text-[0.8rem] font-semibold text-ink2 hover:text-accent">根拠（{a.quotes.length}）</summary>
            <ul className="mt-1 space-y-1.5">
              {a.quotes.map((q) => (
                <li key={`${q.page}|${q.text}`} className="border-l-2 border-border pl-3 text-[0.84rem] leading-[1.65] text-ink2">
                  <span lang="en">{q.text}</span>{" "}
                  <a className="font-semibold whitespace-nowrap text-accent" href={pageHref(source, paperId, q.page)} target="_blank" rel="noopener noreferrer">
                    {q.page} ページ
                  </a>
                </li>
              ))}
            </ul>
          </details>
        </>
      )}
    </>
  );
}

function Warn({ children }: { children: React.ReactNode }) {
  return (
    <p className="mt-1.5 flex items-start gap-1.5 text-[0.8rem] leading-[1.6] text-warn-ink">
      <TriangleAlert aria-hidden className="mt-[0.2em] size-3.5 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

/** PDF のそのページを開く住所（ブラウザの PDF の表示が #page を読む） */
function pageHref(source: ReadingSource, paperId: string, page: number): string {
  const base = source.kind === "local" ? `/pdf?id=${encodeURIComponent(paperId)}` : source.url;
  return `${base}#page=${page}`;
}

/** 掲載版ではない（かもしれない）版か。arXiv は公開前の原稿なので、登録されている版でも知らせる */
function otherVersion(source: ReadingSource, openPdf: string | null): boolean {
  return source.kind === "web" && (source.url !== openPdf || /(^|\.)(arxiv|biorxiv|medrxiv)\.org$/.test(hostOf(source.url)));
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/** 本文を送る前の確認。送り先のサービスごとに一度だけ出す */
export function ConsentDialog({ provider, onClose, onAgree }: { provider: string | null; onClose: () => void; onAgree: () => void }) {
  return (
    <Modal open={provider !== null} onOpenChange={(o) => !o && onClose()} title="論文の本文を AI に送ります" className="max-w-[520px]">
      <div className="mt-2 space-y-2 text-[0.88rem] leading-[1.75] text-ink2">
        <p>
          PDF から取り出した本文と、入力した質問を、<b className="text-ink">{provider}</b> に送ります。メモやタグは送りません。
        </p>
        <p>手元の PDF を関連付けている論文は、その PDF の本文を送ります。外部に送れない PDF では使わないでください。利用料は、設定した API キーのアカウントにかかります。</p>
        <p className="text-ink3">この確認は、{provider} に初めて送るときだけ出ます。</p>
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <Button size="md" onClick={onClose}>
          やめる
        </Button>
        <Button variant="primary" size="md" onClick={onAgree}>
          送って読む
        </Button>
      </div>
    </Modal>
  );
}
