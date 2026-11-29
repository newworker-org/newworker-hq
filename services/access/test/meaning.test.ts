// The meaning provider: what the server's answer must look like, and the fake that tests use.

import { describe, expect, it } from "vitest";
import {
  checkEmbedding,
  fakeMeaning,
  httpMeaning,
  MEANING_DIMENSIONS,
  vectorText,
} from "../src/model/meaning.js";

const vec = (x = 0.1) => new Array<number>(MEANING_DIMENSIONS).fill(x);
const cosine = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * (b[i] ?? 0), 0);

describe("the server's answer is checked", () => {
  it("takes one vector of 1,024 finite numbers per text", () => {
    expect(checkEmbedding({ vectors: [vec()], tokens: 7 }, 1).tokens).toBe(7);
  });
  it("refuses a wrong count, a wrong size, or a number that is not finite", () => {
    expect(() => checkEmbedding({ vectors: [vec()], tokens: 1 }, 2)).toThrow(/2 vectors/);
    expect(() => checkEmbedding({ vectors: [[0.1]], tokens: 1 }, 1)).toThrow(/1024/);
    expect(() => checkEmbedding({ vectors: [vec(Number.NaN)], tokens: 1 }, 1)).toThrow(/1024/);
    expect(() => checkEmbedding({ vectors: [vec()] }, 1)).not.toThrow();
    expect(() => checkEmbedding(null, 1)).toThrow();
  });
});

describe("the http provider", () => {
  it("posts the texts to /embed and returns the checked answer", async () => {
    let seen: { url: string; body: string } | null = null;
    const fetcher = (async (url: string, init: RequestInit) => {
      seen = { url, body: String(init.body) };
      return new Response(JSON.stringify({ vectors: [vec()], tokens: 3 }));
    }) as unknown as typeof fetch;
    const got = await httpMeaning("http://127.0.0.1:8790/", fetcher).embed(["Örnek."]);
    expect(got.tokens).toBe(3);
    expect(seen).toEqual({ url: "http://127.0.0.1:8790/embed", body: '{"texts":["Örnek."]}' });
  });
  it("says what the server answered when it is not ok", async () => {
    const fetcher = (async () => new Response("x", { status: 503 })) as unknown as typeof fetch;
    await expect(httpMeaning("http://127.0.0.1:8790", fetcher).embed(["Örnek."])).rejects.toThrow(
      "the meaning server answered 503",
    );
  });
});

describe("the fake", () => {
  it("gives the same vector for the same text, of length 1, and texts that share words are closer", async () => {
    const [a, b, c] = (
      await fakeMeaning().embed([
        "Örnek ödeme otuz gün",
        "Örnek ödeme otuz gün",
        "kira yenilenir her yıl",
      ])
    ).vectors as [number[], number[], number[]];
    expect(a).toEqual(b);
    expect(cosine(a, a)).toBeCloseTo(1, 6);
    expect(cosine(a, c)).toBeLessThan(0.5);
  });
});

describe("a vector goes to the database as one text", () => {
  it("looks like [0.1,0.2]", () => {
    expect(vectorText([0.1, 0.2])).toBe("[0.1,0.2]");
  });
});
