import { askPaper, giveConsent, needsConsent, readPaper } from "@fumikura/papers/read/reader";
import { isDemo } from "@fumikura/shared";

// 本文を AI に読ませる（論文の詳細の「要点を読む」と質問）。数十秒かかるので、translate と同じく Server Action とは別の口にする
export const dynamic = "force-dynamic";

export async function POST(req: Request): Promise<Response> {
  // JSON に限る理由は translate/route.ts と同じ（ほかのサイトから勝手に送らせない）
  if (!req.headers.get("content-type")?.startsWith("application/json")) return fail(415, "送信の形式が正しくありません");
  if (isDemo()) return fail(400, "サンプルの表示中は、外部に送信しないため本文を読めません。サンプルを閉じてから使ってください");
  const body = (await req.json().catch(() => null)) as { id?: unknown; question?: unknown; consent?: unknown } | null;
  if (typeof body?.id !== "string" || (body.question !== undefined && typeof body.question !== "string")) return fail(400, "論文か質問の指定が正しくありません");
  try {
    if (typeof body.consent === "string") giveConsent(body.consent);
    const provider = needsConsent();
    if (provider) return Response.json({ ok: false, needConsent: provider }, { status: 409 });
    return Response.json({ ok: true, reading: body.question === undefined ? await readPaper(body.id) : await askPaper(body.id, body.question) });
  } catch (e) {
    return fail(500, (e as Error).message);
  }
}

function fail(status: number, message: string): Response {
  return Response.json({ ok: false, message }, { status });
}
