// What the plan works out from its stages, without a screen: how a stage looks today, which one comes next, and where
// a day lies on the line.

import type { HubStageShort } from "@hq/contracts";
import { addDays, daysBetween } from "./dates.js";

/** The six looks of a stage's mark. "wait": the customer's answer is asked for, about the work or about a new day. */
export type StageLook = "done" | "dropped" | "wait" | "late" | "working" | "planned";

export const isClosed = (stage: HubStageShort) =>
  stage.state === "done" || stage.state === "dropped";
export const isLate = (stage: HubStageShort, today: string) =>
  !isClosed(stage) && stage.date < today;

export function lookOf(stage: HubStageShort, today: string): StageLook {
  if (stage.state === "done" || stage.state === "dropped") return stage.state;
  if (stage.state === "asked" || stage.asked_date !== null) return "wait";
  if (stage.date < today) return "late";
  return stage.state;
}

/** Where a stage stands: the day it was done, or the agreed one. */
export const dayOf = (stage: HubStageShort) =>
  (stage.state === "done" ? stage.closed_on : null) ?? stage.date;

/** The two weeks from today on. */
export const isSoon = (stage: HubStageShort, today: string) => {
  const far = daysBetween(today, stage.date);
  return !isClosed(stage) && far >= 0 && far <= 14;
};

/** The one to look at in a product: what waits for the customer, then the nearest day that is still open. */
export function nextOf<S extends HubStageShort>(stages: S[], today: string): S | undefined {
  const open = stages.filter((one) => !isClosed(one)).sort((a, b) => (a.date < b.date ? -1 : 1));
  return open.find((one) => lookOf(one, today) === "wait") ?? open[0];
}

type Lane = { start: string | null; end: string | null; stages: HubStageShort[] };
/** The first and the last day of all of them together, today among them. */
export function spanOf(products: Lane[], today: string): { from: string; to: string } {
  const days = products
    .flatMap((one) => [
      one.start,
      one.end,
      ...one.stages.flatMap((stage) => [dayOf(stage), stage.date, stage.asked_date]),
    ])
    .filter((day) => day !== null);
  const all = [...days, today].sort();
  return { from: all[0] ?? today, to: all[all.length - 1] ?? today };
}

/** The first day of each month in between, thinned out so that a name has `room` on a line of `width`. */
export function monthsIn(from: string, to: string, width: number, room = 60): string[] {
  const all: string[] = [];
  for (let day = `${from.slice(0, 7)}-01`; day <= to; day = `${addDays(day, 32).slice(0, 7)}-01`)
    if (day >= from) all.push(day);
  const every = [1, 2, 3, 6, 12].find((n) => width / (all.length || 1) >= room / n) ?? 12;
  // Counted from January, so the same months stay when the line grows.
  return all.filter((day) => (Number(day.slice(5, 7)) - 1) % every === 0);
}

/** Moves places apart until each has `gap` to the one before it, inside `min` and `max`. They come in their order. */
export function spread(places: number[], gap: number, min: number, max: number): number[] {
  const out = [...places];
  for (let i = 0; i < out.length; i++)
    out[i] = Math.max(out[i] ?? 0, i === 0 ? min : (out[i - 1] ?? 0) + gap);
  for (let i = out.length - 1; i >= 0; i--)
    out[i] = Math.min(out[i] ?? 0, i === out.length - 1 ? max : (out[i + 1] ?? 0) - gap);
  return out;
}
