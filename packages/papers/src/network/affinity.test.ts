import { describe, expect, test } from "bun:test";
import { affinityScorer, MAX_POINTS, reasonText } from "./affinity.js";
import type { NetworkPaper, Work } from "./graph.js";

const W = (id: string, refs: string[], over: Partial<Work> = {}): Work => ({ id, title: id, year: 2024, venue: null, citedBy: 0, authors: [], refs, ...over });
const P = (id: string, over: Partial<NetworkPaper> = {}): NetworkPaper => ({ id, label: id, title: `Title ${id}`, year: 2024, venue: null, cited: 0, status: "queued", category: "main", url: "", authors: [], matched: true, ...over });
const range = (p: string, n: number) => Array.from({ length: n }, (_, i) => `${p}${i}`);

/** p0（読了）と p1（採用）だけに参考文献があり、残りは数合わせの 10 本 */
function setup(over: Record<string, Partial<NetworkPaper>> = {}, n = 10) {
  const papers = range("p", n).map((id) => P(id, { status: id === "p0" ? "reviewed" : "queued", ...over[id] }));
  const works = new Map(papers.map((p) => [p.id, W(`W${p.id}`, p.id === "p0" ? range("a", 20) : p.id === "p1" ? [...range("b", 20), "CITED"] : [])]));
  return { papers, works };
}

describe("候補と文献庫とのつながり", () => {
  const { papers, works } = setup();
  const score = affinityScorer(papers, works)!;

  test("採用・読了が 10 本になるまでは付けない", () => {
    const s = setup({}, 9);
    expect(affinityScorer(s.papers, s.works)).toBeNull();
  });
  test("参考文献の重なりは 2 本から。読了した論文との重なりは、採用した論文より重い", () => {
    expect(score(W("X", ["a0"]))).toBeNull();
    const read = score(W("X", range("a", 5)))!;
    const adopted = score(W("X", range("b", 5)))!;
    expect(read.reasons).toEqual([{ kind: "refs", n: 1, titles: ["Title p0"] }]);
    expect(read.points).toBe(20); // 60 × 2 ÷ (2 + 4)
    expect(adopted.points).toBe(12); // 60 × 1 ÷ (1 + 4)
    expect(score(W("X", range("a", 2)))!.points).toBeLessThan(read.points);
  });
  test("直接の引用は、参考文献の重なりが無くても数える。同じ論文との理由は 1 つだけ", () => {
    expect(score(W("X", ["Wp1"]))!.reasons).toEqual([{ kind: "cites", n: 1, titles: ["Title p1"] }]);
    expect(score(W("CITED", []))!.reasons).toEqual([{ kind: "citedBy", n: 1, titles: ["Title p1"] }]);
    expect(score(W("X", ["Wp0", ...range("a", 5)]))!.reasons).toHaveLength(1);
  });
  test("理由は、点に効いている順に並ぶ", () => {
    expect(score(W("X", ["Wp1", ...range("a", 5)]))!.reasons.map((r) => r.kind)).toEqual(["refs", "cites"]);
    expect(score(W("X", ["Wp0", ...range("b", 5)]))!.reasons.map((r) => r.kind)).toEqual(["cites", "refs"]);
  });
  test("参考文献がとても多い論文は、重なりを軽くする", () => {
    expect(score(W("X", [...range("a", 5), ...range("z", 995)]))!.points).toBeLessThan(5);
  });
  test("手元にあるのと同じ論文（OpenAlex の ID が同じ）とのつながりは数えない", () => {
    expect(score(W("Wp0", range("a", 20)))).toBeNull();
  });
  test("よく読む著者・掲載誌も理由になり、却下が多ければ下がる。点は上限を超えない", () => {
    const by = { authors: [{ id: "A1", name: "Hana Tanaka", institutions: [] }], venue: "Special Journal" };
    const s = setup(Object.fromEntries(range("p", 10).map((id) => [id, by])));
    const c = W("X", [], by);
    const all = affinityScorer(s.papers, s.works)!(c)!;
    expect(all.reasons).toEqual([{ kind: "author", name: "Hana Tanaka" }, { kind: "venue", name: "Special Journal" }]);
    expect(all.points).toBe(36); // 上限の 4 + 2
    const no = Array.from({ length: 90 }, () => ({ authors: ["Hana Tanaka"], venue: "Special Journal" }));
    expect(affinityScorer(s.papers, s.works, no)!(c)!.points).toBeLessThan(all.points);
    const everything = new Map(s.papers.map((p) => [p.id, W(`W${p.id}`, ["X"])]));
    expect(affinityScorer(s.papers, everything)!(c)!.points).toBeLessThanOrEqual(MAX_POINTS);
  });
  test("理由の一文", () => {
    expect(reasonText({ kind: "refs", n: 3, titles: [] })).toBe("採用・読了した 3 本と参考文献が重なる");
  });
});
