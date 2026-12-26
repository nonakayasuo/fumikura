import fs from "node:fs";
import * as yaml from "js-yaml";
import type { CollectorConfig, GuardrailsConfig } from "./types.js";
import { CONFIG_YAML, GUARDRAILS_YAML } from "./paths.js";

export function loadConfig(): CollectorConfig {
  return parseConfig(fs.readFileSync(CONFIG_YAML, "utf8"));
}

const QUERY_FIELDS = ["openalex", "arxiv", "pubmed", "crossref", "semanticscholar"] as const;

/** 検索語の欄を一覧にそろえる。一覧にせず 1 語だけ書いてあれば、その 1 語として扱う（そのままだと 1 文字ずつ探してしまう） */
function terms(v: unknown): string[] {
  return (Array.isArray(v) ? v : [v]).filter((x): x is string => typeof x === "string" && x.trim() !== "");
}

/** papers.yaml を読む。画面の設定は空の検索語の欄を書かないので、無い openalex・arxiv は空の一覧として扱う */
export function parseConfig(raw: string): CollectorConfig {
  const config = yaml.load(raw) as CollectorConfig;
  const queries = Object.entries(config.queries ?? {}).map(([id, q]) => {
    const lists = Object.fromEntries(QUERY_FIELDS.filter((k) => q?.[k] != null).map((k) => [k, terms(q[k])]));
    return [id, { ...q, openalex: [], arxiv: [], ...lists }];
  });
  return { ...config, queries: Object.fromEntries(queries) };
}

const DEFAULT_GUARDRAILS: GuardrailsConfig = {
  enrich: {
    title_similarity_min: 0.85,
    arxiv_year_tolerance: 1,
    year_hint_tolerance: 0,
    prefer_doi: true,
  },
  metrics: {
    max_fwci: 50,
    max_cited_by: 500,
    max_priority_score: 200,
  },
  preprint: {
    sources: ["arxiv"],
    recency_weight: 1.0,
    relevance_weight: 1.0,
  },
  recommendation: {
    preprint_max_in_top_percent: 5,
    require_valid_enrich: false,
  },
  blocklist: {
    ids: [],
    title_patterns: [],
  },
  venues: { notable: [] },
};

export function loadGuardrails(): GuardrailsConfig {
  if (!fs.existsSync(GUARDRAILS_YAML)) return DEFAULT_GUARDRAILS;
  const raw = fs.readFileSync(GUARDRAILS_YAML, "utf8");
  const loaded = yaml.load(raw) as Partial<GuardrailsConfig>;
  return {
    enrich: { ...DEFAULT_GUARDRAILS.enrich, ...loaded.enrich },
    metrics: { ...DEFAULT_GUARDRAILS.metrics, ...loaded.metrics },
    preprint: { ...DEFAULT_GUARDRAILS.preprint, ...loaded.preprint },
    recommendation: {
      ...DEFAULT_GUARDRAILS.recommendation,
      ...loaded.recommendation,
    },
    blocklist: { ...DEFAULT_GUARDRAILS.blocklist, ...loaded.blocklist },
    venues: { notable: loaded.venues?.notable ?? DEFAULT_GUARDRAILS.venues?.notable ?? [] },
  };
}

/** 論文の検索語が 1 つでも書いてあるか（収集元を使うかどうかは問わない） */
export function hasPaperQueries(cfg: Pick<CollectorConfig, "queries">): boolean {
  return Object.values(cfg.queries ?? {}).some((q) => QUERY_FIELDS.some((k) => (q?.[k]?.length ?? 0) > 0));
}

/** 使う収集元に、探す語が 1 つでもあるか。無いまま集めると、どこにも問い合わせずに「0 本」で終わる */
export function hasActiveQueries(cfg: Pick<CollectorConfig, "queries" | "sources">): boolean {
  const s = cfg.sources;
  // OpenAlex はいつも使う。arXiv は切っていなければ使う。ほかは入れたときだけ
  const on = { openalex: true, arxiv: s?.arxiv?.enabled !== false, pubmed: !!s?.pubmed?.enabled, crossref: !!s?.crossref?.enabled, semanticscholar: !!s?.semanticscholar?.enabled };
  return Object.values(cfg.queries ?? {}).some((q) => QUERY_FIELDS.some((k) => on[k] && (q?.[k]?.length ?? 0) > 0));
}
