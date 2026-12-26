// 引用ネットワーク図の材料を OpenAlex から引く。
// 引いた結果は network-cache.json にキャッシュ、次からは新しく入った論文の分だけ問い合わせる。

import fs from "node:fs";
import { writeFileAtomic } from "@fumikura/shared";
import { normalizeTitle } from "../filter/relevance.js";
import { loadConfig } from "../config.js";
import { OPENALEX_ROOT, openAlexFetch } from "../sources/openalex-auth.js";
import { loadPapersFile } from "../store/merge.js";
import type { Paper } from "../types.js";
import { titleSimilarity } from "../validate/title-similarity.js";
import { NETWORK_CACHE_JSON, NETWORK_JSON, PAPERS_JSON } from "../paths.js";
import { buildGraph, commonRefs, DEFAULT_GRAPH_OPTIONS, MIN_COMMON, networkTargets, type GraphOptions, type NetworkFile, type RootMeta, type Work } from "./graph.js";

type Cache = { works: Record<string, Work | null>; roots: Record<string, RootMeta> };

/* eslint-disable @typescript-eslint/no-explicit-any */
type OaWork = any;

export const SELECT = "id,title,display_name,publication_year,cited_by_count,primary_location,authorships,referenced_works,primary_topic";

export function toTopic(t: OaWork): Work["topic"] {
  if (!t?.id) return null;
  return { id: shortId(t.id), name: t.display_name ?? "", subfield: t.subfield?.display_name ?? null, field: t.field?.display_name ?? null };
}

export function shortId(url: string): string {
  return url.replace(/^https?:\/\/openalex\.org\//, "");
}

export function toWork(w: OaWork): Work {
  return {
    id: shortId(w.id),
    title: w.title ?? w.display_name ?? "",
    year: w.publication_year ?? null,
    venue: w.primary_location?.source?.display_name ?? null,
    citedBy: w.cited_by_count ?? null,
    authors: (w.authorships ?? []).map((a: OaWork) => ({
      id: a.author?.id ? shortId(a.author.id) : null,
      name: a.author?.display_name ?? "",
      institutions: (a.institutions ?? [])
        .filter((i: OaWork) => i?.id)
        .map((i: OaWork) => ({ id: shortId(i.id), name: i.display_name ?? "", country: i.country_code ?? null })),
    })),
    refs: (w.referenced_works ?? []).map(shortId),
    topic: toTopic(w.primary_topic),
  };
}

/** 見つからなければ null。通信の失敗・429・認証の失敗は投げる（「見つからない」として取り置かないため） */
export async function getJson(url: string): Promise<OaWork | null> {
  let last = "";
  for (let i = 0; i < 3; i++) {
    try {
      const res = await openAlexFetch(url);
      if (res.status === 404) return null;
      if (res.ok) return await res.json();
      last = `HTTP ${res.status}`;
      if (res.status === 401 || res.status === 403) break;
    } catch (e) {
      last = (e as Error).message;
    }
    await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
  }
  throw new Error(`OpenAlex に問い合わせられませんでした（${last}）`);
}

let mailto: string | null | undefined;
export function q(params: Record<string, string>): string {
  if (mailto === undefined) mailto = loadConfig().contact_email || null;
  const mail = mailto;
  return new URLSearchParams({ ...params, ...(mail ? { mailto: mail } : {}) }).toString();
}

/** DOI → arXiv の DOI → タイトル検索（似ていれば採る）の順で探す */
export async function lookupWork(p: Paper): Promise<Work | null> {
  const dois = [p.doi, p.url?.match(/arxiv\.org\/abs\/(\d{4}\.\d{4,5})/)?.[1] ? `10.48550/arXiv.${p.url.match(/(\d{4}\.\d{4,5})/)![1]}` : null].filter(Boolean) as string[];
  for (const doi of dois) {
    const w = await getJson(`${OPENALEX_ROOT}/works/doi:${encodeURIComponent(doi.replace(/^https?:\/\/doi\.org\//, ""))}?${q({ select: SELECT })}`);
    if (w) return toWork(w);
  }
  const res = await getJson(`${OPENALEX_ROOT}/works?${q({ search: p.title.slice(0, 200), "per-page": "5", select: SELECT })}`);
  const hit = (res?.results ?? []).find((c: OaWork) => {
    const t = c.title ?? c.display_name ?? "";
    return normalizeTitle(t) === normalizeTitle(p.title) || titleSimilarity(t, p.title) >= 0.85;
  });
  return hit ? toWork(hit) : null;
}

/** 論文に当たる OpenAlex の記録（つながりの図のキャッシュにあればそれを使い、無ければ探して取り置く） */
export async function cachedWork(p: Paper): Promise<Work | null> {
  const cache = loadCache();
  if (p.id in cache.works && cache.works[p.id]) return cache.works[p.id];
  const w = await lookupWork(p);
  if (w) {
    cache.works[p.id] = w;
    writeFileAtomic(NETWORK_CACHE_JSON, `${JSON.stringify(cache, null, 1)}\n`);
  }
  return w;
}

async function fetchRootMeta(ids: string[]): Promise<RootMeta[]> {
  const out: RootMeta[] = [];
  for (let i = 0; i < ids.length; i += 50) {
    const chunk = ids.slice(i, i + 50);
    const res = await getJson(`${OPENALEX_ROOT}/works?${q({ filter: `openalex_id:${chunk.join("|")}`, "per-page": "50", select: "id,title,display_name,publication_year,authorships" })}`);
    for (const w of res?.results ?? []) {
      const first = w.authorships?.[0];
      out.push({
        id: shortId(w.id),
        title: w.title ?? w.display_name ?? "",
        year: w.publication_year ?? null,
        firstAuthor: first?.author?.display_name ?? "?",
        institution: first?.institutions?.[0]?.display_name ?? null,
      });
    }
  }
  return out;
}

function loadCache(): Cache {
  if (!fs.existsSync(NETWORK_CACHE_JSON)) return { works: {}, roots: {} };
  return JSON.parse(fs.readFileSync(NETWORK_CACHE_JSON, "utf8"));
}

/** 取り置いた OpenAlex の記録（論文の ID → 記録。OpenAlex に無いとわかった論文は null） */
export function loadWorks(): Map<string, Work | null> {
  return new Map(Object.entries(loadCache().works));
}

export async function buildNetwork(opts: { refresh?: boolean; graph?: GraphOptions; log?: (s: string) => void } = {}): Promise<NetworkFile> {
  const log = opts.log ?? ((s: string) => console.error(s));
  const graphOpts = opts.graph ?? DEFAULT_GRAPH_OPTIONS;
  const { papers } = loadPapersFile(PAPERS_JSON);
  const cache = opts.refresh ? { works: {}, roots: {} } : loadCache();

  const chosen = papers.filter((p) => p.status === "queued" || p.status === "reviewed");
  let asked = 0;
  let failed = 0;
  for (const p of chosen) {
    if (p.id in cache.works) continue;
    try {
      cache.works[p.id] = await lookupWork(p);
    } catch (e) {
      // 一時的な失敗は取り置かない。次の実行で問い合わせ直す
      failed++;
      log(`!! ${p.title.slice(0, 70)}: ${(e as Error).message}`);
      continue;
    }
    asked++;
    log(`${cache.works[p.id] ? "OK" : "--"} ${p.title.slice(0, 70)}`);
  }

  // 古いキャッシュにはトピックが無い。ID がわかっているので、トピックだけを 50 本ずつまとめて引く
  const noTopic = chosen.map((p) => cache.works[p.id]).filter((w): w is Work => !!w && w.topic === undefined);
  for (let i = 0; i < noTopic.length; i += 50) {
    const chunk = noTopic.slice(i, i + 50);
    try {
      const res = await getJson(`${OPENALEX_ROOT}/works?${q({ filter: `openalex_id:${chunk.map((w) => w.id).join("|")}`, "per-page": "50", select: "id,primary_topic" })}`);
      const got = new Map<string, Work["topic"]>((res?.results ?? []).map((r: OaWork) => [shortId(r.id), toTopic(r.primary_topic)]));
      for (const w of chunk) w.topic = got.get(w.id) ?? null;
      log(`[network] トピックを取得しました：${chunk.length} 本`);
    } catch (e) {
      failed++;
      log(`!! トピックを取得できませんでした: ${(e as Error).message}`);
    }
  }

  const works = new Map(Object.entries(cache.works));
  const targets = networkTargets(chosen, works);
  const matched = targets.flatMap((p) => (works.get(p.id) ? [{ id: p.id, refs: works.get(p.id)!.refs }] : []));
  const inSet = new Map(targets.flatMap((p) => (works.get(p.id) ? [[works.get(p.id)!.id, p.id] as [string, string]] : [])));
  const needRoots = [...commonRefs(matched, inSet, Math.min(graphOpts.minRoot, MIN_COMMON)).keys()].filter((id) => !cache.roots[id]);
  if (needRoots.length) {
    try {
      // 論文が増えると 2 本以上が引用する文献は数百本になるが、50 本ずつまとめて引くので問い合わせは数回で済む
      for (const m of await fetchRootMeta(needRoots)) cache.roots[m.id] = m;
    } catch (e) {
      failed++;
      log(`!! 共通文献のタイトルを取得できませんでした: ${(e as Error).message}`);
    }
  }

  writeFileAtomic(NETWORK_CACHE_JSON, `${JSON.stringify(cache, null, 1)}\n`);
  const graph = buildGraph(targets, works, new Map(Object.entries(cache.roots)), graphOpts);
  writeFileAtomic(NETWORK_JSON, `${JSON.stringify(graph, null, 1)}\n`);
  if (failed) log(`[network] ${failed} 件は問い合わせに失敗しました。次の実行で取得し直します`);
  log(`[network] 論文 ${graph.papers.length}（OpenAlex で見つかった ${graph.papers.filter((p) => p.matched).length}）・機関 ${graph.institutions.length}・共通文献 ${graph.roots.length}・線 ${graph.links.length}（新しく問い合わせ ${asked}）`);
  return graph;
}

/**
 * 図が「採用」「読了」の論文とずれていれば、その論文の組を表す文字列を返す（ずれていなければ null）。
 * 図は収集の最後に作るので、そのあとで採用した論文は、作り直すまで図に出ない
 */
export function staleNetworkKey(): string | null {
  const chosen = loadPapersFile(PAPERS_JSON).papers.filter((p) => p.status === "queued" || p.status === "reviewed");
  const net = loadNetwork();
  if (!chosen.length && !net?.papers.length) return null;
  const { works } = loadCache();
  const inNet = new Map((net?.papers ?? []).map((p) => [p.id, p.status]));
  // まだ調べていない・前に問い合わせに失敗した論文（調べて OpenAlex に無かったものは null で残っている）
  const unasked = chosen.some((p) => !(p.id in works));
  const targets = networkTargets(chosen, new Map(Object.entries(works)));
  const same = targets.length === inNet.size && targets.every((p) => inNet.get(p.id) === p.status);
  // common の無い古い図も、一度作り直して「次に読む候補」をそろえる
  if (net?.common && same && !unasked) return null;
  return chosen.map((p) => `${p.id}:${p.status}`).sort().join("|") || "none";
}

export function loadNetwork(): NetworkFile | null {
  if (!fs.existsSync(NETWORK_JSON)) return null;
  return JSON.parse(fs.readFileSync(NETWORK_JSON, "utf8"));
}
