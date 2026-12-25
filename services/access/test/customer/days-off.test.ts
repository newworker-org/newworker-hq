import { describe, expect, it } from "vitest";
import { workingDay } from "../../src/customer/days-off.js";

const ISTANBUL = "Europe/Istanbul";
describe("a day we set for somebody", () => {
  it.each([
    ["an ordinary day stays", "2026-12-28", "2026-12-28"],
    ["a Saturday becomes the Monday", "2026-12-26", "2026-12-28"],
    ["New Year's Day on a Friday becomes the Monday", "2027-01-01", "2027-01-04"],
    ["the half day before the Feast of Ramadan, and its three days", "2027-03-08", "2027-03-12"],
    ["the Feast of Sacrifice, and the national day in it", "2027-05-15", "2027-05-20"],
    ["the last year of the list", "2030-04-12", "2030-04-17"],
    ["a year after the list: the days that never move", "2031-04-23", "2031-04-24"],
  ])("%s", (_, day, then) => {
    expect(workingDay(day, ISTANBUL)).toBe(then);
  });

  it("in a country whose holidays we don't know, only a weekend moves", () => {
    expect(workingDay("2027-01-01", "Europe/Berlin")).toBe("2027-01-01");
    expect(workingDay("2027-01-02", "Europe/Berlin")).toBe("2027-01-04");
  });
});
