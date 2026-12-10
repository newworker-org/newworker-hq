// config/packages.yaml, month_time_zone: where a Brain's month turns (ruling P42). Node code, never part of
// src/app.ts (the Worker reads no files). The wrapper takes the zone as ModelDeps.monthZone.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CORE_SCHEMA, load } from "js-yaml";
import { z } from "zod";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");

const shape = z.object({ month_time_zone: z.string().min(1) });

/** The zone named in config/packages.yaml. A name Intl does not know is refused here, not at the first call. */
export function readMonthZone(file = join(REPO_ROOT, "config", "packages.yaml")): string {
  const zone = shape.parse(
    load(readFileSync(file, "utf8"), { schema: CORE_SCHEMA }),
  ).month_time_zone;
  new Intl.DateTimeFormat("en", { timeZone: zone }); // throws RangeError on an unknown zone
  return zone;
}
