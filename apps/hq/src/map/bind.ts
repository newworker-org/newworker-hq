// Binds a topic's real facts to its small dots (W4.3). The Map read gives each topic a count, and
// the small dots round a topic are drawn from it; once the topic's facts are read
// (`GET things/:id` and `GET things/:id/claims`, in the sheet's order), they take those dots in
// order, so a small dot is one real fact. Pure: no drawing, no reads.

import type { Placed } from "./place.js";

/** The small dots of one placed thing that can stand for a fact: level 2, not a hollow one, in dot order. */
export function factDots(placed: Placed, thing: number): number[] {
  const out: number[] = [];
  for (let i = 1; i < placed.dots.n; i++) {
    if (placed.dots.thing[i] !== thing) continue;
    if (placed.dots.level[i] !== 2) continue;
    if ((placed.dots.hole[i] ?? -1) >= 0) continue;
    out.push(i);
  }
  return out;
}

/**
 * Each small dot of the thing, with the fact it stands for. The first fact takes the first dot,
 * and so on. A dot past the last fact stands for none; a fact past the last dot is not drawn.
 */
export function bind<T>(placed: Placed, thing: number, facts: readonly T[]): Map<number, T> {
  const dots = factDots(placed, thing);
  const out = new Map<number, T>();
  const n = Math.min(dots.length, facts.length);
  for (let k = 0; k < n; k++) out.set(dots[k] as number, facts[k] as T);
  return out;
}
