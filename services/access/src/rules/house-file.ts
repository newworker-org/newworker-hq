// Kurallar's house values read from disk. Node code, never part of src/app.ts (the Worker reads no files; it
// bundles the text, src/worker.ts).

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type HouseRules, houseRulesFromText } from "./house.js";

const CONFIG_DIR = join(import.meta.dirname, "..", "..", "..", "..", "config");

export function readHouseRules(dir = CONFIG_DIR): HouseRules {
  const text = (name: string) => readFileSync(join(dir, name), "utf8");
  return houseRulesFromText({
    rules: text("rules.yaml"),
    budgets: text("budgets.yaml"),
    packages: text("packages.yaml"),
    danger: text("danger.yaml"),
  });
}
