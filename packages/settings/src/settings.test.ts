import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { configPath, dataDir, envSource, EXAMPLES_CONFIG_DIR, REPO_ROOT } from "@fumikura/shared";
import { formatEnvValue, setEnvLine, targetEnvFile, writeEnvKey } from "./env-file.js";
import { testService } from "./keys.js";
import { saveDataDir } from "./data-dir.js";
import { isExampleTopic, loadTheme, saveTheme, validateTheme } from "./theme.js";

describe(".env の書き直し", () => {
  test("ほかの行とコメントを残して値だけ置き換え、無ければ足す。2 行目以降の同じ鍵は空にする", () => {
    const text = "# 論文\nOPENALEX_API_KEY=\n# 和訳\nOPENROUTER_API_KEY=old\nOPENROUTER_API_KEY=dup\n";
    expect(setEnvLine(text, "OPENROUTER_API_KEY", "sk-new")).toBe("# 論文\nOPENALEX_API_KEY=\n# 和訳\nOPENROUTER_API_KEY=sk-new\nOPENROUTER_API_KEY=\n");
    expect(setEnvLine(text, "NCBI_API_KEY", "t")).toBe(`${text}NCBI_API_KEY=t\n`);
    expect(setEnvLine("# OPENALEX_API_KEY=x\n", "OPENALEX_API_KEY", "k")).toBe("# OPENALEX_API_KEY=x\nOPENALEX_API_KEY=k\n");
    expect(setEnvLine("A=1\nB=2", "A", null)).toBe("A=\nB=2\n");
  });

  test("空白や # を含む値は引用符で囲み、改行は断る", () => {
    expect(formatEnvValue("abc-123")).toBe("abc-123");
    expect(formatEnvValue("a b#c")).toBe('"a b#c"');
    expect(formatEnvValue('a "b"')).toBe(`'a "b"'`);
    expect(() => formatEnvValue("a\nb")).toThrow();
  });

  describe("書く先", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rd-env-"));
    const extra = path.join(dir, "extra.env");
    const root = path.join(REPO_ROOT, ".env");
    const hadRoot = fs.existsSync(root);
    beforeAll(() => {
      process.env.FUMIKURA_ENV_FILE = extra;
      fs.writeFileSync(extra, "# 鍵\nOPENALEX_API_KEY=\n");
    });
    afterAll(() => {
      delete process.env.FUMIKURA_ENV_FILE;
      fs.rmSync(dir, { recursive: true, force: true });
    });

    test("どこにも無い鍵は FUMIKURA_ENV_FILE に書き、このプロセスの値も合わせる。消すとどの .env からも消える", () => {
      if (hadRoot && fs.readFileSync(root, "utf8").includes("OPENALEX_API_KEY=")) return; // 手元の .env に書いてあるときは飛ばす（触らない）
      expect(targetEnvFile("OPENALEX_API_KEY")).toBe(extra);
      expect(writeEnvKey("OPENALEX_API_KEY", " k-1 ")).toBe(extra);
      expect(fs.readFileSync(extra, "utf8")).toBe("# 鍵\nOPENALEX_API_KEY=k-1\n");
      expect(process.env.OPENALEX_API_KEY).toBe("k-1");
      expect(envSource("OPENALEX_API_KEY")).toBe(extra);
      if (process.platform !== "win32") expect(fs.statSync(extra).mode & 0o777).toBe(0o600);
      writeEnvKey("OPENALEX_API_KEY", null);
      expect(fs.readFileSync(extra, "utf8")).toBe("# 鍵\nOPENALEX_API_KEY=\n");
      expect(process.env.OPENALEX_API_KEY).toBeUndefined();
    });

    test("プロセスの環境変数で決まっている鍵は変えない", () => {
      process.env.NCBI_API_KEY = "from-shell";
      expect(() => writeEnvKey("NCBI_API_KEY", "t")).toThrow("環境変数");
      delete process.env.NCBI_API_KEY;
    });
  });
});

describe("鍵を試す", () => {
  const fake = (status: number, body: unknown = {}) => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const f = async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify(body), { status });
    };
    return { f, calls };
  };

  test("入れた値で一回だけ問い合わせ、結果を一言で返す（値は返さない）", async () => {
    const ok = fake(200, {});
    const r = await testService("openrouter", { OPENROUTER_API_KEY: "tok" }, ok.f);
    expect(r).toEqual({ ok: true, message: "接続できました" });
    expect(ok.calls).toHaveLength(1);
    expect((ok.calls[0].init?.headers as Record<string, string>).Authorization).toBe("Bearer tok");
    expect((await testService("openrouter", { OPENROUTER_API_KEY: "bad" }, fake(401).f)).message).toContain("API キーが間違っている");
  });

  test("足りない値は言う", async () => {
    const w = fake(200);
    expect((await testService("workers-ai", { CLOUDFLARE_ACCOUNT_ID: "a" }, w.f)).message).toBe("API トークン（Workers AI の権限）が入力されていません");
    expect(w.calls).toHaveLength(0);
  });

  test("つながらないときは、そう言う", async () => {
    const r = await testService("openalex", { OPENALEX_API_KEY: "k" }, async () => {
      throw new TypeError("fetch failed");
    });
    expect(r).toEqual({ ok: false, message: "インターネットに接続できませんでした" });
  });
});

describe("データの保存先", () => {
  test("環境変数で決まっているときは変えない", () => {
    expect(() => saveDataDir("/tmp/x")).toThrow("環境変数");
  });

  test("画面の設定に書いた場所は、環境変数が無いときに使う", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rd-settings-"));
    const keep = process.env.FUMIKURA_DATA;
    const keepSettings = process.env.FUMIKURA_SETTINGS;
    process.env.FUMIKURA_SETTINGS = path.join(dir, "settings.json");
    delete process.env.FUMIKURA_DATA;
    try {
      expect(() => saveDataDir("relative/path")).toThrow("から始まる");
      expect(() => saveDataDir(path.join(dir, "no", "such"))).toThrow("親フォルダ");
      const saved = saveDataDir(path.join(dir, "data"));
      expect(fs.existsSync(saved)).toBe(true);
      expect(JSON.parse(fs.readFileSync(path.join(dir, "settings.json"), "utf8")).dataDir).toBe(saved);
    } finally {
      process.env.FUMIKURA_DATA = keep;
      process.env.FUMIKURA_SETTINGS = keepSettings;
      fs.rmSync(dir, { recursive: true, force: true });
    }
    expect(dataDir()).toBe(keep!);
  });
});

describe("研究テーマ", () => {
  beforeAll(() => {
    for (const n of ["papers.yaml", "candidates.json"]) fs.rmSync(path.join(dataDir(), "config", n), { force: true });
  });

  test("雛形（中立）を読める。テーマと検索語は空なので、そのままでは保存できない", () => {
    const t = loadTheme();
    expect(t.papers.topic).toBe("");
    expect(t.papers.categories.map((c) => c.id)).toEqual(["main"]);
    expect(t.papers.queries).toEqual([{ id: "main", category: "main", openalex: [], arxiv: [] }]);
    expect(t.candidates.maxPapers).toBe(10);
    expect(validateTheme(t)).toEqual(["研究テーマを入力してください", "論文の検索語 1 に、OpenAlex か arXiv の検索語を 1 つ以上入力してください"]);
  });

  test("直したところだけを書き、注釈と画面に出していない項目を残す", () => {
    const t = loadTheme();
    t.papers.topic = "how cancer screening information spreads";
    t.papers.categories = [
      { id: "", label: "がん", labelEn: "Oncology", advanced: false, groups: [["cancer", "tumor"], ["screening"]] },
      ...t.papers.categories.filter((c) => c.id === "main"),
    ];
    t.papers.queries = [{ id: "", category: "#0", openalex: ["cancer screening", " cancer screening ", ""], arxiv: [] }];
    t.candidates.maxPapers = 7;
    const r = saveTheme(t);
    expect(r.ok).toBe(true);
    const papers = fs.readFileSync(configPath("papers.yaml"), "utf8");
    expect(papers).toContain("# 研究テーマ（英語で 1〜2 文）");
    expect(papers).toContain("oncology:\n    label: がん\n    label_en: Oncology\n    relevance:\n      groups:\n        - [ cancer, tumor ]");
    expect(papers).toContain("main:\n    label: メイン");
    expect(papers).toContain("per_query: 40"); // sources は触らない
    expect(papers).toContain("oncology:\n    openalex:\n      - cancer screening\n    category: oncology");
    const c = JSON.parse(fs.readFileSync(configPath("candidates.json"), "utf8"));
    expect(Object.keys(c)[0]).toBe("_comment");
    expect(c.max_papers).toBe(7);
    expect(c.adopt_window_days).toBe(28); // 画面に出していない項目は触らない
    if (r.ok) expect(r.theme.papers.categories.map((x) => x.id)).toEqual(["oncology", "main"]);
  });

  test("arXiv の語だけなのに arXiv を切っていたら、保存させない", () => {
    const t = loadTheme();
    t.papers.queries = [{ id: "main", category: t.papers.categories[0].id, openalex: [], arxiv: ["x"] }];
    expect(validateTheme(t)).toEqual([]);
    t.papers.sources.arxiv = false;
    expect(validateTheme(t)[0]).toContain("arXiv は「使わない」");
  });

  test("収集元の入り切り。arXiv は書いていなければ使う、ほかは入れたときだけ", () => {
    const t = loadTheme();
    expect(t.papers.sources).toEqual({ arxiv: true, pubmed: false, crossref: false, semanticscholar: false });
    t.papers.sources.pubmed = true;
    t.papers.sources.arxiv = false;
    expect(saveTheme(t).ok).toBe(true);
    const papers = fs.readFileSync(configPath("papers.yaml"), "utf8");
    expect(papers).toContain("pubmed:\n    # 医学・生命科学（NCBI）。MeSH・[tiab] などの PubMed の書き方も使える\n    enabled: true");
    expect(papers).toContain("per_query: 5\n    enabled: false");
    expect(loadTheme().papers.sources).toEqual({ arxiv: false, pubmed: true, crossref: false, semanticscholar: false });
    t.papers.sources = { arxiv: true, pubmed: false, crossref: false, semanticscholar: false };
    expect(saveTheme(t).ok).toBe(true);
  });

  test("Jev への質問を書き、空にすると消して研究テーマから作る文に戻す", () => {
    const original = fs.readFileSync(configPath("papers.yaml"), "utf8");
    const t = loadTheme();
    expect(t.papers.jev).toEqual({ relevant: "", relevance: "", levels: ["", "", "", ""] });
    t.papers.jev = { relevant: " Worth reading? ", relevance: "How relevant?", levels: ["a", "b", "c", "d"] };
    expect(saveTheme(t).ok).toBe(true);
    expect(loadTheme().papers.jev).toEqual({ relevant: "Worth reading?", relevance: "How relevant?", levels: ["a", "b", "c", "d"] });

    // 質問だけ空にすると、段階は注釈ごと残る
    fs.writeFileSync(configPath("papers.yaml"), fs.readFileSync(configPath("papers.yaml"), "utf8").replace("- a\n", "- a # 関係なし\n"));
    const u = loadTheme();
    u.papers.jev.relevant = "";
    u.papers.jev.relevance = "";
    expect(saveTheme(u).ok).toBe(true);
    const kept = fs.readFileSync(configPath("papers.yaml"), "utf8");
    expect(kept).not.toContain("relevant:");
    expect(kept).toContain("- a # 関係なし");

    u.papers.jev.levels = ["a", "", "c", "d"];
    expect(validateTheme(u)).toEqual(["Jev の関連度の段階は、4 つとも入力するか、すべて空にしてください"]);
    u.papers.jev.levels = ["", "", "", ""];
    expect(saveTheme(u).ok).toBe(true);
    expect(fs.readFileSync(configPath("papers.yaml"), "utf8")).toBe(original);
  });

  test("足りないところがあれば書かずに理由を返す", () => {
    const before = fs.readFileSync(configPath("papers.yaml"), "utf8");
    const t = loadTheme();
    t.papers.topic = " ";
    t.papers.queries[0].category = "no-such";
    t.candidates.maxPapers = 99;
    const r = saveTheme(t);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors).toEqual(["研究テーマを入力してください", "論文の検索語 1 の分類を選んでください", "1 回に届ける論文の数は 0〜50 にしてください"]);
    expect(fs.readFileSync(configPath("papers.yaml"), "utf8")).toBe(before);
  });

  test("空のテーマと、例のテーマの文のままは「まだ書いていない」", () => {
    expect(isExampleTopic("  ")).toBe(true);
    const example = fs.readFileSync(path.join(EXAMPLES_CONFIG_DIR, "..", "themes", "climate-misinformation", "papers.yaml"), "utf8").match(/^topic: (.+)$/m)?.[1] ?? "";
    expect(example.length).toBeGreaterThan(10);
    expect(isExampleTopic(example.replace(/^['"]|['"]$/g, ""))).toBe(true);
    expect(isExampleTopic("how cancer screening information spreads")).toBe(false);
  });

  test("雛形は変えていない", () => {
    expect(fs.readFileSync(path.join(EXAMPLES_CONFIG_DIR, "papers.yaml"), "utf8")).toContain('topic: ""');
  });
});

test("Cloudflare の欄の取り違えは、問い合わせる前に止める", async () => {
  const id = "0123456789abcdef0123456789abcdef";
  let called = 0;
  const f = async () => (called++, new Response("{}"));
  expect((await testService("workers-ai", { CLOUDFLARE_ACCOUNT_ID: "cfut_token", CLOUDFLARE_API_TOKEN: "cfut_token" }, f)).message).toContain("32 桁");
  expect((await testService("workers-ai", { CLOUDFLARE_ACCOUNT_ID: id, CLOUDFLARE_API_TOKEN: id }, f)).message).toContain("アカウント ID が入力");
  expect(called).toBe(0);
  expect((await testService("workers-ai", { CLOUDFLARE_ACCOUNT_ID: id, CLOUDFLARE_API_TOKEN: "cfut_token" }, f)).ok).toBe(true);
});
