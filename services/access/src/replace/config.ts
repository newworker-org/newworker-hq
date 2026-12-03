// config/replace.yaml, read and checked (step (c), task R20b). Node code: read only by the command line.
// A file that is not the right shape throws: a broken switch must never read as "on" or as "no cap".

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROUTING_JOBS } from "@hq/contracts";
import { CORE_SCHEMA, load } from "js-yaml";
import { z } from "zod";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");
export const REPLACE_CONFIG = join(REPO_ROOT, "config", "replace.yaml");

const shape = z
  .object({
    replace_on_write: z.boolean(),
    max_candidates: z.number().int().min(1).max(20),
    max_calls_per_run: z.number().int().min(0),
    overlap_min: z.number().min(0).max(1),
    usd_cap: z.number().min(0).finite(),
    job: z.enum(ROUTING_JOBS),
  })
  .strict();

export type ReplaceConfig = {
  replaceOnWrite: boolean;
  maxCandidates: number;
  maxCallsPerRun: number;
  overlapMin: number;
  usdCap: number;
  job: (typeof ROUTING_JOBS)[number];
};

/** The parsed file. Throws on a missing key, an unknown key or a wrong type. */
export function parseReplaceConfig(parsed: unknown): ReplaceConfig {
  const c = shape.parse(parsed);
  return {
    replaceOnWrite: c.replace_on_write,
    maxCandidates: c.max_candidates,
    maxCallsPerRun: c.max_calls_per_run,
    overlapMin: c.overlap_min,
    usdCap: c.usd_cap,
    job: c.job,
  };
}

export function readReplaceConfig(file = REPLACE_CONFIG): ReplaceConfig {
  return parseReplaceConfig(load(readFileSync(file, "utf8"), { schema: CORE_SCHEMA }));
}
