import { describe, expect, it } from "vitest";
import { layPlan, type ToLay, yearsWithout } from "../../src/customer/working-days.js";

const NONE = new Set<string>();
const one = (start: string | null, ...days: number[]): ToLay => ({
  ...{ start, end: null },
  stages: days.map((working_days) => ({ name: `Örnek ${working_days}`, working_days })),
});
const dates = (plan: ReturnType<typeof layPlan>) =>
  plan.map((p) => [p.start, ...p.stages.map((s) => s.date)]);

describe("a plan over real days", () => {
  it("skips weekends and days off, counted from the first day", () => {
    // Monday, 14 September 2026.
    expect(dates(layPlan("2026-09-14", [one(null, 4, 5, 5)], NONE))).toEqual([
      ["2026-09-14", "2026-09-18", "2026-09-21", "2026-09-21"],
    ]);
    const off = new Set(["2026-09-16", "2026-09-21"]);
    expect(dates(layPlan("2026-09-14", [one(null, 4, 5)], off))).toEqual([
      ["2026-09-14", "2026-09-22", "2026-09-23"],
    ]);
  });
  it("begins on a working day, one product after the other unless it has a day of its own", () => {
    const plan = layPlan("2026-09-12", [one(null, 4), one(null, 1), one("2026-09-20", 1)], NONE);
    expect(dates(plan)).toEqual([
      ["2026-09-14", "2026-09-18"],
      ["2026-09-21", "2026-09-22"],
      ["2026-09-21", "2026-09-22"],
    ]);
  });
  it("a product without a template is one stage on its last day, or none yet", () => {
    const bare = (date: string | null): ToLay => ({
      ...{ start: null, stages: [] },
      end: date ? { name: "Örnek kabul", date } : null,
    });
    expect(dates(layPlan("2026-09-14", [bare("2026-10-03"), one(null, 1)], NONE))).toEqual([
      ["2026-09-14", "2026-10-05"],
      ["2026-10-06", "2026-10-07"],
    ]);
    // The next one waits for it. Without a day it begins where this one does.
    expect(dates(layPlan("2026-09-14", [bare(null), one(null, 1)], NONE))).toEqual([
      ["2026-09-14"],
      ["2026-09-14", "2026-09-15"],
    ]);
    // A last day before the first is the first.
    expect(dates(layPlan("2026-09-14", [bare("2026-01-01")], NONE))).toEqual([
      ["2026-09-14", "2026-09-14"],
    ]);
  });
  it("names the years of which no day off is known", () => {
    const off = new Set(["2027-01-01", "2028-01-01"]);
    expect(yearsWithout(["2026-12-28", "2027-02-01"], off)).toEqual([2026]);
    expect(yearsWithout(["2027-02-01", "2030-02-01"], off)).toEqual([2029, 2030]);
    expect(yearsWithout([], off)).toEqual([]);
  });
});
