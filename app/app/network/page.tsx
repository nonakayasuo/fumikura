import { loadNetwork, staleNetworkKey } from "@fumikura/papers/network/fetch";
import { PAPERS_JSON } from "@fumikura/papers/paths";
import { loadLibrary } from "@fumikura/papers/store/collections";
import { loadFollows } from "@fumikura/papers/store/follows";
import { loadPapersFile } from "@fumikura/papers/store/merge";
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
  // 「次に読む候補」から手元にある論文を除き、却下を点数に入れるために渡す。未処理の論文は、まだ決めていないので候補に残す
  const mine = loadPapersFile(PAPERS_JSON).papers;
  const knownTitles = mine.filter((p) => p.status !== "new").map((p) => p.title);
  const rejected = mine
    .filter((p) => p.status === "rejected")
    .map((p) => ({ venue: p.venue ?? null, authors: (p.authors ?? "").replace(/\s*他$/, "").split(/,|、/).map((s) => s.trim()).filter(Boolean) }));
  const follows = loadFollows().map((f) => ({ kind: f.kind, id: f.id, name: f.name }));
  return (
    <>
      <NetworkRefresh stale={stale} />
      <NetworkApp data={data} collections={lib.collections} membership={membership} knownTitles={knownTitles} rejected={rejected} follows={follows} />
    </>
  );
}
