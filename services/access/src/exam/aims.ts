// The aims of the four numbers, from config/aims.yaml. Node code, never part of src/app.ts.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CORE_SCHEMA, load } from "js-yaml";
import { z } from "zod";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");
const shape = z.object({
  facts_right: z.object({ percent: z.number().min(0).max(100) }),
  same_thing: z.object({
    share: z.number().min(0).max(1),
    wrong_hard_key_merges: z.number().int().min(0),
  }),
  exam: z.object({ score: z.number().min(0), of: z.number().int().positive() }),
});
export type Aims = z.infer<typeof shape>;

export function readAims(file = join(REPO_ROOT, "config", "aims.yaml")): Aims {
  return shape.parse(load(readFileSync(file, "utf8"), { schema: CORE_SCHEMA }));
}
