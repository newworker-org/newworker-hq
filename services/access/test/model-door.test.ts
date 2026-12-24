// The one door for model calls (CLAUDE.md, rule 4; events.md, "Money", rule 1), the parts of
// it that need no database: who may import the provider's SDK, that no model is named in code,
// the real provider's requests (to a fetch that never leaves this process), cards, and the
// helpers the wrapper reads a request and a reply with.

import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import Anthropic from "@anthropic-ai/sdk";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import {
  ANTHROPIC_VERSION,
  anthropicProvider,
  BETAS,
  CALL_TIMEOUT_MS,
  ownFetch,
  ownHeaders,
  withoutKey,
} from "../src/model/anthropic.js";
import { readCard } from "../src/model/cards.js";
import {
  billedTokens,
  byteEstimate,
  cacheUse,
  dayOf,
  errorText,
  monthOf,
  neverConnected,
  refusedByProvider,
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

/**
 * Every module a file loads: "import … from", a bare "import '…'", "export … from", "import(…)"
 * and "require(…)". "type" says whether it is for types only, which loads no code.
 */
function loads(source: string): { spec: string; type: boolean }[] {
  // Comments first out, so "import" in a sentence starts no match.
  const text = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const found: { spec: string; type: boolean }[] = [];
  const forms = [
    /\b(import|export)\b(\s+type\b)?[^;'"`]*?\bfrom\s*(["'`])([^"'`]+)\3/g,
    /\bimport\s*(["'`])([^"'`]+)\1/g,
    /\bimport\s*\(\s*(["'`])([^"'`]+)\1/g,
    /\brequire\s*\(\s*(["'`])([^"'`]+)\1/g,
  ];
  for (const [i, form] of forms.entries()) {
    for (const m of text.matchAll(form)) {
      if (i === 0) found.push({ spec: m[4] ?? "", type: Boolean(m[2]) });
      else found.push({ spec: m[2] ?? "", type: false });
    }
  }
  return found;
}

describe("one door", () => {
  const sources = files(join(ROOT, "src"), /\.ts$/);
  const rel = (p: string) => relative(ROOT, p);
  const inModel = (p: string) => rel(p).startsWith("src/model/");

  it("the scan finds every way of loading a module", () => {
    const sample = [
      'import A from "a";',
      'import type { B } from "b";',
      'export { C } from "c";',
      'export * from "d";',
      'export type { E } from "e";',
      'const f = await import("f");',
      "const g = require('g');",
      'import "h";',
      "import {\n  I,\n  J,\n} from 'i';",
    ].join("\n");
    expect(loads(sample)).toEqual([
      { spec: "a", type: false },
      { spec: "b", type: true },
      { spec: "c", type: false },
      { spec: "d", type: false },
      { spec: "e", type: true },
      { spec: "i", type: false },
      { spec: "h", type: false },
      { spec: "f", type: false },
      { spec: "g", type: false },
    ]);
  });

  it("the provider's SDK is named only in src/model/, and its code is loaded only by anthropic.ts", () => {
    const named = sources.filter(
      (p) => !inModel(p) && /anthropic-ai/i.test(readFileSync(p, "utf8")),
    );
    expect(named.map(rel)).toEqual([]);
    const loaded = sources.filter((p) =>
      loads(readFileSync(p, "utf8")).some((l) => !l.type && l.spec.startsWith("@anthropic-ai/")),
    );
    expect(loaded.map(rel)).toEqual(["src/model/anthropic.ts"]);
  });

  it("only the test call's runner and the loop's provider make the real provider: src/model/anthropic.ts is loaded by them alone", () => {
    const target = join(ROOT, "src/model/anthropic.ts");
    const loaders = sources.filter((p) =>
      loads(readFileSync(p, "utf8")).some(
        (l) =>
          l.spec.startsWith(".") && join(dirname(p), l.spec.replace(/\.js$/, ".ts")) === target,
      ),
    );
    // The worker loop's provider joined this list by review (task E0).
    expect(loaders.map(rel).sort()).toEqual(["src/model/real.ts", "src/model/try.ts"]);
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
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("sends the key, to the provider's own address, and reads the answer as given", async () => {
    // What the environment could say to the SDK, and must not change: where calls go, what is
    // logged, and which headers are sent.
    vi.stubEnv("ANTHROPIC_BASE_URL", "http://127.0.0.1:9");
    vi.stubEnv("ANTHROPIC_LOG", "debug");
    vi.stubEnv("ANTHROPIC_CUSTOM_HEADERS", "anthropic-beta: ornek-beta\nx-ornek: 1");
    const printed: unknown[] = [];
    for (const name of ["log", "info", "debug", "warn", "error"] as const) {
      vi.spyOn(console, name).mockImplementation((...args: unknown[]) => {
        printed.push(args);
      });
    }
    const seen: { url: string; key: string | null; body: unknown; headers: string[] }[] = [];
    const fake: typeof fetch = async (input, init) => {
      const request = new Request(input, init);
      const url = request.url;
      seen.push({
        url,
        // SDK 1.x sends the key as a bearer token.
        key: request.headers.get("authorization"),
        body: JSON.parse(await request.text()),
        headers: [...request.headers.keys()],
      });
      const body = url.endsWith("/count_tokens")
        ? { input_tokens: 17 }
        : reply("ornek-model", { input_tokens: 17, output_tokens: 3 });
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { "content-type": "application/json", "request-id": "req_ornek" },
      });
    };
    const provider = anthropicProvider({ apiKey: "ornek-key", fetch: fake });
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
    for (const s of seen) {
      expect(s.headers).not.toContain("anthropic-beta");
      expect(s.headers).not.toContain("x-ornek");
    }
    expect(printed).toEqual([]);
  });

  /**
   * The signal a fetch is given, as it is. Not `new Request(input, init).signal`: that one goes quiet once its
   * Request is cleaned up from memory (see ownFetch in src/model/anthropic.ts).
   */
  function signalOf(init: RequestInit | undefined): AbortSignal {
    if (!init?.signal) throw new Error("the fetch was given no signal");
    return init.signal;
  }

  /** A fetch that answers both calls and keeps the headers of each request. */
  function headersSeen() {
    const seen: Headers[] = [];
    const fake: typeof fetch = async (input, init) => {
      const request = new Request(input, init);
      seen.push(request.headers);
      const body = request.url.endsWith("/count_tokens")
        ? { input_tokens: 1 }
        : reply("ornek-model", { input_tokens: 1, output_tokens: 1 });
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    };
    return { seen, fake };
  }
  const small = {
    model: "ornek-model",
    max_tokens: 8,
    messages: [{ role: "user" as const, content: "Merhaba" }],
  };

  it("sends the API version the SDK itself sends, and the betas the code chose, on every request", async () => {
    const { seen, fake } = headersSeen();
    const provider = anthropicProvider({ apiKey: "ornek-key", fetch: fake });
    await provider.countTokens(small);
    await provider.create(small);
    expect(seen).toHaveLength(2);
    for (const headers of seen) {
      expect(headers.get("anthropic-version")).toBe(ANTHROPIC_VERSION);
      expect(headers.get("anthropic-beta")).toBe(BETAS.length === 0 ? null : BETAS.join(","));
    }
  });

  it("a stop cuts a call on its way: the signal reaches the fetch, and the call fails with no status", async () => {
    let reached: AbortSignal | null = null;
    const fake: typeof fetch = (_input, init) => {
      const signal = signalOf(init);
      reached = signal;
      // Never answers; ends only when the signal fires.
      return new Promise((_ok, fail) => {
        signal.addEventListener("abort", () => fail(signal.reason), { once: true });
      });
    };
    const provider = anthropicProvider({ apiKey: "ornek-key", fetch: fake });
    const stop = new AbortController();
    const going = provider.create(small, stop.signal);
    while (reached === null) await new Promise((r) => setTimeout(r, 5));
    stop.abort();
    const cause = await going.then(
      () => null,
      (e: unknown) => e,
    );
    expect(cause).toBeInstanceOf(Error);
    expect((cause as { status?: unknown }).status ?? null).toBeNull();
    // Not a refusal and not a connection that never opened: the wrapper costs it at its hold.
    expect(refusedByProvider(cause)).toBe(false);
    expect(neverConnected(cause)).toBe(false);
  });

  it("the API version pinned here is the one the SDK sends: an SDK that changes it fails here", async () => {
    vi.stubEnv("ANTHROPIC_CUSTOM_HEADERS", ""); // the SDK on its own, whatever this shell says
    let sent: string | null = null;
    const sdk = new Anthropic({
      apiKey: "ornek-key",
      fetch: async (input, init) => {
        sent = new Request(input, init).headers.get("anthropic-version");
        return new Response(JSON.stringify({ input_tokens: 1 }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      },
    });
    await sdk.messages.countTokens({ model: small.model, messages: small.messages });
    expect(sent).toBe(ANTHROPIC_VERSION);
  });

  it("keeps a beta the code sends on purpose, and drops every header ANTHROPIC_CUSTOM_HEADERS adds or changes", async () => {
    vi.stubEnv(
      "ANTHROPIC_CUSTOM_HEADERS",
      [
        "anthropic-beta: ornek-env-beta",
        "anthropic-version: 1999-01-01",
        "authorization: Bearer ornek-other-key",
        "anthropic-workspace-id: ornek-workspace",
        "x-ornek: 1",
      ].join("\n"),
    );
    const { seen, fake } = headersSeen();
    const provider = anthropicProvider({
      apiKey: "ornek-key",
      fetch: fake,
      betas: ["ornek-beta-2026-01-01", "ornek-beta-2026-02-01"],
    });
    await provider.countTokens(small);
    await provider.create(small);
    expect(seen).toHaveLength(2);
    for (const headers of seen) {
      expect(headers.get("anthropic-beta")).toBe("ornek-beta-2026-01-01,ornek-beta-2026-02-01");
      expect(headers.get("anthropic-version")).toBe(ANTHROPIC_VERSION);
      expect(headers.get("authorization")).toBe("Bearer ornek-key");
      expect(headers.has("anthropic-workspace-id")).toBe(false);
      expect(headers.has("x-ornek")).toBe(false);
    }
  });

  it("the filter keeps only the listed betas and sets the version and the key itself", () => {
    const given = new Headers({
      "anthropic-beta": "ornek-env-beta, ornek-beta-2026-01-01",
      "anthropic-version": "1999-01-01",
      authorization: "Bearer ornek-other-key",
      accept: "application/json",
      "x-stainless-retry-count": "0",
      "x-ornek": "1",
    });
    const kept = ownHeaders(given, "ornek-key", ["ornek-beta-2026-01-01"]);
    expect(Object.fromEntries(kept)).toEqual({
      accept: "application/json",
      "anthropic-beta": "ornek-beta-2026-01-01",
      "anthropic-version": ANTHROPIC_VERSION,
      authorization: "Bearer ornek-key",
      "x-stainless-retry-count": "0",
    });
    expect(ownHeaders(given, "ornek-key", []).has("anthropic-beta")).toBe(false);
  });

  const ask = {
    model: "ornek-model",
    max_tokens: 16_000,
    messages: [{ role: "user" as const, content: "x" }],
  };

  it("an error answer is thrown with its status, for the wrapper's failed step, and sent once", async () => {
    let sent = 0;
    const fake: typeof fetch = async () => {
      sent += 1;
      return new Response(JSON.stringify({ type: "error", error: { type: "overloaded_error" } }), {
        status: 529,
        headers: { "content-type": "application/json" },
      });
    };
    const provider = anthropicProvider({ apiKey: "ornek-key", fetch: fake });
    const failed = await provider.create(ask).catch((cause: unknown) => cause);
    expect(errorText(failed)).toMatch(/^529 /);
    expect(failed).toMatchObject({ status: 529, errorType: "overloaded_error" });
    expect(refusedByProvider(failed)).toBe(true);
    expect(sent).toBe(1);
  });

  it("second review R2, 5: a connection that never opened was never sent; a lost one may have been", async () => {
    const throwing =
      (cause: Error): typeof fetch =>
      async () => {
        throw Object.assign(new TypeError("fetch failed"), { cause });
      };
    const code = (message: string, c: string) =>
      Object.assign(new Error(message), { code: c, syscall: message.split(" ")[0] });
    for (const [c, message] of [
      ["ECONNREFUSED", "connect ECONNREFUSED 127.0.0.1:443"],
      ["ENOTFOUND", "getaddrinfo ENOTFOUND ornek.example"],
      ["EAI_AGAIN", "getaddrinfo EAI_AGAIN ornek.example"],
      ["EHOSTUNREACH", "connect EHOSTUNREACH 10.0.0.1:443"],
      ["ENETUNREACH", "connect ENETUNREACH 10.0.0.1:443"],
    ] as const) {
      const provider = anthropicProvider({
        apiKey: "ornek-key",
        fetch: throwing(code(message, c)),
      });
      const failed = await provider.create(ask).catch((cause: unknown) => cause);
      expect([c, failed]).toMatchObject([c, { name: "APIConnectionError", status: null }]);
      expect([c, neverConnected(failed)]).toEqual([c, true]);
    }
    for (const cause of [
      code("read ECONNRESET", "ECONNRESET"),
      // Third review R2, 1: on an open socket the route can be lost after the request was sent.
      code("read EHOSTUNREACH", "EHOSTUNREACH"),
      code("write ENETUNREACH", "ENETUNREACH"),
      new Error("Network connection lost."),
      new Error("other side closed"),
    ]) {
      const provider = anthropicProvider({ apiKey: "ornek-key", fetch: throwing(cause) });
      const failed = await provider.create(ask).catch((e: unknown) => e);
      expect([cause.message, neverConnected(failed)]).toEqual([cause.message, false]);
    }
    // A status means the provider answered: never "never connected".
    expect(neverConnected(Object.assign(providerError(503), { under: "x (ECONNREFUSED)" }))).toBe(
      false,
    );
    expect(neverConnected(null)).toBe(false);
    // The cause chain counts a Node code only from the connect phase; undici's connect timeout has no syscall.
    const chain = (inner: object) =>
      Object.assign(new TypeError("terminated"), { cause: Object.assign(new Error("x"), inner) });
    expect(neverConnected(chain({ code: "EHOSTUNREACH", syscall: "read" }))).toBe(false);
    expect(neverConnected(chain({ code: "ENETUNREACH", syscall: "write" }))).toBe(false);
    expect(neverConnected(chain({ code: "EHOSTUNREACH" }))).toBe(false);
    expect(neverConnected(chain({ code: "EHOSTUNREACH", syscall: "connect" }))).toBe(true);
    expect(neverConnected(chain({ code: "ENOTFOUND", syscall: "getaddrinfo" }))).toBe(true);
    expect(neverConnected(chain({ code: "ENOTFOUND", syscall: "connect" }))).toBe(false);
    expect(neverConnected(chain({ code: "UND_ERR_CONNECT_TIMEOUT" }))).toBe(true);
    expect(neverConnected({ status: null, under: "Error: read ENETUNREACH (ENETUNREACH)" })).toBe(
      false,
    );
    expect(
      neverConnected({ status: null, under: "Error: connect ETIMEDOUT (UND_ERR_CONNECT_TIMEOUT)" }),
    ).toBe(true);
  });

  it("an error page from a gateway keeps its status, but has no provider error type", async () => {
    for (const [status, body, type] of [
      [502, "<html><body>502 Bad Gateway</body></html>", "text/html"],
      [504, "<html><body>504 Gateway Time-out</body></html>", "text/html"],
      [524, "error code: 524", "text/plain"],
      [503, JSON.stringify({ message: "no healthy upstream" }), "application/json"],
    ] as const) {
      const page: typeof fetch = async () =>
        new Response(body, { status, headers: { "content-type": type } });
      const provider = anthropicProvider({ apiKey: "ornek-key", fetch: page });
      const failed = await provider.create(ask).catch((cause: unknown) => cause);
      expect([status, failed]).toMatchObject([status, { status, errorType: null }]);
      expect([status, refusedByProvider(failed)]).toEqual([status, false]);
    }
  });

  it("only an error status of 4xx or 5xx is a refusal that costs 0 (events.md, Money, 4)", () => {
    for (const status of [400, 429, 500, 529, 599]) {
      expect([status, refusedByProvider(providerError(status))]).toEqual([status, true]);
    }
    for (const status of [200, 204, 304, 600]) {
      expect([status, refusedByProvider(providerError(status))]).toEqual([status, false]);
    }
    // A status with a body that is not the provider's own: a gateway's error page.
    for (const status of [502, 504, 524]) {
      expect([status, refusedByProvider(providerError(status, "<html>", null))]).toEqual([
        status,
        false,
      ]);
    }
    expect(refusedByProvider(new TypeError("terminated"))).toBe(false);
    expect(refusedByProvider(Object.assign(new Error("x"), { status: null }))).toBe(false);
    expect(refusedByProvider(null)).toBe(false);
  });

  it("a call that runs past its time is sent once, never again: it may still be billed", async () => {
    let sent = 0;
    const slow: typeof fetch = async (_input, init) => {
      sent += 1;
      const signal = signalOf(init);
      await new Promise((resolve, reject) => {
        const t = setTimeout(resolve, 500);
        signal.addEventListener("abort", () => {
          clearTimeout(t);
          reject(new DOMException("aborted", "AbortError"));
        });
      });
      return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
    };
    const provider = anthropicProvider({ apiKey: "ornek-key", fetch: slow, callTimeoutMs: 50 });
    const failed = await provider.create(ask).catch((cause: unknown) => cause);
    expect(failed).toBeInstanceOf(Error);
    expect(refusedByProvider(failed)).toBe(false);
    expect(sent).toBe(1);
  });

  // CI, 23 Dec 2026: the test above went red once. Memory had been cleaned up while its call was on the way, and the
  // abort at 50 ms reached nobody. The signal of a Request built from another Request follows it only while the first
  // one is in memory, and nothing kept it there. So the limit and the stop were lost for real calls too.
  it("a stop still reaches a real fetch after memory was cleaned up while the call was on its way", async () => {
    setFlagsFromString("--expose-gc");
    const collect = runInNewContext("gc") as () => void;
    const server = createServer((request, response) => {
      request.resume();
      setTimeout(() => response.end("{}"), 1_000); // too late, unless the stop is lost
    });
    await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
    try {
      const { port } = server.address() as AddressInfo;
      const send = ownFetch(fetch, "ornek-key", []);
      const calls = Array.from({ length: 5 }, async () => {
        const stop = new AbortController();
        const going = send(`http://127.0.0.1:${port}/`, {
          method: "POST",
          body: "{}",
          signal: stop.signal,
        }).then(
          () => "answered",
          (cause: unknown) => (cause as Error).name,
        );
        await new Promise((r) => setTimeout(r, 100));
        collect();
        stop.abort();
        return going;
      });
      expect(await Promise.all(calls)).toEqual(Array(5).fill("AbortError"));
    } finally {
      server.closeAllConnections();
      server.close();
    }
  });

  it("a call may take 10 minutes: a 16,000-token answer from a slow model", () => {
    expect(CALL_TIMEOUT_MS).toBe(600_000);
  });

  it("refuses a key with a line break, a space or a sign that is not printable ASCII", () => {
    for (const key of ["sk-ant-ORNEKSECRET\rabc", " sk-ant-ornek", "sk-ant-örnek", "sk ant"]) {
      let thrown: unknown;
      try {
        anthropicProvider({ apiKey: key });
      } catch (cause) {
        thrown = cause;
      }
      expect(thrown).toBeInstanceOf(Error);
      expect(errorText(thrown)).not.toContain("ORNEKSECRET");
    }
  });

  it("takes the key out of an error's text, also in its escaped form, and keeps no cause", async () => {
    // A backslash is printable ASCII, and JSON writes it twice.
    const key = "sk-ant-ORNEKSECRET\\abc";
    const leaky: typeof fetch = async () => {
      const error = new TypeError(`bad header "Bearer ${key}" ${JSON.stringify({ key })}`);
      (error as Error & { cause?: unknown }).cause = new Error(key);
      throw error;
    };
    const provider = anthropicProvider({ apiKey: key, fetch: leaky });
    for (const call of [() => provider.countTokens(ask), () => provider.create(ask)]) {
      const failed = await call().catch((cause: unknown) => cause);
      const text = errorText(failed);
      expect(text).not.toContain("ORNEKSECRET");
      expect(String((failed as { cause?: unknown }).cause ?? "")).not.toContain("ORNEKSECRET");
    }
    expect(withoutKey(`a ${key} b ${JSON.stringify(key)}`, key)).toBe('a [key] b "[key]"');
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
