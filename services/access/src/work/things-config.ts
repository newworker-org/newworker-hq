// config/things.yaml read from disk. Node code (it reads a file), never part of src/app.ts.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseThingsConfig, type ThingsConfig } from "./things-config-text.js";

export {
  parseThingsConfig,
  SUBGROUP_AT,
  THINGS_DEFAULT,
  type ThingsConfig,
} from "./things-config-text.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");
export const THINGS_FILE = join(REPO_ROOT, "config", "things.yaml");

export function readThingsConfig(file = THINGS_FILE): ThingsConfig {
  return parseThingsConfig(readFileSync(file, "utf8"), file);
}
