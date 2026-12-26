import { expect, test } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { dataPath, REPO_ROOT } from "@fumikura/shared";
import { loadLabelOverrides } from "./compare.js";

test("手で付けたラベルを読む。コメントだけのひな形や空のファイルは、ラベルなしとして扱う", () => {
  expect(loadLabelOverrides(path.join(REPO_ROOT, "examples", "config", "jev-labels.yaml"))).toEqual({});
  const f = dataPath("labels-test.yaml");
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, "");
  expect(loadLabelOverrides(f)).toEqual({});
  fs.writeFileSync(f, "labels:\n  a: true\n  b: false\n  c: maybe\n");
  expect(loadLabelOverrides(f)).toEqual({ a: true, b: false });
  fs.rmSync(f);
});
