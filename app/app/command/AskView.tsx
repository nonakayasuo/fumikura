"use client";

import type { AskAnswer, AskPartial, Screen } from "@fumikura/papers/ask/ask";
import { Command } from "cmdk";
import type { ReactNode } from "react";
import type { CommandIndex } from "./actions";

export type Asked = { question: string; busy: boolean; partial?: AskPartial; answer?: AskAnswer; error?: string };

const HREF: Record<Screen, string> = { papers: "/", network: "/network", jobs: "/jobs", settings: "/settings", welcome: "/welcome" };

/** 「AI に聞く」の答え。挙がった論文と画面は、検索の結果と同じように ↑ ↓ と Enter で開ける */
export function AskView({
  asked,
  papers,
  renderPaper,
  renderScreen,
}: {
  asked: Asked;
  papers: CommandIndex["papers"];
  renderPaper: (p: CommandIndex["papers"][number], why: string) => ReactNode;
  renderScreen: (href: string) => ReactNode;
}) {
  const a = asked.answer;
  const found = ((a ?? asked.partial)?.papers ?? []).flatMap((x) => {
    const p = papers.find((y) => y.id === x.id);
    return p ? [{ p, why: x.why }] : [];
  });
  // 論文が挙がっていれば、論文の画面はそこから開ける
  const screens = (a?.screens ?? []).filter((x) => x !== "papers" || found.length === 0);
  return (
    <>
      <div className="px-2.5 pt-2.5 pb-2" aria-live="polite" aria-busy={asked.busy}>
        <p className="text-[0.84rem] font-bold text-ink2">{asked.question}</p>
        {asked.busy && !asked.partial?.text && <p className="mt-1.5 animate-pulse text-[0.88rem] text-ink3">考えています…</p>}
        {asked.busy && asked.partial?.text && (
          <p className="mt-1.5 text-[0.9rem] leading-[1.85] whitespace-pre-line text-ink">
            {asked.partial.text}
            <span className="ml-1 inline-block h-[1em] w-[2px] animate-pulse bg-ink3 align-[-0.15em]" aria-hidden />
          </p>
        )}
        {asked.error && <p className="mt-1.5 text-[0.88rem] leading-[1.7] text-warn-ink">{asked.error}</p>}
        {a && (
          <>
            <p className="mt-1.5 text-[0.9rem] leading-[1.85] whitespace-pre-line text-ink">{a.text}</p>
            <p className="mt-1.5 text-[0.76rem] leading-[1.6] text-ink3">
              {found.length > 0 ? "タイトルや要旨だけを見た AI の答えです。本文は読んでいません。" : "AI の答えです。間違うことがあります。"}
              {a.omitted > 0 && ` 論文が多いため、${a.sent} 本だけを見ました（残り ${a.omitted} 本は見ていません）。`}
              {a.guide.length > 0 && (
                <>
                  {" "}使い方ガイド：
                  {a.guide.map((g, i) => (
                    <span key={g.href}>
                      {i > 0 && "、"}
                      <a href={g.href} target="_blank" rel="noopener noreferrer" className="font-semibold text-accent">
                        {g.title}
                      </a>
                    </span>
                  ))}
                </>
              )}
            </p>
          </>
        )}
      </div>
      {found.length > 0 && <Command.Group heading="論文">{found.map((x) => renderPaper(x.p, x.why))}</Command.Group>}
      {screens.length > 0 && <Command.Group heading="画面">{screens.map((s) => renderScreen(HREF[s]))}</Command.Group>}
    </>
  );
}
