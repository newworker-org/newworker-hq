// config/teams.yaml read from disk, with the worker names the workers/ folder knows. Node only:
// the Worker reads no files (see ./teams.ts for the checks).

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { stuckMinutesFromText, type Team, teamsFromText } from "./teams.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..");

/** The workers that have a card: the files of workers/, by name. */
export function cardNames(folder: string = join(REPO_ROOT, "workers")): Set<string> {
  return new Set(
    readdirSync(folder)
      .filter((f) => f.endsWith(".yaml"))
      .map((f) => f.slice(0, -".yaml".length)),
  );
}

const TEAMS_FILE = join(REPO_ROOT, "config", "teams.yaml");

/** config/teams.yaml's stuck_minutes: after how long with no move an open job is stuck. */
export function readStuckMinutes(file: string = TEAMS_FILE): number {
  return stuckMinutesFromText(readFileSync(file, "utf8"));
}

export function readTeams(file: string = TEAMS_FILE, workersFolder?: string): Team[] {
  return teamsFromText(readFileSync(file, "utf8"), cardNames(workersFolder));
}
