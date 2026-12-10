// Which lines the Map draws. Pure, so it is tested without WebGL.
// His ruling of 11 Dec, 12:22 AM: no line from every topic to the company in the middle, and no
// line from a topic to its own facts. Topics group by their area (each area owns a cone, place.ts
// rule 3); the company stays in the middle as a mark. The only lines are real links between two
// things, from the data (the Map read's ties).

import type { Line } from "./lit.js";
import type { Placed } from "./place.js";

/** At most this many links are drawn at rest; all of a topic's show when it is selected. (part 13) */
export const REST_LINKS = 300;
/** Above this many listed topics the Map opens with topics only. (part 13) */
export const MANY_TOPICS = 300;

export type Drawn = {
  /** Kind 2 a link inside one area, 3 a link across areas. */
  lines: Line[];
  /** How many links each line stands for (the read's n). */
  n: number[];
  /** Whether the line is drawn at rest: the 300 strongest. */
  atRest: boolean[];
};

export function drawnLines(placed: Pick<Placed, "things" | "ties">): Drawn {
  const lines: Line[] = [];
  const n: number[] = [];
  for (const t of placed.ties) {
    const A = placed.things[t.a];
    const B = placed.things[t.b];
    if (!A || !B) continue;
    lines.push([A.dot, B.dot, A.area, A.area === B.area ? 2 : 3]);
    n.push(t.n);
  }
  // The strongest first (most links between the pair), then the read's order.
  const keep = new Set(
    [...n.keys()].sort((a, b) => (n[b] as number) - (n[a] as number) || a - b).slice(0, REST_LINKS),
  );
  return { lines, n, atRest: lines.map((_, e) => keep.has(e)) };
}

/** A line's strength at rest: 1 link, then from 2, then from 4 (part 13's three widths). */
export const lineAlpha = (n: number) => (n >= 4 ? 0.65 : n >= 2 ? 0.5 : 0.35);
