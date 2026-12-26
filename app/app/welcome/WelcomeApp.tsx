"use client";

import { CheckCircle2, Circle, FlaskConical, Play, Sprout } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "../ui/button";
import { cn } from "../ui/cn";
import { endDemoAction, markWelcomedAction, runFirstAction, startDemoAction } from "./actions";
import type { WelcomeStep } from "./state";

export function WelcomeApp({ steps, demo }: { steps: WelcomeStep[]; demo: boolean }) {
  const [pending, start] = useTransition();
  const router = useRouter();

  const runFirst = () =>
    start(async () => {
      const r = await runFirstAction();
      (r.ok ? toast.success : toast.error)(r.message, { id: "first-run" });
      if (r.ok) router.push("/jobs");
    });

  return (
    <div className="mt-6 grid gap-6 *:min-w-0">
      <div className="grid gap-4 md:grid-cols-2">
        <section className="flex flex-col rounded-card border border-border bg-surface p-5">
          <FlaskConical className="size-6 text-accent" aria-hidden />
          <h2 className="mt-2 font-serif text-[1.15rem] font-bold">サンプルで試す</h2>
          <p className="mt-1 flex-1 text-[0.86rem] leading-[1.75] text-ink2">
            架空の論文が入ったサンプルを開きます。API キーも設定も要りません。表示中は外部に問い合わせず、自分のデータも変わりません。
          </p>
          <div className="mt-4">
            {demo ? (
              <Button size="md" onClick={() => start(() => endDemoAction())} disabled={pending}>
                サンプルを閉じる
              </Button>
            ) : (
              <Button variant="primary" size="md" onClick={() => start(() => startDemoAction())} disabled={pending}>
                サンプルを開く
              </Button>
            )}
          </div>
        </section>
        <section className="flex flex-col rounded-card border border-border bg-surface p-5">
          <Sprout className="size-6 text-accent" aria-hidden />
          <h2 className="mt-2 font-serif text-[1.15rem] font-bold">自分のテーマで始める</h2>
          <p className="mt-1 flex-1 text-[0.86rem] leading-[1.75] text-ink2">
            下の手順で研究テーマを登録し、最初の候補を集めます。どれもあとから「設定」と「収集」で変えられます。
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="primary" size="md" onClick={runFirst} disabled={pending || demo}>
              <Play aria-hidden />
              最初の候補を集める
            </Button>
            <Button size="md" onClick={() => start(async () => {
              await markWelcomedAction();
              router.push("/");
            })} disabled={pending || demo}>
              案内を閉じる
            </Button>
          </div>
          {demo ? <p className="mt-2 text-[0.8rem] text-ink3">サンプルを閉じてから始めてください。</p> : null}
        </section>
      </div>

      <section aria-labelledby="steps" className="rounded-card border border-border bg-surface p-5">
        <h2 id="steps" className="font-serif text-[1.15rem] font-bold">
          自分のテーマで始める手順
        </h2>
        <ol className="mt-3 grid gap-3">
          {steps.map((s, i) => (
            <li key={s.key} className="flex flex-wrap gap-3 sm:flex-nowrap rounded-card-sm border border-border bg-bg p-4">
              {s.done ? <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-accent" aria-label="済み" /> : <Circle className="mt-0.5 size-5 shrink-0 text-ink3" aria-label="まだ" />}
              <div className="min-w-0 flex-1 basis-[60%]">
                <p className="font-semibold">
                  {i + 1}. {s.title}
                  {s.optional ? <span className="ml-2 text-[0.78rem] font-normal text-ink3">任意</span> : null}
                </p>
                <p className={cn("mt-0.5 text-[0.84rem] [overflow-wrap:anywhere]", s.done ? "text-ink2" : "text-ink3")}>{s.status}</p>
              </div>
              <Button asChild size="sm" className="self-center">
                <Link href={s.href}>{s.linkLabel}</Link>
              </Button>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
