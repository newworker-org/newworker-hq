// config/review.yaml, read and checked (job B2b, the upload review). Node code: read by the loop and the
// command line, passed into the handler, and never part of src/app.ts. An unknown key is refused.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CORE_SCHEMA, load } from "js-yaml";
import { z } from "zod";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");
export const REVIEW_FILE = join(REPO_ROOT, "config", "review.yaml");

/**
 * Whether the ten most important updates are written into the batch report's `changed` list. The contract
 * (api.md, "Drops and uploads") says the other lists of a batch report are empty, so this ships off: only
 * esad can change that wording. The ranking and its tests stay, and the switch is here.
 */
export const LISTS_IN_BODY = false;

const count = (max: number) => z.number().int().min(1).max(max);

const shape = z
  .object({
    sample_files: count(5000),
    facts_per_file: count(50),
    map_facts: count(500),
    map_areas: count(50),
    sentences: z.object({ min: count(10), max: count(20) }).strict(),
    updates: count(100),
    updates_per_file: count(100),
    step_factor: z.number().int().min(2).max(100),
    round_seconds: count(3600),
    look_back_days: count(365),
    final_tries: count(10),
    fact_chars: count(5000),
    map_tokens: count(32000),
    reduce_tokens: count(32000),
  })
  .strict();

export type ReviewConfig = {
  sampleFiles: number;
  factsPerFile: number;
  mapFacts: number;
  mapAreas: number;
  sentences: { min: number; max: number };
  updates: number;
  updatesPerFile: number;
  stepFactor: number;
  roundSeconds: number;
  lookBackDays: number;
  finalTries: number;
  factChars: number;
  mapTokens: number;
  reduceTokens: number;
  /** LISTS_IN_BODY, as a setting a test may turn on. */
  listsInBody: boolean;
};

export function parseReviewConfig(text: string, name = "config/review.yaml"): ReviewConfig {
  const parsed = shape.safeParse(load(text, { schema: CORE_SCHEMA }));
  if (!parsed.success) throw new Error(`${name} is not valid:\n${z.prettifyError(parsed.error)}`);
  const c = parsed.data;
  if (c.sentences.min > c.sentences.max) throw new Error(`${name}: sentences.min is above max`);
  return {
    sampleFiles: c.sample_files,
    factsPerFile: c.facts_per_file,
    mapFacts: c.map_facts,
    mapAreas: c.map_areas,
    sentences: c.sentences,
    updates: c.updates,
    updatesPerFile: c.updates_per_file,
    stepFactor: c.step_factor,
    roundSeconds: c.round_seconds,
    lookBackDays: c.look_back_days,
    finalTries: c.final_tries,
    factChars: c.fact_chars,
    mapTokens: c.map_tokens,
    reduceTokens: c.reduce_tokens,
    listsInBody: LISTS_IN_BODY,
  };
}

export function readReviewConfig(file = REVIEW_FILE): ReviewConfig {
  return parseReviewConfig(readFileSync(file, "utf8"), file);
}
