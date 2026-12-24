// The invented supplier team of test/fixtures/customer, read from its files, for the tests of src/customer.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CORE_SCHEMA, load } from "js-yaml";
import type { ProfileFile, TeamFile, VersionFile } from "../../src/customer/forms.js";

export const FIXTURES = join(import.meta.dirname, "..", "fixtures", "customer");
export const TEAM_FOLDER = join(FIXTURES, "ornek-tedarik", "2026-12-25-1");

const text = (file: string) => readFileSync(file, "utf8");
export const yaml = (file: string) => load(text(file), { schema: CORE_SCHEMA });
export const json = (name: string) => JSON.parse(text(join(FIXTURES, name)));

/** A fresh copy each time, so a test may change it. */
export const version = (): VersionFile => ({
  team: yaml(join(TEAM_FOLDER, "team.yaml")) as TeamFile,
  profile: yaml(join(TEAM_FOLDER, "profile.yaml")) as ProfileFile,
  instructions: {
    "researcher.md": text(join(TEAM_FOLDER, "researcher.md")),
    "checker.md": text(join(TEAM_FOLDER, "checker.md")),
    "writer.md": text(join(TEAM_FOLDER, "writer.md")),
  },
});
