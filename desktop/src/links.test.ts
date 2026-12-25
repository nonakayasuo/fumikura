import { expect, test } from "bun:test";
import { linkTarget } from "./links";

const origin = "http://127.0.0.1:18770";

test("自分の画面は窓の中、ほかの http(s) はブラウザ、それ以外は開かない", () => {
  expect(linkTarget(`${origin}/pdf?id=x`, origin)).toBe("app");
  expect(linkTarget("https://doi.org/10.5555/x", origin)).toBe("browser");
  expect(linkTarget("http://127.0.0.1:8770/", origin)).toBe("browser");
  expect(linkTarget("http://127.0.0.1.example.org:18770/", origin)).toBe("browser");
  for (const u of ["file:///etc/passwd", "javascript:alert(1)", "vscode://x", "壊れた"]) expect(linkTarget(u, origin)).toBe("deny");
});
