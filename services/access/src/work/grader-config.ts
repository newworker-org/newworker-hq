// config/grader.yaml: how much of the work the grader is given. Node code (it reads a file), never
// part of src/app.ts. An unknown key is refused, like config/research.yaml.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CORE_SCHEMA, load } from "js-yaml";
import { z } from "zod";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");
export const GRADER_FILE = join(REPO_ROOT, "config", "grader.yaml");

const shape = z
  .object({
    max_facts: z.number().int().min(1).max(2000),
    max_source_chars: z.number().int().min(1000).max(500000),
    max_tokens: z.number().int().min(500).max(16000),
  })
  .strict();

export type GraderConfig = { maxFacts: number; maxSourceChars: number; maxTokens: number };

export function parseGraderConfig(text: string, name = "config/grader.yaml"): GraderConfig {
  const parsed = shape.safeParse(load(text, { schema: CORE_SCHEMA }));
  if (!parsed.success) throw new Error(`${name} is not valid:\n${z.prettifyError(parsed.error)}`);
  const c = parsed.data;
  return { maxFacts: c.max_facts, maxSourceChars: c.max_source_chars, maxTokens: c.max_tokens };
}

export function readGraderConfig(file = GRADER_FILE): GraderConfig {
  return parseGraderConfig(readFileSync(file, "utf8"), file);
}
