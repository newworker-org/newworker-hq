// Contract line F3.5: the one rule of a fate. A person's word on the gate comes first; an approved output stands when
// there is no gate word; "corrected" is never given, because no stored row says a person changed the work.

import { describe, expect, it } from "vitest";
import { fateOf } from "../src/data/team-outputs.js";

const gate = (state: string, decision: string | null) => ({ state, decision });

describe("fateOf", () => {
  it("reads an open gate as waiting", () => {
    expect(fateOf({ gate: gate("open", null), output: null })).toBe("waiting");
  });
  it("reads a person's approve and dismiss", () => {
    expect(fateOf({ gate: gate("done", "approve"), output: null })).toBe("approved");
    expect(fateOf({ gate: gate("dismissed", "dismiss"), output: null })).toBe("rejected");
  });
  it("never reads a wait that ran out, or a gate another decision settled, as a person's word", () => {
    expect(fateOf({ gate: gate("dismissed", "expired"), output: null })).toBe("none");
    expect(fateOf({ gate: gate("dismissed", "superseded"), output: null })).toBe("none");
  });
  it("lets a person's word at the gate win over the output's state", () => {
    expect(fateOf({ gate: gate("dismissed", "dismiss"), output: { state: "approved" } })).toBe(
      "rejected",
    );
  });
  it("reads an approved or sent output with no gate word as approved, a draft as none", () => {
    expect(fateOf({ gate: null, output: { state: "approved" } })).toBe("approved");
    expect(fateOf({ gate: null, output: { state: "sent" } })).toBe("approved");
    expect(fateOf({ gate: null, output: { state: "draft" } })).toBe("none");
    expect(fateOf({ gate: gate("dismissed", "expired"), output: { state: "sent" } })).toBe(
      "approved",
    );
  });
  it("gives nothing when nothing is stored, and never gives corrected", () => {
    expect(fateOf({ gate: null, output: null })).toBe("none");
    for (const d of ["approve", "edit", "corrected", null]) {
      expect(fateOf({ gate: gate("done", d), output: null })).not.toBe("corrected");
    }
  });
});
