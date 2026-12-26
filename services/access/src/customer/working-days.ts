// A plan over real days: weekends and the customer's days off (day_off, 0113) are skipped. Pure.
//
// A half day off counts as one: no stage ends on it.

import { plusDays } from "./flow.js";

export type LaidStage = { name: string; date: string };
export type ToLay = {
  /** Its own first day, or null: the working day after the product before it ends. */
  start: string | null;
  /** Working days after the start. */
  stages: { name: string; working_days: number }[];
  /** Without a template: one stage on this day, or none yet. */
  end: { name: string; date: string } | null;
};

export function layPlan(start: string, all: ToLay[], off: ReadonlySet<string>) {
  const works = (d: string) => ![0, 6].includes(new Date(d).getUTCDay()) && !off.has(d);
  /** This day, or the next one on which somebody works. */
  const from = (day: string) => {
    let then = day;
    while (!works(then)) then = plusDays(then, 1);
    return then;
  };
  const after = (day: string, n: number) => {
    let then = day;
    for (let left = n; left > 0; left--) then = from(plusDays(then, 1));
    return then;
  };
  let next = from(start);
  return all.map((one) => {
    const first = one.start ? from(one.start) : next;
    const stages: LaidStage[] = [];
    let [at, day] = [0, first];
    // Each goes on from the one before it: they come in the order of their days.
    for (const stage of one.stages) {
      day = after(day, stage.working_days - at);
      at = stage.working_days;
      stages.push({ name: stage.name, date: day });
    }
    if (one.end) {
      const date = from(one.end.date < first ? first : one.end.date);
      stages.push({ name: one.end.name, date });
    }
    const last = stages.at(-1);
    next = last ? after(last.date, 1) : first;
    return { start: first, stages };
  });
}

/** The years a plan touches of which no day off is known. */
export function yearsWithout(days: string[], off: ReadonlySet<string>): number[] {
  if (days.length === 0) return [];
  const known = new Set([...off].map((day) => Number(day.slice(0, 4))));
  const years = days.map((day) => Number(day.slice(0, 4)));
  const [first, last] = [Math.min(...years), Math.max(...years)];
  return Array.from({ length: last - first + 1 }, (_, i) => first + i).filter((y) => !known.has(y));
}
