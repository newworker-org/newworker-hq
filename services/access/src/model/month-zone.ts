// config/packages.yaml, month_time_zone: where a Brain's month turns (ruling P42). Node code, never part of
// src/app.ts (the Worker reads no files; it bundles the text, src/worker.ts). The wrapper takes it as
// ModelDeps.monthZone, the routes as Platform.monthZone.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { monthZoneFromText } from "./month-zone-text.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");

export function readMonthZone(file = join(REPO_ROOT, "config", "packages.yaml")): string {
  return monthZoneFromText(readFileSync(file, "utf8"));
}
