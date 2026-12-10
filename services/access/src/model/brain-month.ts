// A Brain's month (ruling P42). Plain code with no imports of its own, so the data module and the Worker can use it.

import type { BrainMonth } from "../data/money.js";

/**
 * A Brain's calendar month (ruling P42) in a named time zone (config/packages.yaml,
 * month_time_zone): from midnight on the 1st to midnight on the 1st of the next month, there.
 * The house month (monthOf) stays the UTC month.
 */
export function brainMonthOf(at: Date, zone: string): BrainMonth {
  const parts = (d: Date) => {
    const p = new Intl.DateTimeFormat("en-CA", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    }).formatToParts(d);
    const n = (t: string) => Number(p.find((x) => x.type === t)?.value);
    return {
      y: n("year"),
      m: n("month"),
      d: n("day"),
      h: n("hour"),
      mi: n("minute"),
      s: n("second"),
    };
  };
  // The moment the zone's clock reads y-m-01 00:00: start from that clock time read as UTC, then
  // take away the zone's offset at that moment (twice, for a turn of the clock near midnight).
  const midnight = (y: number, m: number): Date => {
    const wall = Date.UTC(y, m - 1, 1);
    let guess = wall;
    for (let i = 0; i < 2; i++) {
      const q = parts(new Date(guess));
      const offset = Date.UTC(q.y, q.m - 1, q.d, q.h, q.mi, q.s) - guess;
      guess = wall - offset;
    }
    return new Date(guess);
  };
  const { y, m, d } = parts(at);
  const next = m === 12 ? { y: y + 1, m: 1 } : { y, m: m + 1 };
  const ym = `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}`;
  return {
    from: midnight(y, m),
    to: midnight(next.y, next.m),
    firstDay: `${ym}-01`,
    today: `${ym}-${String(d).padStart(2, "0")}`,
  };
}
