// config/links.yaml: the link step's per-Brain switch, its piece size (T8-3) and a piece's measured cost (S1.5). Node code (it reads a file), never
// part of src/app.ts. An unknown key is refused.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { BRAIN_KINDS, type BrainKind } from "@hq/contracts";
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
    kinds: z.array(z.enum(BRAIN_KINDS)).max(BRAIN_KINDS.length).optional(),
    words: z.number().int().min(50).max(3000),
    at_once: z.number().int().min(1).max(16),
    effort: z.enum(["low", "medium", "high", "xhigh", "max"]),
    piece_usd: z.number().positive().max(1),
  })
  .strict();

export type LinksConfig = {
  brains: ReadonlySet<string>;
  /** E5: Brain kinds the step is on for, whatever the slug (research Brains: company, sector). */
  kinds: ReadonlySet<BrainKind>;
  words: number;
  atOnce: number;
  /** The thinking effort of each call: the one the link gate was measured with (T8-1: low). */
  effort: Effort;
  /** S1.5: what one piece cost, measured, with its Checker: pnpm engine:relink prices a run by it. */
  pieceUsd: number;
};

/** Off everywhere: what a test or a Brain not named gets. */
export const LINKS_OFF: LinksConfig = {
  brains: new Set(),
  kinds: new Set(),
  words: 400,
  atOnce: 4,
  effort: "low",
  pieceUsd: 0.0076,
};

export function readLinksConfig(file: string = LINKS_FILE): LinksConfig {
  const parsed = shape.safeParse(load(readFileSync(file, "utf8"), { schema: CORE_SCHEMA }));
  if (!parsed.success)
    throw new Error(`config/links.yaml is not valid:\n${z.prettifyError(parsed.error)}`);
  const v = parsed.data;
  return {
    brains: new Set(v.brains),
    kinds: new Set(v.kinds ?? []),
    words: v.words,
    atOnce: v.at_once,
    effort: v.effort,
    pieceUsd: v.piece_usd,
  };
}

/** E5: is the link step on for this Brain? By its slug, or by its kind. */
export function linksOn(
  config: Pick<LinksConfig, "brains" | "kinds">,
  brain: { slug?: string | null; kind?: string | null },
): boolean {
  if (brain.slug && config.brains.has(brain.slug)) return true;
  return !!brain.kind && (config.kinds as ReadonlySet<string>).has(brain.kind);
}
