import { describe, expect, it } from "vitest";
import { seesMoney } from "../src/auth/money-role.js";
import { cutPage, type TeamTaskRow, taskLines } from "../src/data/teams.js";
import { readTeamFirsts } from "../src/work/team-firsts.js";

const row = (n: number): TeamTaskRow => ({
  id: `00000000-0000-4000-8000-00000000000${n}`,
  worker: "reader",
  kind: "research",
  state: "done",
  brain_slug: n === 1 ? null : "ornek-sirket",
  brain_name: n === 1 ? null : "Örnek Şirket",
  started_at: new Date(`2026-12-0${n}T10:00:00.123Z`),
  ended_at: null,
  cost_usd: "1.250000",
});

describe("who may see money", () => {
  it("founder and engineer only", () => {
    expect(seesMoney("founder")).toBe(true);
    expect(seesMoney("engineer")).toBe(true);
    expect(seesMoney("guest")).toBe(false);
  });
});

describe("the lines of a team's task list", () => {
  it("gives money to a role that may see it, and null to a customer", () => {
    expect(taskLines([row(2)], null, true).tasks[0]?.cost_usd).toBe(1.25);
    expect(taskLines([row(2)], null, false).tasks[0]?.cost_usd).toBeNull();
  });

  it("says next as the moment it was given, or null", () => {
    expect(taskLines([row(2)], new Date("2026-12-01T10:00:00.123Z"), true).next).toBe(
      "2026-12-01T10:00:00.123Z",
    );
    expect(taskLines([row(2)], null, true).next).toBeNull();
  });

  it("has no Brain as null", () => {
    expect(taskLines([row(1)], null, true).tasks[0]?.brain).toBeNull();
  });
});

describe("cutting a full page at a millisecond", () => {
  const at = (n: number, ms: number): TeamTaskRow => ({
    ...row(2),
    id: `id-${n}`,
    started_at: new Date(ms),
  });

  it("a page with no row over the limit has no next and is kept whole", () => {
    const rows = [at(1, 30), at(2, 20)];
    expect(cutPage(rows, 2)).toEqual({ rows, next: null, whole: null });
  });

  it("cuts clean when the extra row is of another millisecond", () => {
    const cut = cutPage([at(1, 30), at(2, 20), at(3, 10)], 2);
    expect(cut.rows.map((r) => r.id)).toEqual(["id-1", "id-2"]);
    expect(cut.next).toEqual(new Date(20));
  });

  it("drops the trailing rows that share the extra row's millisecond", () => {
    const cut = cutPage([at(1, 30), at(2, 20), at(3, 20), at(4, 20)], 3);
    expect(cut.rows.map((r) => r.id)).toEqual(["id-1"]);
    expect(cut.next).toEqual(new Date(30));
    expect(cut.whole).toBeNull();
  });

  it("a page of one millisecond asks for the whole group", () => {
    const cut = cutPage([at(1, 20), at(2, 20), at(3, 20)], 2);
    expect(cut.whole).toEqual(new Date(20));
  });
});

describe("the teams by their first step (S2.1)", () => {
  it("names each team by the worker of its first step", () => {
    const firsts = readTeamFirsts();
    expect(firsts["research-plan"]).toBe("arastirma");
    for (const key of Object.values(firsts)) expect(key).toMatch(/^[a-z]/);
  });
});
