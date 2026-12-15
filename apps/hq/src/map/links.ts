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

/** The share of the area colour a link keeps at rest, by how many links it stands for: 1, 2 to 3, 4 or more. */
export const linkShare = (n: number) => (n >= 4 ? 0.26 : n >= 2 ? 0.2 : 0.16);
/** The share every link keeps when a thing is chosen or pointed at and the link is not its own. */
export const LINK_FAINT = 0.1;

export type Rgb = readonly [number, number, number];

/** A colour mixed with the ground at `share` of its strength: computed here, never by opacity. */
export const mixLink = (colour: Rgb, ground: Rgb, share: number): [number, number, number] => [
  ground[0] + (colour[0] - ground[0]) * share,
  ground[1] + (colour[1] - ground[1]) * share,
  ground[2] + (colour[2] - ground[2]) * share,
];

/**
 * A link is drawn as two halves, each its end's colour: the vertices of its two segments,
 * from end A to the middle and from the middle to end B (12 numbers).
 */
export function halves(a: readonly number[], b: readonly number[]): number[] {
  const m = [0, 1, 2].map((k) => ((a[k] ?? 0) + (b[k] ?? 0)) / 2);
  return [a[0] ?? 0, a[1] ?? 0, a[2] ?? 0, ...m, ...m, b[0] ?? 0, b[1] ?? 0, b[2] ?? 0];
}

/**
 * The three colours of one link's four vertices (two per half): at rest, lit (the full area colour)
 * and faint. `ends` are the area colours of end A and end B.
 */
export function linkColours(
  ends: readonly [Rgb, Rgb],
  ground: Rgb,
  n: number,
): { rest: number[]; full: number[]; faint: number[] } {
  const per = (f: (c: Rgb) => Rgb) => [f(ends[0]), f(ends[0]), f(ends[1]), f(ends[1])].flat();
  return {
    rest: per((c) => mixLink(c, ground, linkShare(n))),
    full: per((c) => c),
    faint: per((c) => mixLink(c, ground, LINK_FAINT)),
  };
}
