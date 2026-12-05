// config/web-search.yaml: the switch between the two search engines, and their prices with dates.
// Node code (it reads a file), never part of src/app.ts. An unknown key is refused, like config/search.yaml.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROUTING_JOBS } from "@hq/contracts";
import { CORE_SCHEMA, load } from "js-yaml";
import { z } from "zod";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");
export const WEB_SEARCH_FILE = join(REPO_ROOT, "config", "web-search.yaml");

export const ENGINES = ["claude", "serper"] as const;
export type Engine = (typeof ENGINES)[number];

/** A price in dollars, written in the file as a plain number. Never zero, never in "1e-3" form. */
const price = z
  .number()
  .positive()
  .finite()
  .transform((n) => {
    const text = String(n);
    if (/e/i.test(text)) throw new Error(`${n} cannot be written as a plain amount of money`);
    return text;
  });
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "a day like 2026-12-05");
const address = z.string().regex(/^https:\/\//, "an https address");

const host = z
  .string()
  .regex(
    /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/,
    "a host in small letters, no scheme",
  );

const shape = z
  .object({
    // The engines in the order they are tried: the first answers, the next only when the one
    // before has no key, refuses for credits or quota, or failed without being billed.
    engines: z
      .array(z.enum(ENGINES))
      .min(1)
      .refine((l) => new Set(l).size === l.length, "an engine is listed once"),
    results: z.number().int().min(1).max(20),
    country: z.string().regex(/^[a-z]{2}$/, "two small letters"),
    lang: z.string().regex(/^[a-z]{2}$/, "two small letters"),
    never_hosts: z.array(host).min(1),
    claude: z
      .object({
        job: z
          .string()
          .refine(
            (j) => (ROUTING_JOBS as readonly string[]).includes(j),
            "a job of the routing table",
          ),
        // The plain tool: the newer one needs code execution and fails on some models.
        tool: z.literal("web_search_20250305"),
        // What one search's results may add to the call as input tokens (the worst case holds it).
        result_tokens_max: z.number().int().min(1000).max(100000),
        max_tokens: z.number().int().min(16).max(2000),
        usd_per_search: price,
        valid_from: day,
        source: address,
      })
      .strict(),
    serper: z
      .object({
        url: address,
        usd_per_search: price,
        valid_from: day,
        source: address,
        timeout_ms: z.number().int().min(1000).max(120000),
      })
      .strict(),
  })
  .strict();

export type WebSearchConfig = {
  engines: Engine[];
  results: number;
  country: string;
  lang: string;
  neverHosts: string[];
  claude: {
    job: string;
    tool: "web_search_20250305";
    maxTokens: number;
    resultTokensMax: number;
    usdPerSearch: string;
    validFrom: string;
    source: string;
  };
  serper: {
    url: string;
    usdPerSearch: string;
    validFrom: string;
    source: string;
    timeoutMs: number;
  };
};

export function parseWebSearchConfig(
  text: string,
  name = "config/web-search.yaml",
): WebSearchConfig {
  const parsed = shape.safeParse(load(text, { schema: CORE_SCHEMA }));
  if (!parsed.success) throw new Error(`${name} is not valid:\n${z.prettifyError(parsed.error)}`);
  const c = parsed.data;
  return {
    engines: c.engines,
    results: c.results,
    country: c.country,
    lang: c.lang,
    neverHosts: c.never_hosts,
    claude: {
      job: c.claude.job,
      tool: c.claude.tool,
      maxTokens: c.claude.max_tokens,
      resultTokensMax: c.claude.result_tokens_max,
      usdPerSearch: c.claude.usd_per_search,
      validFrom: c.claude.valid_from,
      source: c.claude.source,
    },
    serper: {
      url: c.serper.url,
      usdPerSearch: c.serper.usd_per_search,
      validFrom: c.serper.valid_from,
      source: c.serper.source,
      timeoutMs: c.serper.timeout_ms,
    },
  };
}

export function readWebSearchConfig(file = WEB_SEARCH_FILE): WebSearchConfig {
  return parseWebSearchConfig(readFileSync(file, "utf8"), file);
}

/** The fake key that .env.example holds. It counts as no key, so a copied file calls nothing. */
export const EXAMPLE_SERPER_KEY = "ornek-serper-key-not-real";
/** A key is printable ASCII with no space: anything else could break a header or a log. */
const KEY_SHAPE = /^[!-~]+$/;

export const SERPER_KEY_NAME = "HQ_SERPER_KEY";

/** The serper key from the environment, or null (not set, empty, or still the fake value). */
export function readSerperKey(env: NodeJS.ProcessEnv): string | null {
  const key = env[SERPER_KEY_NAME]?.trim();
  if (!key || key === EXAMPLE_SERPER_KEY) return null;
  if (!KEY_SHAPE.test(key)) {
    throw new Error(`${SERPER_KEY_NAME} holds a space or a sign that is not printable ASCII.`);
  }
  return key;
}

/** What the money wrapper is built with to price the tool that runs at the provider (ModelDeps.toolPrices). */
export function toolPricesOf(config: WebSearchConfig) {
  return {
    web_search: {
      usdPerSearch: config.claude.usdPerSearch,
      resultTokensMax: config.claude.resultTokensMax,
    },
  };
}
