// 窓の中で開いてよい住所か、いつものブラウザに渡すか

export type LinkTarget = "app" | "browser" | "deny";

export function linkTarget(url: string, origin: string): LinkTarget {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return "deny";
  }
  if (u.origin === origin) return "app";
  // file: やほかのアプリを開く住所は、集めた論文や記事のデータから紛れ込みうるので渡さない
  return u.protocol === "https:" || u.protocol === "http:" ? "browser" : "deny";
}
