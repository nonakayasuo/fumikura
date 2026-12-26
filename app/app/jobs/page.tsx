import { jobsView } from "@fumikura/jobs/launch";
import { PageHeader } from "../ui/page-header";
import { JobsApp } from "./JobsApp";

// 仕事の状態は動いているあいだに変わるので、毎リクエスト読む
export const dynamic = "force-dynamic";

export default function JobsPage() {
  return (
    <main className="mx-auto max-w-[1280px] px-5 pb-16">
      <PageHeader
        title="収集"
        lead="論文の候補を集めます。今すぐ実行するほか、曜日と時刻を決めて定期実行もできます。定期実行は Fumikura の起動中に動き、スリープなどで逃した回は、次に使うときに一度だけ実行します。"
      />
      <JobsApp initial={jobsView()} />
    </main>
  );
}
