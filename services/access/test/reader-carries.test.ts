// R4.2: what a fact carries from the Reader's answer (src/work/reader.ts, carried). Made-up data.

import { describe, expect, it } from "vitest";
import { carried } from "../src/work/reader.js";

describe("what a fact carries (R4.2)", () => {
  it("keeps how many people a fact counts, a whole number from 1 only (R4.3)", () => {
    expect(carried({ people: 50 }).count).toBe(50);
    expect([0, -3, 2.5, "50", 20_000_000].map((people) => carried({ people }).count)).toEqual([
      null,
      null,
      null,
      null,
      null,
    ]);
  });

  it("keeps a known scope, rule state and time kind", () => {
    expect(carried({ scope: " sister", rule_status: "planned", time_kind: "event" })).toEqual({
      kind: "fact",
      scope: "sister",
      ruleStatus: "planned",
      timeKind: "event",
      count: null,
    });
  });

  it("turns a goal into a target, never a fact", () => {
    expect(carried({ target: true }).kind).toBe("target");
    expect(carried({ target: "yes" }).kind).toBe("fact");
  });

  it("drops a word that is not on the list instead of guessing", () => {
    expect(carried({ scope: "galaxy", rule_status: 3, time_kind: null })).toEqual({
      kind: "fact",
      scope: null,
      ruleStatus: null,
      timeKind: null,
      count: null,
    });
  });
});
