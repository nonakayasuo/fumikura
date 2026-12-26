"use client";

import { useTransition } from "react";
import { Button } from "./ui/button";
import { endDemoAction } from "./welcome/actions";

/** サンプルデータを見ているあいだ、どの画面にも出す */
export function DemoBanner() {
  const [pending, start] = useTransition();
  return (
    <div role="status" className="border-b border-warn-border bg-warn-bg">
      <div className="mx-auto flex max-w-[1280px] flex-wrap items-center gap-x-4 gap-y-1 px-5 py-1.5 text-[0.82rem] text-warn-ink">
        <span className="font-semibold">サンプルを表示しています。</span>
        <span>内容はすべて架空です。外部への問い合わせはせず、自分のデータも変わりません。</span>
        <Button size="sm" className="ml-auto" onClick={() => start(() => endDemoAction())} disabled={pending}>
          サンプルを閉じる
        </Button>
      </div>
    </div>
  );
}
