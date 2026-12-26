// 候補（未処理の論文）の参考文献・著者を OpenAlex から引き、文献庫とのつながりの点を付ける（docs/library-design.md §5）。
// DOI で 50 本ずつまとめて引く。DOI の無い論文は題名で 1 本ずつ探すことになり、無料枠を 10 倍使うので引かない（点が付かないだけ）

import { affinityScorer } from "../network/affinity.js";
import { getJson, loadWorks, q, SELECT, toWork } from "../network/fetch.js";
import { networkPapers, networkTargets, type Work } from "../network/graph.js";
import { rejectedOf } from "../network/score.js";
import { byPriority } from "../order.js";
import { PAPERS_JSON } from "../paths.js";
import { OPENALEX_ROOT } from "../sources/openalex-auth.js";
import { loadAffinity, saveAffinity, type AffinityMap } from "../store/affinity.js";
import { loadPapersFile } from "../store/merge.js";
import type { Paper } from "../types.js";
import { doiKey } from "../filter/relevance.js";

const CHUNK = 50;
/** 1 回の収集で引く候補の上限（優先度の高い順） */
const MAX_CANDIDATES = 200;

function doiOf(p: Paper): string | null {
  const arxiv = p.url?.match(/arxiv\.org\/abs\/(\d{4}\.\d{4,5})/)?.[1];
  const doi = doiKey(p.doi) || (arxiv ? `10.48550/arxiv.${arxiv}` : null);
  // カンマと縦棒は、OpenAlex の絞り込みで区切りとして読まれる
  return doi && !/[,|]/.test(doi) ? doi.toLowerCase() : null;
}

/** 点を付け直す。問い合わせに失敗した候補は、前に付けた点を残す */
export async function updateAffinity(log: (s: string) => void = console.log): Promise<AffinityMap> {
  const { papers } = loadPapersFile(PAPERS_JSON);
  const works = loadWorks();
  const targets = networkTargets(papers, works);
  const score = affinityScorer(networkPapers(targets, works), works, rejectedOf(papers));
  if (!score) {
    saveAffinity({});
    log(`[affinity] 採用・読了がまだ少ない（${targets.length} 本）ので、つながりの点は付けません`);
    return {};
  }

  const fresh = papers.filter((p) => p.status === "new");
  const before = loadAffinity();
  const out: AffinityMap = Object.fromEntries(fresh.flatMap((p) => (before[p.id] ? [[p.id, before[p.id]]] : [])));
  const asks = fresh
    .sort(byPriority)
    .flatMap((p) => {
      const doi = doiOf(p);
      return doi ? [{ id: p.id, doi }] : [];
    })
    .slice(0, MAX_CANDIDATES);
  let found = 0;
  for (let i = 0; i < asks.length; i += CHUNK) {
    const chunk = asks.slice(i, i + CHUNK);
    let got: Map<string, Work>;
    try {
      const res = await getJson(`${OPENALEX_ROOT}/works?${q({ filter: `doi:${chunk.map((a) => a.doi).join("|")}`, "per-page": String(CHUNK), select: `${SELECT},doi` })}`);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      got = new Map((res?.results ?? []).map((w: any) => [doiKey(w.doi)?.toLowerCase() ?? "", toWork(w)]));
    } catch (e) {
      log(`!! つながりの点を付けられませんでした: ${(e as Error).message}`);
      break;
    }
    for (const a of chunk) {
      const w = got.get(a.doi);
      const s = w ? score(w) : null;
      if (w) found++;
      if (s) out[a.id] = s;
      else delete out[a.id];
    }
  }
  saveAffinity(out);
  log(`[affinity] 候補 ${fresh.length} 本のうち ${found} 本を調べ、${Object.keys(out).length} 本につながりがありました`);
  return out;
}
