// config/ask.yaml, read the way config/search.yaml is: strict, a bad or unknown key is refused. Node code, never
// part of src/app.ts (the Worker reads no files).

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CORE_SCHEMA, load } from "js-yaml";
import { z } from "zod";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");

const shape = z.object({ tap_next_turn: z.boolean() }).strict();

export type AskConfig = { tapNextTurn: boolean };

export function readAskConfig(file = join(REPO_ROOT, "config", "ask.yaml")): AskConfig {
  const c = shape.parse(load(readFileSync(file, "utf8"), { schema: CORE_SCHEMA }));
  return { tapNextTurn: c.tap_next_turn };
}
