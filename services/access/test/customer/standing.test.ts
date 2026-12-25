// The lines that say where a case stands (src/customer/take-in.ts, `standing`), for a terminal and for the screen. Pure.

import { describe, expect, it } from "vitest";
import { standing } from "../../src/customer/take-in.js";
import type { After } from "../../src/data/customer/index.js";

type Score = NonNullable<After["score"]>;
const half = {
  signal: "steady",
  open: 20,
  said: "half",
  heldBack: null,
  askedInVain: false,
} as const;

const of = (more: Partial<After>, score: Partial<Score> = {}): string =>
  standing({
    ...{ id: "00000000-0000-4000-8000-000000000001", no: 1, state: "need_answer", kind: "waiting" },
    ...{ asksFor: null, because: "score", nextStep: null, nextOn: "2027-01-10", owner: "ours:1" },
    ...{ result: null, resultKind: null, stopRule: null, stopClaim: null },
    score: {
      ...{ n: 1, stage: "file", proven: 45, possible: 65, line: 60, outcome: "one_answer" },
      ...{ asks: "steady", unsure: null, test: false, claims: 1, checked: 1 },
      ...{ unknownRules: [], openSignals: [half] },
      ...score,
    },
    ...more,
  } as After).join("\n");

const lookUp = {
  rule: "bankrupt",
  said: "unknown",
  heldBack: null,
  lookUp: true,
  warns: false,
} as const;

describe("where a case stands", () => {
  it("sends one to the customer for what only they know", () => {
    expect(of({})).toMatch(/one_answer, asks about steady/);
    expect(of({})).toMatch(/Only the customer knows the rest: steady \(20 points open\)$/m);
  });

  it("sends nobody to a person who said they don't know", () => {
    const said = of({}, { asks: null, openSignals: [{ ...half, askedInVain: true }] });
    expect(said).not.toMatch(/Only the customer knows/);
    expect(said).toMatch(
      /Half proven, and nobody who was asked knew the rest: steady \(20 points open\)$/m,
    );
  });

  it.each(["resting", "closed"] as const)("asks nobody anything when it is %s", (kind) => {
    const said = of(
      { kind, state: "later", result: kind === "closed" ? "lost" : null },
      { asks: "bankrupt", unsure: "ours:2", unknownRules: [lookUp] },
    );
    expect(said).not.toMatch(/asks about|Somebody else|Only the customer|looks up|pnpm/);
    // What is open is still said.
    expect(said).toMatch(/Half proven: steady \(20 points open\)$/m);
    expect(said).toMatch(
      /Nobody could answer the stop rule "bankrupt": whoever decides must know$/m,
    );
  });
});
