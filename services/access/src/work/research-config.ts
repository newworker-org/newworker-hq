// config/research.yaml: how deep a research round goes, and when it stops. Node code (it reads a
// file), never part of src/app.ts. An unknown key is refused, like config/web-search.yaml.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseResearchConfig, type ResearchConfig } from "./research-config-text.js";

export {
  type DepthSetting,
  parseResearchConfig,
  type ResearchConfig,
} from "./research-config-text.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");
export const RESEARCH_FILE = join(REPO_ROOT, "config", "research.yaml");

export function readResearchConfig(file = RESEARCH_FILE): ResearchConfig {
  return parseResearchConfig(readFileSync(file, "utf8"), file);
}
