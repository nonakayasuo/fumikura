// 設定の画面に出す鍵の一覧と、「試す」の中身（docs/gui-design.md §2.3）。
// 試すときは、その鍵で一回だけ問い合わせる。お金がかかる問い合わせはしない。

import { keyWhere, type KeyWhere } from "./env-file.js";

export type KeyField = { name: string; label: string; secret: boolean; placeholder?: string };

export type Service = {
  id: string;
  label: string;
  /** 何に使うか。必須か任意か */
  purpose: string;
  optional: boolean;
  howto: string;
  fields: KeyField[];
};

export const SERVICES: Service[] = [
  {
    id: "openalex",
    label: "OpenAlex",
    purpose: "論文の収集に使います。なくても集められますが、共有の無料枠を使うため、混雑時は遅くなります",
    optional: true,
    howto: "https://help.openalex.org/api/authentication/",
    fields: [{ name: "OPENALEX_API_KEY", label: "API キー", secret: true }],
  },
  {
    id: "semanticscholar",
    label: "Semantic Scholar",
    purpose: "収集元に Semantic Scholar を加えたときに使います。なくても集められますが、混雑時は失敗することがあります",
    optional: true,
    howto: "https://www.semanticscholar.org/product/api#api-key-form",
    fields: [{ name: "SEMANTIC_SCHOLAR_API_KEY", label: "API キー", secret: true }],
  },
  {
    id: "ncbi",
    label: "PubMed（NCBI）",
    purpose: "収集元に PubMed を加えたときに使います。なくても集められますが、あると速くなります",
    optional: true,
    howto: "https://support.nlm.nih.gov/kbArticle/?pn=KA-05317",
    fields: [{ name: "NCBI_API_KEY", label: "API キー", secret: true }],
  },
  {
    id: "workers-ai",
    label: "Cloudflare Workers AI",
    purpose: "要旨の翻訳・本文の要点・AI への質問・研究テーマの下書きに使います（初期設定のモデル @cf/… の場合）",
    optional: true,
    howto: "https://developers.cloudflare.com/workers-ai/get-started/rest-api/",
    fields: [
      { name: "CLOUDFLARE_ACCOUNT_ID", label: "アカウント ID", secret: false },
      { name: "CLOUDFLARE_API_TOKEN", label: "API トークン（Workers AI の権限）", secret: true },
    ],
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    purpose: "関連度の判定を Jev で確かめるときと、OpenRouter のモデル（anthropic/… など）で翻訳したり本文を読んだりするときに使います",
    optional: true,
    howto: "https://openrouter.ai/keys",
    fields: [{ name: "OPENROUTER_API_KEY", label: "API キー", secret: true, placeholder: "sk-or-…" }],
  },
];

/** 値の形の確かめ。欄の取り違えを、保存や問い合わせの前に見つける（取り違えた値を URL に入れて送らないためにも要る） */
export function checkKeyValue(name: string, value: string): string | null {
  const isAccountId = /^[0-9a-f]{32}$/i.test(value.trim());
  if (name === "CLOUDFLARE_ACCOUNT_ID" && !isAccountId) return "アカウント ID は 32 桁の英数字です。API トークンと欄を取り違えていないか確認してください";
  if (name === "CLOUDFLARE_API_TOKEN" && isAccountId) return "API トークンの欄に、アカウント ID が入力されているようです";
  return null;
}

export function service(id: string): Service | null {
  return SERVICES.find((s) => s.id === id) ?? null;
}

export type FieldStatus = { name: string; where: KeyWhere };

export function serviceStatus(s: Service): FieldStatus[] {
  return s.fields.map((f) => ({ name: f.name, where: keyWhere(f.name) }));
}

export type TestResult = { ok: boolean; message: string };

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

const TIMEOUT = 15_000;

async function call(fetchFn: Fetch, url: string, init: RequestInit = {}): Promise<Response> {
  return fetchFn(url, { ...init, signal: AbortSignal.timeout(TIMEOUT) });
}

function verdict(res: Response, okMessage: string): TestResult {
  if (res.ok) return { ok: true, message: okMessage };
  if (res.status === 401 || res.status === 403) return { ok: false, message: `API キーが間違っているか、期限が切れています（${res.status}）` };
  if (res.status === 404) return { ok: false, message: "見つかりません。URL か API キーを確認してください（404）" };
  if (res.status === 429) return { ok: false, message: "利用回数の上限に達しました。時間をおいて試してください（429）" };
  return { ok: false, message: `失敗しました（${res.status}）` };
}

/**
 * values はその場で入れた値（入れていなければ .env の値を使う）。値は返さない
 */
export async function testService(id: string, values: Record<string, string | undefined>, fetchFn: Fetch = fetch): Promise<TestResult> {
  const s = service(id);
  if (!s) return { ok: false, message: "そのサービスには対応していません" };
  const v = (name: string) => (values[name]?.trim() || process.env[name] || "").trim();
  const missing = s.fields.filter((f) => !v(f.name)).map((f) => f.label);
  if (missing.length) return { ok: false, message: `${missing.join("と")}が入力されていません` };
  for (const f of s.fields) {
    const bad = checkKeyValue(f.name, v(f.name));
    if (bad) return { ok: false, message: bad };
  }
  try {
    switch (id) {
      case "openalex":
        return verdict(await call(fetchFn, `https://api.openalex.org/works?per-page=1&api_key=${encodeURIComponent(v("OPENALEX_API_KEY"))}`), "接続できました");
      case "semanticscholar":
        return verdict(await call(fetchFn, "https://api.semanticscholar.org/graph/v1/paper/search?query=test&limit=1&fields=title", { headers: { "x-api-key": v("SEMANTIC_SCHOLAR_API_KEY") } }), "接続できました");
      case "ncbi":
        return verdict(await call(fetchFn, `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/einfo.fcgi?db=pubmed&retmode=json&api_key=${encodeURIComponent(v("NCBI_API_KEY"))}`), "接続できました");
      case "workers-ai": {
        // モデルの一覧を 1 件だけ引く。推論はしないのでお金はかからない
        const account = encodeURIComponent(v("CLOUDFLARE_ACCOUNT_ID"));
        return verdict(
          await call(fetchFn, `https://api.cloudflare.com/client/v4/accounts/${account}/ai/models/search?per_page=1`, {
            headers: { Authorization: `Bearer ${v("CLOUDFLARE_API_TOKEN")}` },
          }),
          "接続できました",
        );
      }
      case "openrouter":
        return verdict(await call(fetchFn, "https://openrouter.ai/api/v1/key", { headers: { Authorization: `Bearer ${v("OPENROUTER_API_KEY")}` } }), "接続できました");
    }
  } catch (e) {
    const name = (e as Error).name;
    if (name === "TimeoutError" || name === "AbortError") return { ok: false, message: "応答がありませんでした。時間をおいて試してください" };
    return { ok: false, message: "インターネットに接続できませんでした" };
  }
  return { ok: false, message: "このサービスは確認に対応していません" };
}
