// Where every dot of the Map goes. A pure function: the same answer gives the same positions,
// and nothing is placed by chance (no Math.random). The rules are the approved Map's, NOTES.md
// version 2 (preview/hq-map-1):
//   1 A thing is a hub. Its bilgi sit packed around it at one fixed spacing, so the volume of its
//     ball is its count: the radius grows as the cube root of its claims.
//   2 Distance from the centre is how tied a thing is: the most tied near the middle, the least at
//     the rim. Things are ranked by their ties, and the rank sets the distance.
//   3 Each area owns a cone of the sphere, with a clear gap to the next. The cone grows with the
//     area's count.
//   4 Tied things pull toward each other. Balls never overlap.
//   5 Empty places (holes: questions no claim answers) are outline slots in the balls of their
//     area's things, counted in the ball's size, on its outer shell. An answer gives a hole only its
//     area, so an area's holes are dealt to its things in turn, biggest first. An area with no
//     thing gets one ball of outlines only.

import type { SummedMap, SummedThing } from "./summarise.js";
import type { MapReply } from "./types.js";

export type Vec = [number, number, number];

export type PlacedArea = {
  code: string;
  name: string;
  pos: number;
  us_only: boolean;
  /** Which of the six data tokens: --nw-data-1 to 6, by pos. */
  colour: number;
  claims: number;
  holes: number;
  /** The cone: its axis and its half angle in radians. */
  dir: Vec;
  half: number;
};

export type PlacedThing = {
  id: string;
  name: string;
  kind: string;
  area: number;
  claims: number;
  /** How many things this ball stands for (0 for a real thing; see summarise.ts). */
  rest: number;
  /** Empty places dealt to this thing: outline slots in its ball. */
  holes: number;
  /** R4.3: how many people its newest counting fact counts (drawn as hollow squares), or null. */
  people: number | null;
  /** R4.3: more people than the Brain's most: one mark, and the label names the number. */
  over: boolean;
  /** R4.3: that one mark's dot, which carries the number on the Map; -1 when there is none. */
  countDot: number;
  /** R4.3: read from a public list: its dots are filled squares. */
  listed: boolean;
  /** Ties to other things: how many, and their weight (the sum of n). */
  ties: number;
  weight: number;
  /** 0 is the most tied thing, 1 the least. */
  rank: number;
  /** The ball's radius, in the units of p. */
  r: number;
  p: Vec;
  /** The index of the hub's dot. */
  dot: number;
};

export type PlacedHole = {
  area: number;
  /** The thing whose ball holds it, or -1 in an area with no thing. */
  thing: number;
  question_code: string;
  label: string;
  dot: number;
  /**
   * R4.3: the question a live fact answers, drawn solid in the same slot it held while open (so a mark that fills
   * does not move), with the fact a tap opens. Absent while the question is open.
   */
  answer?: { claim_id: string; kind: string; trust: string };
};

/** The dots, one array per attribute, ready for the GPU. Dot 0 is the centre. */
export type Dots = {
  n: number;
  p: Float32Array;
  /** 0 the centre, 1 a hub, 2 a bilgi or a hole. */
  level: Uint8Array;
  /** The area's index, -1 for the centre. */
  area: Int16Array;
  /** The thing's index (a hole's too), -1 for the centre and for holes of an area with no thing. */
  thing: Int32Array;
  /** The hole's index, -1 for anything else. An answered question's mark is a hole too, drawn solid. */
  hole: Int32Array;
  /** 1 for a question's mark a fact answers (R4.3): solid, not hollow. */
  filled: Uint8Array;
  /**
   * R4.3: 0 a round dot; 1 a filled square, a listed thing's (read from a public list, drawn apart from checked facts);
   * 2 a hollow square, one person of a count ("50 çalışan" is 50), or one mark for a count over the Brain's most.
   */
  shape: Uint8Array;
  /** The dot's drawn size, before the camera. */
  size: Float32Array;
};

export type Placed = {
  /** The sphere's radius: no ball reaches past it. */
  radius: number;
  /** How many bilgi one bilgi dot stands for (1 until a Brain is very large). */
  per: number;
  areas: PlacedArea[];
  things: PlacedThing[];
  /** Ties by thing index. */
  ties: { a: number; b: number; n: number }[];
  holes: PlacedHole[];
  /** The outline-only ball of each area that has holes but no thing, by area index, else null. */
  emptyBalls: ({ p: Vec; r: number } | null)[];
  dots: Dots;
};

/** R4.3: the most squares one count draws when the read does not say (P1-5). */
export const SQUARES_MAX = 60;
/** R4.3: a question's mark is 1.5 times a bilgi dot (3.5), so it is found at rest (review 1). */
export const HOLE_SIZE = 5.25;
/** R4.3: the one mark of a count over the most: clearly bigger than a person's square (3.5). */
export const COUNT_SIZE = 16;
/** No more bilgi dots than this. A larger Brain gives each dot several bilgi. (call) */
export const MAX_DOTS = 12_000;
/** The gap between two cones, in radians (about 7 degrees). (call) */
export const CONE_GAP = 0.12;
/** The space kept between two balls. */
export const BALL_GAP = 0.9;
/** The ball radius of a count: rule 1. */
export const ballRadius = (count: number) => 0.62 * Math.cbrt(count) + 0.35;
/** The size of the world the camera looks at. */
const SCALE = 430;
const FILL = 0.34;

// The six cone axes of the approved Map, in the order of pos. More areas take points of a
// Fibonacci sphere.
const SIX: Vec[] = [
  [1, 0.05, 0.08],
  [-1, -0.04, 0.06],
  [0, -0.8, 0.6],
  [0, 0.8, 0.6],
  [0, 0.6, -0.8],
  [0, -0.6, -0.8],
];

const len = (v: Vec) => Math.hypot(v[0], v[1], v[2]);
const norm = (v: Vec): Vec => {
  const l = len(v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const dot3 = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const angle = (a: Vec, b: Vec) => Math.acos(Math.max(-1, Math.min(1, dot3(norm(a), norm(b)))));

function axes(n: number): Vec[] {
  if (n <= SIX.length) return SIX.slice(0, n).map(norm);
  const out: Vec[] = [];
  for (let i = 0; i < n; i++) {
    const y = 1 - (2 * (i + 0.5)) / n;
    const s = Math.sqrt(1 - y * y);
    const th = i * 2.399963229728653;
    out.push([Math.cos(th) * s, y, Math.sin(th) * s]);
  }
  return out;
}

/** A number from a string, the same every time: it turns each ball's dots a little differently. */
function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
}

type Body = { area: number; r: number; target: number; p: Vec };

/** Rule 3: each area's cone. Its size follows its count; no two cones come closer than the gap. */
/** The axes in a circle: each next one the nearest left, from the first. Same input, same circle. */
function circleOf(dirs: Vec[]): Vec[] {
  const left = dirs.slice(1);
  const out = dirs.slice(0, 1);
  while (left.length) {
    const last = out[out.length - 1] as Vec;
    let best = 0;
    for (let k = 1; k < left.length; k++)
      if (angle(last, left[k] as Vec) < angle(last, left[best] as Vec) - 1e-9) best = k;
    out.push(left.splice(best, 1)[0] as Vec);
  }
  return out;
}

/**
 * The order of the areas round the sphere (part 13 of designs/work-area.md): the largest area
 * first, then always the area with the most links to those already placed, put by turns on the
 * right and the left of the chain. Ties break by the section's code. Returns each area's place in
 * the chain, so the same data always gives the same order.
 */
export function areaOrder(sizes: number[], codes: string[], links: number[][]): number[] {
  const n = sizes.length;
  if (n === 0) return [];
  const byCode = (a: number, b: number) =>
    (codes[a] as string) < (codes[b] as string)
      ? -1
      : (codes[a] as string) > (codes[b] as string)
        ? 1
        : 0;
  const first = [...sizes.keys()].sort(
    (a, b) => (sizes[b] as number) - (sizes[a] as number) || byCode(a, b),
  )[0] as number;
  const chain = [first];
  const placed = new Set(chain);
  let right = true;
  while (chain.length < n) {
    let best = -1;
    let bestLinks = -1;
    for (const a of [...sizes.keys()].sort(byCode)) {
      if (placed.has(a)) continue;
      let k = 0;
      for (const b of placed) k += links[a]?.[b] ?? 0;
      if (k > bestLinks) {
        best = a;
        bestLinks = k;
      }
    }
    if (right) chain.push(best);
    else chain.unshift(best);
    right = !right;
    placed.add(best);
  }
  const at = new Array<number>(n).fill(0);
  chain.forEach((a, i) => {
    at[a] = i;
  });
  return at;
}

function cones(counts: number[], slot: number[]): { dir: Vec; half: number }[] {
  const total = counts.reduce((s, c) => s + c, 0) || 1;
  const circle = circleOf(axes(counts.length));
  const dirs = counts.map((_, i) => circle[slot[i] ?? i] as Vec);
  const half = counts.map((c) => Math.acos(1 - 2 * Math.max(c / total, 0.03) * 0.6));
  for (let round = 0; round < 50; round++) {
    let fixed = true;
    for (let i = 0; i < dirs.length; i++) {
      for (let j = i + 1; j < dirs.length; j++) {
        const room = angle(dirs[i] as Vec, dirs[j] as Vec) - CONE_GAP;
        const want = (half[i] as number) + (half[j] as number);
        if (want > room) {
          const k = room / want;
          half[i] = (half[i] as number) * k;
          half[j] = (half[j] as number) * k;
          fixed = false;
        }
      }
    }
    if (fixed) break;
  }
  return dirs.map((dir, i) => ({ dir, half: half[i] as number }));
}

/** Puts p back inside its cone, with the whole ball inside. */
function keepInCone(b: Body, cone: { dir: Vec; half: number }, rMin: number, pull: number) {
  const p = b.p;
  let r = Math.hypot(p[0], p[1], p[2]) || 1;
  const vx = p[0] / r;
  const vy = p[1] / r;
  const vz = p[2] / r;
  r += (b.target - r) * pull;
  // A ball near the centre of a thin cone would stick out of it: it moves out until it fits.
  r = Math.max(r, rMin * 0.7, (b.r / Math.sin(cone.half)) * 1.02);
  const lim = cone.half - Math.asin(Math.min(0.999, b.r / r));
  const d = cone.dir;
  const c = vx * d[0] + vy * d[1] + vz * d[2];
  const cl = Math.cos(lim);
  if (c < cl) {
    const wx = vx - c * d[0];
    const wy = vy - c * d[1];
    const wz = vz - c * d[2];
    const wl = Math.hypot(wx, wy, wz) || 1;
    const sl = Math.sin(lim) / wl;
    p[0] = (d[0] * cl + wx * sl) * r;
    p[1] = (d[1] * cl + wy * sl) * r;
    p[2] = (d[2] * cl + wz * sl) * r;
  } else {
    p[0] = vx * r;
    p[1] = vy * r;
    p[2] = vz * r;
  }
}

/** What a run of pushApart cost: how many passes, and how many candidate pairs it measured. */
export type PlaceStats = { passes: number; pairs: number };

/**
 * An overlap this small (world units) cannot be seen and is left, once there are enough balls
 * for the last passes to cost something. A small Map settles to exactly none.
 */
const SETTLED = 0.05;
const CHEAP = 300;

/** Buffers of pushApart, kept between passes so a pass allocates nothing. Placing is synchronous. */
const S: {
  n: number;
  lo: Int32Array;
  hi: Int32Array;
  isBig: Uint8Array;
  xs: Float64Array;
  rs: Float64Array;
  seen: Int32Array;
  size: number;
  start: Int32Array;
  fill: Int32Array;
  it: Int32Array;
} = {
  n: 0,
  lo: new Int32Array(0),
  hi: new Int32Array(0),
  isBig: new Uint8Array(0),
  xs: new Float64Array(0),
  rs: new Float64Array(0),
  seen: new Int32Array(0),
  size: 0,
  start: new Int32Array(0),
  fill: new Int32Array(0),
  it: new Int32Array(0),
};
function scratch(n: number) {
  if (S.n < n) {
    S.n = n;
    S.lo = new Int32Array(n * 3);
    S.hi = new Int32Array(n * 3);
    S.isBig = new Uint8Array(n);
    S.xs = new Float64Array(n * 3);
    S.rs = new Float64Array(n);
    S.seen = new Int32Array(n);
  }
  return {
    lo: S.lo,
    hi: S.hi,
    isBig: S.isBig,
    xs: S.xs,
    rs: S.rs,
    seen: S.seen,
    get fill() {
      return S.fill;
    },
    table(size: number) {
      if (S.size < size + 1) {
        S.size = size + 1;
        S.start = new Int32Array(size + 1);
        S.fill = new Int32Array(size);
      }
      S.start.fill(0, 0, size + 1);
      return S.start;
    },
    items(entries: number) {
      if (S.it.length < entries) S.it = new Int32Array(entries);
      return S.it;
    },
  };
}

/**
 * Pushes every pair of overlapping balls apart until they no longer overlap. Returns the deepest overlap it found
 * (0 when none). Exact: only balls that share a cell of a hash grid are measured, and two balls that
 * overlap always share a cell (a ball too wide for the grid is compared with all).
 */
function pushApart(bodies: Body[], cell: number, stats?: PlaceStats): number {
  const n = bodies.length;
  if (stats) stats.passes++;
  const sc = scratch(n);
  const lo = sc.lo;
  const hi = sc.hi;
  const big: number[] = [];
  const isBig = sc.isBig;
  isBig.fill(0, 0, n);
  // Positions and radii as flat arrays for the pass; written back at the end.
  const xs = sc.xs;
  const rs = sc.rs;
  let entries = 0;
  for (let i = 0; i < n; i++) {
    const b = bodies[i] as Body;
    rs[i] = b.r;
    xs[i * 3] = b.p[0];
    xs[i * 3 + 1] = b.p[1];
    xs[i * 3 + 2] = b.p[2];
    const reach = b.r + BALL_GAP / 2;
    let wide = false;
    for (let k = 0; k < 3; k++) {
      const a = Math.floor(((xs[i * 3 + k] as number) - reach) / cell);
      const z = Math.floor(((xs[i * 3 + k] as number) + reach) / cell);
      lo[i * 3 + k] = a;
      hi[i * 3 + k] = z;
      if (z - a + 1 > 4) wide = true;
    }
    if (wide) {
      isBig[i] = 1;
      big.push(i);
    } else {
      entries +=
        ((hi[i * 3] as number) - (lo[i * 3] as number) + 1) *
        ((hi[i * 3 + 1] as number) - (lo[i * 3 + 1] as number) + 1) *
        ((hi[i * 3 + 2] as number) - (lo[i * 3 + 2] as number) + 1);
    }
  }
  // The grid as flat arrays: the buckets of a hash table, each holding the bodies in its cells.
  let size = 1024;
  while (size < entries * 2) size *= 2;
  const mask = size - 1;
  const start = sc.table(size);
  const keyOf = (x: number, y: number, z: number) =>
    (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & mask;
  for (let i = 0; i < n; i++) {
    if (isBig[i]) continue;
    for (let x = lo[i * 3] as number; x <= (hi[i * 3] as number); x++)
      for (let y = lo[i * 3 + 1] as number; y <= (hi[i * 3 + 1] as number); y++)
        for (let z = lo[i * 3 + 2] as number; z <= (hi[i * 3 + 2] as number); z++) {
          const key = keyOf(x, y, z) + 1;
          start[key] = (start[key] as number) + 1;
        }
  }
  for (let k = 0; k < size; k++) start[k + 1] = (start[k + 1] as number) + (start[k] as number);
  const fillAt = sc.fill;
  fillAt.set(start.subarray(0, size));
  const items = sc.items(entries);
  for (let i = 0; i < n; i++) {
    if (isBig[i]) continue;
    for (let x = lo[i * 3] as number; x <= (hi[i * 3] as number); x++)
      for (let y = lo[i * 3 + 1] as number; y <= (hi[i * 3 + 1] as number); y++)
        for (let z = lo[i * 3 + 2] as number; z <= (hi[i * 3 + 2] as number); z++) {
          const key = keyOf(x, y, z);
          items[fillAt[key] as number] = i;
          fillAt[key] = (fillAt[key] as number) + 1;
        }
  }

  let worst = 0;
  const seen = sc.seen;
  seen.fill(0, 0, n);
  const meet = (i: number, j: number) => {
    if (stats) stats.pairs++;
    const i3 = i * 3;
    const j3 = j * 3;
    const dx = (xs[j3] as number) - (xs[i3] as number);
    const dy = (xs[j3 + 1] as number) - (xs[i3 + 1] as number);
    const dz = (xs[j3 + 2] as number) - (xs[i3 + 2] as number);
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 0.01;
    const need = (rs[i] as number) + (rs[j] as number) + BALL_GAP;
    if (d < need) {
      if (need - d > worst) worst = need - d;
      const q = ((need - d) / d) * 0.5;
      xs[i3] = (xs[i3] as number) - dx * q;
      xs[i3 + 1] = (xs[i3 + 1] as number) - dy * q;
      xs[i3 + 2] = (xs[i3 + 2] as number) - dz * q;
      xs[j3] = (xs[j3] as number) + dx * q;
      xs[j3 + 1] = (xs[j3 + 1] as number) + dy * q;
      xs[j3 + 2] = (xs[j3 + 2] as number) + dz * q;
    }
  };
  for (let i = 0; i < n; i++) {
    if (isBig[i]) {
      for (let j = i + 1; j < n; j++) meet(i, j);
      continue;
    }
    const stamp = i + 1;
    for (let x = lo[i * 3] as number; x <= (hi[i * 3] as number); x++)
      for (let y = lo[i * 3 + 1] as number; y <= (hi[i * 3 + 1] as number); y++)
        for (let z = lo[i * 3 + 2] as number; z <= (hi[i * 3 + 2] as number); z++) {
          const key = keyOf(x, y, z);
          for (let at = start[key] as number; at < (start[key + 1] as number); at++) {
            const j = items[at] as number;
            if (j <= i || seen[j] === stamp) continue;
            seen[j] = stamp;
            meet(i, j);
          }
        }
    for (const j of big) {
      if (j <= i || seen[j] === stamp) continue;
      seen[j] = stamp;
      meet(i, j);
    }
  }
  for (let i = 0; i < n; i++) {
    const p = (bodies[i] as Body).p;
    p[0] = xs[i * 3] as number;
    p[1] = xs[i * 3 + 1] as number;
    p[2] = xs[i * 3 + 2] as number;
  }
  return worst;
}

/** Where everything goes. Same answer, same positions. */
export function place(map: SummedMap, stats?: PlaceStats): Placed {
  const sections = [...map.sections].sort((a, b) => a.pos - b.pos || (a.code < b.code ? -1 : 1));
  const areaOf = new Map(sections.map((s, i) => [s.code, i]));
  // Things in a fixed order, whatever order the answer gave them in.
  const things = map.things
    .filter((t) => areaOf.has(t.section_code))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const thingOf = new Map(things.map((t, i) => [t.id, i]));
  const ties = map.ties
    .filter((t) => thingOf.has(t.a) && thingOf.has(t.b) && t.a !== t.b)
    .map((t) => ({ a: thingOf.get(t.a) as number, b: thingOf.get(t.b) as number, n: t.n }))
    .sort((x, y) => x.a - y.a || x.b - y.b);
  // R4.3: a question a fact answers keeps its slot among the open ones, so the mark only fills when it is found.
  type Question = MapReply["holes"][number] & { answer?: PlacedHole["answer"] };
  const questions: Question[] = [
    ...map.holes,
    ...(map.answered ?? []).map((a) => ({
      section_code: a.section_code,
      question_code: a.question_code,
      label: a.label,
      answer: { claim_id: a.claim_id, kind: a.kind, trust: a.trust },
    })),
  ];
  const holes = questions
    .filter((h) => areaOf.has(h.section_code))
    .sort((a, b) =>
      a.section_code === b.section_code
        ? a.question_code < b.question_code
          ? -1
          : 1
        : a.section_code < b.section_code
          ? -1
          : 1,
    );

  // Rule 2: rank by ties (their weight, then how many), then by count, then by id.
  const degree = things.map(() => 0);
  const weight = things.map(() => 0);
  for (const t of ties) {
    degree[t.a] = (degree[t.a] as number) + 1;
    degree[t.b] = (degree[t.b] as number) + 1;
    weight[t.a] = (weight[t.a] as number) + t.n;
    weight[t.b] = (weight[t.b] as number) + t.n;
  }
  const order = things
    .map((_, i) => i)
    .sort(
      (x, y) =>
        ((things[x]?.rest ?? 0) > 0 ? 1 : 0) - ((things[y]?.rest ?? 0) > 0 ? 1 : 0) ||
        (weight[y] as number) - (weight[x] as number) ||
        (degree[y] as number) - (degree[x] as number) ||
        (things[y]?.claims ?? 0) - (things[x]?.claims ?? 0) ||
        x - y,
    );
  const rank = things.map(() => 0);
  order.forEach((i, at) => {
    rank[i] = things.length > 1 ? at / (things.length - 1) : 0;
  });

  // Rule 3: one cone per area, sized by its count (its claims and its holes).
  const holesPer = sections.map((s) => holes.filter((h) => h.section_code === s.code).length);
  const claimsPer = sections.map((s) =>
    things.filter((t) => t.section_code === s.code).reduce((sum, t) => sum + t.claims, 0),
  );
  const sizes = sections.map((_, i) => (claimsPer[i] as number) + (holesPer[i] as number));
  const areaLinks = sections.map(() => sections.map(() => 0));
  for (const t of ties) {
    const a = areaOf.get(things[t.a]?.section_code ?? "") ?? 0;
    const b = areaOf.get(things[t.b]?.section_code ?? "") ?? 0;
    if (a === b) continue;
    (areaLinks[a] as number[])[b] = ((areaLinks[a] as number[])[b] ?? 0) + t.n;
    (areaLinks[b] as number[])[a] = ((areaLinks[b] as number[])[a] ?? 0) + t.n;
  }
  const cone = cones(
    sizes,
    areaOrder(
      sizes,
      sections.map((s) => s.code),
      areaLinks,
    ),
  );

  // Rule 5: each area's holes are dealt to its things in turn, biggest thing first.
  const holesOf: (typeof holes)[] = things.map(() => []);
  const emptyHoles: (typeof holes)[] = sections.map(() => []);
  sections.forEach((s, a) => {
    const mine = holes.filter((h) => h.section_code === s.code);
    const takers = things
      .map((t, i) => ({ t, i }))
      .filter(({ t }) => t.section_code === s.code && !t.rest)
      .sort((x, y) => y.t.claims - x.t.claims || x.i - y.i);
    mine.forEach((h, k) => {
      const taker = takers[k % Math.max(takers.length, 1)];
      if (taker) holesOf[taker.i]?.push(h);
      else emptyHoles[a]?.push(h);
    });
  });

  // Rule 1: a ball's radius is the cube root of its count: its claims and its empty places.
  const bodies: Body[] = things.map((t, i) => ({
    area: areaOf.get(t.section_code) as number,
    r: ballRadius(t.claims + (holesOf[i]?.length ?? 0)),
    target: 0,
    p: [0, 0, 0],
  }));
  const holeBody: (Body | null)[] = sections.map((_, i) =>
    (emptyHoles[i]?.length ?? 0) > 0
      ? { area: i, r: ballRadius(emptyHoles[i]?.length ?? 0), target: 0, p: [0, 0, 0] }
      : null,
  );
  const all = [...bodies, ...holeBody.filter((b): b is Body => b !== null)];
  const volume = all.reduce((s, b) => s + (b.r + BALL_GAP) ** 3, 0);
  const coverage = cone.reduce((s, c) => s + (1 - Math.cos(c.half)) / 2, 0) || 0.01;
  const rMax = Math.max(Math.cbrt(volume / (FILL * coverage)), 4);
  const rMin = rMax * 0.2;
  const r90 = [...all.map((b) => b.r)].sort((x, y) => x - y)[Math.floor(all.length * 0.9)] ?? 1;
  const cell = Math.max(1, 2 * r90 + BALL_GAP);
  bodies.forEach((b, i) => {
    b.target = rMin + (rank[i] as number) ** 1.25 * (rMax * 0.84 - rMin);
  });
  for (const b of holeBody) if (b) b.target = rMax * 0.9;

  // A first place for each body: a golden spiral inside its cone, most tied first.
  const inArea = sections.map(() => 0);
  const countIn = sections.map((_, a) => all.filter((b) => b.area === a).length);
  const firsts = [...order.map((i) => bodies[i] as Body), ...all.slice(bodies.length)];
  for (const b of firsts) {
    const c = cone[b.area] as { dir: Vec; half: number };
    const j = inArea[b.area] as number;
    inArea[b.area] = j + 1;
    const n = countIn[b.area] as number;
    const off = Math.sqrt((j + 0.5) / n) * c.half * 0.85;
    const turn = j * 2.399963229728653 + hash(sections[b.area]?.code ?? "") * 6.2832;
    const u = norm([c.dir[1] - c.dir[2], c.dir[2] - c.dir[0], c.dir[0] - c.dir[1]]);
    const w: Vec = [
      c.dir[1] * u[2] - c.dir[2] * u[1],
      c.dir[2] * u[0] - c.dir[0] * u[2],
      c.dir[0] * u[1] - c.dir[1] * u[0],
    ];
    const ca = Math.cos(off);
    const sa = Math.sin(off);
    const v: Vec = [0, 1, 2].map(
      (k) =>
        (c.dir[k] as number) * ca +
        ((u[k] as number) * Math.cos(turn) + (w[k] as number) * Math.sin(turn)) * sa,
    ) as Vec;
    b.p = [v[0] * b.target, v[1] * b.target, v[2] * b.target];
  }

  // Rules 3 and 4: tied things pull together, balls push apart, every ball stays in its cone.
  for (let it = 0; it < 260; it++) {
    const cool = 1 - it / 300;
    for (const t of ties) {
      const A = bodies[t.a] as Body;
      const B = bodies[t.b] as Body;
      const m = 0.012 * cool;
      const d: Vec = [B.p[0] - A.p[0], B.p[1] - A.p[1], B.p[2] - A.p[2]];
      A.p = [A.p[0] + d[0] * m, A.p[1] + d[1] * m, A.p[2] + d[2] * m];
      B.p = [B.p[0] - d[0] * m, B.p[1] - d[1] * m, B.p[2] - d[2] * m];
    }
    pushApart(all, cell, stats);
    for (const b of all) keepInCone(b, cone[b.area] as { dir: Vec; half: number }, rMin, 0.18);
  }
  // Then only push and keep, until what is left is too small to see (SETTLED), or 400 passes.
  const settled = all.length < CHEAP ? 1e-9 : SETTLED;
  for (let it = 0; it < 400; it++) {
    const worst = pushApart(all, cell, stats);
    for (const b of all) keepInCone(b, cone[b.area] as { dir: Vec; half: number }, rMin, 0);
    if (
      worst < settled &&
      pushApart(
        all.map((b) => ({ ...b, p: [...b.p] as Vec })),
        cell,
        stats,
      ) < settled
    )
      break;
  }

  // The dots, in world units.
  const totalClaims = things.reduce((s, t) => s + t.claims, 0);
  const per = Math.max(1, Math.ceil(totalClaims / MAX_DOTS));
  const dotsOf = (claims: number) => (claims === 0 ? 0 : Math.max(1, Math.round(claims / per)));
  // R4.3: a count of people draws that many hollow squares, at most the Brain's most (60), else one mark.
  const most = map.squares_max ?? SQUARES_MAX;
  const squaresOf = (t: SummedThing) => (t.rest || !t.people ? 0 : t.people <= most ? t.people : 1);
  const n = 1 + things.reduce((s, t) => s + 1 + dotsOf(t.claims) + squaresOf(t), 0) + holes.length;
  const placedHoles: PlacedHole[] = [];
  const k = SCALE / rMax;
  const dots: Dots = {
    n,
    p: new Float32Array(n * 3),
    level: new Uint8Array(n),
    area: new Int16Array(n),
    thing: new Int32Array(n),
    hole: new Int32Array(n),
    filled: new Uint8Array(n),
    shape: new Uint8Array(n),
    size: new Float32Array(n),
  };
  let next = 0;
  const add = (p: Vec, level: number, area: number, thing: number, hole: number, size: number) => {
    const i = next++;
    dots.p.set([p[0] * k, p[1] * k, p[2] * k], i * 3);
    dots.level[i] = level;
    dots.area[i] = area;
    dots.thing[i] = thing;
    dots.hole[i] = hole;
    dots.size[i] = size;
    return i;
  };
  // A ball filled from the inside out, at one spacing (low-discrepancy points, no chance).
  const fill = (
    c: Vec,
    r: number,
    count: number,
    turn: number,
    each: (p: Vec, t: number) => void,
  ) => {
    const R = Math.max(r - 0.35, 0.2);
    for (let t = 0; t < count; t++) {
      const f = (t + 0.5 + count * 0.06) / (count * 1.06);
      const rr = R * Math.cbrt(f);
      const z = 1 - 2 * ((t * 0.7548776662 + 0.13 + turn) % 1);
      const th = 6.2832 * ((t * 0.569840291 + 0.41 + turn) % 1);
      const s = Math.sqrt(Math.max(0, 1 - z * z));
      each([c[0] + rr * s * Math.cos(th), c[1] + rr * s * Math.sin(th), c[2] + rr * z], t);
    }
  };

  add([0, 0, 0], 0, -1, -1, -1, 24);
  const maxClaims = Math.max(1, ...things.map((t) => t.claims));
  const placedThings: PlacedThing[] = things.map((t, i) => {
    const b = bodies[i] as Body;
    const first = next;
    const hub = add(b.p, 1, b.area, i, -1, 7 + 6 * Math.sqrt(t.claims / maxClaims));
    // The ball fills from the inside out: bilgi first, then its empty places on the outer shell.
    const known = dotsOf(t.claims);
    const empty = holesOf[i] ?? [];
    fill(b.p, b.r, known + empty.length, hash(t.id), (p, slot) => {
      const h = slot >= known ? empty[slot - known] : undefined;
      if (!h) {
        add(p, 2, b.area, i, -1, 3.5);
        return;
      }
      const dot = add(p, 2, b.area, i, placedHoles.length, HOLE_SIZE);
      if (h.answer) dots.filled[dot] = 1;
      placedHoles.push({
        area: b.area,
        thing: i,
        question_code: h.question_code,
        label: h.label,
        dot,
        ...(h.answer ? { answer: h.answer } : {}),
      });
    });
    if (t.listed && !t.rest)
      for (let d = first; d < next; d++) if (dots.hole[d] === -1) dots.shape[d] = 1;
    const squares = squaresOf(t);
    const over = !t.rest && (t.people ?? 0) > most;
    // Over the most, one bigger hollow square sits beside the hub, where no bilgi dot covers it; the number is
    // written beside it on the Map (BrainMap.ts) and in its topic's label.
    let countDot = -1;
    if (over) {
      countDot = add(
        [b.p[0] + b.r * 0.3, b.p[1] + b.r * 0.3, b.p[2]],
        2,
        b.area,
        i,
        -1,
        COUNT_SIZE,
      );
      dots.shape[countDot] = 2;
    } else
      fill(b.p, b.r * 0.8, squares, hash(t.id) + 0.5, (p) => {
        dots.shape[add(p, 2, b.area, i, -1, 3.5)] = 2;
      });
    return {
      id: t.id,
      name: t.name,
      kind: t.kind,
      area: b.area,
      claims: t.claims,
      rest: t.rest ?? 0,
      holes: empty.filter((h) => !h.answer).length,
      people: t.rest ? null : (t.people ?? null),
      over,
      countDot,
      listed: !t.rest && t.listed === true,
      ties: degree[i] as number,
      weight: weight[i] as number,
      rank: rank[i] as number,
      r: b.r,
      p: b.p,
      dot: hub,
    };
  });
  // An area with holes and no thing: one ball of outlines only.
  sections.forEach((s, a) => {
    const b = holeBody[a];
    if (!b) return;
    const mine = emptyHoles[a] ?? [];
    fill(b.p, b.r, mine.length, hash(s.code), (p, t) => {
      const h = mine[t];
      if (!h) return;
      const dot = add(p, 2, a, -1, placedHoles.length, HOLE_SIZE);
      if (h.answer) dots.filled[dot] = 1;
      placedHoles.push({
        area: a,
        thing: -1,
        question_code: h.question_code,
        label: h.label,
        dot,
        ...(h.answer ? { answer: h.answer } : {}),
      });
    });
  });

  // The six largest areas (bilgi and boşluk together; on a tie, the earlier pos) take the six data
  // colours; every smaller one is the rest's grey (7). No two areas share a colour (SW5, M5).
  const bySize = sections
    .map((_, i) => i)
    .sort(
      (a, b) =>
        (claimsPer[b] as number) +
          (holesPer[b] as number) -
          ((claimsPer[a] as number) + (holesPer[a] as number)) || a - b,
    );
  const colourOf = new Map(bySize.map((at, rank) => [at, rank < 6 ? rank + 1 : 7]));

  return {
    radius: rMax,
    per,
    areas: sections.map((s, i) => ({
      code: s.code,
      name: s.name,
      pos: s.pos,
      us_only: s.us_only,
      colour: colourOf.get(i) ?? 7,
      claims: claimsPer[i] as number,
      holes: holes.filter((h) => h.section_code === s.code && !h.answer).length,
      dir: (cone[i] as { dir: Vec }).dir,
      half: (cone[i] as { half: number }).half,
    })),
    things: placedThings,
    ties,
    holes: placedHoles,
    emptyBalls: holeBody.map((b) => (b ? { p: b.p, r: b.r } : null)),
    dots,
  };
}

/** The world's scale: positions in Placed.things[].p times this are the dots' positions. */
export const worldScale = (placed: Placed) => SCALE / placed.radius;

/** What the other side sees: the areas only we see are left out, with their things, ties and holes. */
export function forView(map: MapReply, view: "our" | "their"): MapReply {
  if (view === "our") return map;
  const hidden = new Set(map.sections.filter((s) => s.us_only).map((s) => s.code));
  if (hidden.size === 0) return map;
  const things = map.things.filter((t) => !hidden.has(t.section_code));
  const kept = new Set(things.map((t) => t.id));
  const ties = map.ties.filter((t) => kept.has(t.a) && kept.has(t.b));
  // A tie that reaches a left-out thing stays when both its ends lie in areas they see: a listed
  // end by its thing, a rest ball (`rest:<code>`) by its code, the other end by `section_code`.
  const restTies = map.rest_ties?.filter(
    (t) =>
      !hidden.has(t.section_code) &&
      (t.a.startsWith("rest:") ? !hidden.has(t.a.slice(5)) : kept.has(t.a)),
  );
  const holes = map.holes.filter((h) => !hidden.has(h.section_code));
  const sections = map.sections.filter((s) => !hidden.has(s.code));
  return {
    ...map,
    sections,
    things,
    ties,
    ...(restTies ? { rest_ties: restTies } : {}),
    holes,
    total: {
      claims: sections.reduce((s, x) => s + x.claims, 0),
      // As the service counts: every relation claim between two things they see, listed or not.
      ties: [...ties, ...(restTies ?? [])].reduce((n, t) => n + t.n, 0),
      // The kept sums of the areas they see, never the length of the listed array.
      holes: sections.reduce((s, x) => s + x.holes, 0),
    },
  };
}
