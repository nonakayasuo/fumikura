import { describe, expect, test } from "bun:test";
import { hasActiveQueries, hasPaperQueries, parseConfig } from "./config.js";

describe("論文の検索語", () => {
  test("OpenAlex か arXiv に 1 つでもあれば集められる。雛形（空）は集められない", () => {
    expect(hasPaperQueries({ queries: { main: { openalex: [], arxiv: [], category: "main" } } })).toBe(false);
    expect(hasPaperQueries({ queries: {} })).toBe(false);
    expect(hasPaperQueries({ queries: { main: { openalex: [], arxiv: ["x"], category: "main" } } })).toBe(true);
  });

  test("書いていない欄は空の一覧になる（画面の設定は空の欄を書かない）", () => {
    const { queries } = parseConfig("queries:\n  a:\n    openalex: [x]\n    category: main\n  b:\n    arxiv: [y]\n    category: main\n");
    expect(queries.a).toEqual({ openalex: ["x"], arxiv: [], category: "main" });
    expect(queries.b).toEqual({ openalex: [], arxiv: ["y"], category: "main" });
    // ほかの収集元は、無ければ openalex の語で探すので、無いままにする
    expect(queries.a.pubmed).toBeUndefined();
  });

  test("一覧にせず 1 語だけ書いてあれば、その 1 語として探す（1 文字ずつにしない）", () => {
    const { queries } = parseConfig("queries:\n  a: { openalex: climate news, arxiv: '', pubmed: asthma, category: main }\n  b:\n");
    expect(queries.a).toEqual({ openalex: ["climate news"], arxiv: [], pubmed: ["asthma"], category: "main" });
    expect(queries.b as unknown).toEqual({ openalex: [], arxiv: [] });
  });

  test("切っている収集元の語は、探す語に数えない", () => {
    const arxivOnly = { main: { openalex: [], arxiv: ["x"], category: "main" } };
    expect(hasActiveQueries({ queries: arxivOnly })).toBe(true);
    expect(hasActiveQueries({ queries: arxivOnly, sources: { arxiv: { enabled: false } } })).toBe(false);
    const pubmedOnly = { main: { openalex: [], arxiv: [], pubmed: ["x"], category: "main" } };
    expect(hasActiveQueries({ queries: pubmedOnly })).toBe(false);
    expect(hasActiveQueries({ queries: pubmedOnly, sources: { pubmed: { enabled: true } } })).toBe(true);
  });
});
