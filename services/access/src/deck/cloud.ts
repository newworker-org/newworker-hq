// The cover's dot cloud, drawn as SVG from the Brain's things by area.
//
// It is the same picture on the cover and in the small round and square windows on pages 2, 5, 9,
// 12 and 15: one cloud, cut differently. Every dot and line comes from a seeded generator, so the
// same Brain id and the same counts always give the same cloud, byte for byte. Nothing here calls
// Math.random(). Nothing here imports a Node module: a Worker draws it.
//
// The picture is 1920 x 1440. Its parts keep one place, as in the approved cover: the people
// are a tight white knot at the middle, data runs to the left in thin blue trails, the business
// is a purple field on the right, identity is the orange hubs inside it, pain is a thin red net at
// the upper left and fit is a green scatter below the middle. An area's count says how many dots
// it gets, never where it goes.

export const CLOUD_W = 1920;
export const CLOUD_H = 1440;
/** The knot where the cloud turns around: the Brain itself. */
export const CLOUD_HUB = { x: 900, y: 715 } as const;

/** The colours of config/sections.yaml, both kinds of Brain. A test keeps this list equal to the file. */
export const AREA_COLORS = {
  company: {
    I: "#E8A562",
    B: "#C097E6",
    P: "#FFFFFF",
    D: "#6BA6F2",
    H: "#E57C84",
    F: "#58C795",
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
};

// How a code is drawn. Own-Brain codes borrow the form of the company area with the same colour.
type Role = "hub" | "fan" | "field" | "nodes" | "net" | "scatter";
const ROLE: Record<"company" | "own", Record<string, Role>> = {
  company: { P: "hub", D: "fan", B: "field", I: "nodes", H: "net", F: "scatter" },
  own: { R: "hub", D: "fan", O: "field", M: "nodes", Y: "net", C: "scatter", L: "scatter" },
};
const CAP: Record<Role, number> = {
  hub: 110,
  fan: 1400,
  field: 2600,
  nodes: 300,
  net: 80,
  scatter: 700,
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
  private readonly bySize = new Map<number, string[]>();
  private lines: string[] = [];
  add(x: number, y: number, size: number): void {
    const key = Math.round(size * 2) / 2;
    const list = this.bySize.get(key) ?? [];
    list.push(`M${f(x)} ${f(y)}h0`);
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
        `<path d="${this.lines.join("")}" fill="none" stroke="${color}" stroke-opacity="${lineOpacity}" stroke-width="${lineWidth}"/>`,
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

function hubDraw(n: number, r: () => number, d: Dots): void {
  for (let i = 0; i < n; i += 1) {
    const a = r() * Math.PI * 2;
    const rad = Math.abs(gauss(r)) * 20;
    d.add(
      CLOUD_HUB.x + Math.cos(a) * rad * 1.5,
      CLOUD_HUB.y + Math.sin(a) * rad * 0.8,
      3 + r() * 5,
    );
  }
}

function fanDraw(n: number, r: () => number, d: Dots): void {
  // Trails that leave the hub to the left, bending a little at each step, thinner at the tail.
  const trails = Math.max(4, Math.round(n / 8));
  for (let t = 0; t < trails; t += 1) {
    const spread = gauss(r) * 0.3 + 0.08;
    let x = CLOUD_HUB.x - 10 - r() * 30;
    let y = CLOUD_HUB.y + 10 + r() * 20;
    const length = 260 + r() * 640;
    const points: [number, number][] = [[x, y]];
    let heading = Math.PI + spread + 0.12;
    const steps = Math.round(length / 28);
    for (let s = 0; s < steps; s += 1) {
      heading += (r() - 0.5) * 0.5 + (Math.PI + spread * 1.1 + 0.12 - heading) * 0.12;
      x += Math.cos(heading) * 28;
      y += Math.sin(heading) * 28;
      points.push([x, y]);
    }
    d.line(points);
    points.forEach(([px, py], i) => {
      if (i % 2 === 0 && r() < 0.8) {
        const near = 1 - i / points.length;
        d.add(px, py, 1.6 + near * 3.2 * r());
      }
    });
  }
  const dense = Math.round(n * 0.45);
  for (let i = 0; i < dense; i += 1) {
    const x = CLOUD_HUB.x - 20 - Math.abs(gauss(r)) * 110;
    const y = CLOUD_HUB.y + 15 + gauss(r) * 38 + (CLOUD_HUB.x - x) * 0.08;
    d.add(x, y, 2 + r() * 4.5);
  }
}

function fieldDraw(n: number, r: () => number, d: Dots, ring: [number, number, number][]): void {
  // A purple field on the right: dots gather round the hubs of identity, thin spokes join them,
  // and fine lines run from the middle to many dots.
  const centres = ring.length > 0 ? ring : [[1400, 760, 8] as [number, number, number]];
  for (let i = 0; i < n; i += 1) {
    const c = centres[Math.floor(r() * centres.length)] as [number, number, number];
    const wide = r() < 0.3;
    const x = c[0] + gauss(r) * (wide ? 130 : 46);
    const y = c[1] + gauss(r) * (wide ? 130 : 46);
    d.add(x, y, 2.6 + r() * r() * 6);
    if (r() < 0.18)
      d.line([
        [c[0], c[1]],
        [x, y],
      ]);
    if (r() < 0.12)
      d.line([
        [CLOUD_HUB.x + 30 + r() * 30, CLOUD_HUB.y + gauss(r) * 20],
        [x, y],
      ]);
  }
}

function nodesDraw(n: number, r: () => number, d: Dots, ring: [number, number, number][]): void {
  // Hubs of identity: big dots with a ring, and small orange dots round them.
  const hubs = Math.max(3, Math.min(18, Math.round(n / 14)));
  for (let h = 0; h < hubs; h += 1) {
    ring.push([1020 + r() * 720, 210 + r() * 1030, 5 + r() * 6]);
  }
  const small = Math.max(0, n - hubs);
  for (let i = 0; i < small; i += 1) {
    const c = ring[Math.floor(r() * ring.length)] as [number, number, number];
    d.add(c[0] + gauss(r) * 100, c[1] + gauss(r) * 100, 3.4 + r() * 3);
  }
}

function netDraw(n: number, r: () => number, d: Dots): void {
  // A thin net at the upper left: nodes joined to the nearest earlier node.
  const nodes: [number, number][] = [];
  for (let i = 0; i < n; i += 1) {
    const x = 220 + r() * 560;
    const y = 130 + r() * 300;
    nodes.push([x, y]);
    d.add(x, y, 1.8 + r() * 4);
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
  // Fit: a green scatter below the hub, a few bigger dots with thin spokes.
  for (let i = 0; i < n; i += 1) {
    const x = 800 + gauss(r) * 190;
    const y = 930 + gauss(r) * 170;
    const big = r() < 0.03;
    d.add(x, y, big ? 6 + r() * 4 : 2.2 + r() * 3);
    if (big) {
      for (let k = 0; k < 5; k += 1)
        d.line([
          [x, y],
          [x + gauss(r) * 70, y + gauss(r) * 70],
        ]);
    }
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

// The order parts are painted in: wide and faint first, bright and small last.
const ORDER: Role[] = ["net", "scatter", "fan", "field", "nodes", "hub"];

function dotsFor(count: number, role: Role, density: number): number {
  const wanted = Math.round(Math.max(0, count) * 9 * density);
  return Math.max(Math.round(10 * density), Math.min(Math.round(CAP[role] * density), wanted));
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
    const dots = new Dots();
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
        role === "fan" ? 0.9 : 0.95,
        role === "field" ? 0.2 : role === "fan" ? 0.45 : 0.55,
        role === "field" ? 0.8 : 1.1,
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
 * The yellow network of the closing page: the Brain as a small knot of dots and thin links,
 * 150 x 160. The number of dots follows the Brain's size (at most 110). Seeded like the cloud.
 */
export function networkInner(total: number, options: { brainId: string; color?: string }): string {
  const color = options.color ?? "#FFD400";
  const r = rng(hash(`${options.brainId}/network`));
  const n = Math.max(24, Math.min(110, Math.round(Math.sqrt(Math.max(0, total)) * 4)));
  const pts: [number, number, number][] = [];
  for (let i = 0; i < n; i += 1) {
    const x = 78 + gauss(r) * 38;
    const y = 82 + gauss(r) * 42;
    pts.push([Math.max(4, Math.min(146, x)), Math.max(4, Math.min(156, y)), 1.4 + r() * r() * 6.5]);
  }
  const lines: string[] = [];
  pts.forEach(([x, y], i) => {
    const near = pts
      .map((p, j) => ({ j, d: (p[0] - x) ** 2 + (p[1] - y) ** 2 }))
      .filter((o) => o.j !== i)
      .sort((a, b) => a.d - b.d)
      .slice(0, 2);
    for (const o of near) {
      const q = pts[o.j] as [number, number, number];
      if (o.j > i) lines.push(`M${f(x)} ${f(y)}L${f(q[0])} ${f(q[1])}`);
    }
  });
  const dots = pts
    .map(
      ([x, y, d]) =>
        `<circle cx="${f(x)}" cy="${f(y)}" r="${f(d / 2)}" fill="${color}" fill-opacity="${d > 4 ? 1 : 0.75}"/>`,
    )
    .join("");
  return `<path d="${lines.join("")}" fill="none" stroke="${color}" stroke-opacity=".45" stroke-width=".7"/>${dots}`;
}
