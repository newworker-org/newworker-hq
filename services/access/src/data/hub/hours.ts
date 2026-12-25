// The hours the work has given back, from the measures that turn into time (contracts/hub.ts, hubHours).

import type { HubHours } from "@hq/contracts";

export type SavingMeasure = {
  no: number;
  name: string;
  product: string | null;
  times_a_week: number;
  minutes_each: number;
  /** Oldest first, each day once, corrections already in. */
  values: { on: string; value: number }[];
};

const DAY = 24 * 60 * 60 * 1000;
const dayOf = (at: number) => new Date(at).toISOString().slice(0, 10);
/** The Monday of a day's week. */
function mondayOf(day: string): number {
  const at = Date.parse(`${day}T00:00:00Z`);
  return at - ((new Date(at).getUTCDay() + 6) % 7) * DAY;
}
const tenth = (n: number) => Math.round(n * 10) / 10;

/**
 * Week by week, from the first value to the newest one of any measure. The first value is where the work began. A week
 * without a value keeps the one before it, and nothing is counted past the newest value: what nobody measured is not
 * claimed. Null: no measure that saves time has a second value yet, so there is nothing to compare.
 */
export function hoursOf(measures: readonly SavingMeasure[]): HubHours | null {
  const counted = measures.filter((m) => m.values.length > 0);
  const days = counted.flatMap((m) => m.values.map((v) => mondayOf(v.on)));
  if (!counted.some((m) => m.values.length > 1)) return null;
  const weeks: number[] = [];
  for (let at = Math.min(...days); at <= Math.max(...days); at += 7 * DAY) weeks.push(at);
  const series = counted.map((m) => {
    const first = m.values[0]?.value ?? 0;
    return {
      measure: m.no,
      name: m.name,
      product: m.product,
      hours: weeks.map((week) => {
        const value = m.values.findLast((v) => mondayOf(v.on) <= week)?.value ?? first;
        return tenth(((first - value) * m.times_a_week * m.minutes_each) / 60);
      }),
    };
  });
  const sum = (numbers: number[]) => tenth(numbers.reduce((a, b) => a + b, 0));
  return {
    total: sum(series.flatMap((s) => s.hours)),
    a_week: sum(series.map((s) => s.hours.at(-1) ?? 0)),
    weeks: weeks.map(dayOf),
    series,
  };
}
