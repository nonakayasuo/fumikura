import { describe, expect, test } from "bun:test";
import { buildGraph, type NetworkPaper, type Work } from "./graph.js";
import { commonOf, scoreAuthors, scoreCommon, scoreVenues } from "./score.js";

const P = (id: string, status: "queued" | "reviewed", over: Partial<NetworkPaper> = {}): NetworkPaper => ({ id, label: id, title: id, year: 2024, venue: null, cited: 0, status, category: "main", url: "", authors: [], matched: true, refs: 10, ...over });
const A = (id: string | null, name = String(id)) => ({ id, name, institutions: [] });

describe("文献の点数", () => {
  const papers = [P("r1", "reviewed"), P("q1", "queued", { refs: 10 }), P("q2", "queued", { refs: 400 }), P("q3", "queued", { refs: 10 })];
  const C = (id: string, by: string[], title = `Title ${id}`) => ({ id, label: id, title, year: 2020, by });

  test("読了 2・採用 1 の合計。同点なら、参考文献を絞った論文から引かれたものが先", () => {
    const s = scoreCommon([C("W1", ["q1", "q2"]), C("W2", ["q1", "q3"]), C("W3", ["r1", "q1"]), C("W4", ["q1"])], papers);
    expect(s.map((x) => [x.id, x.score])).toEqual([["W3", 3], ["W2", 2], ["W1", 2]]);
    expect(s[0].counts).toEqual({ reviewed: 1, queued: 1, rejected: 0 });
  });
  test("手元にある論文（題名が同じ）と、題名の無いものは出さない", () => {
    expect(scoreCommon([C("W1", ["q1", "q2"], "Already: Here!"), C("W2", ["q1", "q3"], "")], papers, ["already here"])).toEqual([]);
  });
  test("コレクションなどで絞ったら、残った論文だけで数える", () => {
    expect(scoreCommon([C("W1", ["r1", "q1", "q2"])], papers.slice(0, 2))).toMatchObject([{ score: 3, by: ["r1", "q1"] }]);
    expect(scoreCommon([C("W1", ["r1", "q1", "q2"])], papers.slice(0, 1))).toEqual([]);
  });
  test("古い network.json では、共通文献（roots）と線から組み立てる", () => {
    const root = { id: "W1", label: "R 2018", title: "Root", year: 2018, institution: null, n: 2 };
    expect(commonOf({ roots: [root], links: [{ s: "r1", t: "W1", k: "root" }, { s: "q1", t: "W1", k: "root" }, { s: "q1", t: "r1", k: "cite" }] })).toEqual([{ id: "W1", label: "R 2018", title: "Root", year: 2018, by: ["r1", "q1"] }]);
  });
});

describe("著者・掲載誌の点数", () => {
  test("著者：1 本だけの人は出さず、6 人以上の論文は軽くし、却下の割合で下げる", () => {
    const crowd = Array.from({ length: 9 }, (_, i) => A(`B${i}`));
    const papers = [P("a", "reviewed", { authors: [A("A1", "Hana Tanaka"), A("A2", "Ken Sato")] }), P("b", "queued", { authors: [A("A1", "Hana Tanaka"), ...crowd] }), P("c", "queued", { authors: [A("A3"), ...crowd] })];
    const s = scoreAuthors(papers);
    expect(s.find((x) => x.key === "A1")).toMatchObject({ score: 2.5, papers: ["a", "b"] });
    expect(s.find((x) => x.key === "B0")).toMatchObject({ score: 1 });
    expect(s.some((x) => x.key === "A2")).toBe(false);
    expect(scoreAuthors(papers, [{ authors: ["hana  tanaka"], venue: null }, { authors: ["Hana Tanaka"], venue: null }]).find((x) => x.key === "A1")).toMatchObject({ score: 1.3, counts: { reviewed: 1, queued: 1, rejected: 2 } });
  });
  test("丸めて 0 点になる著者（数百人の共著）と掲載誌（ほとんど却下）は出さない", () => {
    const crowd = Array.from({ length: 300 }, (_, i) => A(`B${i}`));
    const papers = ["a", "b"].map((id) => P(id, "queued", { venue: "General Science", authors: [A("A1"), ...crowd] }));
    expect(scoreAuthors(papers)).toEqual([]);
    expect(scoreAuthors([...papers, P("c", "queued", { authors: [A("A1")] })]).map((x) => [x.key, x.score])).toEqual([["A1", 1]]);
    expect(scoreVenues(papers, Array.from({ length: 100 }, () => ({ authors: [], venue: "General Science" })))).toEqual([]);
  });
  test("掲載誌：表記のゆれをまとめ、リポジトリは出さず、却下の多い総合誌は専門誌より下になる", () => {
    const papers = [
      ...["a", "b"].map((id) => P(id, "queued", { venue: "Special Journal" })),
      ...["c", "d", "e"].map((id) => P(id, "queued", { venue: "General Science" })),
      ...["f", "g", "h"].map((id) => P(id, "reviewed", { venue: "arXiv (Cornell University)" })),
    ];
    const s = scoreVenues(papers, Array.from({ length: 6 }, () => ({ authors: [], venue: "general science" })));
    expect(s.map((v) => [v.name, v.score])).toEqual([["Special Journal", 2], ["General Science", 1]]);
  });
});

test("図のデータに、文献庫に無く 2 本以上が引用している文献を残す（題名が取れたものだけ）", () => {
  const paper = (id: string) => ({ id, title: id, authors: "A", year: 2024, venue: null, url: "", category: "main", status: "queued", citedByCount: null }) as never;
  const work = (id: string, refs: string[]): Work => ({ id, title: id, year: 2024, venue: null, citedBy: 0, authors: [], refs });
  const works = new Map([["a", work("Wa", ["X1", "X2", "Wb"])], ["b", work("Wb", ["X1", "X2"])], ["c", work("Wc", ["X3", "Wb"])]]);
  const g = buildGraph([paper("a"), paper("b"), paper("c")], works, new Map([["X1", { id: "X1", title: "Root", year: 2018, firstAuthor: "Soroush Vosoughi", institution: null }]]));
  expect(g.common).toEqual([{ id: "X1", label: "Vosoughi 2018", title: "Root", year: 2018, by: ["a", "b"] }]);
  expect(g.roots).toEqual([]);
});
