"use client";

import type { NetworkFile } from "@fumikura/papers/network/graph";
import { commonOf, scoreAuthors, scoreCommon, scoreVenues, type Counts, type RejectedPaper, type Scored } from "@fumikura/papers/network/score";
import { BellPlus, Check, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { addCommonAction, followFromNetworkAction } from "../actions";
import { Button } from "../ui/button";

export type FollowRef = { kind: "author" | "venue"; id: string; name: string };

const STEP = 10;
const breakdown = (c: Counts) => [c.reviewed ? `読了 ${c.reviewed} 本` : "", c.queued ? `採用 ${c.queued} 本` : "", c.rejected ? `却下 ${c.rejected} 本` : ""].filter(Boolean).join("・");

/** 採用・読了した論文から付けた点数で、次に読む文献と、よく読む著者・掲載誌を並べる（点数の付け方は papers/network/score.ts） */
export function NextReads({
  data,
  knownTitles,
  rejected,
  follows,
  labelOf,
  onPick,
}: {
  data: NetworkFile;
  knownTitles: string[];
  rejected: RejectedPaper[];
  follows: FollowRef[];
  labelOf: (paperId: string) => string;
  onPick: (paperId: string) => void;
}) {
  const reads = useMemo(() => scoreCommon(commonOf(data), data.papers, knownTitles), [data, knownTitles]);
  const authors = useMemo(() => scoreAuthors(data.papers, rejected), [data, rejected]);
  const venues = useMemo(() => scoreVenues(data.papers, rejected), [data, rejected]);
  const [shown, setShown] = useState(STEP);
  const [added, setAdded] = useState<Set<string>>(new Set());
  const [following, setFollowing] = useState(() => new Set(follows.map((f) => (f.kind === "author" ? `author:${f.id}` : `venue:${f.name.trim().toLowerCase()}`))));
  const [busy, setBusy] = useState<Set<string>>(new Set());

  const run = async (key: string, f: () => Promise<void>) => {
    setBusy((b) => new Set(b).add(key));
    try {
      await f();
    } catch (e) {
      toast.error(`保存できませんでした（${(e as Error).message}）`);
    } finally {
      setBusy((b) => {
        const n = new Set(b);
        n.delete(key);
        return n;
      });
    }
  };

  const add = (id: string) =>
    run(id, async () => {
      const r = await addCommonAction(id);
      if (!r.ok) {
        toast.error(r.message);
        return;
      }
      setAdded((s) => new Set(s).add(id));
      toast.success(`${r.value}。次に「つながり」を開いたときに、図にも入ります`);
    });

  const toggle = (kind: "author" | "venue", s: Scored) => {
    const key = `${kind}:${s.key}`;
    const on = !following.has(key);
    return run(key, async () => {
      const r = await followFromNetworkAction({ kind, key: s.key, name: s.name, paperId: s.papers[0] }, on);
      if (!r.ok) {
        toast.error(r.message);
        return;
      }
      setFollowing((f) => {
        const n = new Set(f);
        if (on) n.add(key);
        else n.delete(key);
        return n;
      });
      toast.success(on ? `「${s.name}」をフォローしました。次の収集から新しい論文が届きます` : `「${s.name}」のフォローを解除しました`);
    });
  };

  const Ranking = ({ kind, title, rows, empty }: { kind: "author" | "venue"; title: string; rows: Scored[]; empty: string }) => (
    <div>
      <h3 className="text-[0.92rem] font-bold">{title}</h3>
      {rows.length ? (
        <ol className="mt-1.5">
          {rows.slice(0, 8).map((s) => {
            const on = following.has(`${kind}:${s.key}`);
            // OpenAlex の ID が無い著者（名前だけで数えた人）は、フォローしても論文を引けない
            const can = kind === "venue" || /^A\d+$/.test(s.key);
            return (
              <li key={s.key} className="flex items-center gap-3 border-t border-border py-2">
                <Score n={s.score} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[0.86rem] leading-snug font-semibold">{s.name}</span>
                  <span className="block text-[0.76rem] text-ink3">{breakdown(s.counts)}</span>
                </span>
                {can ? (
                  <Button aria-pressed={on} aria-label={`${s.name}を${on ? "フォロー中（押すと解除）" : "フォロー"}`} disabled={busy.has(`${kind}:${s.key}`)} onClick={() => void toggle(kind, s)}>
                    {on ? <Check aria-hidden /> : <BellPlus aria-hidden />}
                    {on ? "フォロー中" : "フォロー"}
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="mt-1.5 text-[0.84rem] text-ink2">{empty}</p>
      )}
    </div>
  );

  return (
    <section className="mt-8">
      <h2 className="mb-1 font-serif text-xl font-bold">次に読む候補</h2>
      <p className="mb-3 max-w-[80ch] text-[0.84rem] text-ink2">
        「採用」と「読了」の論文をもとに付けた点数の高い順です。読了を 2 点、採用を 1 点と数え、著者が 6 人以上の論文は著者の点数を軽くします。自分がどれだけ読んでいるかを表す点数で、論文や著者の評価ではありません。
      </p>
      <div className="grid gap-x-12 gap-y-7 md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div>
          <h3 className="text-[0.92rem] font-bold">
            文献庫にない、よく引用している文献{reads.length ? <span className="ml-2 font-normal text-ink2 tabular-nums">{reads.length}本</span> : null}
          </h3>
          {reads.length ? (
            <ol className="mt-1.5">
              {reads.slice(0, shown).map((r) => (
                <li key={r.id} className="flex flex-wrap items-start justify-end gap-x-3 gap-y-1.5 border-t border-border py-2.5 sm:flex-nowrap">
                  <Score n={r.score} />
                  <div className="min-w-0 flex-1 basis-[calc(100%-4rem)] sm:basis-0">
                    <a href={`https://openalex.org/${r.id}`} target="_blank" rel="noopener noreferrer" className="text-[0.9rem] leading-snug font-semibold text-ink hover:text-accent">
                      {r.title}
                    </a>
                    <p className="mt-0.5 text-[0.78rem] text-ink2">
                      {r.label}
                      <span className="ml-2 text-ink3">{breakdown(r.counts)}が引用：</span>
                      {r.by.slice(0, 3).map((id, i) => (
                        <span key={id} className="inline-block">
                          <button type="button" onClick={() => onPick(id)} className="cursor-pointer hover:text-accent hover:underline">
                            {labelOf(id)}
                          </button>
                          {i < Math.min(3, r.by.length) - 1 ? "、" : ""}
                        </span>
                      ))}
                      {r.by.length > 3 ? ` ほか ${r.by.length - 3} 本` : ""}
                    </p>
                  </div>
                  <Button disabled={busy.has(r.id) || added.has(r.id)} aria-label={`「${r.title}」を文献庫に追加`} onClick={() => void add(r.id)}>
                    {added.has(r.id) ? <Check aria-hidden /> : <Plus aria-hidden />}
                    {added.has(r.id) ? "追加しました" : "文献庫に追加"}
                  </Button>
                </li>
              ))}
            </ol>
          ) : (
            <p className="mt-1.5 text-[0.84rem] text-ink2">2 本以上の論文が引用している文献が、まだありません。「採用」が増えると、ここに並びます。</p>
          )}
          {reads.length > shown ? (
            <Button variant="text" className="mt-1" onClick={() => setShown((n) => n + STEP)}>
              さらに {Math.min(STEP, reads.length - shown)} 本を表示
            </Button>
          ) : null}
        </div>
        <div className="grid content-start gap-y-6">
          <Ranking kind="venue" title="よく読む掲載誌" rows={venues} empty="2 本以上読んでいる掲載誌が、まだありません。" />
          <Ranking kind="author" title="よく読む著者" rows={authors} empty="点数の付く著者が、まだいません。同じ著者の論文が 2 本以上になると並びます（著者が数百人いる論文だけの人は除きます）。" />
        </div>
      </div>
    </section>
  );
}

function Score({ n }: { n: number }) {
  return (
    <span className="w-12 flex-none text-right font-serif whitespace-nowrap text-[1.15rem] leading-tight font-bold tabular-nums">
      {n}
      <span className="ml-0.5 text-[0.68rem] font-normal text-ink3">点</span>
    </span>
  );
}
