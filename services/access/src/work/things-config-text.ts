// config/things.yaml: when a named thing is a subgroup (page 8 of the plan, part 3; T8-4). Pure, so the Worker reads
// the bundled file with it too (the Map). ./things-config.ts reads the file on Node. An unknown key is refused.

import { CORE_SCHEMA, load } from "js-yaml";
import { z } from "zod";

const line = z.number().int().min(1).max(50);

const shape = z
  .object({
    subgroup_at: line,
    brains: z.record(z.string().regex(/^[a-z0-9][a-z0-9-]*$/, "a Brain's slug"), line),
  })
  .strict();

export type ThingsConfig = {
  /** The signs (live facts plus live links) that make a thing a subgroup in this Brain. */
  subgroupAt: (slug: string) => number;
};

/** The line page 8 ruled (11 Dec 2026): two signs. What a test or a platform with no file gets. */
export const SUBGROUP_AT = 2;
export const THINGS_DEFAULT: ThingsConfig = { subgroupAt: () => SUBGROUP_AT };

export function parseThingsConfig(text: string, file = "config/things.yaml"): ThingsConfig {
  const parsed = shape.safeParse(load(text, { schema: CORE_SCHEMA }));
  if (!parsed.success) throw new Error(`${file} is not valid:\n${z.prettifyError(parsed.error)}`);
  const { subgroup_at: all, brains } = parsed.data;
  const own = new Map(Object.entries(brains));
  return { subgroupAt: (slug) => own.get(slug) ?? all };
}
