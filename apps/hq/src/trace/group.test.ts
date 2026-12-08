import { REASON_CODES } from "@hq/contracts";
import { describe, expect, it } from "vitest";
import { isRawId, span, stations, type TraceStep } from "./group.js";
import { howLong, REASON_WORD, stateWord } from "./words.js";

const step = (n: number, station: string, more: Partial<TraceStep> = {}): TraceStep => ({
  n,
  station,
  verb: "read",
  state: "ok",
  target: null,
  ms: 1000,
  claims: 0,
  cost_usd: 0.01,
  at: new Date(Date.UTC(2026, 11, 8, 11, 0, n)).toISOString(),
  ...more,
});

describe("the trace in stations", () => {
  it("keeps the order each station first worked, and sums time, stops, bilgi and cost", () => {
    const groups = stations([
      step(1, "plan"),
      step(2, "fetch", { state: "blocked", reason: "robots", ms: null }),
      step(3, "read", { claims: 3 }),
      step(4, "fetch", { ms: 2500 }),
      step(5, "plan", { state: "failed", claims: 1 }),
    ]);
    expect(groups.map((g) => g.station)).toEqual(["plan", "fetch", "read"]);
    expect(groups.map((g) => [g.steps.length, g.ms, g.stops, g.claims])).toEqual([
      [2, 2000, 1, 1],
      [2, 2500, 1, 0],
      [1, 1000, 0, 3],
    ]);
    expect(groups[0]?.cost).toBeCloseTo(0.02);
  });

  it("the cost is null when any step's cost is not given", () => {
    const groups = stations([step(1, "plan"), step(2, "plan", { cost_usd: null })]);
    expect(groups[0]?.cost).toBeNull();
  });

  it("the span runs from the first step to the last", () => {
    expect(span([step(5, "a"), step(1, "b"), step(3, "a")])).toBe(4000);
    expect(span([])).toBe(0);
  });

  it("finds a uuid anywhere in a text", () => {
    expect(isRawId("task 0b6f1c2e-3a4d-4e5f-8a9b-0c1d2e3f4a5b done")).toBe(true);
    expect(isRawId("Örnek sözleşme.pdf")).toBe(false);
  });
});

describe("the trace's words", () => {
  it("has a word for every reason code", () => {
    const missing = REASON_CODES.filter((code) => !REASON_WORD[code]);
    expect(missing).toEqual([]);
  });

  it("says how long in Turkish", () => {
    expect([400, 1200, 45_000, 345_000, 3_840_000].map(howLong)).toEqual([
      "0,4 sn",
      "1,2 sn",
      "45 sn",
      "5 dk 45 sn",
      "1 sa 4 dk",
    ]);
  });

  it("a stopped task says why only when its Brain was archived", () => {
    expect(stateWord("stopped", "brain archived")).toBe("Durdu · Beyin arşivlendi");
    expect(stateWord("stopped", "something else")).toBe("Durdu");
    expect(stateWord("done", null)).toBe("Bitti");
  });
});
