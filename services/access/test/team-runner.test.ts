// A3.1: the team runner picks the next step from the team's file. The named conditions are plain functions, each
// with a test; an unknown name fails the file's parse; the floor of gates holds whatever the file says. Made-up
// workers and teams, Örnek words only.

import { describe, expect, it } from "vitest";
import { type Team, teamsFromText } from "../src/teams.js";
import {
  CONDITIONS,
  floorOf,
  type Move,
  nextMove,
  placeOf,
  type RunnerInput,
} from "../src/work/team-runner.js";
import { readLoopTeams } from "../src/work/teams-config.js";

const FILE = `
teams:
  - key: ornek
    mark: OR
    name: Örnek ekip
    starts_on: [hand]
    runner: true
    steps:
      - {id: draft, worker: ornek-draft}
      - {id: check, worker: ornek-check}
      - {id: grade, worker: ornek-grade}
`;

const team = (text = FILE): Team => {
  const t = teamsFromText(text)[0];
  if (!t) throw new Error("no team");
  return t;
};

const input = (over: Partial<RunnerInput> = {}): RunnerInput => ({
  says: {},
  runs: {},
  floor: [],
  ...over,
});

/** Walks a team from its first step as the loop would, with every gate passed: the steps in order, gates marked. */
function walk(t: Team, says: (step: string) => Partial<RunnerInput> = () => ({})): string[] {
  const seen: string[] = [];
  const runs: Record<string, number> = {};
  let at: string | null = t.steps[0]?.id ?? null;
  while (at !== null && seen.length < 20) {
    runs[at] = (runs[at] ?? 0) + 1;
    const move: Move = nextMove(t, at, input({ runs: { ...runs }, ...says(at) }));
    seen.push(move.gate ? `${at}+gate` : at);
    at = move.onward.to;
  }
  return seen;
}

describe("the named conditions (A3.1)", () => {
  it("report_asked holds only when the step says the report was asked", () => {
    expect(CONDITIONS.report_asked({ report_asked: true })).toBe(true);
    expect(CONDITIONS.report_asked({ report_asked: false })).toBe(false);
    expect(CONDITIONS.report_asked({})).toBe(false);
  });
  it("gaps_left holds while one gap or more is open", () => {
    expect(CONDITIONS.gaps_left({ gaps_left: 2 })).toBe(true);
    expect(CONDITIONS.gaps_left({ gaps_left: 0 })).toBe(false);
    expect(CONDITIONS.gaps_left({})).toBe(false);
  });
  it("deck_ticked holds only when a deck was ticked", () => {
    expect(CONDITIONS.deck_ticked({ deck_ticked: true })).toBe(true);
    expect(CONDITIONS.deck_ticked({})).toBe(false);
  });
  it("a name not in the list fails the file's parse", () => {
    const bad = FILE.replace(
      "{id: check, worker: ornek-check}",
      "{id: check, worker: ornek-check, next: {to: grade, when: sun_is_out}}",
    );
    expect(() => teamsFromText(bad)).toThrow(/condition "sun_is_out", which is not one of/);
  });
  it("a name in the list parses", () => {
    expect(() =>
      teamsFromText(
        FILE.replace(
          "{id: check, worker: ornek-check}",
          "{id: check, worker: ornek-check, next: {to: grade, when: report_asked}}",
        ),
      ),
    ).not.toThrow();
  });
});

describe("a runner team's file is checked (A3.1)", () => {
  it("refuses a worker twice, a record service step and a branch", () => {
    expect(() => teamsFromText(FILE.replace("worker: ornek-grade", "worker: ornek-draft"))).toThrow(
      /worker "ornek-draft" appears twice/,
    );
    expect(() =>
      teamsFromText(
        FILE.replace(
          "{id: draft, worker: ornek-draft}",
          "{id: draft, worker: parser, service: record}",
        ),
      ),
    ).toThrow(/runner cannot start/);
    const two = `${FILE}
  - key: other
    mark: OT
    name: Örnek diğer
    starts_on: [hand]
    steps:
      - {id: one, worker: ornek-one}
`;
    expect(() =>
      teamsFromText(
        two.replace(
          "{id: grade, worker: ornek-grade}",
          "{id: grade, worker: ornek-grade, branch: {team: other, when: deck_ticked}}",
        ),
      ),
    ).toThrow(/branches, which the runner does not do yet/);
  });
});

describe("the runner follows the file (A3.1)", () => {
  it("runs the steps in the file's order", () => {
    expect(walk(team())).toEqual(["draft", "check", "grade"]);
  });

  it("a file with two steps swapped and one gate added runs in the new order, with no code change", () => {
    const swapped = FILE.replace(
      "      - {id: check, worker: ornek-check}\n      - {id: grade, worker: ornek-grade}",
      "      - {id: grade, worker: ornek-grade, gate: {item: approve, label: Örnek onay}}\n      - {id: check, worker: ornek-check}",
    );
    expect(walk(team(swapped))).toEqual(["draft", "grade+gate", "check"]);
    expect(nextMove(team(swapped), "grade", input()).gate).toEqual({
      item: "approve",
      label: "Örnek onay",
      floor: [],
    });
  });

  it("next on a condition: there when it holds, the job ends when it does not", () => {
    const t = team(
      FILE.replace(
        "{id: draft, worker: ornek-draft}",
        "{id: draft, worker: ornek-draft, next: {to: grade, when: report_asked}}",
      ),
    );
    expect(nextMove(t, "draft", input({ says: { report_asked: true } })).onward.to).toBe("grade");
    expect(nextMove(t, "draft", input()).onward.to).toBeNull();
  });

  it("a loop goes back while its condition holds, at most its limit for the depth", () => {
    const t = team(
      FILE.replace(
        "{id: grade, worker: ornek-grade}",
        "{id: grade, worker: ornek-grade, loop: {to: check, when: gaps_left, limit: {light: 1, standard: 2, deep: 3}}}",
      ),
    );
    const gaps = (s: string) => (s === "grade" ? { says: { gaps_left: 1 } } : {});
    // standard: check runs three times (the first is not a loop), then the job ends.
    expect(walk(t, gaps)).toEqual(["draft", "check", "grade", "check", "grade", "check", "grade"]);
    expect(walk(t, (s) => ({ ...gaps(s), depth: "light" }))).toEqual([
      "draft",
      "check",
      "grade",
      "check",
      "grade",
    ]);
    // No gaps left: no loop.
    expect(walk(t)).toEqual(["draft", "check", "grade"]);
  });
});

describe("the floor of gates (A3.1, ruling 4)", () => {
  it("a file that drops its gate still stops where the work holds a fact about a person", () => {
    const t = team();
    expect(nextMove(t, "grade", input()).gate).toBeNull();
    expect(nextMove(t, "grade", input({ floor: ["person_fact"] })).gate).toEqual({
      item: "approve",
      label: null,
      floor: ["person_fact"],
    });
  });

  it("every floor reason stops the work, and a card whose tools leave the house stops it by itself", () => {
    for (const r of [
      "leaves_house",
      "person_fact",
      "money_fact",
      "open_clash",
      "cap_raise",
      "new_card_version",
    ] as const) {
      expect(nextMove(team(), "check", input({ floor: [r] })).gate?.floor).toEqual([r]);
    }
    expect(floorOf({ floor: [], tools: ["send_email"] })).toEqual(["leaves_house"]);
    expect(floorOf({ floor: [], tools: ["search_web"] })).toEqual([]);
  });

  it("a gate of the floor does not change where the work goes after it", () => {
    const move = nextMove(team(), "draft", input({ floor: ["money_fact"] }));
    expect(move.onward.to).toBe("check");
  });
});

describe("which team holds a step (A3.1)", () => {
  it("a runner team whose first step is in the job's chain, even after a step before it; none for another job", () => {
    const teams = [team()];
    expect(placeOf(teams, ["ornek-draft", "ornek-check"], "ornek-check")?.step.id).toBe("check");
    // A file read first (a step of no team) still leads to the team.
    expect(
      placeOf(teams, ["ornek-parse", "ornek-draft", "ornek-check"], "ornek-check")?.step.id,
    ).toBe("check");
    expect(placeOf(teams, ["ornek-other", "ornek-check"], "ornek-check")).toBeNull();
    const notRunner = team(FILE.replace("    runner: true\n", ""));
    expect(placeOf([notRunner], ["ornek-draft", "ornek-check"], "ornek-check")).toBeNull();
  });
});

describe("config/teams.yaml (A3.1)", () => {
  it("only Toplantı is run by its file for now, as the loop reads it", () => {
    expect(
      readLoopTeams()
        .filter((t) => t.runner === true)
        .map((t) => t.key),
    ).toEqual(["toplanti"]);
  });
});
