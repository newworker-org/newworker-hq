// The loop's file store in production (task G7C): src/platform/gate.ts against a fake file gate.

import { describe, expect, it, vi } from "vitest";
import { gateStore } from "../src/platform/gate.js";

const BASE = "http://files.hq-work.internal";
const KEY = "brains/00000000-0000-4000-8000-000000000001/search/ornek.txt";

type Seen = { url: string; method: string; length: string | null; body: string | null };

function fakeGate(answer: (s: Seen) => Response = () => new Response(null, { status: 204 })) {
  const seen: Seen[] = [];
  const fetchFn = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    let body: string | null = null;
    if (init?.body instanceof ReadableStream) body = await new Response(init.body).text();
    const s: Seen = {
      url: String(input),
      method: init?.method ?? "GET",
      length: headers.get("Content-Length"),
      body,
    };
    seen.push(s);
    return answer(s);
  });
  return { seen, fetchFn: fetchFn as unknown as typeof fetch };
}

const stream = (text: string) => new Response(text).body as ReadableStream<Uint8Array>;

describe("gateStore", () => {
  it("puts with its length, streamed", async () => {
    const g = fakeGate();
    await gateStore(BASE, g.fetchFn).put(KEY, stream("Örnek list"), 11);
    expect(g.seen).toEqual([
      { url: `${BASE}/${KEY}`, method: "PUT", length: "11", body: "Örnek list" },
    ]);
  });

  it("reads a size from X-Size, and null on 404", async () => {
    const there = fakeGate(() => new Response(null, { status: 204, headers: { "X-Size": "42" } }));
    expect(await gateStore(BASE, there.fetchFn).size(KEY)).toBe(42);
    expect(there.seen[0]).toMatchObject({ url: `${BASE}/${KEY}`, method: "HEAD" });
    const gone = fakeGate(() => new Response(null, { status: 404 }));
    expect(await gateStore(BASE, gone.fetchFn).size(KEY)).toBeNull();
  });

  it("removes, and aborts an upload by its id", async () => {
    const g = fakeGate();
    const store = gateStore(`${BASE}/`, g.fetchFn);
    await store.remove(KEY);
    await store.abortParts(KEY, "upload id/1");
    expect(g.seen.map((s) => [s.method, s.url])).toEqual([
      ["DELETE", `${BASE}/${KEY}`],
      ["DELETE", `${BASE}/${KEY}?upload=upload%20id%2F1`],
    ]);
  });

  it("throws on any other answer, with the status only", async () => {
    const g = fakeGate(() => new Response("secret body", { status: 500 }));
    const store = gateStore(BASE, g.fetchFn);
    await expect(store.remove(KEY)).rejects.toThrow(/^The file gate answered 500\.$/);
    await expect(store.put(KEY, stream("x"), 1)).rejects.toThrow("answered 500");
    await expect(store.size(KEY)).rejects.toThrow("answered 500");
    const notFound = fakeGate(() => new Response(null, { status: 404 }));
    await expect(gateStore(BASE, notFound.fetchFn).remove(KEY)).rejects.toThrow("answered 404");
  });

  it("refuses a key that is not plain before any request", async () => {
    const g = fakeGate();
    const store = gateStore(BASE, g.fetchFn);
    for (const key of ["../x", "brains//x", "", "brains/a b"]) {
      await expect(store.put(key, stream("x"), 1)).rejects.toThrow("not a plain");
      await expect(store.size(key)).rejects.toThrow("not a plain");
      await expect(store.remove(key)).rejects.toThrow("not a plain");
      await expect(store.abortParts(key, "u")).rejects.toThrow("not a plain");
    }
    await expect(store.put(KEY, stream("x"), -1)).rejects.toThrow("whole number");
    expect(g.seen).toEqual([]);
  });

  it("never opens an upload", async () => {
    const g = fakeGate();
    const store = gateStore(BASE, g.fetchFn);
    await expect(store.startParts(KEY, "0".repeat(64))).rejects.toThrow("not on the loop's store");
    await expect(store.putPart(KEY, "u", 1, stream("x"), 1)).rejects.toThrow(
      "not on the loop's store",
    );
    await expect(store.finishParts(KEY, "u", [])).rejects.toThrow("not on the loop's store");
    expect(g.seen).toEqual([]);
  });

  it("is made only for http://….internal with nothing after the host", () => {
    for (const base of [
      "https://files.hq-work.internal",
      "http://files.example.com",
      "http://internal",
      "http://files.hq-work.internal.example.com",
      "http://files.hq-work.internal/x",
      "http://files.hq-work.internal?x=1",
      "http://u:p@files.hq-work.internal",
      "files.hq-work.internal",
      "",
    ]) {
      expect(() => gateStore(base, fakeGate().fetchFn), base).toThrow("file gate's address");
    }
    expect(() => gateStore("http://files.hq-work.internal:8080")).not.toThrow();
  });
});
