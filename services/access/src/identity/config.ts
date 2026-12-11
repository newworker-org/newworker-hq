// config/identity.yaml, read from its text: "Bu mu?" (task R3.1). Pure: Node reads the file
// (./config-file.ts), the Worker bundles its text (src/worker.ts). An unknown key is refused.

import { CORE_SCHEMA, load } from "js-yaml";
import { z } from "zod";

const host = z
  .string()
  .regex(
    /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/,
    "a host in small letters, no scheme",
  );
const word = z.string().trim().min(2).max(60);

const shape = z
  .object({
    user_agent: z.string().min(10).max(200),
    robots_token: z.string().regex(/^[a-z0-9-]+$/),
    timeout_ms: z.number().int().min(1000).max(30000),
    max_bytes: z
      .number()
      .int()
      .min(65536)
      .max(5 * 1048576),
    max_redirects: z.number().int().min(0).max(10),
    more_pages: z.number().int().min(0).max(5),
    candidates: z.number().int().min(1).max(3),
    search_cap_usd: z.number().positive().max(1),
    not_own_hosts: z.array(host),
    never_hosts: z.array(host).min(1),
    legal_endings: z.array(word).min(1),
    legal_pages: z.array(word).min(1),
    unit_words: z.array(word).min(1),
    sectors: z
      .array(
        z.object({ name: z.string().trim().min(2).max(80), words: z.array(word).min(1) }).strict(),
      )
      .min(1),
  })
  .strict();

export type IdentityConfig = {
  userAgent: string;
  robotsToken: string;
  timeoutMs: number;
  maxBytes: number;
  maxRedirects: number;
  morePages: number;
  candidates: number;
  /** What one start's search may spend, in dollars, as the money wrapper takes it. */
  searchCapUsd: string;
  /** Hosts a search finds that are never a company's own site: directories, social sites, news, and never_hosts. */
  notOwnHosts: string[];
  /** Hosts never read at all (the fetcher's list). */
  neverHosts: string[];
  /** Small letters (tr), longest first, so "ltd. şti." is tried before "a.ş.". */
  legalEndings: string[];
  legalPages: string[];
  unitWords: string[];
  sectors: { name: string; words: string[] }[];
};

const fold = (s: string) => s.toLocaleLowerCase("tr-TR");

export function identityConfigFromText(
  text: string,
  name = "config/identity.yaml",
): IdentityConfig {
  const parsed = shape.safeParse(load(text, { schema: CORE_SCHEMA }));
  if (!parsed.success) throw new Error(`${name} is not valid:\n${z.prettifyError(parsed.error)}`);
  const c = parsed.data;
  return {
    userAgent: c.user_agent,
    robotsToken: c.robots_token,
    timeoutMs: c.timeout_ms,
    maxBytes: c.max_bytes,
    maxRedirects: c.max_redirects,
    morePages: c.more_pages,
    candidates: c.candidates,
    searchCapUsd: String(c.search_cap_usd),
    notOwnHosts: [...c.not_own_hosts, ...c.never_hosts],
    neverHosts: c.never_hosts,
    legalEndings: c.legal_endings.map(fold).sort((a, b) => b.length - a.length),
    legalPages: c.legal_pages.map(fold),
    unitWords: c.unit_words.map(fold),
    sectors: c.sectors.map((s) => ({ name: s.name, words: s.words.map(fold) })),
  };
}
