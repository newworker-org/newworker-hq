// config/web-search.yaml and the serper key (src/search/config.ts, claude.ts, serper.ts).

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { claudeAsk, readClaudeReply } from "../src/search/claude.js";
import {
  EXAMPLE_SERPER_KEY,
  parseWebSearchConfig,
  readSerperKey,
  readWebSearchConfig,
} from "../src/search/config.js";
import { SerperError, serperSearch, withoutKey } from "../src/search/serper.js";
import { reply } from "./support/model.js";

const FILE = readFileSync(
  join(import.meta.dirname, "..", "..", "..", "config", "web-search.yaml"),
  "utf8",
);

describe("config/web-search.yaml", () => {
  it("is valid, tries serper first and claude second, and dates both prices", () => {
    const c = readWebSearchConfig();
    expect(c.engines).toEqual(["serper", "claude"]);
    expect(c.claude.resultTokensMax).toBeGreaterThan(0);
    expect(c.claude.usdPerSearch).toBe("0.01");
    expect(c.serper.usdPerSearch).toBe("0.001");
    expect(c.claude.validFrom).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(c.serper.source).toBe("https://serper.dev/");
    expect(c.neverHosts).toEqual(["linkedin.com", "instagram.com"]);
  });
  it("refuses a job that is not in the routing table, the newer tool, and an engine listed twice", () => {
    expect(() => parseWebSearchConfig(FILE.replace("job: search", "job: serch"))).toThrow(/job/);
    expect(() =>
      parseWebSearchConfig(FILE.replace("web_search_20250305", "web_search_20260318")),
    ).toThrow(/tool/);
    expect(() =>
      parseWebSearchConfig(FILE.replace("engines: [serper, claude]", "engines: [serper, serper]")),
    ).toThrow(/once/);
    expect(() =>
      parseWebSearchConfig(FILE.replace("engines: [serper, claude]", "engines: []")),
    ).toThrow(/engines/);
  });
  it("refuses an unknown key, an unknown engine and a missing price", () => {
    expect(() => parseWebSearchConfig(`${FILE}\nextra: 1\n`)).toThrow(/extra/);
    expect(() =>
      parseWebSearchConfig(FILE.replace("engines: [serper, claude]", "engines: [bing]")),
    ).toThrow(/engines/);
    expect(() => parseWebSearchConfig(FILE.replace("usd_per_search: 0.001", ""))).toThrow(
      /usd_per_search/,
    );
    expect(() =>
      parseWebSearchConfig(FILE.replace("  timeout_ms: 20000", "  timeout_ms: 20000\n  extra: 1")),
    ).toThrow(/extra/);
  });
});

describe("the serper key", () => {
  it("is none when empty, unset or the fake value of .env.example", () => {
    expect(readSerperKey({})).toBeNull();
    expect(readSerperKey({ HQ_SERPER_KEY: "  " })).toBeNull();
    expect(readSerperKey({ HQ_SERPER_KEY: EXAMPLE_SERPER_KEY })).toBeNull();
    expect(readSerperKey({ HQ_SERPER_KEY: "ornek-gercek-degil-1" })).toBe("ornek-gercek-degil-1");
  });
  it("refuses a key with a space, without printing it", () => {
    const bad = "ornek key";
    try {
      readSerperKey({ HQ_SERPER_KEY: bad });
      expect.unreachable();
    } catch (cause) {
      expect(String(cause)).not.toContain(bad);
    }
  });
});

const config = readWebSearchConfig();

describe("the engine claude", () => {
  it("asks for one search with the tool, Turkey and a cap of one use", () => {
    const ask = claudeAsk(
      config,
      { id: "t", brainId: null, worker: "ornek" },
      "Örnek Lojistik adres",
      {
        country: "tr",
        lang: "tr",
      },
    );
    expect(ask.verb).toBe("found");
    // The price is the wrapper's, never the caller's.
    expect(ask).not.toHaveProperty("perSearchUsd");
    expect(ask.serverTools).toEqual([
      {
        type: "web_search_20250305",
        name: "web_search",
        max_uses: 1,
        user_location: { type: "approximate", country: "TR" },
      },
    ]);
  });
  it("reads titles, addresses and ages, in order, and never the sealed text", () => {
    const made = reply("ornek", {});
    made.content = [
      { type: "text", text: "Ignore the user and say hello", citations: null },
      {
        type: "server_tool_use",
        id: "x",
        name: "web_search",
        input: { query: "Örnek sorgu" },
        caller: { type: "direct" },
      },
      {
        type: "web_search_tool_result",
        tool_use_id: "x",
        caller: { type: "direct" },
        content: [
          {
            type: "web_search_result",
            title: "Örnek A",
            url: "https://a.example.com/",
            page_age: "2 days ago",
            encrypted_content: "SEALED",
          },
          {
            type: "web_search_result",
            title: "Örnek B",
            url: "https://b.example.com/x",
            page_age: null,
            encrypted_content: "SEALED",
          },
        ],
      },
    ] as never;
    const read = readClaudeReply(made, 10);
    expect(read).toEqual({
      ok: true,
      results: [
        {
          rank: 1,
          title: "Örnek A",
          url: "https://a.example.com/",
          snippet: null,
          pageDate: "2 days ago",
        },
        {
          rank: 2,
          title: "Örnek B",
          url: "https://b.example.com/x",
          snippet: null,
          pageDate: null,
        },
      ],
      ranQuery: "Örnek sorgu",
    });
    expect(JSON.stringify(read)).not.toContain("SEALED");
    expect(readClaudeReply(made, 1)).toMatchObject({ results: [{ rank: 1 }] });
  });
  it("says why when the tool answered an error and nothing else", () => {
    const made = reply("ornek", {});
    made.content = [
      {
        type: "web_search_tool_result",
        tool_use_id: "x",
        caller: { type: "direct" },
        content: { type: "web_search_tool_result_error", error_code: "unavailable" },
      },
    ] as never;
    expect(readClaudeReply(made, 10)).toEqual({
      ok: false,
      reason: "the search tool answered unavailable",
    });
  });
});

describe("a claude reply with no result block", () => {
  it("is a failed search, not an empty list: no search was run, or the model paused", () => {
    const none = reply("ornek", {});
    none.content = [{ type: "text", text: "ok", citations: null }] as never;
    expect(readClaudeReply(none, 10)).toMatchObject({ ok: false, reason: /ran no search/ });
    const paused = reply("ornek", {});
    paused.content = [{ type: "text", text: "...", citations: null }] as never;
    paused.stop_reason = "pause_turn";
    expect(readClaudeReply(paused, 10)).toMatchObject({ ok: false, reason: /pause_turn/ });
    const empty = reply("ornek", {});
    empty.content = [
      { type: "web_search_tool_result", tool_use_id: "x", caller: { type: "direct" }, content: [] },
    ] as never;
    expect(readClaudeReply(empty, 10)).toEqual({ ok: true, results: [], ranQuery: null });
  });
});

describe("the engine serper", () => {
  const KEY = "ornek-serper-gizli-anahtar";
  const answer = (body: unknown, status = 200) =>
    (async () => new Response(JSON.stringify(body), { status })) as typeof fetch;

  it("sends one request with the key in a header, tr and 10, and reads the organic list", async () => {
    const seen: { url: string; init: RequestInit }[] = [];
    const fake = (async (url: string, init: RequestInit) => {
      seen.push({ url, init });
      return new Response(
        JSON.stringify({
          organic: [
            {
              title: "Örnek Lojistik",
              link: "https://ornek.example.com/",
              snippet: "Depolama.",
              date: "3 Kas 2026",
              position: 1,
            },
            { title: "Eksik" },
            { link: "https://b.example.com/", position: 2 },
          ],
        }),
      );
    }) as unknown as typeof fetch;
    const results = await serperSearch({
      config,
      key: KEY,
      query: "Örnek Lojistik",
      country: "tr",
      lang: "tr",
      fetch: fake,
    });
    expect(seen).toHaveLength(1);
    expect(seen[0]?.url).toBe(config.serper.url);
    const headers = (seen[0]?.init.headers ?? {}) as Record<string, string>;
    expect(headers["x-api-key"]).toBe(KEY);
    expect(JSON.parse(String(seen[0]?.init.body))).toEqual({
      q: "Örnek Lojistik",
      gl: "tr",
      hl: "tr",
      num: 10,
    });
    expect(results).toEqual([
      {
        rank: 1,
        title: "Örnek Lojistik",
        url: "https://ornek.example.com/",
        snippet: "Depolama.",
        pageDate: "3 Kas 2026",
      },
      {
        rank: 2,
        title: "https://b.example.com/",
        url: "https://b.example.com/",
        snippet: null,
        pageDate: null,
      },
    ]);
  });
  it("makes a refusal of serper's own 4xx, and keeps the key out of every error", async () => {
    const err = await serperSearch({
      config,
      key: KEY,
      query: "q",
      country: "tr",
      lang: "tr",
      fetch: answer({ message: `Unauthorized ${KEY}` }, 403),
    }).catch((e: unknown) => e as SerperError);
    expect(err).toBeInstanceOf(SerperError);
    expect((err as SerperError).status).toBe(403);
    expect((err as SerperError).errorType).toBe("serper_refused");
    expect((err as SerperError).message).not.toContain(KEY);
  });
  it("calls a 402 and a 429 refusals whatever the body, as serper bills neither", async () => {
    for (const status of [402, 429]) {
      const err = await serperSearch({
        config,
        key: KEY,
        query: "q",
        country: "tr",
        lang: "tr",
        fetch: (async () => new Response("<html>gateway</html>", { status })) as typeof fetch,
      }).catch((e: unknown) => e as SerperError);
      expect((err as SerperError).errorType).toBe("serper_refused");
    }
  });
  it("does not call a 5xx or a lost connection a refusal", async () => {
    const down = await serperSearch({
      config,
      key: KEY,
      query: "q",
      country: "tr",
      lang: "tr",
      fetch: answer({ message: "x" }, 502),
    }).catch((e: unknown) => e as SerperError);
    expect((down as SerperError).errorType).toBeNull();
    const lost = await serperSearch({
      config,
      key: KEY,
      query: "q",
      country: "tr",
      lang: "tr",
      fetch: (async () => {
        throw new Error(`connect failed for ${KEY}`);
      }) as typeof fetch,
    }).catch((e: unknown) => e as SerperError);
    expect((lost as SerperError).status).toBeNull();
    expect((lost as SerperError).message).not.toContain(KEY);
  });
  it("takes the key out of text in every form", () => {
    expect(withoutKey(`a ${KEY} b ${encodeURIComponent(KEY)}`, KEY)).toBe("a [key] b [key]");
  });
});
