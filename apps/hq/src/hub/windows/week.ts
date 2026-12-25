// The week one picks an hour from: five days, six hours. Up to three are chosen.

import { addDays, daysBetween, isWorkday, mondayOf } from "../dates.js";

export const HOURS = ["10:00", "11:00", "13:00", "14:00", "15:00", "16:00"];
export const MOST = 3;

/** The start as the service takes it. Türkiye keeps one hour all year. */
export const momentOf = (day: string, hour: string) => `${day}T${hour}:00+03:00`;
export const weekFrom = (monday: string) => [0, 1, 2, 3, 4].map((n) => addDays(monday, n));
/** Tomorrow is the first day that can be asked for. */
export const canAsk = (day: string, today: string) => daysBetween(today, day) > 0 && isWorkday(day);

/** The first week with three days left to choose from. */
export function firstWeek(today: string): string {
  let monday = mondayOf(today);
  while (weekFrom(monday).filter((day) => canAsk(day, today)).length < 3)
    monday = addDays(monday, 7);
  return monday;
}

/** Pressed: added, or taken away. With three chosen a fourth is not taken. */
export function choose(chosen: string[], one: string): string[] {
  if (chosen.includes(one)) return chosen.filter((other) => other !== one);
  return chosen.length < MOST ? [...chosen, one].sort() : chosen;
}

/** Where an arrow key goes in the grid: the next cell that can be chosen in that direction, or where it was. */
export function step(
  at: { day: number; hour: number },
  key: string,
  open: (day: number) => boolean,
): { day: number; hour: number } {
  if (key === "ArrowUp") return { ...at, hour: Math.max(0, at.hour - 1) };
  if (key === "ArrowDown") return { ...at, hour: Math.min(HOURS.length - 1, at.hour + 1) };
  const way = key === "ArrowLeft" ? -1 : key === "ArrowRight" ? 1 : 0;
  if (way === 0) return at;
  for (let day = at.day + way; day >= 0 && day < 5; day += way)
    if (open(day)) return { ...at, day };
  return at;
}
