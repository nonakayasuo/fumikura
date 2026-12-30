// 画面を開いてよいアクセスか（middleware.ts が全部の画面と操作で確かめる）。
//
// サーバーは 127.0.0.1 だけで待つので、届くのは次の 2 つ。
// - このパソコンのブラウザ・アプリ：Host が 127.0.0.1 か localhost
// - `tailscale serve` の取り次ぎ：Host が <パソコン名>.<tailnet 名>.ts.net で、Tailscale が利用者の名前を
//   Tailscale-User-Login に付ける。外から同じ名前のヘッダーを付けて送っても、Tailscale が取り除く。
//   インターネットに公開する `tailscale funnel` ではこのヘッダーが付かないので、断れる
// どちらでもない名前は断る。悪いサイトが自分の名前を手元の住所に向けて（DNS リバインディング）、画面を操作できないようにするため

const LOCAL = /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i;
const TAILNET = /^[a-z0-9-]+\.[a-z0-9-]+\.ts\.net(?::\d+)?$/i;

export function allowedAccess(headers: Pick<Headers, "get">): boolean {
  const host = headers.get("host") ?? "";
  if (LOCAL.test(host)) return true;
  return TAILNET.test(host) && !!headers.get("tailscale-user-login")?.trim();
}
