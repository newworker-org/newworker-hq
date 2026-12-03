// Task S20 (m3, switch neighbours): the passages next to a hit. Pure: the database gives the passage just before and just
// after each given passage (data/passages.ts passageNeighbours); this picks which of them are added to what is sent.

import type { NeighbourPassage } from "../data/passages.js";

/**
 * The neighbours of the `n` best of `ranked` (best first), in the order: best passage first, its "before" then its "after".
 * One that is already sent (`sent`) or already picked is left out, so each is added once. They carry no rank of their own.
 */
export function chooseNeighbours(
  rows: readonly NeighbourPassage[],
  ranked: readonly string[],
  n: number,
  sent: ReadonlySet<string>,
): NeighbourPassage[] {
  const out: NeighbourPassage[] = [];
  const taken = new Set(sent);
  for (const id of ranked.slice(0, Math.max(0, n))) {
    for (const side of ["before", "after"] as const) {
      const hit = rows.find((r) => r.of === id && r.side === side);
      if (!hit || taken.has(hit.passage.id)) continue;
      taken.add(hit.passage.id);
      out.push(hit);
    }
  }
  return out;
}
