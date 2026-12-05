import { describe, expect, it } from "vitest";
import { seesMoney } from "../src/auth/money-role.js";
import { type TeamTaskRow, taskLines } from "../src/data/teams.js";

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
    expect(taskLines([row(2)], 50, true).tasks[0]?.cost_usd).toBe(1.25);
    expect(taskLines([row(2)], 50, false).tasks[0]?.cost_usd).toBeNull();
  });

  it("sets next to the last moment only when the page is full", () => {
    expect(taskLines([row(2), row(1)], 2, true).next).toBe("2026-12-01T10:00:00.123Z");
    expect(taskLines([row(2), row(1)], 3, true).next).toBeNull();
  });

  it("has no Brain as null", () => {
    expect(taskLines([row(1)], 50, true).tasks[0]?.brain).toBeNull();
  });
});
