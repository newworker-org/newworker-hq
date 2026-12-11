// A3.1: config/teams.yaml for the worker loop, which runs a team with `runner: true` by its file. Read here, four
// folders below the root, so the loop's bundle finds it (infra/work/bundle.mjs); src/teams-file.ts reads the same
// file for the access service.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type Team, teamsFromText } from "../teams.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");

/** The teams of config/teams.yaml, checked against the cards of workers/. */
export function readLoopTeams(root: string = REPO_ROOT): Team[] {
  const cards = new Set(
    readdirSync(join(root, "workers"))
      .filter((f) => f.endsWith(".yaml"))
      .map((f) => f.slice(0, -".yaml".length)),
  );
  return teamsFromText(readFileSync(join(root, "config", "teams.yaml"), "utf8"), cards);
}
