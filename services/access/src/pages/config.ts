// config/pages.yaml: how the page reader opens a page. Node only (it reads a file). An unknown key is refused.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CORE_SCHEMA, load } from "js-yaml";
import { z } from "zod";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");
export const PAGES_FILE = join(REPO_ROOT, "config", "pages.yaml");

const shape = z
  .strictObject({
    user_agent: z.string().min(10).max(200),
    robots_names: z.array(z.string().regex(/^[A-Za-z0-9_-]+$/)).min(1),
    robots_keep_s: z.number().int().min(0).max(86400),
    never_hosts: z.array(z.string().regex(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/)).min(1),
    pages_at_once: z.number().int().min(1).max(8),
    host_pause_ms: z.number().int().min(0).max(60000),
    site_pause_most_s: z.number().int().min(0).max(120),
    page_ms: z.number().int().min(1000).max(120000),
    read_ms: z.number().int().min(100).max(10000),
    max_bytes: z.number().int().min(100_000),
    max_chars: z.number().int().min(1000),
    min_chars: z.number().int().min(1),
    pdf: z.strictObject({
      ms: z.number().int().min(500).max(60_000),
      memory_mb: z.number().int().min(200).max(2000),
      max_bytes: z.number().int().min(100_000),
      pages_most: z.number().int().min(1).max(2000),
      max_chars: z.number().int().min(1000),
    }),
    words_days: z.number().int().min(1).max(90),
  })
  .transform((c) => ({
    ...{
      userAgent: c.user_agent,
      robotsNames: c.robots_names,
      robotsKeepMs: c.robots_keep_s * 1000,
    },
    ...{
      neverHosts: c.never_hosts,
      pagesAtOnce: c.pages_at_once,
      pageMs: c.page_ms,
      hostPauseMs: c.host_pause_ms,
      sitePauseMostMs: c.site_pause_most_s * 1000,
    },
    ...{
      readMs: c.read_ms,
      maxBytes: c.max_bytes,
      maxChars: c.max_chars,
      minChars: c.min_chars,
      wordsDays: c.words_days,
    },
    pdf: {
      ...{ ms: c.pdf.ms, memoryMb: c.pdf.memory_mb, maxBytes: c.pdf.max_bytes },
      ...{ pagesMost: c.pdf.pages_most, charsMost: c.pdf.max_chars },
    },
  }));
export type PagesConfig = z.output<typeof shape>;

export function readPagesConfig(file = PAGES_FILE): PagesConfig {
  const read = shape.safeParse(load(readFileSync(file, "utf8"), { schema: CORE_SCHEMA }));
  if (read.success) return read.data;
  const what = read.error.issues.map((i) => `${i.path.join(".") || "the file"}: ${i.message}`);
  throw new Error(`config/pages.yaml: ${what.join("; ")}`);
}
