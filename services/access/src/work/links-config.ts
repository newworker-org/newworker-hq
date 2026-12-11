// config/links.yaml: the link step's per-Brain switch and its piece size (T8-3). Node code (it reads a file), never
// part of src/app.ts. An unknown key is refused.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CORE_SCHEMA, load } from "js-yaml";
import { z } from "zod";
import type { Effort } from "../model/index.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");
export const LINKS_FILE = join(REPO_ROOT, "config", "links.yaml");

const shape = z
  .object({
    brains: z
      .array(
        z
          .string()
          .trim()
          .regex(/^[a-z0-9][a-z0-9-]*$/, "a Brain's slug"),
      )
      .max(1000),
    words: z.number().int().min(50).max(3000),
    at_once: z.number().int().min(1).max(16),
    effort: z.enum(["low", "medium", "high", "xhigh", "max"]),
  })
  .strict();

export type LinksConfig = {
  brains: ReadonlySet<string>;
  words: number;
  atOnce: number;
  /** The thinking effort of each call: the one the link gate was measured with (T8-1: low). */
  effort: Effort;
};

/** Off everywhere: what a test or a Brain not named gets. */
export const LINKS_OFF: LinksConfig = { brains: new Set(), words: 400, atOnce: 4, effort: "low" };

export function readLinksConfig(file: string = LINKS_FILE): LinksConfig {
  const parsed = shape.safeParse(load(readFileSync(file, "utf8"), { schema: CORE_SCHEMA }));
  if (!parsed.success)
    throw new Error(`config/links.yaml is not valid:\n${z.prettifyError(parsed.error)}`);
  const v = parsed.data;
  return { brains: new Set(v.brains), words: v.words, atOnce: v.at_once, effort: v.effort };
}
