import { draftTheme } from "@fumikura/papers/ask/theme-draft";
import { isDemo } from "@fumikura/shared";

// 「はじめかた」の、研究テーマの下書き。保存はしない
export const dynamic = "force-dynamic";

export async function POST(req: Request): Promise<Response> {
  // JSON に限る理由は translate/route.ts と同じ（ほかのサイトから勝手に送らせない）
  if (!req.headers.get("content-type")?.startsWith("application/json")) return fail(415, "送信の形式が正しくありません");
  if (isDemo()) return fail(400, "サンプルの表示中は使えません");
  const body = (await req.json().catch(() => null)) as { interest?: unknown } | null;
  if (typeof body?.interest !== "string") return fail(400, "入力が正しくありません");
  try {
    return Response.json({ ok: true, draft: await draftTheme(body.interest) });
  } catch (e) {
    return fail(500, (e as Error).message);
  }
}

function fail(status: number, message: string): Response {
  return Response.json({ ok: false, message }, { status });
}
