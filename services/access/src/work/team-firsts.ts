// S2.1. config/teams.yaml read from disk for the worker loop: the teams by their first step, for the team's month cap
// (ModelDeps.teamFirsts). Node code: the loop reads the file as it reads config/packages.yaml (../model/month-zone.ts).

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { teamFirstsOf, teamsFromText } from "../teams.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");

export function readTeamFirsts(
  file = join(REPO_ROOT, "config", "teams.yaml"),
): Record<string, string> {
  return teamFirstsOf(teamsFromText(readFileSync(file, "utf8")));
}
