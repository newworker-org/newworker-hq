// config/identity.yaml from the disk (Node). The Worker bundles the text instead (src/worker.ts).

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type IdentityConfig, identityConfigFromText } from "./config.js";

export const IDENTITY_FILE = join(
  import.meta.dirname,
  "..",
  "..",
  "..",
  "..",
  "config",
  "identity.yaml",
);

export function readIdentityConfig(file = IDENTITY_FILE): IdentityConfig {
  return identityConfigFromText(readFileSync(file, "utf8"), file);
}
