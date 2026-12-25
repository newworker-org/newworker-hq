// The hours the work has given back (src/data/hub/hours.ts).

import { describe, expect, it } from "vitest";
import { hoursOf, type SavingMeasure } from "../src/data/hub/hours.js";

const measure = (no: number, values: [string, number][], more: Partial<SavingMeasure> = {}) => ({
  no,
  name: `Örnek ölçü ${no}`,
  product: "newshift",
  times_a_week: 60,
  minutes_each: 1,
  values: values.map(([on, value]) => ({ on, value })),
  ...more,
});

describe("hours given back", () => {
  it("count from the first value, week by week, and a week without a value keeps the one before", () => {
    // Monday 7 Dec, Wednesday 16 Dec, Monday 28 Dec 2026. Nothing was measured in the week of the 21st.
    const got = hoursOf([
      measure(1, [
        ["2026-12-07", 18],
        ["2026-12-16", 8],
        ["2026-12-28", 3],
      ]),
    ]);
    expect(got).toEqual({
      total: 35,
      a_week: 15,
      weeks: ["2026-12-07", "2026-12-14", "2026-12-21", "2026-12-28"],
      series: [{ measure: 1, name: "Örnek ölçü 1", product: "newshift", hours: [0, 10, 10, 15] }],
    });
  });

  it("two measures share the weeks, and one that began later gives nothing before", () => {
    const got = hoursOf([
      measure(1, [
        ["2026-12-07", 10],
        ["2026-12-21", 9.5],
      ]),
      measure(
        2,
        [
          ["2026-12-14", 14],
          ["2026-12-20", 11],
        ],
        { times_a_week: 1, minutes_each: 60 },
      ),
    ]);
    expect(got?.series.map((s) => s.hours)).toEqual([
      [0, 0, 0.5],
      [0, 3, 3],
    ]);
    expect([got?.total, got?.a_week]).toEqual([6.5, 3.5]);
  });

  it("are nothing without a measure that turns into hours, or before its second value", () => {
    expect(hoursOf([])).toBeNull();
    expect(hoursOf([measure(1, []), measure(2, [["2026-12-24", 25]])])).toBeNull();
  });
});
