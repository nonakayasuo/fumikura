"use client";

import type { ReactNode } from "react";
import type { PaperStatus } from "@fumikura/papers/types";
import type { PaperView } from "@fumikura/papers/store/inbox";
import { reasonText } from "@fumikura/papers/network/affinity";
import { totalPriority } from "@fumikura/papers/order";
import { PaperCardButton } from "./PaperCardButton";
import { useCategoryLabel } from "./CategoryLabels";
import { BADGE, FLAG_INFO, STATUS_LABEL, TIER_CLS, countryNames } from "./paper-view";
import { Button } from "./ui/button";

export type PaperAction = {
  /** キーボードショートカット。無いものはボタンだけ */
  key?: "1" | "2" | "3";
  label: string;
  /** 変更先の状態。null は状態を変えない（保留・メモだけ保存） */
  to: PaperStatus | null;
  tone: "primary" | "seal" | "danger" | "secondary" | "text";
  /** 状態を変えない操作のあと次の論文へ進むか（保留は進む、メモ保存は留まる） */
  advance?: boolean;
};

/** 状態ごとに出す操作。未処理 → 採用／却下 → 読了 の流れで、次に取りうる手だけを出す */
export function actionsFor(status: PaperStatus): PaperAction[] {
  switch (status) {
    case "new":
      return [
        { key: "1", label: "採用", to: "queued", tone: "seal" },
        { key: "2", label: "却下", to: "rejected", tone: "danger" },
        { key: "3", label: "保留して次へ", to: null, tone: "text", advance: true },
      ];
    case "queued":
      return [
        { key: "1", label: "読了にする", to: "reviewed", tone: "primary" },
        { key: "2", label: "却下", to: "rejected", tone: "danger" },
        { key: "3", label: "未処理に戻す", to: "new", tone: "text" },
      ];
    case "reviewed":
      return [
        { key: "1", label: "採用に戻す", to: "queued", tone: "secondary" },
        { key: "3", label: "未処理に戻す", to: "new", tone: "text" },
      ];
    case "rejected":
      return [
        { key: "1", label: "採用", to: "queued", tone: "seal" },
        { key: "3", label: "未処理に戻す", to: "new", tone: "text" },
      ];
  }
}

const MEMO_ONLY: PaperAction = { label: "メモだけ保存", to: null, tone: "text", advance: false };

export function PaperDetail({
  p,
  draft,
  draftKept,
  onDraft,
  onAction,
  error,
  shelf,
  tools,
}: {
  p: PaperView;
  draft: string;
  /** 書きかけを残せている（別の論文や画面に移っても消えない） */
  draftKept: boolean;
  onDraft: (v: string) => void;
  /** コレクションとタグの欄（ShelfEditor） */
  shelf?: ReactNode;
  /** 右上に「画像にする」と並べるボタン（引用をたどる など） */
  tools?: ReactNode;
  onAction: (a: PaperAction) => void;
  error: string | null;
}) {
  const catLabel = useCategoryLabel();
  const status = STATUS_LABEL[p.status];
  const abstract = (p.abstract || "").trim();
  const abstractJa = (p.abstractJa || "").trim();
  const placeholder = p.status !== "new" ? "メモを追記" : "メモ";

  return (
    <article className="flex flex-col lg:min-h-full">
      <div className="flex-1 px-5 pt-5 pb-6 sm:px-7 sm:pt-6">
      <div className="mb-3 flex flex-wrap items-center gap-1.5">
        <span className={`${BADGE} ${status.cls}`}>{status.label}</span>
        <span className={`${BADGE} bg-bg text-ink2`}>{catLabel(p.category)}</span>
        {p.recommended && <span className={`${BADGE} bg-success-bg text-success-ink`}>おすすめ</span>}
        <span className="ml-auto inline-flex items-center gap-1.5">
          {tools}
          <PaperCardButton paperId={p.id} />
        </span>
      </div>

      <h2 className="max-w-[46ch] font-serif text-[1.5rem] leading-[1.3] text-balance font-bold tracking-[-0.01em]">
        <a
          href={p.url}
          target="_blank"
          rel="noopener noreferrer"
          className="text-ink no-underline hover:text-accent hover:underline"
        >
          {p.title}
        </a>
      </h2>
      {p.authors && <p className="mt-1.5 text-[0.86rem] text-ink2">{p.authors}</p>}

      <div className="mt-2 flex flex-wrap gap-x-3.5 gap-y-1 text-[0.8rem] text-ink2">
        <Meta k="年">{p.year ?? "—"}</Meta>
        <Meta k="掲載誌">{p.venue || "—"}</Meta>
        <Meta k="被引用">{p.citedByCount ?? "—"}</Meta>
        <Meta k="優先度">{totalPriority(p) ?? "—"}</Meta>
        {p.fwci ? (
          <Meta k="分野平均比" title="FWCI（同じ分野・年・種類の論文と比べた引用の多さ。1.0 が平均）">
            {p.fwci.toFixed(1)}×
          </Meta>
        ) : null}
        {p.countries?.length ? (
          <Meta k="所属国" title="著者の所属機関がある国（OpenAlex の情報）">
            {countryNames(p.countries)}
          </Meta>
        ) : null}
      </div>
      <div className="mt-2.5 flex flex-wrap gap-1.5">
        <span
          title={p.venueVerdict.help}
          className={`inline-flex cursor-help items-baseline gap-[7px] rounded-card-sm border px-[11px] py-[3px] text-[0.72rem] font-bold ${TIER_CLS[p.venueVerdict.tier]}`}
        >
          {p.venueVerdict.label}
          <span className="text-[0.68rem] font-normal opacity-85">{p.venueVerdict.reason}</span>
        </span>
        <Flags flags={p.qualityFlags} />
      </div>
      {p.affinity && (
        <section className="mt-4 max-w-[74ch] border-t border-border pt-4">
          <h3 className="text-[0.8rem] font-bold text-ink3">文献庫とのつながり（優先度に +{p.affinity.points}）</h3>
          <ul className="mt-1.5 space-y-1.5 text-[0.86rem] leading-[1.6] text-ink2">
            {p.affinity.reasons.map((r) => (
              <li key={r.kind}>
                <span className="font-semibold text-ink">{reasonText(r)}</span>
                {"titles" in r && (
                  <span className="block text-[0.8rem] text-ink3">
                    {r.titles.map((t) => `「${t}」`).join("")}
                    {r.n > r.titles.length && ` ほか ${r.n - r.titles.length} 本`}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {abstract && (
        <section className="mt-4 max-w-[74ch] border-t border-border pt-4">
          <h3 className="text-[0.8rem] font-bold text-ink3">要旨{abstractJa ? "（日本語訳）" : ""}</h3>
          <p className="mt-1.5 text-[0.92rem] leading-[1.9] whitespace-pre-line text-ink">{abstractJa || abstract}</p>
          {abstractJa && (
            <details className="mt-3">
              <summary className="cursor-pointer text-[0.8rem] font-semibold text-ink2 hover:text-accent">原文を読む</summary>
              <p className="mt-1.5 text-[0.86rem] leading-[1.75] text-ink2">{abstract}</p>
            </details>
          )}
        </section>
      )}

      {p.memo && (
        <section className="mt-5 max-w-[74ch]">
          <h3 className="mb-1 text-[0.8rem] font-bold text-ink3">これまでのメモ</h3>
          <p className="text-[0.88rem] leading-[1.7] whitespace-pre-wrap text-ink2">{p.memo}</p>
        </section>
      )}

      {shelf && <div className="mt-5 border-t border-border pt-2">{shelf}</div>}

      <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-[0.84rem]">
        <a className="font-semibold text-accent" href={p.url} target="_blank" rel="noopener noreferrer">
          掲載ページを開く
        </a>
        {p.extra.map((e) => (
          <a key={e.url} className="font-semibold text-accent" href={e.url} target="_blank" rel="noopener noreferrer">
            {e.label}
          </a>
        ))}
      </div>
      </div>

      <div className="sticky bottom-0 rounded-b-card border-t border-border bg-surface px-5 py-3 sm:px-7">
        <textarea
          value={draft}
          onChange={(e) => onDraft(e.target.value)}
          placeholder={placeholder}
          rows={1}
          aria-label="メモ"
          className="w-full resize-none field-sizing-content max-h-40 block rounded-card-sm border border-border bg-surface2 px-3 py-2 text-[0.9rem] leading-[1.6] text-ink outline-none focus:border-accent"
        />
        {draftKept && draft.trim() !== "" && (
          <p className="mt-1.5 text-[0.76rem] text-ink3">下書きを残しています。下のボタンを押すと、メモに入ります。</p>
        )}
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          {actionsFor(p.status).map((a) => (
            <ActionButton key={a.label} a={a} onClick={() => onAction(a)} />
          ))}
          {p.status !== "new" && draft.trim() !== "" && (
            <ActionButton a={MEMO_ONLY} onClick={() => onAction(MEMO_ONLY)} />
          )}
        </div>
        {error && (
          <p role="alert" className="mt-2 text-[0.82rem] text-danger">
            {error}
          </p>
        )}
      </div>
    </article>
  );
}

/** 論文の詳細で使う操作のボタン。キーボードの数字を右に添える */
export function ActionButton({ a, onClick }: { a: PaperAction; onClick: () => void }) {
  return (
    <Button variant={a.tone} size="lg" className={a.tone === "text" ? "text-[0.84rem]" : undefined} onClick={onClick}>
      {a.label}
      {a.key && <span className="text-[0.74rem] font-normal opacity-55">{a.key}</span>}
    </Button>
  );
}

function Meta({ k, title, children }: { k: string; title?: string; children: ReactNode }) {
  return (
    <span title={title}>
      <span className="mr-1 text-ink3">{k}</span>
      {children}
    </span>
  );
}

function Flags({ flags }: { flags: string[] }) {
  // preprint は「査読なし」バッジと同義なので二重に出さない
  return (
    <>
      {flags
        .filter((f) => f !== "preprint")
        .map((f) => {
          const info = FLAG_INFO[f];
          if (!info) {
            return (
              <span key={f} className={`${BADGE} bg-accent-soft text-accent`}>
                {f}
              </span>
            );
          }
          return (
            <span
              key={f}
              title={info.why}
              className={`${BADGE} cursor-help border-b border-dotted ${
                info.warn ? "bg-status-rejected-bg text-status-rejected-ink" : "bg-accent-soft text-accent"
              }`}
            >
              {info.label}
            </span>
          );
        })}
    </>
  );
}
