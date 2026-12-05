// The cover's dot cloud, drawn as SVG from the Brain's things by area.
//
// It is the same picture on the cover and in the small round and square windows on pages 2, 5, 9,
// 12 and 15: one cloud, cut differently. Every dot and line comes from a seeded generator, so the
// same Brain id and the same counts always give the same cloud, byte for byte. Nothing here calls
// Math.random(). Nothing here imports a Node module: a Worker draws it.
//
// The picture is 1920 x 1440. Its parts keep one place, as in the approved cover: the people
// are a tight white knot at the middle, data runs to the left in thin blue trails, the business
// is a purple field on the right, identity is the orange hubs inside it, money and rules is a thin
// red net at the upper left and the network is a green scatter below the middle. Sorunlar and
// Uygunluk are ours only and never drawn. An area's count says how many dots it gets, never where
// it goes.

export const CLOUD_W = 1920;
export const CLOUD_H = 1440;
/** The knot where the cloud turns around: the Brain itself. */
export const CLOUD_HUB = { x: 900, y: 715 } as const;

/** The colours of config/sections.yaml, both kinds of Brain. A test keeps this list equal to the file. */
export const AREA_COLORS = {
  company: {
    I: "#F2A54A",
    B: "#B98CF2",
    D: "#5BA4F5",
    N: "#4CC38A",
    P: "#FFFFFF",
    Y: "#F07178",
    H: "#73736E",
    F: "#9C9C96",
  },
  own: {
    M: "#E8A562",
    R: "#FFFFFF",
    O: "#C097E6",
    D: "#6BA6F2",
    C: "#58C795",
    Y: "#E57C84",
    L: "#46DCFA",
  },
} as const;

export type AreaCount = { area: string; count: number };

export type CloudOptions = {
  /** Seeds every dot. The same id always draws the same cloud. */
  brainId: string;
  /** Which list of areas the codes belong to. Default: a company's own Brain. */
  kind?: "company" | "own";
  /** Draw every dot in this one colour (the closing page's yellow cloud). */
  mono?: string;
  /** 1 is the cover. Smaller draws fewer dots, for the small windows. */
  density?: number;
  /** Multiplies the size of every dot and line, for the small windows. Default 1. */
  grow?: number;
};

// How a code is drawn. Own-Brain codes borrow the form of the company area with the same colour.
// Sorunlar (H) and Uygunluk (F) are ours only, so they have no form: a deck goes to the prospect.
type Role = "hub" | "fan" | "field" | "nodes" | "net" | "scatter";
const ROLE: Record<"company" | "own", Record<string, Role>> = {
  company: { P: "hub", D: "fan", B: "field", I: "nodes", Y: "net", N: "scatter" },
  own: { R: "hub", D: "fan", O: "field", M: "nodes", Y: "net", C: "scatter", L: "scatter" },
};
/**
 * How many dots a part gets: `per` for each thing in the area, but never fewer than `floor` (so a
 * small Brain still looks full) and never more than `cap`. The dots come first; lines are a faint
 * second layer.
 */
const DOTS: Record<Role, { per: number; floor: number; cap: number }> = {
  hub: { per: 8, floor: 260, cap: 400 },
  fan: { per: 34, floor: 3600, cap: 4800 },
  field: { per: 34, floor: 3200, cap: 4400 },
  nodes: { per: 18, floor: 1100, cap: 1700 },
  net: { per: 3, floor: 60, cap: 130 },
  scatter: { per: 40, floor: 1500, cap: 2200 },
};

/** FNV-1a: a number from a string. */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** mulberry32: a small seeded generator. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gauss(r: () => number): number {
  let s = 0;
  for (let i = 0; i < 4; i += 1) s += r();
  return (s - 2) * 1.7;
}

const f = (n: number) => String(Math.round(n * 10) / 10);

/** Dots of one colour, in size steps, drawn as one path each: "M x y h0" with a round cap. */
class Dots {
  constructor(private readonly grow = 1) {}
  private readonly bySize = new Map<number, string[]>();
  private lines: string[] = [];
  add(x: number, y: number, size: number): void {
    const key = Math.round(size * this.grow * 2) / 2;
    const list = this.bySize.get(key) ?? [];
    list.push(`M${Math.round(x)} ${Math.round(y)}h0`);
    this.bySize.set(key, list);
  }
  line(points: [number, number][]): void {
    if (points.length < 2) return;
    this.lines.push(`M${points.map(([x, y]) => `${f(x)} ${f(y)}`).join("L")}`);
  }
  svg(color: string, dotOpacity: number, lineOpacity: number, lineWidth: number): string {
    const out: string[] = [];
    if (this.lines.length > 0) {
      out.push(
        `<path d="${this.lines.join("")}" fill="none" stroke="${color}" stroke-opacity="${lineOpacity}" stroke-width="${f(lineWidth * this.grow)}"/>`,
      );
    }
    for (const [size, list] of [...this.bySize.entries()].sort((a, b) => a[0] - b[0])) {
      out.push(
        `<path d="${list.join("")}" fill="none" stroke="${color}" stroke-opacity="${dotOpacity}" stroke-width="${size}" stroke-linecap="round"/>`,
      );
    }
    return out.join("");
  }
}

type Draw = (n: number, r: () => number, d: Dots, ring: [number, number, number][]) => void;

const MAX_X = 1700; // the right edge of the page, in cloud units

function hubDraw(n: number, r: () => number, d: Dots): void {
  // A bright white core: a tight, crowded knot, with a few bigger dots at its middle.
  for (let i = 0; i < n; i += 1) {
    const a = r() * Math.PI * 2;
    const rad = Math.abs(gauss(r)) * 24;
    d.add(
      CLOUD_HUB.x + Math.cos(a) * rad * 1.5,
      CLOUD_HUB.y + Math.sin(a) * rad * 0.9,
      i < n / 5 ? 5 + r() * 5 : 2.6 + r() * 3.4,
    );
  }
}

function fanDraw(n: number, r: () => number, d: Dots): void {
  // Fine trails leave the hub to the left, bending a little at each step. Each trail is a faint
  // line with a dot at almost every step, so the fan reads as dots, thick near the hub.
  const trails = Math.max(70, Math.round(n / 22));
  for (let t = 0; t < trails; t += 1) {
    const spread = gauss(r) * 0.3 + 0.08;
    let x = CLOUD_HUB.x - 10 - r() * 30;
    let y = CLOUD_HUB.y + 10 + r() * 20;
    const length = 260 + r() * 640;
    const points: [number, number][] = [[x, y]];
    let heading = Math.PI + spread + 0.12;
    const steps = Math.round(length / 14);
    for (let s = 0; s < steps; s += 1) {
      heading += (r() - 0.5) * 0.25 + (Math.PI + spread * 1.1 + 0.12 - heading) * 0.12;
      x += Math.cos(heading) * 14;
      y += Math.sin(heading) * 14;
      points.push([x, y]);
    }
    d.line(points);
    points.forEach(([px, py], i) => {
      if (r() < 0.35) {
        const near = 1 - i / points.length;
        d.add(px, py, 1.8 + near * 2.6 * r());
      }
    });
  }
  // The crowd round the trails: a cone, narrow at the hub and wider with the distance.
  const dense = Math.round(n * 0.62);
  for (let i = 0; i < dense; i += 1) {
    const dist = 10 + Math.abs(gauss(r)) * 190 + r() * r() * 380;
    const x = CLOUD_HUB.x - dist;
    const y = CLOUD_HUB.y + 14 + gauss(r) * (6 + dist * 0.17) + dist * 0.07;
    d.add(x, y, 2.2 + r() * r() * 4.4);
  }
}

function fieldDraw(n: number, r: () => number, d: Dots, ring: [number, number, number][]): void {
  // A purple field on the right: dots gather round the hubs of identity and spread wide, with a
  // very faint spoke to some of them from the hub and from the middle.
  const centres = ring.length > 0 ? ring : [[1400, 760, 8] as [number, number, number]];
  for (let i = 0; i < n; i += 1) {
    const c = centres[Math.floor(r() * centres.length)] as [number, number, number];
    const wide = r() < 0.45;
    const x = Math.min(MAX_X, c[0] + gauss(r) * (wide ? 120 : 42));
    const y = c[1] + gauss(r) * (wide ? 120 : 42);
    d.add(x, y, 2.4 + r() * r() * 5);
    if (r() < 0.05)
      d.line([
        [c[0], c[1]],
        [x, y],
      ]);
    if (r() < 0.1)
      d.line([
        [CLOUD_HUB.x + 30 + r() * 30, CLOUD_HUB.y + gauss(r) * 20],
        [x, y],
      ]);
  }
}

function nodesDraw(n: number, r: () => number, d: Dots, ring: [number, number, number][]): void {
  // Hubs of identity: bright orange nodes with a ring, and many small orange dots round them.
  const hubs = Math.max(10, Math.min(18, Math.round(n / 40)));
  for (let h = 0; h < hubs; h += 1) {
    ring.push([1030 + r() * 600, 140 + r() * 1000, 6 + r() * 6]);
  }
  for (let i = 0; i < n; i += 1) {
    const c = ring[Math.floor(r() * ring.length)] as [number, number, number];
    const wide = r() < 0.5;
    d.add(
      Math.min(MAX_X, c[0] + gauss(r) * (wide ? 130 : 55)),
      c[1] + gauss(r) * (wide ? 130 : 55),
      2.6 + r() * 3.4,
    );
  }
}

function netDraw(n: number, r: () => number, d: Dots): void {
  // A thin net at the upper left: nodes joined to the nearest earlier node.
  const nodes: [number, number][] = [];
  for (let i = 0; i < n; i += 1) {
    const x = 200 + r() * 400;
    const y = 120 + r() * 320;
    nodes.push([x, y]);
    d.add(x, y, 2.4 + r() * 4.4);
    if (i > 0) {
      let best = 0;
      let bestD = Number.POSITIVE_INFINITY;
      for (let j = 0; j < i; j += 1) {
        const q = nodes[j] as [number, number];
        const dd = (q[0] - x) ** 2 + (q[1] - y) ** 2;
        if (dd < bestD) {
          bestD = dd;
          best = j;
        }
      }
      d.line([nodes[best] as [number, number], [x, y]]);
    }
  }
}

function scatterDraw(n: number, r: () => number, d: Dots): void {
  // Ağ: a green cloud of small dots below the hub, denser near its middle.
  for (let i = 0; i < n; i += 1) {
    const wide = r() < 0.35;
    const x = 790 + gauss(r) * (wide ? 200 : 95);
    const y = 920 + gauss(r) * (wide ? 170 : 85);
    const big = r() < 0.02;
    d.add(x, y, big ? 5 + r() * 3 : 2.4 + r() * 3);
  }
}

const DRAW: Record<Role, Draw> = {
  hub: hubDraw,
  fan: fanDraw,
  field: fieldDraw,
  nodes: nodesDraw,
  net: netDraw,
  scatter: scatterDraw,
};

// Opacity of the dots, opacity and width of the lines, by part. Dots are the picture; lines are
// a faint second layer.
const LOOK: Record<Role, { dot: number; line: number; width: number }> = {
  hub: { dot: 1, line: 0, width: 0 },
  fan: { dot: 0.85, line: 0.24, width: 0.6 },
  field: { dot: 0.85, line: 0.12, width: 0.6 },
  nodes: { dot: 0.9, line: 0.3, width: 0.8 },
  net: { dot: 0.75, line: 0.4, width: 0.9 },
  scatter: { dot: 0.8, line: 0.2, width: 0.6 },
};

// The order parts are painted in: wide and faint first, bright and small last.
const ORDER: Role[] = ["net", "scatter", "fan", "field", "nodes", "hub"];

function dotsFor(count: number, role: Role, density: number): number {
  const k = DOTS[role];
  const wanted = Math.max(k.floor, Math.max(0, count) * k.per);
  return Math.max(Math.round(10 * density), Math.round(Math.min(k.cap, wanted) * density));
}

/**
 * The cloud as the inside of an SVG: a list of paths, no wrapper. Put it in a <g>, a <symbol> or
 * an <svg viewBox="0 0 1920 1440">. An area with no things draws nothing.
 */
export function cloudInner(areas: readonly AreaCount[], options: CloudOptions): string {
  const kind = options.kind ?? "company";
  const density = options.density ?? 1;
  const colors: Record<string, string> = AREA_COLORS[kind];
  const roles = ROLE[kind];
  const ring: [number, number, number][] = [];
  const parts = new Map<Role, { color: string; dots: Dots; ring: boolean }>();

  // First the hubs, because the purple field gathers round them.
  const sorted = [...areas].sort(
    (a, b) => ORDER.indexOf(roles[b.area] ?? "scatter") - ORDER.indexOf(roles[a.area] ?? "scatter"),
  );
  const byRole = new Map<Role, AreaCount>();
  for (const a of sorted) {
    const role = roles[a.area];
    if (role === undefined || a.count <= 0 || !(a.area in colors)) continue;
    byRole.set(role, a);
  }
  const make = (role: Role): void => {
    const a = byRole.get(role);
    if (a === undefined) return;
    const dots = new Dots(options.grow ?? 1);
    const r = rng(hash(`${options.brainId}/${a.area}/${kind}`));
    DRAW[role](dotsFor(a.count, role, density), r, dots, ring);
    parts.set(role, {
      color: options.mono ?? (colors[a.area] as string),
      dots,
      ring: role === "nodes",
    });
  };
  make("nodes");
  for (const role of ORDER) if (role !== "nodes") make(role);

  const out: string[] = [];
  for (const role of ORDER) {
    const part = parts.get(role);
    if (part === undefined) continue;
    out.push(
      `<g data-area="${byRole.get(role)?.area}">${part.dots.svg(
        part.color,
        LOOK[role].dot,
        LOOK[role].line,
        LOOK[role].width,
      )}${role === "nodes" ? hubRings(ring, options.mono ?? (colors[byRole.get(role)?.area ?? ""] as string)) : ""}</g>`,
    );
  }
  return out.join("");
}

function hubRings(ring: [number, number, number][], color: string): string {
  return ring
    .map(
      ([x, y, rad]) =>
        `<circle cx="${f(x)}" cy="${f(y)}" r="${f(rad + 5)}" fill="${color}" fill-opacity=".16"/><circle cx="${f(x)}" cy="${f(y)}" r="${f(rad)}" fill="${color}"/><circle cx="${f(x)}" cy="${f(y)}" r="${f(rad * 0.36)}" fill="#131312"/>`,
    )
    .join("");
}

/** The whole cloud as one SVG document fragment, 1920 x 1440. */
export function cloudSvg(areas: readonly AreaCount[], options: CloudOptions): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${CLOUD_W} ${CLOUD_H}" width="${CLOUD_W}" height="${CLOUD_H}">${cloudInner(areas, options)}</svg>`;
}

/**
 * The yellow cloud of the closing page: the Brain as a small knot of many dots and a few faint
 * links, 150 x 160. The number of dots follows the Brain's size (from 200 to 280). Seeded like
 * the cloud.
 */
export function networkInner(total: number, options: { brainId: string; color?: string }): string {
  const color = options.color ?? "#FFD400";
  const r = rng(hash(`${options.brainId}/network`));
  const n = Math.max(200, Math.min(280, Math.round(Math.sqrt(Math.max(0, total)) * 12)));
  const pts: [number, number, number][] = [];
  for (let i = 0; i < n; i += 1) {
    const wide = r() < 0.4;
    const x = 78 + gauss(r) * (wide ? 34 : 20);
    const y = 82 + gauss(r) * (wide ? 38 : 24);
    pts.push([Math.max(4, Math.min(146, x)), Math.max(4, Math.min(156, y)), 1.6 + r() * r() * 7]);
  }
  const lines: string[] = [];
  pts.forEach(([x, y], i) => {
    if (r() > 0.28) return;
    let best = -1;
    let bestD = Number.POSITIVE_INFINITY;
    pts.forEach((p, j) => {
      const dd = (p[0] - x) ** 2 + (p[1] - y) ** 2;
      if (j !== i && dd < bestD) {
        bestD = dd;
        best = j;
      }
    });
    const q = pts[best] as [number, number, number];
    lines.push(`M${f(x)} ${f(y)}L${f(q[0])} ${f(q[1])}`);
  });
  const dots = pts
    .map(
      ([x, y, d]) =>
        `<circle cx="${f(x)}" cy="${f(y)}" r="${f(d / 2)}" fill="${color}" fill-opacity="${d > 4 ? 1 : 0.8}"/>`,
    )
    .join("");
  return `<path d="${lines.join("")}" fill="none" stroke="${color}" stroke-opacity=".3" stroke-width=".6"/>${dots}`;
}
