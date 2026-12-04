// The small cloud's numbers: which dots of a placed Brain it draws, and where they fall on a flat
// picture at a given turn. Pure functions, no page: MiniCloud.tsx draws them. It reuses place.ts
// as it is, so a Brain's small cloud is the same placement and the same area colours as its Map.

import type { Placed } from "./place.js";

/** The most dots one small cloud draws. A big Brain is thinned evenly; hubs and holes always stay. */
export const MINI_DOTS = 1_400;
/** The most tie lines one small cloud draws. */
export const MINI_TIES = 160;

export type Cloud = {
  n: number;
  /** x, y, z of each dot in the Map's units. */
  p: Float32Array;
  /** 0 the centre, 1 a hub, 2 a bilgi or a hole. */
  level: Uint8Array;
  /** The area's colour 1 to 6, or 0 for the centre. */
  colour: Uint8Array;
  /** 1 for an empty place: drawn as an outline. */
  hole: Uint8Array;
  /** Tie lines as pairs of dot numbers in this cloud, with their colour. */
  ties: { a: number; b: number; colour: number }[];
  /** The ball that holds every dot (the farthest dot from the centre), in the Map's units. */
  radius: number;
};

/** The dots to draw, at most `max`. */
export function cloudOf(placed: Placed, max = MINI_DOTS): Cloud {
  const { dots } = placed;
  const keep: number[] = [];
  const plain: number[] = [];
  for (let i = 0; i < dots.n; i++) {
    const must = dots.level[i] !== 2 || (dots.hole[i] ?? -1) >= 0;
    (must ? keep : plain).push(i);
  }
  const room = Math.max(0, max - keep.length);
  const thin =
    plain.length <= room
      ? plain
      : Array.from(
          { length: room },
          (_, k) => plain[Math.floor((k * plain.length) / room)] as number,
        );
  keep.push(...thin);
  keep.sort((a, b) => a - b);
  const n = keep.length;
  const index = new Map(keep.map((dot, i) => [dot, i]));
  const p = new Float32Array(n * 3);
  const level = new Uint8Array(n);
  const colour = new Uint8Array(n);
  const hole = new Uint8Array(n);
  keep.forEach((dot, i) => {
    p[i * 3] = dots.p[dot * 3] as number;
    p[i * 3 + 1] = dots.p[dot * 3 + 1] as number;
    p[i * 3 + 2] = dots.p[dot * 3 + 2] as number;
    level[i] = dots.level[dot] as number;
    const area = dots.area[dot] ?? -1;
    colour[i] = area < 0 ? 0 : (placed.areas[area]?.colour ?? 0);
    hole[i] = (dots.hole[dot] ?? -1) >= 0 ? 1 : 0;
  });
  const ties = [...placed.ties]
    .sort((x, y) => y.n - x.n)
    .slice(0, MINI_TIES)
    .flatMap((t) => {
      const a = index.get(placed.things[t.a]?.dot ?? -1);
      const b = index.get(placed.things[t.b]?.dot ?? -1);
      const c = placed.areas[placed.things[t.a]?.area ?? -1]?.colour ?? 0;
      return a === undefined || b === undefined ? [] : [{ a, b, colour: c }];
    });
  // The dots are in world units already (place.ts scales them), so the fit is the farthest dot.
  let far = 0;
  for (let i = 0; i < n; i++) {
    far = Math.max(
      far,
      Math.hypot(p[i * 3] as number, p[i * 3 + 1] as number, p[i * 3 + 2] as number),
    );
  }
  return { n, p, level, colour, hole, ties, radius: far || 1 };
}

/** The tilt of the view from above, in radians. The Map's own start is about this. */
export const TILT = 0.22;

/**
 * Where each dot falls in a picture w by h, turned by `angle` around the upright axis.
 * Fills x and y (length n). Returns the scale in pixels per Map unit.
 */
export function project(
  cloud: Cloud,
  angle: number,
  w: number,
  h: number,
  x: Float32Array,
  y: Float32Array,
): number {
  const scale = Math.min(w, h) / (cloud.radius * 2.25);
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  const ct = Math.cos(TILT);
  const st = Math.sin(TILT);
  for (let i = 0; i < cloud.n; i++) {
    const px = cloud.p[i * 3] as number;
    const py = cloud.p[i * 3 + 1] as number;
    const pz = cloud.p[i * 3 + 2] as number;
    const x1 = px * ca + pz * sa;
    const z1 = -px * sa + pz * ca;
    const y1 = py * ct - z1 * st;
    x[i] = w / 2 + x1 * scale;
    y[i] = h / 2 - y1 * scale;
  }
  return scale;
}

/** The drawn radius of a dot, in pixels, by its level. */
export const DOT_PX = [3.4, 1.9, 0.95] as const;
