// The list of shared and team e-mail addresses (config/shared-addresses.yaml), folded the same
// way names are. Read by the Matcher's command and loop; node code, never part of src/app.ts.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CORE_SCHEMA, load } from "js-yaml";
import { z } from "zod";
import { fold } from "./match.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");
const shape = z.object({ local_parts: z.array(z.string().min(1)).min(1) });

/** The folded parts. Throws when the file is missing or is not a list: no list would mean no guard. */
export function readSharedLocalParts(
  file = join(REPO_ROOT, "config", "shared-addresses.yaml"),
): ReadonlySet<string> {
  const parsed = shape.parse(load(readFileSync(file, "utf8"), { schema: CORE_SCHEMA }));
  return new Set(parsed.local_parts.map((p) => fold(p).replace(/ /g, "")));
}
