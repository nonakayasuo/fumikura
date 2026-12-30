import Link from "next/link";
import { PageHeader } from "../ui/page-header";
import { settingsView } from "./view";
import { SettingsApp, type SettingsTab } from "./SettingsApp";

// .env と設定ファイルは画面の外でも変わるので、毎リクエスト読む
export const dynamic = "force-dynamic";

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab } = await searchParams;
  const initialTab: SettingsTab = tab === "theme" || tab === "data" ? tab : "keys";
  return (
    <main className="mx-auto max-w-[1280px] px-5 pb-24">
      <PageHeader
        title="設定"
        lead="API キー・研究テーマ・データの保存先を設定します。内容は .env と config/ のファイルに保存されるので、ファイルを直接編集してもかまいません。"
      />
      <p className="mt-3 text-[0.84rem]">
        <Link href="/welcome">はじめかたに沿って、順に設定する</Link>
      </p>
      <SettingsApp initial={settingsView()} initialTab={initialTab} />
    </main>
  );
}
