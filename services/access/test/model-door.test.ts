// The one door for model calls (CLAUDE.md, rule 4; events.md, "Money", rule 1), the parts of
// it that need no database: who may import the provider's SDK, that no model is named in code,
// the real provider's requests (to a fetch that never leaves this process), cards, and the
// helpers the wrapper reads a request and a reply with.

import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { anthropicProvider } from "../src/model/anthropic.js";
import { readCard } from "../src/model/cards.js";
import {
  billedTokens,
  byteEstimate,
  cacheUse,
  dayOf,
  errorText,
  monthOf,
  withMargin,
} from "../src/model/index.js";
import { folderCards } from "../src/platform/node.js";
import { providerError, reply } from "./support/model.js";

const ROOT = join(import.meta.dirname, "..");

function files(dir: string, pattern: RegExp): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "node_modules" ? [] : files(path, pattern);
    return pattern.test(entry.name) ? [path] : [];
  });
}

describe("one door", () => {
  const sources = files(join(ROOT, "src"), /\.ts$/);

  it("the provider's SDK is imported for its code only in src/model/", () => {
    const found = sources.filter((path) =>
      /^\s*import\s+(?!type\b)[^;]*["']@anthropic-ai\/sdk/m.test(readFileSync(path, "utf8")),
    );
    expect(found.map((p) => relative(ROOT, p))).toEqual(["src/model/anthropic.ts"]);
  });

  it("no source file names the provider's address but the real provider", () => {
    const found = sources.filter((path) => readFileSync(path, "utf8").includes("anthropic.com"));
    expect(found.map((p) => relative(ROOT, p))).toEqual(["src/model/anthropic.ts"]);
  });

  it("no model is named in the service's code or tests: models live in config/ only", () => {
    const all = [...sources, ...files(join(ROOT, "test"), /\.ts$/)];
    const named = all.filter((path) =>
      /\bclaude-(haiku|sonnet|opus|fable|mythos)\b|\bclaude-\d/i.test(readFileSync(path, "utf8")),
    );
    expect(named.map((p) => relative(ROOT, p))).toEqual([]);
  });
});

describe("the real provider, against a fetch that stays in this process", () => {
  it("sends the key, to the provider's own address, and reads the answer as given", async () => {
    const seen: { url: string; key: string | null; body: unknown }[] = [];
    const fake: typeof fetch = async (input, init) => {
      const request = new Request(input, init);
      const url = request.url;
      seen.push({
        url,
        // SDK 1.x sends the key as a bearer token.
        key: request.headers.get("authorization"),
        body: JSON.parse(await request.text()),
      });
      const body = url.endsWith("/count_tokens")
        ? { input_tokens: 17 }
        : reply("ornek-model", { input_tokens: 17, output_tokens: 3 });
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { "content-type": "application/json", "request-id": "req_ornek" },
      });
    };
    const provider = anthropicProvider({ apiKey: "ornek-key", fetch: fake, maxRetries: 0 });
    const request = {
      model: "ornek-model",
      max_tokens: 8,
      messages: [{ role: "user" as const, content: "Merhaba" }],
    };
    expect(await provider.countTokens(request)).toBe(17);
    const answer = await provider.create(request);
    expect(answer.usage).toMatchObject({ input_tokens: 17, output_tokens: 3 });
    expect(seen.map((s) => s.url)).toEqual([
      "https://api.anthropic.com/v1/messages/count_tokens",
      "https://api.anthropic.com/v1/messages",
    ]);
    expect(seen.map((s) => s.key)).toEqual(["Bearer ornek-key", "Bearer ornek-key"]);
    expect(seen[1]?.body).toEqual(request);
    // Counting sends no max_tokens: it is not a call.
    expect(seen[0]?.body).toEqual({ model: "ornek-model", messages: request.messages });
  });

  it("an error answer is thrown with its status, for the wrapper's failed step", async () => {
    const fake: typeof fetch = async () =>
      new Response(JSON.stringify({ type: "error", error: { type: "overloaded_error" } }), {
        status: 529,
        headers: { "content-type": "application/json" },
      });
    const provider = anthropicProvider({ apiKey: "ornek-key", fetch: fake, maxRetries: 0 });
    const failed = await provider
      .create({ model: "ornek-model", max_tokens: 8, messages: [{ role: "user", content: "x" }] })
      .catch((cause: unknown) => cause);
    expect(errorText(failed)).toMatch(/^529 /);
  });
});

describe("reading a request and a reply", () => {
  it("finds cache marks anywhere, and tells the 1-hour ones apart", () => {
    expect(cacheUse({ messages: [{ role: "user", content: "x" }] })).toEqual({
      m5: false,
      h1: false,
    });
    expect(
      cacheUse({ system: [{ type: "text", text: "x", cache_control: { type: "ephemeral" } }] }),
    ).toEqual({ m5: true, h1: false });
    expect(
      cacheUse({
        messages: [
          {
            role: "user",
            content: [{ type: "text", text: "x", cache_control: { type: "ephemeral", ttl: "1h" } }],
          },
        ],
        tools: [{ name: "t", input_schema: {}, cache_control: { type: "ephemeral" } }],
      }),
    ).toEqual({ m5: true, h1: true });
  });

  it("splits cache writes by time, and prices writes it was not told about as 1-hour ones", () => {
    const usage = reply("m", {
      input_tokens: 5,
      output_tokens: 6,
      cache_read_input_tokens: 7,
      cache_creation_input_tokens: 30,
      cache_creation: { ephemeral_5m_input_tokens: 10, ephemeral_1h_input_tokens: 15 },
    }).usage;
    expect(billedTokens(usage)).toEqual({
      input: 5,
      output: 6,
      cacheRead: 7,
      cacheWrite5m: 10,
      cacheWrite1h: 20,
    });
    const plain = reply("m", { input_tokens: 5, output_tokens: 6 }).usage;
    expect(billedTokens(plain)).toEqual({
      input: 5,
      output: 6,
      cacheRead: 0,
      cacheWrite5m: 0,
      cacheWrite1h: 0,
    });
  });

  it("one token per byte, when counting fails: Turkish letters are two bytes each", () => {
    const n = byteEstimate({
      model: "m",
      max_tokens: 1,
      messages: [{ role: "user", content: "ğğ" }],
    });
    expect(n).toBe(
      new TextEncoder().encode('{"messages":[{"role":"user","content":"ğğ"}]}').length,
    );
  });

  it("the margin on a count is whole tokens, rounded up, with no floating-point surprise", () => {
    expect([0, 1, 10, 100, 1000, 1234].map(withMargin)).toEqual([0, 2, 11, 110, 1100, 1358]);
  });

  it("the month and the day are the calendar's, in UTC", () => {
    const at = new Date("2026-12-31T23:30:00.000Z");
    expect(monthOf(at)).toEqual([
      new Date("2026-12-01T00:00:00.000Z"),
      new Date("2027-01-01T00:00:00.000Z"),
    ]);
    expect(dayOf(at)).toBe("2026-12-31");
  });

  it("an error in a few words, with its status", () => {
    expect(errorText(providerError(529))).toBe("529 OverloadedError: Overloaded");
    expect(errorText(new TypeError("fetch failed"))).toBe("TypeError: fetch failed");
  });
});

describe("a worker's card", () => {
  const dir = mkdtempSync(join(tmpdir(), "hq-cards-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("reads the cap and keep_messages, and nothing else is needed", () => {
    expect(readCard("reader", { worker: "reader", budget: { usd: 0.05 }, job: "read" })).toEqual({
      worker: "reader",
      version: 1,
      budgetUsd: "0.05",
      keepMessages: false,
    });
    expect(readCard("reader", { worker: "reader", keep_messages: true })).toMatchObject({
      budgetUsd: null,
      keepMessages: true,
    });
  });

  it.each([
    ["another worker's card", { worker: "checker" }],
    ["no worker", { budget: { usd: 1 } }],
    ["a cap below zero", { worker: "reader", budget: { usd: -1 } }],
    ["a cap as words", { worker: "reader", budget: { usd: "five" } }],
    ["a cap with an exponent", { worker: "reader", budget: { usd: 1e-7 } }],
    ["keep_messages as text", { worker: "reader", keep_messages: "yes" }],
  ])("refuses %s: a broken card is a fault, never no cap", (_, card) => {
    expect(() => readCard("reader", card)).toThrow();
  });

  it("from a folder: the file, no file, a broken file, and a name that is not a name", async () => {
    writeFileSync(join(dir, "reader.yaml"), "worker: reader\nbudget: {usd: 0.05}\n");
    writeFileSync(join(dir, "broken.yaml"), "worker: [\n");
    const cards = folderCards(dir);
    expect(await cards.get("reader")).toMatchObject({ budgetUsd: "0.05" });
    expect(await cards.get("nobody")).toBeNull();
    await expect(cards.get("broken")).rejects.toThrow();
    await expect(cards.get("../reader")).rejects.toThrow(/not a worker's name/);
    await expect(cards.get("Reader")).rejects.toThrow(/not a worker's name/);
  });
});
