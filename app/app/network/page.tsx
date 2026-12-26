import { loadNetwork, staleNetworkKey } from "@fumikura/papers/network/fetch";
import { loadLibrary } from "@fumikura/papers/store/collections";
import { isDemo } from "@fumikura/shared";
import Link from "next/link";
import { Button } from "../ui/button";
import { EmptyState } from "../ui/empty-state";
import { PageHeader } from "../ui/page-header";
import { NetworkApp } from "./NetworkApp";
import { NetworkRefresh } from "./NetworkRefresh";

// 採用・却下や図の更新を再ビルドなしで反映するため毎リクエスト読み直す
export const dynamic = "force-dynamic";

export default function NetworkPage() {
  const data = loadNetwork();
  // サンプルは外部に問い合わせない
  const stale = isDemo() ? null : staleNetworkKey();
  if (!data?.papers.length) {
    return (
      <>
        <NetworkRefresh stale={stale} />
        <main className="mx-auto max-w-[1280px] px-5 pb-10">
          <PageHeader title="論文どうしのつながり" />
          {stale ? null : (
            <EmptyState
              title="採用した論文がまだありません"
              className="mt-6"
              actions={
                <Button asChild variant="primary" size="md">
                  <Link href="/">論文を選ぶ</Link>
                </Button>
              }
            >
              論文を「採用」にすると、参考文献・著者・所属のつながりを OpenAlex で調べて、図にします。
            </EmptyState>
          )}
        </main>
      </>
    );
  }
  // コレクションごとに図を絞れるように、論文 → コレクションの対応を渡す
  const lib = loadLibrary();
  const membership: Record<string, string[]> = {};
  for (const [id, it] of Object.entries(lib.items)) if (it.collections?.length) membership[id] = it.collections;
  return (
    <>
      <NetworkRefresh stale={stale} />
      <NetworkApp data={data} collections={lib.collections} membership={membership} />
    </>
  );
}
