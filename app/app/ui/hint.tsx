"use client";

import { Popover } from "radix-ui";
import { useRef, useState, type ReactNode } from "react";

/**
 * 用語の説明。カーソルを乗せるか、クリックすると出る。
 * title 属性は出るまでに時間がかかり、クリックやタッチでは出ないので使わない
 */
export function Hint({ text, className, children }: { text: string; className?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Anchor asChild>
        <button
          ref={trigger}
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(true)}
          onPointerEnter={(e) => e.pointerType === "mouse" && setOpen(true)}
          onPointerLeave={(e) => e.pointerType === "mouse" && setOpen(false)}
          className={`cursor-pointer text-left outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${className ?? ""}`}
        >
          {children}
        </button>
      </Popover.Anchor>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={6}
          aria-label="説明"
          // 開いても選択中の場所を動かさない（j / k・1 / 2 / 3 をそのまま使えるように）
          onOpenAutoFocus={(e) => e.preventDefault()}
          onCloseAutoFocus={(e) => e.preventDefault()}
          // 言葉そのものを押したときは、外側を押した扱いにしない（乗せて出た説明が、クリックで閉じてしまう）
          onInteractOutside={(e) => trigger.current?.contains(e.target as Node) && e.preventDefault()}
          className="z-50 max-w-[min(340px,calc(100vw-2rem))] rounded-card border border-border bg-surface px-3.5 py-2.5 text-[0.82rem] leading-[1.7] text-ink2 shadow-card-lg outline-none"
        >
          {text}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
