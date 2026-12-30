import { translatePaper } from "@fumikura/papers/translate/one";
import { isLang } from "@fumikura/papers/translate/languages";
import { isDemo } from "@fumikura/shared";

// 要旨を翻訳する（論文の詳細の「翻訳」）。
// Server Action は 1 つずつ順番に送られ、翻訳を待つ数秒のあいだ採用・却下が止まるので、別の口にしている
export const dynamic = "force-dynamic";

export async function POST(req: Request): Promise<Response> {
  // JSON に限る。ほかのサイトのページからは、ブラウザの事前確認（CORS）で止まり、勝手に翻訳させられない
  if (!req.headers.get("content-type")?.startsWith("application/json")) return fail(415, "送信の形式が正しくありません");
  if (isDemo()) return fail(400, "サンプルの表示中は、外部に送信しないため翻訳できません。サンプルを閉じてから使ってください");
  const body = (await req.json().catch(() => null)) as { id?: unknown; lang?: unknown } | null;
  if (typeof body?.id !== "string" || !isLang(body.lang)) return fail(400, "論文か言語の指定が正しくありません");
  try {
    return Response.json({ ok: true, text: await translatePaper(body.id, body.lang) });
  } catch (e) {
    return fail(500, (e as Error).message);
  }
}

function fail(status: number, message: string): Response {
  return Response.json({ ok: false, message }, { status });
}
