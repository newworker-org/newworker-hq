// What the Map draws (Katmanlar) and how it colours it (Görünüm), task W4.2. Pure, so it is tested
// without a browser; the choice is kept in this browser. Güven, Kaynak and Bakım are not here:
// their data does not exist yet (plan, contract line C2).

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

/** Alan: today's colours, one per area. Tazelik: by each topic's newest fact. */
export type Colouring = "alan" | "tazelik";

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
  return read(COLOURING_KEY) === "tazelik" ? "tazelik" : COLOURING;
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
