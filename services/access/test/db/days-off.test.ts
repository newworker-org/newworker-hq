// The days on which nobody works stand twice: as rows for the hour an answer is due (day_off), and in the program for a day
// we set for somebody (src/customer/days-off.ts). Both say the same.

import { expect, it } from "vitest";
import { workingDay } from "../../src/customer/days-off.js";
import { plusDays } from "../../src/customer/flow.js";
import { asOwner } from "./support.js";

it("the days off in the database are those the program knows, for every year in the table", async () => {
  const rows = await asOwner<{ time_zone: string; day: string }>(
    "select time_zone, day::text from day_off order by day",
    [],
    true,
  );
  expect(new Set(rows.map((r) => r.time_zone))).toEqual(new Set(["Europe/Istanbul"]));
  const off = new Set(rows.map((r) => r.day));
  const differ: string[] = [];
  for (let day = "2027-01-01"; day <= "2030-12-31"; day = plusDays(day, 1)) {
    const weekend = [0, 6].includes(new Date(day).getUTCDay());
    if ((workingDay(day, "Europe/Istanbul") !== day) !== (weekend || off.has(day)))
      differ.push(day);
  }
  expect(differ).toEqual([]);
  expect(off.size).toBeGreaterThan(40);
});
