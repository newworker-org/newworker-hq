// What the Map draws (Katmanlar) and how it colours it (Görünüm), tasks W4.2 and W4.4. Pure, so it
// is tested without a browser; the choice is kept in this browser. Güven and Kaynak read contract
// line C2 (`checked` per topic, and a topic's facts with trust and source). Bakım is not here: it
// waits for the health rules (page 7).

// The share page loads the drawing part, and with it this file: no words of the HQ's own screens
// here (share.test T25). The words of the keys are in keys.ts.

import type { MapFact } from "@hq/contracts";
import type { Placed } from "./place.js";

/** Adlar: no names, the big ones (areas, and the things of a chosen area), or every thing too. */
export type Names = "yok" | "büyükler" | "hepsi";

export type Layers = {
  names: Names;
  /** Bağ çizgileri: the ties between things. */
  ties: boolean;
  /** Bilinmeyenler: the hollow dots of what is not known yet. */
  holes: boolean;
  /** Yalnız konular: the topics only, without their small dots (for very large Brains). */
  topicsOnly: boolean;
};

/**
 * Alan: today's colours, one per area. Güven: by how much of each topic is checked. Tazelik: by
 * each topic's newest fact. Kaynak: by where each fact of the selected topic came from.
 */
export type Colouring = "alan" | "güven" | "tazelik" | "kaynak";
export const COLOURINGS: readonly Colouring[] = ["alan", "güven", "tazelik", "kaynak"];
export const COLOURING_WORD: Record<Colouring, string> = {
  alan: "Alan",
  güven: "Güven",
  tazelik: "Tazelik",
  kaynak: "Kaynak",
};
/** Güven and Kaynak need contract line C2; a server without it does not get their menu rows. */
export const NEEDS_C2: readonly Colouring[] = ["güven", "kaynak"];

export const LAYERS: Layers = { names: "büyükler", ties: true, holes: true, topicsOnly: false };
export const COLOURING: Colouring = "alan";

const LAYERS_KEY = "hq.map.layers";
const COLOURING_KEY = "hq.map.colouring";

function read(key: string): unknown {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? null : JSON.parse(raw);
  } catch {
    return null;
  }
}
function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // A browser that keeps nothing: the choice lasts this visit.
  }
}

/** The layers kept in this browser, each field checked; anything odd falls back to the default. */
export function savedLayers(): Layers {
  const v = read(LAYERS_KEY) as Partial<Record<keyof Layers, unknown>> | null;
  if (!v || typeof v !== "object") return { ...LAYERS };
  const flag = (x: unknown, d: boolean) => (typeof x === "boolean" ? x : d);
  return {
    names:
      v.names === "yok" || v.names === "hepsi" || v.names === "büyükler" ? v.names : LAYERS.names,
    ties: flag(v.ties, LAYERS.ties),
    holes: flag(v.holes, LAYERS.holes),
    topicsOnly: flag(v.topicsOnly, LAYERS.topicsOnly),
  };
}
export const saveLayers = (l: Layers) => write(LAYERS_KEY, l);

export function savedColouring(): Colouring {
  const v = read(COLOURING_KEY);
  return COLOURINGS.find((c) => c === v) ?? COLOURING;
}
export const saveColouring = (c: Colouring) => write(COLOURING_KEY, c);

/** Tazelik's four steps, newest first, and a fifth for a topic with no dated fact. */
export const FRESH_STEPS = ["Bu hafta", "Bu ay", "Son 6 ay", "Daha eski", "Tarih yok"] as const;
/** The token of each step: paper for this week, then lighter to darker greys; no date is the darkest, its own shade. */
export const FRESH_TOKENS = [
  "--nw-paper",
  "--nw-grey-6",
  "--nw-grey-5",
  "--nw-grey-4",
  "--nw-grey-3",
] as const;
export const FRESH_BG = ["bg-paper", "bg-grey-6", "bg-grey-5", "bg-grey-4", "bg-grey-3"] as const;

const DAY = 86_400_000;

/** Which step a topic's newest fact falls in: 0 this week … 3 older, 4 for no date. */
export function freshness(latest: string | null | undefined, now: number): number {
  if (!latest) return 4;
  const t = Date.parse(latest);
  if (Number.isNaN(t)) return 4;
  const age = now - t;
  if (age <= 7 * DAY) return 0;
  if (age <= 30 * DAY) return 1;
  if (age <= 182 * DAY) return 2;
  return 3;
}

/**
 * How the Map is coloured when it is not by area: a palette of tokens, each placed thing's place in
 * it, and the small dots of the selected topic that take their own fact's colour. A dot in `hollow`
 * is drawn hollow (a fact with no source), so colour is never the only sign.
 */
export type Paint = {
  view: Exclude<Colouring, "alan">;
  tokens: readonly string[];
  /** Each placed thing's palette index. */
  thing: number[];
  /** A small dot's own palette index, over its thing's. */
  dot: Map<number, number>;
  hollow: Set<number>;
};

/** Güven's three steps, most checked first, and a fourth for a topic with no count. One grey scale to paper. */
export const TRUST_TOKENS = ["--nw-paper", "--nw-grey-5", "--nw-grey-3", "--nw-grey-4"] as const;
export const TRUST_BG = ["bg-paper", "bg-grey-5", "bg-grey-3", "bg-grey-4"] as const;
/** At rest: the share of a topic's facts that are checked or confirmed. */
export const TRUST_STEPS = [
  "Çoğu denetlendi",
  "Bir kısmı denetlendi",
  "Azı denetlendi",
  "Sayı yok",
] as const;
/**
 * A selected topic's dots: each fact's own trust, in the same steps (keys.ts names them). Checked
 * and confirmed both take the top step, as `checked` counts both at rest, so a fully checked topic
 * keeps its paper when it is selected; a draft takes the lowest.
 */
/** A selected topic's dot whose fact is not read: grey-4, never a trust step. */
export const MISSING_TRUST = 3;
export const FACT_TRUST: Record<MapFact["trust"], number> = { confirmed: 0, checked: 0, draft: 2 };

/** Which Güven step a topic falls in: 0 most (two thirds or more), 1 some (a third or more), 2 few; 3 no count. */
export function trustStep(checked: number | undefined, claims: number): number {
  if (checked === undefined || claims <= 0) return 3;
  const share = checked / claims;
  if (share >= 2 / 3) return 0;
  if (share >= 1 / 3) return 1;
  return 2;
}

/** Kaynak: five record kinds take a data colour; every other kind is Diğer. */
export const SOURCE_KINDS = ["web", "file", "note", "meeting", "registry"] as const;
export const SOURCE_TOKENS = [
  "--nw-data-1",
  "--nw-data-2",
  "--nw-data-3",
  "--nw-data-5",
  "--nw-data-6",
  "--nw-grey-6",
  "--nw-grey-4",
] as const;
export const SOURCE_BG = [
  "bg-data-1",
  "bg-data-2",
  "bg-data-3",
  "bg-data-5",
  "bg-data-6",
  "bg-grey-6",
] as const;
/** The quiet grey of Kaynak at rest: per-topic source data does not exist. */
export const SOURCE_REST = 6;
export const OTHER_SOURCE = 5;

/** Which Kaynak colour a fact takes: its record kind's, or Diğer (a fact with no source is Diğer and hollow). */
export function sourceStep(source: MapFact["source"]): number {
  if (!source) return OTHER_SOURCE;
  const at = (SOURCE_KINDS as readonly string[]).indexOf(source.kind);
  return at >= 0 ? at : OTHER_SOURCE;
}

type PaintThing = { id: string; claims: number; latest_at: string | null; checked?: number };

/**
 * The paint of a view, or null for Alan. `things` are the summed things by id (for each placed
 * thing's numbers); `facts` are the selected topic's small dots, each with its fact once read.
 */
export function paint(
  view: Colouring,
  placed: Placed,
  things: ReadonlyMap<string, PaintThing>,
  facts: ReadonlyMap<number, MapFact>,
  now: number,
  /** The selected topic's dots whose fact is not read (yet): grey-4, "Yüklenmedi" in the key. */
  missing: readonly number[] = [],
): Paint | null {
  if (view === "alan") return null;
  const of = (id: string) => things.get(id);
  const dot = new Map<number, number>();
  const hollow = new Set<number>();
  if (view === "tazelik")
    return {
      view,
      tokens: FRESH_TOKENS,
      thing: placed.things.map((t) => freshness(of(t.id)?.latest_at, now)),
      dot,
      hollow,
    };
  if (view === "güven") {
    for (const [d, f] of facts) dot.set(d, FACT_TRUST[f.trust]);
    for (const d of missing) dot.set(d, MISSING_TRUST);
    return {
      view,
      tokens: TRUST_TOKENS,
      thing: placed.things.map((t) => {
        const x = of(t.id);
        return trustStep(x?.checked, x?.claims ?? 0);
      }),
      dot,
      hollow,
    };
  }
  for (const [d, f] of facts) {
    dot.set(d, sourceStep(f.source));
    if (!f.source) hollow.add(d);
  }
  for (const d of missing) dot.set(d, SOURCE_REST);
  return {
    view,
    tokens: SOURCE_TOKENS,
    thing: placed.things.map(() => SOURCE_REST),
    dot,
    hollow,
  };
}
