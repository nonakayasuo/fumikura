import { describe, expect, test } from "bun:test";
import { allowedAccess } from "../app/access";

const ok = (h: Record<string, string>) => allowedAccess(new Headers(h));
const login = { "tailscale-user-login": "me@example.com" };

describe("画面を開いてよいアクセスか", () => {
  test("このパソコンの中からは開ける", () => {
    for (const host of ["127.0.0.1:18770", "localhost:8770", "[::1]:8770"]) expect(ok({ host })).toBe(true);
  });

  test("Tailscale の取り次ぎは、利用者の名前が付いていれば開ける", () => {
    expect(ok({ host: "my-mac.tail1234.ts.net", ...login })).toBe(true);
    expect(ok({ host: "my-mac.tail1234.ts.net:8443", ...login })).toBe(true);
  });

  test("利用者の名前が無ければ断る（インターネットに公開する funnel）", () => {
    expect(ok({ host: "my-mac.tail1234.ts.net" })).toBe(false);
    expect(ok({ host: "my-mac.tail1234.ts.net", "tailscale-user-login": " " })).toBe(false);
  });

  test("ほかの名前は、利用者の名前を付けても断る", () => {
    for (const host of ["evil.example", "my-mac.tail1234.ts.net.evil.example", "evil.example/x.tail1.ts.net", "192.168.1.5:18770", "ts.net", ""]) expect(ok({ host, ...login })).toBe(false);
  });
});
