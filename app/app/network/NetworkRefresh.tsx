"use client";

import { LoaderCircle, RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { Button } from "../ui/button";
import { refreshNetworkAction } from "./actions";

/**
 * 図が採用・読了の論文とずれていたら、開いたときに自動で作り直す。
 * stale は論文の組を表す文字列。同じ組で失敗したときは自動ではやり直さず、ボタンを出す
 */
export function NetworkRefresh({ stale }: { stale: string | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [problem, setProblem] = useState<string | null>(null);
  const tried = useRef<string | null>(null);

  const run = useCallback(() => {
    setProblem(null);
    start(async () => {
      try {
        const r = await refreshNetworkAction();
        setProblem(r.ok ? null : r.message);
      } catch {
        setProblem("図を更新できませんでした。時間をおいてやり直してください");
      }
      router.refresh();
    });
  }, [router]);

  useEffect(() => {
    if (!stale || tried.current === stale) return;
    tried.current = stale;
    run();
  }, [stale, run]);

  if (!pending && !problem) return null;
  return (
    <div role="status" className="mx-auto max-w-[1280px] px-5">
      <div className="mt-4 flex flex-wrap items-center gap-3 rounded-card-sm border border-border bg-surface px-4 py-2.5 text-[0.86rem] text-ink2">
        {pending ? (
          <>
            <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
            採用した論文のつながりを調べて、図を更新しています…
          </>
        ) : (
          <>
            <span className="min-w-0 flex-1">{problem}</span>
            <Button onClick={run}>
              <RefreshCw aria-hidden />
              図を更新
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
