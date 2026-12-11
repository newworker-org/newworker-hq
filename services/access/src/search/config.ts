// config/web-search.yaml: the switch between the two search engines, and their prices with dates.
// Node code (it reads a file), never part of src/app.ts. An unknown key is refused, like config/search.yaml.
// The shape and its reading are in ./config-text.ts, which the Worker uses on the file's bundled text.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseWebSearchConfig, type WebSearchConfig } from "./config-text.js";

export {
  ENGINES,
  type Engine,
  EXAMPLE_SERPER_KEY,
  parseWebSearchConfig,
  readSerperKey,
  SERPER_KEY_NAME,
  toolPricesOf,
  type WebSearchConfig,
} from "./config-text.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");
export const WEB_SEARCH_FILE = join(REPO_ROOT, "config", "web-search.yaml");

export function readWebSearchConfig(file = WEB_SEARCH_FILE): WebSearchConfig {
  return parseWebSearchConfig(readFileSync(file, "utf8"), file);
}
