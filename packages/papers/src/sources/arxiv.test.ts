import { afterEach, expect, spyOn, test } from "bun:test";
import { paperKey } from "../store/merge.js";
import { parseArxivFeed } from "./arxiv.js";
import { fetchWithRetry } from "./http.js";
import { asArxivPaper, fetchArxivViaOpenAlex, mapOpenAlexWork } from "./openalex.js";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});
const work = { display_name: "Climate Signals", doi: "https://doi.org/10.48550/arXiv.2612.09233", publication_year: 2026, primary_location: { source: { display_name: "arXiv (Cornell University)" } } };

test("OpenAlex から取った arXiv の論文は、arXiv から取ったときと同じ論文になる", () => {
  const a = asArxivPaper(mapOpenAlexWork(work, "main", "2026-12-27"));
  const [b] = parseArxivFeed("<feed><entry><id>http://arxiv.org/abs/2612.09233v1</id><title>Climate Signals</title><published>2026-12-05T00:00:00Z</published></entry></feed>", "main");
  expect(a).toMatchObject({ id: b.id, source: "arxiv", venue: "arXiv", url: "https://arxiv.org/abs/2612.09233" });
  expect(paperKey(a)).toBe(paperKey(b));
});

test("arXiv の DOI でない論文は変えない", () => {
  const p = mapOpenAlexWork({ ...work, doi: "https://doi.org/10.1/x" }, "main", "2026-12-27");
  expect(asArxivPaper(p)).toEqual(p);
});

test("OpenAlex には、掲載元を arXiv に絞って新しい順に問い合わせる", async () => {
  let asked = "";
  globalThis.fetch = (async (u: string | URL | Request) => {
    asked = decodeURIComponent(String(u instanceof Request ? u.url : u)).replaceAll("+", " ");
    return Response.json({ results: [work] });
  }) as typeof fetch;
  const r = await fetchArxivViaOpenAlex("climate misinformation", "main", { maxResults: 5, fromDate: "2020-01-01", mailto: "" });
  expect(r.map((p) => p.id)).toEqual(["arxiv-2612.09233"]);
  for (const s of ["primary_location.source.id:S4306400194", "title_and_abstract.search:climate misinformation", "from_publication_date:2020-01-01", "per_page=5", "sort=publication_date:desc"]) expect(asked).toContain(s);
});

test("断られ続けたら決めた回数で諦め、最後の 1 回のあとは待たない", async () => {
  let n = 0;
  globalThis.fetch = (async () => (n++, new Response("Rate exceeded.", { status: 429 }))) as unknown as typeof fetch;
  const sleeps = spyOn(globalThis, "setTimeout");
  try {
    await expect(fetchWithRetry("https://example.com", {}, { tries: 2, waitMs: 7, label: "arXiv" })).rejects.toThrow("arXiv");
    expect(n).toBe(2);
    expect(sleeps.mock.calls.map((c) => c[1]).filter((ms) => ms === 7 || ms === 14)).toEqual([7]);
  } finally {
    sleeps.mockRestore();
  }
});
