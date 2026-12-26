import { describe, expect, test } from "bun:test";
import { hasPaperQueries, parseConfig } from "./config.js";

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
});
