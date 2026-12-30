import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import { askApp, buildCatalog, GUIDE_FILE, guideSections, parseAsk } from "./ask.js";

const paper = (id: string, status: "new" | "queued" | "reviewed" | "rejected", more = {}) =>
  ({ id, title: `Title ${id}`, authors: "A, B, C, D", year: 2024, venue: "V", status, citedByCount: 3, abstract: "x".repeat(500), blocked: false, ...more }) satisfies Parameters<typeof buildCatalog>[0][number];

describe("buildCatalog", () => {
  test("メモ・タグ・コレクションを渡さない。除外対象の論文も渡さない", () => {
    const c = buildCatalog([paper("a", "queued", { memo: "ひみつ", tags: ["札"], collections: ["棚"] }), paper("b", "new", { blocked: true })]);
    expect(c.text).not.toMatch(/ひみつ|札|棚/);
    expect(c.ids).toEqual(["a"]);
  });
  test("多すぎるときは、要旨を短くし、採用・読了を残して、入らない数を返す", () => {
    const many = [...Array(50)].map((_, i) => paper(`n${i}`, "new")).concat(paper("q", "queued"));
    const short = buildCatalog(many, 12_000);
    expect(short.omitted).toBe(0);
    expect(short.text.length).toBeLessThanOrEqual(12_000);
    const cut = buildCatalog(many, 1000);
    expect(cut.ids[0]).toBe("q");
    expect(cut.omitted).toBe(51 - cut.ids.length);
    expect(cut.text.length).toBeLessThanOrEqual(1000);
  });
});

test("ガイドの目次から、章の見出しとリンクを取れる", () => {
  const s = guideSections(fs.readFileSync(GUIDE_FILE, "utf8"));
  expect(s.size).toBeGreaterThanOrEqual(10);
  expect(s.get(5)?.href).toEndWith("guide.md#5-毎週の使い方");
});

test("実在しない番号・画面・章は捨て、同じ論文は 1 回だけ出す", () => {
  const raw = JSON.stringify({ text: "答え", papers: [{ n: 2, why: "理由" }, { n: 9, why: "" }, { n: 0, why: "" }, { n: 2, why: "また" }], screens: ["settings", "shell"], guide: [1, 99] });
  const a = parseAsk(raw, ["a", "b"], new Map([[1, { title: "起動する", href: "#1" }]]));
  expect(a).toEqual({ text: "答え", papers: [{ id: "b", why: "理由" }], screens: ["settings"], guide: [{ title: "起動する", href: "#1" }] });
});

test("形が崩れたら一度だけ聞き直す", async () => {
  let n = 0;
  const complete = async () => (n++ ? '{"text":"はい","papers":[{"n":1,"why":""}],"screens":[],"guide":[]}' : "これは JSON ではない");
  expect(await askApp("質問", { complete, papers: [paper("a", "queued")] })).toMatchObject({ text: "はい", papers: [{ id: "a", why: "" }], sent: 1, omitted: 0 });
  await expect(askApp("質問", { complete: async () => "だめ", papers: [] })).rejects.toThrow("読み取れません");
  await expect(askApp(" ", { complete, papers: [] })).rejects.toThrow("質問を入力");
});
