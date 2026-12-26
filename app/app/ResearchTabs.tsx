"use client";

import { BookOpenText, CalendarSync, Settings, Waypoints, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ComponentProps } from "react";
import { CommandButton } from "./command/CommandButton";
import { railItem } from "./rail-item";
import { cn } from "./ui/cn";
import { ThemeToggle } from "./ui/theme-toggle";

// 論文の受信箱と文献庫、採用した論文どうしのつながりの図、論文の収集と定期実行
const TABS: { href: string; label: string; icon: LucideIcon; match: (p: string) => boolean }[] = [
  { href: "/", label: "論文", icon: BookOpenText, match: (p) => p === "/" || p.startsWith("/card") },
  { href: "/network", label: "つながり", icon: Waypoints, match: (p) => p.startsWith("/network") },
  { href: "/jobs", label: "収集", icon: CalendarSync, match: (p) => p.startsWith("/jobs") },
];

function RailLink({ active, className, ...props }: ComponentProps<typeof Link> & { active: boolean }) {
  return (
    <Link
      aria-current={active ? "page" : undefined}
      className={cn(railItem, active && "bg-white text-[#234576] hover:bg-white hover:text-[#234576]", className)}
      {...props}
    />
  );
}

/** 画面の左の柱。藍の表紙に題簽を貼り、右端を糸で綴じた和本の形。狭い画面では上の帯になる */
export function ResearchTabs() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="メイン"
      className="relative flex items-center gap-1 bg-rail px-3 py-1.5 md:h-dvh md:w-[92px] md:shrink-0 md:flex-col md:overflow-y-auto md:py-4 md:pr-[18px] md:pl-1.5"
    >
      <Link
        href="/"
        aria-label="Fumikura（論文を開く）"
        className="mb-4 hidden bg-white px-[7px] py-2.5 font-serif text-[1.05rem] leading-none font-bold tracking-[0.12em] text-[#17202c] no-underline outline-none [writing-mode:vertical-rl] hover:text-[#17202c] focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:ring-offset-2 focus-visible:ring-offset-rail md:block"
      >
        ふみくら
      </Link>
      {TABS.map((t) => (
        <RailLink key={t.href} href={t.href} active={t.match(pathname)}>
          <t.icon className="hidden sm:block" aria-hidden />
          {t.label}
        </RailLink>
      ))}
      <span className="ml-auto flex items-center gap-1 md:mt-auto md:ml-0 md:flex-col">
        <CommandButton />
        <RailLink href="/settings" active={pathname.startsWith("/settings")} aria-label="設定">
          <Settings aria-hidden />
          <span className="hidden md:inline">設定</span>
        </RailLink>
        <ThemeToggle />
      </span>
      <span aria-hidden className="binding hidden md:block" />
    </nav>
  );
}
