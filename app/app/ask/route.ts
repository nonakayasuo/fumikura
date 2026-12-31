import { askApp } from "@fumikura/papers/ask/ask";
import { isDemo } from "@fumikura/shared";

// 検索の窓の「AI に聞く」。数秒かかるので、translate と同じく Server Action とは別の口にする。
// 待たせないよう、書けた分から 1 行に 1 つの JSON で返す：{ partial } が何度か続き、最後が { ok, answer } か { ok, message }
export const dynamic = "force-dynamic";

export async function POST(req: Request): Promise<Response> {
  // JSON に限る理由は translate/route.ts と同じ（ほかのサイトから勝手に送らせない）
  if (!req.headers.get("content-type")?.startsWith("application/json")) return fail(415, "送信の形式が正しくありません");
  if (isDemo()) return fail(400, "サンプルの表示中は、外部に送信しないため AI に聞けません。サンプルを閉じてから使ってください");
  const body = (await req.json().catch(() => null)) as { question?: unknown } | null;
  if (typeof body?.question !== "string") return fail(400, "質問の指定が正しくありません");
  const question = body.question;
  const enc = new TextEncoder();
  let open = true;
  const stream = new ReadableStream<Uint8Array>({
    async start(c) {
      const send = (v: unknown) => {
        if (open) c.enqueue(enc.encode(`${JSON.stringify(v)}\n`));
      };
      try {
        send({ ok: true, answer: await askApp(question, { onPartial: (partial) => send({ partial }) }) });
      } catch (e) {
        send({ ok: false, message: (e as Error).message });
      }
      if (open) c.close();
    },
    cancel() {
      open = false;
    },
  });
  // no-transform：圧縮のために溜められると、少しずつ届かない
  return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store, no-transform" } });
}

function fail(status: number, message: string): Response {
  return Response.json({ ok: false, message }, { status });
}
