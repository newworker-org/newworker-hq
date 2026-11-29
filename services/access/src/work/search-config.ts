// config/search.yaml, and whether this run can search by meaning at all. Node code, never part of src/app.ts.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CORE_SCHEMA, load } from "js-yaml";
import { z } from "zod";
import { httpMeaning, type MeaningProvider } from "../model/meaning.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");
const shape = z.object({ meaning: z.boolean() });
export type SearchConfig = z.infer<typeof shape>;

export function readSearchConfig(file = join(REPO_ROOT, "config", "search.yaml")): SearchConfig {
  return shape.parse(load(readFileSync(file, "utf8"), { schema: CORE_SCHEMA }));
}

/** The meaning server for this run, or null: switched off in config/search.yaml, or no HQ_MEANING_URL. */
export function meaningFromEnv(env: NodeJS.ProcessEnv): MeaningProvider | null {
  const url = env.HQ_MEANING_URL?.trim();
  return url && readSearchConfig().meaning ? httpMeaning(url) : null;
}
