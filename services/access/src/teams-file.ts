// config/teams.yaml read from disk, with the worker names the workers/ folder knows. Node only:
// the Worker reads no files (see ./teams.ts for the checks).

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CORE_SCHEMA, load } from "js-yaml";
import { parseTeams, type Team } from "./teams.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..");

/** The workers that have a card: the files of workers/, by name. */
export function cardNames(folder: string = join(REPO_ROOT, "workers")): Set<string> {
  return new Set(
    readdirSync(folder)
      .filter((f) => f.endsWith(".yaml"))
      .map((f) => f.slice(0, -".yaml".length)),
  );
}

export function readTeams(
  file: string = join(REPO_ROOT, "config", "teams.yaml"),
  workersFolder?: string,
): Team[] {
  const raw = load(readFileSync(file, "utf8"), { schema: CORE_SCHEMA });
  return parseTeams(raw, cardNames(workersFolder));
}
