import { askApp } from "@fumikura/papers/ask/ask";
import { isDemo } from "@fumikura/shared";

// 検索の窓の「AI に聞く」。数秒かかるので、translate と同じく Server Action とは別の口にする
export const dynamic = "force-dynamic";

export async function POST(req: Request): Promise<Response> {
  // JSON に限る理由は translate/route.ts と同じ（ほかのサイトから勝手に送らせない）
  if (!req.headers.get("content-type")?.startsWith("application/json")) return fail(415, "送信の形式が正しくありません");
  if (isDemo()) return fail(400, "サンプルの表示中は、外部に送信しないため AI に聞けません。サンプルを閉じてから使ってください");
  const body = (await req.json().catch(() => null)) as { question?: unknown } | null;
  if (typeof body?.question !== "string") return fail(400, "質問の指定が正しくありません");
  try {
    return Response.json({ ok: true, answer: await askApp(body.question) });
  } catch (e) {
    return fail(500, (e as Error).message);
  }
}

function fail(status: number, message: string): Response {
  return Response.json({ ok: false, message }, { status });
}
