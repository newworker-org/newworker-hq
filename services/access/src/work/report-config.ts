// config/reports.yaml, read and checked (job B6B, the reports of a Brain, a group and a thing). Node code: read by the
// loop and the handler, never part of src/app.ts. An unknown key is refused.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CORE_SCHEMA, load } from "js-yaml";
import { z } from "zod";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");
export const REPORTS_FILE = join(REPO_ROOT, "config", "reports.yaml");

const count = (max: number) => z.number().int().min(1).max(max);

const shape = z
  .object({
    facts_per_group: count(500),
    groups: z.number().int().min(3).max(50),
    sentences: z.object({ min: count(10), max: count(20) }).strict(),
    next_max: count(10),
    people_max: count(20),
    changed: count(100),
    changed_per_file: count(100),
    gaps: count(100),
    line_chars: count(1000),
    fact_chars: count(5000),
    map_tokens: count(32000),
    reduce_tokens: count(32000),
    pick_tokens: count(32000),
    write_tokens: count(32000),
    rewrite_after: count(100000),
    first_at: count(100000),
    rest_hours: count(24 * 90),
    auto_per_day: count(1000),
    round_seconds: count(86400),
    round_scopes: count(5000),
  })
  .strict();

export type ReportConfig = {
  factsPerGroup: number;
  groups: number;
  sentences: { min: number; max: number };
  nextMax: number;
  peopleMax: number;
  changed: number;
  changedPerFile: number;
  gaps: number;
  lineChars: number;
  factChars: number;
  mapTokens: number;
  reduceTokens: number;
  pickTokens: number;
  writeTokens: number;
  rewriteAfter: number;
  firstAt: number;
  restHours: number;
  autoPerDay: number;
  roundSeconds: number;
  roundScopes: number;
};

export function parseReportConfig(text: string, name = "config/reports.yaml"): ReportConfig {
  const parsed = shape.safeParse(load(text, { schema: CORE_SCHEMA }));
  if (!parsed.success) throw new Error(`${name} is not valid:\n${z.prettifyError(parsed.error)}`);
  const c = parsed.data;
  if (c.sentences.min > c.sentences.max) throw new Error(`${name}: sentences.min is above max`);
  return {
    factsPerGroup: c.facts_per_group,
    groups: c.groups,
    sentences: c.sentences,
    nextMax: c.next_max,
    peopleMax: c.people_max,
    changed: c.changed,
    changedPerFile: c.changed_per_file,
    gaps: c.gaps,
    lineChars: c.line_chars,
    factChars: c.fact_chars,
    mapTokens: c.map_tokens,
    reduceTokens: c.reduce_tokens,
    pickTokens: c.pick_tokens,
    writeTokens: c.write_tokens,
    rewriteAfter: c.rewrite_after,
    firstAt: c.first_at,
    restHours: c.rest_hours,
    autoPerDay: c.auto_per_day,
    roundSeconds: c.round_seconds,
    roundScopes: c.round_scopes,
  };
}

export function readReportConfig(file = REPORTS_FILE): ReportConfig {
  return parseReportConfig(readFileSync(file, "utf8"), file);
}
