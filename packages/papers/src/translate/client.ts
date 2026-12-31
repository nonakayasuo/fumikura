// 要旨の翻訳を作らせる。送り先はモデル名で決まる（@fumikura/shared/llm）:
// `@cf/…` は Cloudflare Workers AI、それ以外（anthropic/… など）は OpenRouter。
// jev/client.ts が判断専用モデルの Decisions API を叩くのに対し、こちらは通常の chat completions を使う。

import { chatEndpoint, DEFAULT_CHAT_MODEL, type ChatEndpoint } from "@fumikura/shared/llm";
import { DEFAULT_LANG, language, type LangCode } from "./languages.js";

/**
 * 要旨の翻訳は定型作業なので、速くて安いモデルを既定にする。config.yaml の translate.model で変更できる。
 * 2026-12 に Workers AI の gpt-oss-120b へ切り替えた（Claude Haiku 4.5 と比べて訳の質は同程度、要旨 1 本 ~7 秒）
 */
export const DEFAULT_MODEL = DEFAULT_CHAT_MODEL;

/** 要旨 1 本ぶんの出力上限。ABSTRACT_MAX_CHARS 相当の要旨でも収まる */
export const MAX_TOKENS = 4000;

export const SYSTEM_PROMPT = [
  "You translate academic paper abstracts from English into Japanese for a researcher's reading queue.",
  "The user message gives the paper's title as context, then the abstract.",
  "Rules:",
  "- Translate the ABSTRACT ONLY. Never output the title, and never add labels such as \"題目\", \"抄録\", \"Abstract:\" or \"Title:\".",
  "- Output only the translation. No preamble, no notes, no quotation marks around the whole text.",
  "- Keep established Japanese technical terms; leave a term in English when no settled Japanese equivalent exists.",
  "- Keep the paragraph structure of the source. Do not summarize, shorten, or add interpretation.",
  "- Numbers, statistics, model names and citations stay exactly as written.",
  "- Use plain descriptive Japanese (だ・である調).",
].join("\n");

/** 日本語以外への翻訳の指示。原文も英語とは限らない（どの言語から訳すかは決めつけない） */
export function systemPrompt(lang: LangCode): string {
  if (lang === "ja") return SYSTEM_PROMPT;
  const name = language(lang).english;
  return [
    `You translate academic paper abstracts into ${name} for a researcher's reading queue.`,
    "The user message gives the paper's title as context, then the abstract.",
    "Rules:",
    "- Translate the ABSTRACT ONLY. Never output the title, and never add labels such as \"Abstract:\" or \"Title:\".",
    "- Output only the translation. No preamble, no notes, no quotation marks around the whole text.",
    `- Write the whole translation in ${name}. Use established ${name} technical terms; leave a term in the source language when no settled equivalent exists.`,
    "- Keep the paragraph structure of the source. Do not summarize, shorten, or add interpretation.",
    "- Numbers, statistics, model names and citations stay exactly as written.",
    "- Use the plain register of academic writing.",
  ].join("\n");
}

export type ChatResponse = {
  choices?: Array<{ message?: { content?: string | object } }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number };
  error?: { message?: string };
};

export type TranslateResult = { text: string; cost: number | null; ms: number };

/** 残高が尽きた。待っても通らないので、呼び出し側はここで打ち切る */
export class OutOfCreditsError extends Error {
  readonly kind = "out_of_credits";
}

export type FailureKind = "ok" | "retry" | "out_of_credits" | "fatal";

/**
 * 応答をどう扱うか決める。
 *
 * 402 には 2 種類ある。残高そのものが足りない場合は待っても無駄だが、
 * `in_flight_budget_exhausted`（同時実行中のぶんを引くと足りない）は、
 * 先行するリクエストが片付けば通る。前者だけを打ち切りにする。
 */
export function classifyResponse(status: number, body: string): FailureKind {
  if (status >= 200 && status < 300) return "ok";
  if (status === 429 || status >= 500) return "retry";
  if (status === 402) {
    let reason = "";
    try {
      reason = String((JSON.parse(body) as { error?: { metadata?: { reason?: string } } }).error?.metadata?.reason ?? "");
    } catch {
      // 本文が JSON でなければ残高不足として扱う
    }
    return reason === "in_flight_budget_exhausted" ? "retry" : "out_of_credits";
  }
  return "fatal";
}

const MAX_ATTEMPTS = 4;
/** 1 件の要旨の翻訳がこれ以上かかることはない。応答が返らないまま掴み続けるのを防ぐ */
const REQUEST_TIMEOUT_MS = 120_000;

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * 待ち時間。同時に走っている分が一斉に同じ間隔で投げ直すと、また同じように衝突する。
 * ばらつきを入れて足並みを崩す。
 */
export function backoffMs(attempt: number, rand = Math.random): number {
  const base = 2000 * 2 ** attempt;
  return Math.round(base * (0.5 + rand()));
}

export type ChatOptions = {
  model?: string;
  endpoint?: ChatEndpoint;
  maxTokens?: number;
  retries?: number;
  timeoutMs?: number;
  /** そのほかの送信内容（返す形の指定・推論の深さなど） */
  extra?: Record<string, unknown>;
  /** 渡すと、書けた分から受け取る。届くたびに、そこまでの全文を渡す（投げ直したときは最初から） */
  onText?: (soFar: string) => void;
};

/** 1 件の要旨を訳す。通信断・429・5xx は、間を空けて retries 回まで繰り返す */
export async function translateAbstract(
  abstract: string,
  opts: Omit<ChatOptions, "maxTokens" | "extra"> & { title?: string; lang?: LangCode },
): Promise<TranslateResult> {
  const user = opts.title
    ? `Context - the paper's title (do not translate or echo this line):\n${opts.title}\n\nTranslate this abstract:\n${abstract}`
    : `Translate this abstract:\n${abstract}`;
  return chat(
    [
      { role: "system", content: systemPrompt(opts.lang ?? DEFAULT_LANG) },
      { role: "user", content: user },
    ],
    opts,
  );
}

/** chat completions を 1 回呼ぶ（要旨の翻訳と、論文を読む read/ が使う）。繰り返し方は translateAbstract と同じ */
export async function chat(messages: { role: "system" | "user"; content: string }[], opts: ChatOptions = {}): Promise<TranslateResult> {
  const model = opts.model ?? DEFAULT_MODEL;
  const retries = opts.retries ?? MAX_ATTEMPTS;
  const endpoint = opts.endpoint ?? chatEndpoint(model);
  const body = JSON.stringify({
    ...endpoint.extraBody,
    ...opts.extra,
    model,
    // 要旨 1 本の和訳に上限を切る。指定しないと OpenRouter が既定の 64000 を要求し、
    // 残高が少ないアカウントでは 402 で弾かれる。2500 字の要旨でも 4000 で足りる。
    max_tokens: opts.maxTokens ?? MAX_TOKENS,
    ...(opts.onText ? { stream: true } : {}),
    messages,
  });

  for (let attempt = 0; ; attempt++) {
    const t0 = performance.now();
    let res: Response;
    let text: string;
    try {
      res = await fetch(endpoint.url, {
        method: "POST",
        headers: endpoint.headers,
        body,
        signal: AbortSignal.timeout(opts.timeoutMs ?? REQUEST_TIMEOUT_MS),
      });
      const streamed = opts.onText && res.ok && res.body && res.headers.get("content-type")?.includes("text/event-stream");
      text = streamed ? await readStream(res.body!, opts.onText!) : await res.text();
    } catch (e) {
      // 通信断とタイムアウト。掴んだまま待ち続けるより、間を空けて投げ直す
      if (attempt < retries) {
        await sleep(backoffMs(attempt));
        continue;
      }
      throw new Error(`AI との通信に失敗しました（${(e as Error).message}）`);
    }
    const ms = performance.now() - t0;
    const kind = classifyResponse(res.status, text);
    if (kind === "retry" && attempt < retries) {
      await sleep(backoffMs(attempt));
      continue;
    }
    if (kind === "out_of_credits") {
      throw new OutOfCreditsError("OpenRouter の残高が足りません。https://openrouter.ai/settings/credits で追加してください");
    }
    if (res.status === 401 || res.status === 403) {
      const name = endpoint.provider === "workers-ai" ? "Cloudflare Workers AI" : "OpenRouter";
      throw new Error(`${name} の API キーが間違っているか、期限が切れています（${res.status}）。「設定」で確認してください`);
    }
    if (!res.ok) throw new Error(`translate ${res.status}: ${text.slice(0, 300)}`);
    const data = JSON.parse(text) as ChatResponse;
    if (data.error) throw new Error(`translate error: ${JSON.stringify(data.error).slice(0, 300)}`);
    const content = data.choices?.[0]?.message?.content;
    // 返す形を指定すると、文字列ではなく JSON のまま返すモデルがある
    const out = typeof content === "object" && content ? JSON.stringify(content) : (content as string | undefined)?.trim();
    if (!out) throw new Error(`translate: 空の応答 ${text.slice(0, 200)}`);
    return { text: out, cost: data.usage?.cost ?? null, ms };
  }
}

/** 少しずつ届く応答（SSE）を読み、まとめて届いたときと同じ形の JSON にして返す */
export async function readStream(body: ReadableStream<Uint8Array>, onText: (soFar: string) => void): Promise<string> {
  const reader = body.pipeThrough(new TextDecoderStream() as unknown as ReadableWritablePair<string, Uint8Array>).getReader();
  let rest = "";
  let content = "";
  let usage: ChatResponse["usage"];
  const line = (l: string) => {
    const data = l.startsWith("data:") ? l.slice(5).trim() : "";
    if (!data || data === "[DONE]") return undefined;
    const j = JSON.parse(data) as { choices?: { delta?: { content?: string | object | null } }[]; usage?: ChatResponse["usage"]; error?: ChatResponse["error"] };
    if (j.error) return JSON.stringify({ error: j.error });
    usage = j.usage ?? usage;
    const d = j.choices?.[0]?.delta?.content;
    if (d) onText((content += typeof d === "string" ? d : JSON.stringify(d)));
    return undefined;
  };
  for (;;) {
    const { done, value } = await reader.read();
    const lines = (rest + (value ?? "")).split("\n");
    rest = done ? "" : lines.pop()!;
    for (const l of lines) {
      const error = line(l);
      if (error) {
        await reader.cancel();
        return error;
      }
    }
    if (done) return JSON.stringify({ choices: [{ message: { content } }], usage });
  }
}
