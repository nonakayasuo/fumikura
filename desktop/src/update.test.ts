import { expect, test } from "bun:test";
import { newerVersion } from "./update";

test("新しい版だけを知らせる", () => {
  expect(newerVersion("v0.2.0", "0.1.9")).toBe("0.2.0");
  expect(newerVersion("v0.10.0", "0.9.0")).toBe("0.10.0");
  expect(newerVersion("v0.1.0", "0.1.0")).toBeNull();
  expect(newerVersion("v0.1.0", "0.2.0")).toBeNull();
  for (const t of [undefined, null, "", "v1.0.0-beta", "latest"]) expect(newerVersion(t, "0.1.0")).toBeNull();
});
