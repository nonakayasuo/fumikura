import { expect, test } from "bun:test";
import { draftStore } from "../app/app/drafts";

function memory() {
  const m = new Map<string, string>();
  return { m, open: () => ({ getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }) };
}

test("書きかけは論文ごとに残り、空にすると消える", () => {
  const { m, open } = memory();
  const d = draftStore(false, open);
  expect(d.write("a", "改行も\n残る ")).toBe(true);
  d.write("b", "B");
  expect(draftStore(false, open).read("a")).toBe("改行も\n残る ");
  d.write("a", "  ");
  expect(d.read("a")).toBe("");
  expect(d.read("b")).toBe("B");
  d.write("b", "");
  expect(m.size).toBe(0);
});

test("サンプルの書きかけは自分の書きかけと混ざらず、閉じたら捨てる", () => {
  const { open } = memory();
  const [demo, own] = [draftStore(true, open), draftStore(false, open)];
  demo.write("a", "サンプル");
  own.write("a", "自分");
  demo.dropDemo();
  expect(demo.read("a")).toBe("サンプル");
  own.dropDemo();
  expect(demo.read("a")).toBe("");
  expect(own.read("a")).toBe("自分");
});

test("保存領域が壊れている・使えないときも止まらない。残せなければ false", () => {
  const { m, open } = memory();
  m.set("fumikura-drafts", "{壊れた");
  const d = draftStore(false, open);
  expect(d.read("a")).toBe("");
  expect(d.write("a", "x")).toBe(true);
  expect(d.read("a")).toBe("x");
  const none = draftStore(false, () => {
    throw new Error("使えない");
  });
  expect(none.read("a")).toBe("");
  expect(none.write("a", "x")).toBe(false);
});
