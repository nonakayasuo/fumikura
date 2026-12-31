import { expect, test } from "bun:test";
import { chat, readStream } from "./client.js";

const sse = (...texts: string[]) => `: 待機\n\n${texts.map((t) => `data: ${JSON.stringify({ choices: [{ delta: { content: t } }] })}\n\n`).join("")}`;

/** 文字の途中でも切って届ける */
function bytes(s: string, size: number): ReadableStream<Uint8Array> {
  const b = new TextEncoder().encode(s);
  return new ReadableStream({
    start(c) {
      for (let i = 0; i < b.length; i += size) c.enqueue(b.slice(i, i + size));
      c.close();
    },
  });
}

test("どこで切れて届いても、そこまでの全文を順に渡し、最後にまとめて返す", async () => {
  const body = `${sse("答え", "は", "あります")}data: {"choices":[],"usage":{"cost":1}}\n\ndata: [DONE]\n\n`;
  for (const size of [1, 2, 7, 10_000]) {
    const seen: string[] = [];
    const r = JSON.parse(await readStream(bytes(body, size), (t) => seen.push(t)));
    expect(seen).toEqual(["答え", "答えは", "答えはあります"]);
    expect(r).toEqual({ choices: [{ message: { content: "答えはあります" } }], usage: { cost: 1 } });
  }
});

test("途中でエラーが届いたら、書きかけを答えとして扱わない。まとめて返すサービスでも読める", async () => {
  let reply = () => new Response(`${sse("途中")}data: {"error":{"message":"overloaded"}}\n\n`, { headers: { "content-type": "text/event-stream" } });
  const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => reply() });
  try {
    const opts = { endpoint: { provider: "openrouter" as const, url: server.url.href, headers: {}, extraBody: {} }, retries: 0, onText: () => {} };
    await expect(chat([], opts)).rejects.toThrow("overloaded");
    reply = () => Response.json({ choices: [{ message: { content: "まとめて" } }] });
    expect((await chat([], opts)).text).toBe("まとめて");
  } finally {
    await server.stop(true);
  }
});
