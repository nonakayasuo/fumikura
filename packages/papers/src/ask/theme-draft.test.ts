import { expect, test } from "bun:test";
import { draftTheme, parseDraft } from "./theme-draft.js";

test("下書き：重複・引用符・空の検索語を整え、空なら受け取らない", async () => {
  expect(parseDraft('```json\n{"topic":" A  b ","label":"睡眠","labelEn":"Sleep","queries":["\\"sleep quality\\"","sleep quality",""," insomnia therapy"]}\n```')).toEqual({ topic: "A b", label: "睡眠", labelEn: "Sleep", queries: ["sleep quality", "insomnia therapy"] });
  expect(() => parseDraft('{"topic":"x","queries":[]}')).toThrow();
  await expect(draftTheme("  ")).rejects.toThrow("入力してください");
  await expect(draftTheme("睡眠", { complete: async () => "だめ" })).rejects.toThrow("読み取れません");
});
