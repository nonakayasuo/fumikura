// 新しい版が出ているか、GitHub Releases に聞く。署名をしないので自動では入れ替えず、知らせてダウンロードの場所を開くだけ（docs/gui-design.md §3）

export const RELEASES_URL = "https://github.com/nonakayasuo/research-desk/releases/latest";
const API = "https://api.github.com/repos/nonakayasuo/research-desk/releases/latest";

/** tag（v0.2.0 の形）が current より新しければ版の番号、そうでなければ null。読めない形は新しいとみなさない */
export function newerVersion(tag: unknown, current: string): string | null {
  const parse = (v: string) => v.match(/^v?(\d+)\.(\d+)\.(\d+)$/)?.slice(1).map(Number);
  const a = typeof tag === "string" ? parse(tag) : undefined;
  const b = parse(current);
  if (!a || !b) return null;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i] ? a.join(".") : null;
  return null;
}

/** 通信できない・まだ配っていないときは null */
export async function checkUpdate(current: string): Promise<string | null> {
  try {
    const r = await fetch(API, { headers: { accept: "application/vnd.github+json", "user-agent": "research-desk" }, signal: AbortSignal.timeout(10_000) });
    return r.ok ? newerVersion(((await r.json()) as { tag_name?: unknown }).tag_name, current) : null;
  } catch {
    return null;
  }
}
