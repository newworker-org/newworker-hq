// R4.2: what a fact carries from the Reader's answer (src/work/reader.ts, carried). Made-up data.

import { describe, expect, it } from "vitest";
import { carried } from "../src/work/reader.js";

describe("what a fact carries (R4.2)", () => {
  it("keeps a known scope, rule state and time kind", () => {
    expect(carried({ scope: " sister", rule_status: "planned", time_kind: "event" })).toEqual({
      kind: "fact",
      scope: "sister",
      ruleStatus: "planned",
      timeKind: "event",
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
    });
  });
});
