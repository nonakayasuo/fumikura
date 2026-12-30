import { isDemo } from "@fumikura/shared";
import { PageHeader } from "../ui/page-header";
import { welcomeView } from "./state";
import { WelcomeApp } from "./WelcomeApp";

// 手順の済み・未済は設定とデータから毎回読む
export const dynamic = "force-dynamic";

export default function WelcomePage() {
  return (
    <main className="mx-auto max-w-[820px] px-5 pb-16">
      <PageHeader title="Fumikura へようこそ" lead="研究テーマに合う論文を毎週集め、読みたいものを選んでためていくアプリです。研究テーマを決めれば、すぐに始められます。" />
      <WelcomeApp initial={welcomeView()} demo={isDemo()} />
    </main>
  );
}
