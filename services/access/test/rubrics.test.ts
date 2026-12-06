// The three rubrics in eval/rubrics/ (task T7): each is one `rubric` object a card may carry, its file
// names a worker of config/teams.yaml, and where that worker's card exists its rubric is the same.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { cardRubric } from "@hq/contracts";
import { CORE_SCHEMA, load } from "js-yaml";
import { describe, expect, it } from "vitest";
import { readTeams } from "../src/teams-file.js";

const ROOT = join(import.meta.dirname, "..", "..", "..");
const FOLDER = join(ROOT, "eval", "rubrics");
const files = readdirSync(FOLDER).filter((f) => f.endsWith(".yaml"));
const read = (file: string) => load(readFileSync(file, "utf8"), { schema: CORE_SCHEMA });

describe("eval/rubrics", () => {
  it("holds the three rubrics", () => {
    expect(files.sort()).toEqual(["debriefer.yaml", "deck.yaml", "research-close.yaml"]);
  });

  it.each(files)("%s is a rubric, of a worker the teams name", (file) => {
    const worker = file.replace(/\.yaml$/, "");
    const rubric = cardRubric.parse(read(join(FOLDER, file)));
    expect(rubric.items.length).toBeGreaterThanOrEqual(2);
    const named = readTeams().flatMap((t) => t.steps.map((s) => s.worker));
    expect(named).toContain(worker);
    const card = join(ROOT, "workers", `${worker}.yaml`);
    if (existsSync(card)) {
      expect((read(card) as { rubric?: unknown }).rubric).toEqual(read(join(FOLDER, file)));
    }
  });

  it("pins the keys and weights", () => {
    const keys = (f: string) =>
      cardRubric
        .parse(read(join(FOLDER, f)))
        .items.map((i) => `${i.key}:${i.weight}`)
        .join(" ");
    expect(keys("research-close.yaml")).toBe(
      "sourced:5 right_company:4 questions:4 primary:3 dated:3 clashes:3 unknowns:3 people:2 plain:1",
    );
    expect(keys("debriefer.yaml")).toBe(
      "complete:5 quoted:5 no_invention:4 right_kind:3 who_said:3 next_step:2 one_each:1",
    );
    expect(keys("deck.yaml")).toBe(
      "sourced:5 room_safe:5 no_invention:4 company_first:3 dated_figures:3 one_message:2 turkish:2 fits_slots:2",
    );
  });
});
