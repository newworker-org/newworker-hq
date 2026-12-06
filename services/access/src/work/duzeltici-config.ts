// config/duzeltici.yaml, read and checked (job B10B, the Düzeltici). Node code: read by the loop and the command line,
// passed into the handler, never part of src/app.ts. A file that is not the right shape throws.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CHANGE_SET_MAX_LINES } from "@hq/contracts";
import { CORE_SCHEMA, load } from "js-yaml";
import { z } from "zod";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");
export const DUZELTICI_CONFIG = join(REPO_ROOT, "config", "duzeltici.yaml");

const count = (max: number) => z.number().int().min(1).max(max);
const shape = z
  .object({
    facts_per_call: count(100),
    candidates_max: count(20_000),
    body_chars: count(4000),
    names_max: count(20),
    words_max: count(50),
    judge_calls_max: count(2000),
    fixes_preparing_max: count(100),
    fixes_a_day_max: count(10_000),
  })
  .strict();

export type DuzelticiConfig = {
  factsPerCall: number;
  candidatesMax: number;
  bodyChars: number;
  namesMax: number;
  wordsMax: number;
  /** The most judge calls one run makes, retries included. The card's seconds are sized from it. */
  judgeCallsMax: number;
  /** Per Brain: fixes preparing at once, and fixes started in a day. */
  fixesPreparingMax: number;
  fixesADayMax: number;
  /** The most lines a set may have (the database refuses more): not in the file, it is the contract's. */
  linesMax: number;
};

export function parseDuzelticiConfig(
  parsed: unknown,
  name = "config/duzeltici.yaml",
): DuzelticiConfig {
  const c = shape.safeParse(parsed);
  if (!c.success) throw new Error(`${name} is not valid:\n${z.prettifyError(c.error)}`);
  return {
    factsPerCall: c.data.facts_per_call,
    candidatesMax: c.data.candidates_max,
    bodyChars: c.data.body_chars,
    namesMax: c.data.names_max,
    wordsMax: c.data.words_max,
    judgeCallsMax: c.data.judge_calls_max,
    fixesPreparingMax: c.data.fixes_preparing_max,
    fixesADayMax: c.data.fixes_a_day_max,
    linesMax: CHANGE_SET_MAX_LINES,
  };
}

export function readDuzelticiConfig(file = DUZELTICI_CONFIG): DuzelticiConfig {
  return parseDuzelticiConfig(load(readFileSync(file, "utf8"), { schema: CORE_SCHEMA }), file);
}
