import { isDemo } from "@fumikura/shared";
import { PageHeader } from "../ui/page-header";
import { welcomeSteps } from "./state";
import { WelcomeApp } from "./WelcomeApp";

// 手順の済み・未済は設定とデータから毎回読む
export const dynamic = "force-dynamic";

export default function WelcomePage() {
  return (
    <main className="mx-auto max-w-[1080px] px-5 pb-16">
      <PageHeader
        title="Fumikura へようこそ"
        lead="研究テーマに合う論文を集め、読みたいものを選んで文献庫にため、論文どうしのつながりを見渡せます。データはこのパソコンの中に保存します。"
      />
      <WelcomeApp steps={welcomeSteps()} demo={isDemo()} />
    </main>
  );
}
