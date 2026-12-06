// The gate of each phase lives twice: with its words on the screen (phases.ts) and as ids with flags in the contract
// (PHASE_GATES, packages/contracts). Contract PR 2. This test holds them equal, so the service's ticks name items the
// screen knows, and the other way round.

import { PHASE_GATES } from "@hq/contracts";
import { describe, expect, it } from "vitest";
import { GATES } from "./phases.js";

describe("PHASE_GATES in the contract is the gate on the screen", () => {
  it("has the same phases, the same ids in the same order, and the same flags", () => {
    expect(Object.keys(PHASE_GATES)).toEqual(Object.keys(GATES));
    for (const [phase, items] of Object.entries(GATES)) {
      const wanted = items.map((i) => ({ id: i.id, auto: i.auto, exam: i.exam ?? false }));
      expect(PHASE_GATES[phase as keyof typeof PHASE_GATES], phase).toEqual(wanted);
    }
  });

  it("names every item once, and an exam item is an auto item", () => {
    const ids = Object.values(PHASE_GATES)
      .flat()
      .map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const item of Object.values(PHASE_GATES).flat()) {
      if (item.exam) expect(item.auto).toBe(true);
    }
  });
});
