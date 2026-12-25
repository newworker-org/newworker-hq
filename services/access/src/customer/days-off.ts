// The days on which nobody works, so that a day we set for somebody never falls on one. Pure.

import { plusDays } from "./flow.js";

type DaysOff = {
  /** The same day in every year, as 01-31. */
  every: readonly string[];
  /** Those that move, first and last day. After the last year here only the others are known. */
  moving: readonly (readonly [from: string, to: string])[];
};

/**
 * By the customer's time zone. For Turkey: Law 2429 names the days, and the Diyanet's list of religious days says when the
 * two feasts are (vakithesaplama.diyanet.gov.tr/dinigunler.php, read on 25 December 2026). The half day before a feast and
 * the one before 29 October count too: nobody answers a question on them.
 */
const DAYS_OFF: Record<string, DaysOff> = {
  "Europe/Istanbul": {
    every: ["01-01", "04-23", "05-01", "05-19", "07-15", "08-30", "10-28", "10-29"],
    moving: [
      ["2027-03-08", "2027-03-11"],
      ["2027-05-15", "2027-05-19"],
      ["2028-02-25", "2028-02-28"],
      ["2028-05-04", "2028-05-08"],
      ["2029-02-13", "2029-02-16"],
      ["2029-04-23", "2029-04-27"],
      ["2030-02-03", "2030-02-06"],
      ["2030-04-12", "2030-04-16"],
    ],
  },
};

/** This day (2026-12-25), or the next one on which somebody works. */
export function workingDay(day: string, timeZone: string): string {
  const { every, moving } = DAYS_OFF[timeZone] ?? { every: [], moving: [] };
  const isOff = (d: string) =>
    [0, 6].includes(new Date(d).getUTCDay()) ||
    every.includes(d.slice(5)) ||
    moving.some(([from, to]) => from <= d && d <= to);
  let then = day;
  while (isOff(then)) then = plusDays(then, 1);
  return then;
}
