import type { Paper } from "../types.js";
import { doiKey, slugify } from "../filter/relevance.js";
import { normalizePaper } from "../types.js";
import { OPENALEX_ROOT, openAlexFetch } from "./openalex-auth.js";

type OpenAlexSource = {
  id?: string;
  display_name?: string;
  summary_stats?: { "2yr_mean_citedness"?: number };
};

type OpenAlexAuthor = { display_name?: string };
type OpenAlexWork = {
  id?: string;
  display_name?: string;
  publication_year?: number | null;
  doi?: string | null;
  cited_by_count?: number;
  fwci?: number | null;
  abstract_inverted_index?: Record<string, number[]> | null;
  authorships?: { author?: OpenAlexAuthor }[];
  primary_location?: {
    landing_page_url?: string | null;
    pdf_url?: string | null;
    source?: OpenAlexSource | null;
  };
  open_access?: { oa_url?: string | null };
  best_oa_location?: { pdf_url?: string | null; landing_page_url?: string | null } | null;
};

type OpenAlexResponse = { results?: OpenAlexWork[] };

/**
 * DOI で 1 本引く（文献庫への取り込み）。見つからなければ null。
 * arXiv の論文は DOI（10.48550/arXiv.xxxx）で引ける
 */
export async function fetchOpenAlexByDoi(doi: string, category: string, mailto: string): Promise<Paper | null> {
  const key = doiKey(doi);
  if (!key) return null;
  const params = mailto ? `?${new URLSearchParams({ mailto })}` : "";
  const res = await openAlexFetch(`${OPENALEX_ROOT}/works/https://doi.org/${encodeURIComponent(key)}${params}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`OpenAlex error ${res.status}: ${key}`);
  return mapOpenAlexWork((await res.json()) as OpenAlexWork, category, new Date().toISOString());
}

function decodeAbstract(index: Record<string, number[]> | null | undefined): string | null {
  if (!index) return null;
  const pairs: [number, string][] = [];
  for (const [word, positions] of Object.entries(index)) {
    for (const pos of positions) pairs.push([pos, word]);
  }
  pairs.sort((a, b) => a[0] - b[0]);
  return pairs.map(([, w]) => w).join(" ") || null;
}

function formatAuthors(authorships: OpenAlexWork["authorships"]): string | null {
  const names = (authorships ?? [])
    .map((a) => a.author?.display_name)
    .filter(Boolean) as string[];
  if (!names.length) return null;
  if (names.length <= 3) return names.join(", ");
  return `${names.slice(0, 3).join(", ")} 他`;
}

function pickUrl(work: OpenAlexWork): string {
  return (
    work.primary_location?.landing_page_url ??
    work.open_access?.oa_url ??
    work.primary_location?.pdf_url ??
    work.doi ??
    work.id ??
    ""
  );
}

/** オープンアクセスで読める版の場所。PDF そのものを優先し、無ければ OA の版のページ */
export function pickOaUrl(work: Pick<OpenAlexWork, "open_access" | "best_oa_location">): string | null {
  return work.best_oa_location?.pdf_url || work.open_access?.oa_url || null;
}

export function mapOpenAlexWork(work: OpenAlexWork, category: string, collectedAt: string): Paper {
  const title = work.display_name ?? "Untitled";
  const doi = work.doi ? doiKey(work.doi) : null;
  const id = doi ? `doi-${doi.replace(/[^a-z0-9]/gi, "-")}` : `openalex-${slugify(title)}`;
  const source = work.primary_location?.source;

  return normalizePaper({
    id,
    category,
    year: work.publication_year ?? null,
    title,
    authors: formatAuthors(work.authorships),
    url: pickUrl(work),
    doi,
    abstract: decodeAbstract(work.abstract_inverted_index),
    source: "openalex",
    status: "new",
    collectedAt,
    memo: null,
    extra: [],
    venue: source?.display_name ?? null,
    citedByCount: work.cited_by_count ?? null,
    fwci: work.fwci ?? null,
    journalCitedness: source?.summary_stats?.["2yr_mean_citedness"] ?? null,
    oaUrl: pickOaUrl(work),
  });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * 429（レート制限）と 5xx は一時的な失敗なので待って作り直す。
 * ここで諦めると collect 全体が落ちて、それまでの取得結果ごと失われる。
 */
async function fetchWithRetry(url: string, label: string, attempts = 4): Promise<Response> {
  let lastStatus = 0;
  for (let i = 0; i < attempts; i++) {
    const res = await openAlexFetch(url);
    if (res.ok) return res;
    lastStatus = res.status;
    if (res.status !== 429 && res.status < 500) break;
    const waitMs = 2000 * 2 ** i;
    console.warn(`[collect] ${lastStatus} for "${label}" — ${waitMs}ms 待って再試行 (${i + 1}/${attempts})`);
    await sleep(waitMs);
  }
  throw new Error(`OpenAlex error ${lastStatus}`);
}

/**
 * 題名と要旨に検索語がある論文を、関連度の順に取る。
 *
 * 以前は本文まで探して（search）被引用数の順に取っていたので、本文のどこかに語が出るだけの有名な論文が上を占めた。
 * 2026-12-26 に 8 分野の検索語で比べると、題名か要旨に検索語がすべてある論文は、上位 10 本のうち平均 0.6 本 → 10 本になった（docs/papers.md）。
 */
export async function fetchOpenAlex(
  query: string,
  category: string,
  opts: {
    perPage: number;
    fromDate: string;
    mailto: string;
    /** 例: ["article","review"] を渡すと preprint が落ちる */
    types?: string[];
    /** 例: ["journal","conference"] を渡すとリポジトリ収載が落ちる */
    sourceTypes?: string[];
    /** 何ページ目か（1 から） */
    page?: number;
  },
): Promise<Paper[]> {
  const filters = [`from_publication_date:${opts.fromDate}`];
  if (opts.types?.length) filters.push(`type:${opts.types.join("|")}`);
  if (opts.sourceTypes?.length) {
    filters.push(`primary_location.source.type:${opts.sourceTypes.join("|")}`);
  }
  // 検索語はカンマを含んでもよいように最後に置く
  filters.push(`title_and_abstract.search:${query}`);

  const params = new URLSearchParams({
    sort: "relevance_score:desc",
    per_page: String(opts.perPage),
    page: String(opts.page ?? 1),
    ...(opts.mailto ? { mailto: opts.mailto } : {}),
    filter: filters.join(","),
  });

  const url = `${OPENALEX_ROOT}/works?${params}`;
  const res = await fetchWithRetry(url, query);

  const data = (await res.json()) as OpenAlexResponse;
  const now = new Date().toISOString();

  return (data.results ?? []).map((work) => mapOpenAlexWork(work, category, now));
}

/** OpenAlex での arXiv の ID（掲載元） */
const ARXIV_SOURCE = "S4306400194";

/**
 * arXiv の論文を OpenAlex から取る。arXiv の検索が断られたときの代わり。
 *
 * arXiv はサーバーが混むと、回数を守っていても検索を 429 で断る（2026-12-27 に確認。ID を指定した取得は通る）。
 * arXiv から取ったときと同じ ID・掲載誌にそろえ、同じ論文が 2 本にならないようにする。
 * arXiv の分野（cs.SI など）では絞れないので、関連度の判定に任せる。
 */
export async function fetchArxivViaOpenAlex(query: string, category: string, opts: { maxResults: number; fromDate: string; mailto: string }): Promise<Paper[]> {
  const params = new URLSearchParams({
    sort: "publication_date:desc",
    per_page: String(opts.maxResults),
    ...(opts.mailto ? { mailto: opts.mailto } : {}),
    filter: `primary_location.source.id:${ARXIV_SOURCE},from_publication_date:${opts.fromDate},title_and_abstract.search:${query}`,
  });
  const res = await fetchWithRetry(`${OPENALEX_ROOT}/works?${params}`, query);
  const now = new Date().toISOString();
  return ((await res.json()) as OpenAlexResponse).results?.map((w) => asArxivPaper(mapOpenAlexWork(w, category, now))) ?? [];
}

/** OpenAlex から取った arXiv の論文を、arXiv から取ったときと同じ形にする */
export function asArxivPaper(p: Paper): Paper {
  const id = p.doi?.match(/^10\.48550\/arxiv\.(.+)$/)?.[1]?.replace(/v\d+$/, "");
  return id ? { ...p, id: `arxiv-${id}`, doi: null, url: `https://arxiv.org/abs/${id}`, source: "arxiv", venue: "arXiv" } : p;
}
