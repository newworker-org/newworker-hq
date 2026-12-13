// Plan 6, task S4.1b (0072): the loop's round of deletion days. It gives the data module Istanbul's date, runs at
// most once in WAITS_EVERY_MS, and a failure is logged by its name and tried again on the next round.

import { describe, expect, it } from "vitest";
import { dangerDayRound, WAITS_EVERY_MS } from "../src/work/loop.js";

function deps(at: string, made: number | Error = 0) {
  let now = new Date(at).getTime();
  const days: string[] = [];
  const lines: string[] = [];
  const data = {
    danger: {
      dayCards: async (today: string) => {
        days.push(today);
        if (made instanceof Error) throw made;
        return made;
      },
    },
  } as unknown as Parameters<typeof dangerDayRound>[0]["data"];
  return {
    d: { data, clock: { now: () => new Date(now) }, log: (l: string) => void lines.push(l) },
    days,
    lines,
    later: (ms: number) => {
      now += ms;
    },
  };
}

describe("the round of deletion days", () => {
  it("gives Istanbul's date: 22:30 UTC on 11 December is already the 12th there", async () => {
    const t = deps("2026-12-11T22:30:00Z", 2);
    expect(await dangerDayRound(t.d)).toBe(2);
    expect(t.days).toEqual(["2026-12-12"]);
    expect(t.lines).toEqual(["deletion days that came: 2 cards"]);
  });

  it("and 20:59 UTC is still the 11th", async () => {
    const t = deps("2026-12-11T20:59:00Z");
    await dangerDayRound(t.d);
    expect(t.days).toEqual(["2026-12-11"]);
    expect(t.lines).toEqual([]);
  });

  it("runs at most once in WAITS_EVERY_MS", async () => {
    const t = deps("2026-12-11T10:00:00Z");
    await dangerDayRound(t.d);
    t.later(WAITS_EVERY_MS - 1);
    await dangerDayRound(t.d);
    expect(t.days.length).toBe(1);
    t.later(1);
    await dangerDayRound(t.d);
    expect(t.days.length).toBe(2);
  });

  it("logs a failure by its name only, and says the next round tries again", async () => {
    const t = deps("2026-12-11T10:00:00Z", new TypeError("Örnek Lojistik"));
    expect(await dangerDayRound(t.d)).toBe(0);
    expect(t.lines).toEqual([
      "the round of deletion days failed, the next one tries again: TypeError",
    ]);
  });
});
