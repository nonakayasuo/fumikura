import type { Metadata } from "next";
import { DM_Sans, Source_Serif_4, Zen_Old_Mincho } from "next/font/google";
import { CategoryLabelsProvider } from "./CategoryLabels";
import { loadCategoryInfo } from "./categories";
import { isDemo } from "@fumikura/shared";
import { CommandPalette } from "./command/CommandPalette";
import { DemoBanner } from "./DemoBanner";
import { ResearchTabs } from "./ResearchTabs";
import { Providers } from "./ui/Providers";
import { THEME_SCRIPT } from "./ui/theme-toggle";
import "./globals.css";

const dmSans = DM_Sans({
  subsets: ["latin"],
  weight: ["400", "600", "700"],
  variable: "--font-dm-sans",
  display: "swap",
});

const sourceSerif = Source_Serif_4({
  subsets: ["latin"],
  weight: ["500", "700"],
  variable: "--font-source-serif",
  display: "swap",
});

// 和文の見出し。字形は使う分だけ読み込まれる（preload すると百を超えるファイルを先読みしてしまう）
const zenMincho = Zen_Old_Mincho({
  weight: ["700"],
  variable: "--font-zen-mincho",
  display: "swap",
  preload: false,
});

// 分類名（papers.yaml）の変更を再起動なしで反映するため毎リクエスト読む
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Fumikura",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ja" className={`${dmSans.variable} ${sourceSerif.variable} ${zenMincho.variable}`} suppressHydrationWarning>
      <head>
        {/* 夜の配色を最初の描画より前に決める（白く光らせない）。html の class が変わるので suppressHydrationWarning を付けている */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      {/* 広い画面では左の柱を固定し、右だけを動かす。狭い画面では柱が上の帯になり、ページ全体が動く */}
      <body className="min-h-dvh bg-bg text-ink md:flex md:h-dvh md:overflow-hidden">
        <Providers>
          <ResearchTabs />
          <CategoryLabelsProvider value={loadCategoryInfo()}>
            <div className="min-w-0 md:flex md:h-dvh md:flex-1 md:flex-col">
              {isDemo() ? <DemoBanner /> : null}
              <div className="md:min-h-0 md:flex-1 md:overflow-y-auto">{children}</div>
            </div>
            <CommandPalette />
          </CategoryLabelsProvider>
        </Providers>
      </body>
    </html>
  );
}
