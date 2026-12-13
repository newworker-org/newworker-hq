// Contract line F3.3: when a Brain last entered each phase.
import { describe, expect, it } from "vitest";
import { enteredOf } from "../src/data/phases.js";

const made = "2026-01-01T00:00:00.000000Z";

describe("enteredOf", () => {
  it("no move: the current phase is entered when the Brain was made, the others never", () => {
    const e = enteredOf([], "P0", made);
    expect(e).toEqual({ P0: made, P1: null, P2: null, P3: null, P4: null, P5: null });
  });

  it("a Brain that started at P2 with no move into it", () => {
    const e = enteredOf([], "P2", made);
    expect(e.P2).toBe(made);
    expect(e.P0).toBeNull();
  });

  it("moves back and forth: the newest move into a phase wins (newest first)", () => {
    const moves = [
      { to: "P1" as const, at: "2026-03-01T00:00:00.000000Z" },
      { to: "P2" as const, at: "2026-02-01T00:00:00.000000Z" },
      { to: "P1" as const, at: "2026-01-10T00:00:00.000000Z" },
    ];
    const e = enteredOf(moves, "P1", made);
    expect(e.P1).toBe("2026-03-01T00:00:00.000000Z");
    expect(e.P2).toBe("2026-02-01T00:00:00.000000Z");
    expect(e.P0).toBeNull();
  });

  it("a skip leaves the skipped phases null", () => {
    const e = enteredOf([{ to: "P3" as const, at: "2026-02-01T00:00:00.000000Z" }], "P3", made);
    expect(e).toEqual({
      P0: null,
      P1: null,
      P2: null,
      P3: "2026-02-01T00:00:00.000000Z",
      P4: null,
      P5: null,
    });
  });

  it("the current phase keeps its move's moment, not the creation", () => {
    const e = enteredOf([{ to: "P0" as const, at: "2026-02-01T00:00:00.000000Z" }], "P0", made);
    expect(e.P0).toBe("2026-02-01T00:00:00.000000Z");
  });
});
