// A Brain's month (ruling P42, S3-12): the calendar month in config/packages.yaml's month_time_zone, Istanbul by
// default. This file runs in another time zone, so a month taken from the machine's local time would fail here.
process.env.TZ = "America/New_York";

import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { brainMonthOf } from "../src/model/index.js";
import { readMonthZone } from "../src/model/month-zone.js";

const REPO = join(import.meta.dirname, "..", "..", "..");

describe("a Brain's month", () => {
  it("config/packages.yaml names Istanbul", () => {
    expect(readMonthZone(join(REPO, "config", "packages.yaml"))).toBe("Europe/Istanbul");
  });

  it("turns at midnight in Istanbul (21:00 UTC the evening before), not at midnight UTC", () => {
    const m = brainMonthOf(new Date("2026-11-27T09:00:00Z"), "Europe/Istanbul");
    expect(m).toEqual({
      from: new Date("2026-10-31T21:00:00Z"),
      to: new Date("2026-11-30T21:00:00Z"),
      firstDay: "2026-11-01",
      today: "2026-11-27",
    });
  });

  it("one second either side of the turn falls in two months", () => {
    const before = brainMonthOf(new Date("2026-11-30T20:59:59Z"), "Europe/Istanbul");
    const after = brainMonthOf(new Date("2026-11-30T21:00:00Z"), "Europe/Istanbul");
    expect(before.firstDay).toBe("2026-11-01");
    expect(after.firstDay).toBe("2026-12-01");
    expect(after.from).toEqual(before.to);
    // In UTC both moments are still 30 November.
    expect(brainMonthOf(new Date("2026-11-30T21:00:00Z"), "UTC").firstDay).toBe("2026-11-01");
  });

  it("the year turns too", () => {
    const m = brainMonthOf(new Date("2026-12-31T21:30:00Z"), "Europe/Istanbul");
    expect(m.firstDay).toBe("2027-01-01");
    expect(m.from).toEqual(new Date("2026-12-31T21:00:00Z"));
    expect(m.to).toEqual(new Date("2027-01-31T21:00:00Z"));
  });

  it("a zone with summer time gets each month's own offset", () => {
    const m = brainMonthOf(new Date("2026-04-10T12:00:00Z"), "Europe/Berlin");
    expect(m.from).toEqual(new Date("2026-03-31T22:00:00Z")); // 1 April, summer time (+02)
    expect(m.to).toEqual(new Date("2026-04-30T22:00:00Z"));
    const w = brainMonthOf(new Date("2026-03-10T12:00:00Z"), "Europe/Berlin");
    expect(w.from).toEqual(new Date("2026-02-28T23:00:00Z")); // 1 March, winter time (+01)
  });

  it("an unknown zone is refused when the file is read", () => {
    expect(() => brainMonthOf(new Date(), "Ornek/Nowhere")).toThrow(RangeError);
  });
});
