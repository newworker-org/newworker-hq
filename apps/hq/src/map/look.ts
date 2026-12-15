// What the Map draws (Katmanlar) and how it colours it (Görünüm), tasks W4.2 and W4.4. Pure, so it
// is tested without a browser; the choice is kept in this browser. Durum and Kaynak read contract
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
 * Dikkat (the default, B5): each topic on a cold-to-hot scale by how much waits there. Alan: today's
 * colours, one per area. Durum: how far each topic's facts are checked. Yaş: how old each topic's
 * newest fact is, on the same scale. Kaynak: where each fact of the selected topic came from.
 */
export type Colouring = "dikkat" | "alan" | "durum" | "yas" | "kaynak";
export const COLOURINGS: readonly Colouring[] = ["dikkat", "alan", "durum", "yas", "kaynak"];
export const COLOURING_WORD: Record<Colouring, string> = {
  dikkat: "Dikkat",
  alan: "Alan",
  durum: "Durum",
  yas: "Yaş",
  kaynak: "Kaynak",
};
/** Durum and Kaynak need contract line C2; a server without it does not get their menu rows. */
export const NEEDS_C2: readonly Colouring[] = ["durum", "kaynak"];
/** Dikkat needs contract line B-S5 (`attention` per topic); a server without it does not offer it. */
export const NEEDS_ATTENTION: readonly Colouring[] = ["dikkat"];

export const LAYERS: Layers = { names: "büyükler", ties: true, holes: true, topicsOnly: false };
export const COLOURING: Colouring = "dikkat";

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

/** An old saved "güven" reads as Durum and "tazelik" as Yaş. */
const OLD_COLOURING: Record<string, Colouring> = { güven: "durum", tazelik: "yas" };
export function savedColouring(): Colouring {
  const v = read(COLOURING_KEY);
  const old = typeof v === "string" ? OLD_COLOURING[v] : undefined;
  return COLOURINGS.find((c) => c === v) ?? old ?? COLOURING;
}
export const saveColouring = (c: Colouring) => write(COLOURING_KEY, c);

const DAY = 86_400_000;

// ---------- the ramp (Dikkat and Yaş) ----------

// Gradients allowed here only: esad 15 Dec 2026 3:25 PM, Görünüm heat map.
// The ramp is cold to hot: grey-4, data-1, data-2, risk. BrainMap.ts blends these numerically for the
// dots and the glow; the legend bar blends the same four stops (LookKey.tsx). Nothing else in the app blends.
export const RAMP_TOKENS = ["--nw-grey-4", "--nw-data-1", "--nw-data-2", "--nw-risk"] as const;
export const RAMP_BG = ["bg-grey-4", "bg-data-1", "bg-data-2", "bg-risk"] as const;
export const RAMP_STOP = [
  "var(--color-grey-4)",
  "var(--color-data-1)",
  "var(--color-data-2)",
  "var(--color-risk)",
] as const;

type Rgb = readonly [number, number, number];

/** The colour at `t` (0 coldest, 1 hottest) along the stops, blended in each channel. */
export function rampAt(stops: readonly Rgb[], t: number): [number, number, number] {
  const last = stops.length - 1;
  const x = Math.min(Math.max(Number.isFinite(t) ? t : 0, 0), 1) * last;
  const i = Math.min(Math.floor(x), last - 1);
  const f = x - i;
  const a = stops[i] as Rgb;
  const b = stops[i + 1] as Rgb;
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

/**
 * Where a number stands on the ramp, 0 to 1: the square root of its share of the largest, so one huge
 * topic does not wash the rest grey. 0 is always the coldest, the largest always the hottest, and a
 * larger number is never cooler.
 */
export function heatOf(n: number, max: number): number {
  if (!(n > 0) || !(max > 0)) return 0;
  return Math.min(Math.sqrt(n / max), 1);
}

/** What waits on a topic: open questions, clashes and facts not yet confirmed. Undefined when not sent. */
export function attentionOf(t: {
  attention?: { open: number; clash: number; unconfirmed: number };
}) {
  const a = t.attention;
  return a ? a.open + a.clash + a.unconfirmed : undefined;
}

/** Whole days since a date, never negative; undefined for no date or one that does not read. */
export function ageDays(date: string | null | undefined, now: number): number | undefined {
  if (!date) return undefined;
  const t = Date.parse(date);
  if (Number.isNaN(t)) return undefined;
  return Math.max(0, Math.floor((now - t) / DAY));
}

/**
 * A ramp's numbers: each placed thing's place on it (0 to 1, null where it has no number), each small
 * dot's own, the glow, and the two ends of the legend (`max` is the largest waiting count for Dikkat,
 * the oldest age in days for Yaş).
 */
export type Ramp = {
  thing: (number | null)[];
  /** A dot's own place on the ramp, or null for a dot with none (no date, fact not read): quiet grey. */
  dot: Map<number, number | null>;
  glow: boolean;
  max: number;
};

/**
 * Yaş: the steps, newest first, with the token and class of each. The last is for a date that is
 * not there. A topic is dated by its newest fact (`latest_at`), a dot by its own (`learned_at`).
 */
export const AGE_STEPS = ["Son 30 gün", "6 aya kadar", "6 aydan eski", "Tarihsiz"] as const;
export const AGE_TOKENS = ["--nw-data-5", "--nw-data-1", "--nw-data-2", "--nw-grey-5"] as const;
export const AGE_BG = ["bg-data-5", "bg-data-1", "bg-data-2", "bg-grey-5"] as const;
export const AGE_OLD = 2;
export const AGE_NONE = 3;

/** Which Yaş step a date falls in: 0 up to 30 days, 1 up to 182, 2 older, 3 no date. */
export function ageStep(date: string | null | undefined, now: number): number {
  if (!date) return AGE_NONE;
  const t = Date.parse(date);
  if (Number.isNaN(t)) return AGE_NONE;
  const age = now - t;
  if (age <= 30 * DAY) return 0;
  if (age <= 182 * DAY) return 1;
  return AGE_OLD;
}

/**
 * How the Map is coloured when it is not by area: a palette of tokens, each placed thing's place in
 * it, and the small dots of the selected topic that take their own fact's colour. A dot in `hollow`
 * is drawn hollow (a fact with no source), so colour is never the only sign.
 */
export type Paint = {
  view: Exclude<Colouring, "alan">;
  /** Dikkat and Yaş: a smooth ramp in place of steps. `tokens`, `thing` and `dot` are then not read. */
  ramp?: Ramp;
  tokens: readonly string[];
  /** Each placed thing's palette index. */
  thing: number[];
  /** A small dot's own palette index, over its thing's. */
  dot: Map<number, number>;
  hollow: Set<number>;
};

/** Durum's palette: Onaylı, Denetlendi, AI yazdı, Size soruluyor, Çelişkide, Sayı yok, and a dot not read. */
export const STATE_TOKENS = [
  "--nw-data-5",
  "--nw-data-1",
  "--nw-data-3",
  "--nw-yellow",
  "--nw-risk",
  "--nw-grey-5",
  "--nw-grey-4",
] as const;
export const STATE_BG = [
  "bg-data-5",
  "bg-data-1",
  "bg-data-3",
  "bg-yellow",
  "bg-risk",
  "bg-grey-5",
] as const;
export const STATE_CONFIRMED = 0;
export const STATE_CHECKED = 1;
export const STATE_DRAFT = 2;
export const STATE_WAITING = 3;
export const STATE_CLASH = 4;
export const STATE_NONE = 5;
/** A selected topic's dot whose fact is not read: grey-4, never a Durum step. */
export const MISSING_STATE = 6;

/** Which Durum step a topic falls in: Denetlendi from half checked, else AI yazdı; no count, Sayı yok. */
export function stateStep(checked: number | undefined, claims: number): number {
  if (checked === undefined || claims <= 0) return STATE_NONE;
  return checked / claims >= 1 / 2 ? STATE_CHECKED : STATE_DRAFT;
}

/** Which Durum step a fact's dot takes: a clash wins over a question waiting, which wins over its trust. */
export function factState(f: Pick<MapFact, "trust" | "flags">): number {
  if (f.flags.includes("clash")) return STATE_CLASH;
  if (f.flags.includes("waiting")) return STATE_WAITING;
  return f.trust === "confirmed"
    ? STATE_CONFIRMED
    : f.trust === "checked"
      ? STATE_CHECKED
      : STATE_DRAFT;
}

/**
 * Kaynak's palette: Şirket belgesi (a file), Açık web, Toplantı notu (a meeting or a note), Elle
 * (a hand-written fact), Diğer, and the quiet grey of a topic at rest or a dot not read.
 */
export const SOURCE_TOKENS = [
  "--nw-data-1",
  "--nw-data-3",
  "--nw-data-5",
  "--nw-paper",
  "--nw-grey-6",
  "--nw-grey-4",
] as const;
export const SOURCE_BG = ["bg-data-1", "bg-data-3", "bg-data-5", "bg-paper", "bg-grey-6"] as const;
export const SOURCE_HAND = 3;
export const OTHER_SOURCE = 4;
/** The quiet grey of Kaynak at rest: per-topic source data does not exist. */
export const SOURCE_REST = 5;

/** Which Kaynak colour a fact takes: its record kind's, else Elle for a hand-written fact, else Diğer. */
export function sourceStep(f: Pick<MapFact, "source" | "flags">): number {
  switch (f.source?.kind) {
    case "file":
      return 0;
    case "web":
      return 1;
    case "meeting":
    case "note":
      return 2;
  }
  return f.flags.includes("hand") ? SOURCE_HAND : OTHER_SOURCE;
}

type PaintThing = {
  id: string;
  claims: number;
  latest_at: string | null;
  checked?: number;
  attention?: { open: number; clash: number; unconfirmed: number };
};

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
  const rampDot = new Map<number, number | null>();
  const hollow = new Set<number>();
  if (view === "dikkat") {
    const waiting = placed.things.map((t) => attentionOf(of(t.id) ?? {}));
    const max = Math.max(0, ...waiting.map((n) => n ?? 0));
    return {
      view,
      tokens: RAMP_TOKENS,
      thing: placed.things.map(() => 0),
      dot,
      hollow,
      ramp: {
        thing: waiting.map((n) => (n === undefined ? null : heatOf(n, max))),
        dot: rampDot,
        glow: true,
        max,
      },
    };
  }
  if (view === "yas") {
    const ages = placed.things.map((t) => ageDays(of(t.id)?.latest_at, now));
    const factAges = [...facts].map(([d, f]) => [d, ageDays(f.learned_at, now)] as const);
    const max = Math.max(1, ...ages.map((n) => n ?? 0), ...factAges.map(([, n]) => n ?? 0));
    // Same ramp as Dikkat: a day with no date has no colour of its own and stays quiet grey.
    for (const [d, n] of factAges) rampDot.set(d, n === undefined ? null : heatOf(n, max));
    for (const d of missing) rampDot.set(d, null);
    return {
      view,
      tokens: RAMP_TOKENS,
      thing: placed.things.map(() => 0),
      dot,
      hollow,
      ramp: {
        thing: ages.map((n) => (n === undefined ? null : heatOf(n, max))),
        dot: rampDot,
        glow: false,
        max,
      },
    };
  }
  if (view === "durum") {
    for (const [d, f] of facts) dot.set(d, factState(f));
    for (const d of missing) dot.set(d, MISSING_STATE);
    return {
      view,
      tokens: STATE_TOKENS,
      thing: placed.things.map((t) => {
        const x = of(t.id);
        return stateStep(x?.checked, x?.claims ?? 0);
      }),
      dot,
      hollow,
    };
  }
  for (const [d, f] of facts) {
    dot.set(d, sourceStep(f));
    if (!f.source && !f.flags.includes("hand")) hollow.add(d);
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

/** YALNIZ GÖSTER: what can be served at rest. Each takes things away; none dims. */
export type Filters = {
  /** 6 aydan eski: only the topics whose newest fact is older than 182 days. */
  old: boolean;
};
export const FILTERS: Filters = { old: false };

/** The placed things Yalnız göster takes away (their indices). */
export function hiddenThings(
  filters: Filters,
  placed: Pick<Placed, "things">,
  things: ReadonlyMap<string, { latest_at: string | null }>,
  now: number,
): Set<number> {
  const out = new Set<number>();
  if (!filters.old) return out;
  placed.things.forEach((t, i) => {
    if (ageStep(things.get(t.id)?.latest_at, now) !== AGE_OLD) out.add(i);
  });
  return out;
}

/** One entry of the foot's legend: its palette index, how many it stands for. */
export type LegendCount = { step: number; n: number };

/**
 * The legend's counts for a paint: a topic each at rest (a rest ball counts the topics it holds);
 * with a topic chosen and its facts read, its dots each. Entries with none are left out.
 */
export function legendCounts(
  p: Paint,
  placed: Pick<Placed, "things" | "dots">,
  /** Index of the chosen topic whose dots are counted, or -1. */
  topic: number,
  /** The topic's small dots. */
  dots: readonly number[],
  /** Things Yalnız göster took away. */
  hidden: ReadonlySet<number> = new Set(),
): LegendCount[] {
  const n = new Map<number, number>();
  const bump = (step: number, by: number) => n.set(step, (n.get(step) ?? 0) + by);
  const byDot = topic >= 0 && p.dot.size > 0;
  if (byDot) for (const d of dots) bump(p.dot.get(d) ?? p.thing[topic] ?? 0, 1);
  else
    placed.things.forEach((t, i) => {
      if (!hidden.has(i)) bump(p.thing[i] ?? 0, t.rest > 0 ? t.rest : 1);
    });
  return [...n.entries()].sort((a, b) => a[0] - b[0]).map(([step, count]) => ({ step, n: count }));
}

/** The numbers behind a quick card's chips (the words are in keys.ts chipLine). `source` is a Kaynak step. */
export type ChipData = { waiting?: number; days?: number; source?: number };

/**
 * A topic's or a fact's chips: what waits on the topic, the age of the fact (or of the topic's newest
 * fact) and the fact's source (or the topic's most common one among the facts read). A chip with no
 * value is left out.
 */
export function chipData(
  thing: PaintThing | undefined,
  fact: MapFact | undefined,
  facts: Iterable<MapFact>,
  now: number,
): ChipData {
  const out: ChipData = {};
  const waiting = thing ? attentionOf(thing) : undefined;
  if (waiting !== undefined) out.waiting = waiting;
  const days = fact ? ageDays(fact.learned_at, now) : ageDays(thing?.latest_at, now);
  if (days !== undefined) out.days = days;
  const known = (f: MapFact) => f.source !== null || f.flags.includes("hand");
  if (fact) {
    if (known(fact)) out.source = sourceStep(fact);
  } else {
    const n = new Map<number, number>();
    for (const f of facts) if (known(f)) n.set(sourceStep(f), (n.get(sourceStep(f)) ?? 0) + 1);
    const top = [...n.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
    if (top) out.source = top[0];
  }
  return out;
}
