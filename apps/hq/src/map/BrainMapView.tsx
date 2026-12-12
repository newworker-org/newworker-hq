// The Map of one Brain, as the approved frame (round 3) shows it: the 3D Map filling the middle,
// the groups panel on the left (areas with dropdowns; a thing is a subgroup; it shuts to one
// square), the size chart under the Map with Bilinmeyen, and the card of the dot you pick (name,
// area, bilgi count, ties, Sor). The drawing part (BrainMap.ts, three.js) is loaded with import()
// after the page shows, so the first screen stays light.

import type { MapFact } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import {
  ChevronRight,
  Crosshair,
  Eye,
  Layers as LayersIcon,
  ListFilter,
  Maximize,
  Pause,
  Play,
  Search,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api/client.js";
import { thingQuery } from "../api/queries.js";
import { LiveRound, topicsOf } from "../research/live/LiveRound.js";
import type { LiveState } from "../research/live/useLiveRound.js";
import { Button } from "../ui/parts/Button.js";
import { Menu } from "../ui/parts/Menu.js";
import { TRUST_WORD } from "../ui/wordlist.js";
import type { MapHandle } from "./BrainMap.js";
import { bind, factDots } from "./bind.js";
import { AREA_BG, AREA_BORDER, pick } from "./colours.js";
import { newlyFound } from "./flash.js";
import { FACT_TRUST_STEPS, NO_SOURCE, NOT_LOADED, PICK_TOPIC, SOURCE_STEPS } from "./keys.js";
import { MANY_TOPICS, REST_LINKS } from "./links.js";
import {
  COLOURING_WORD,
  COLOURINGS,
  type Colouring,
  FRESH_BG,
  FRESH_STEPS,
  type Layers,
  type Names,
  NEEDS_C2,
  paint,
  SOURCE_BG,
  saveColouring,
  savedColouring,
  savedLayers,
  saveLayers,
  TRUST_BG,
  TRUST_STEPS,
} from "./look.js";
import { forView, type Placed, place } from "./place.js";
import { type FactRef, topicFacts as factsOf, moreFactsQuery, QuickCard } from "./QuickCard.js";
import { candidatesOf, restWord, summarise } from "./summarise.js";
import type { MapReply, MapView } from "./types.js";

const fmt = (n: number) => n.toLocaleString("tr-TR");
const reducedMotion = () =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const narrow = () => typeof innerWidth === "number" && innerWidth <= 700;

// Durdur or Döndür is remembered in this browser.
const TURN_KEY = "hq.map.turn";
const turnSaved = () => {
  try {
    return localStorage.getItem(TURN_KEY) !== "off";
  } catch {
    return true;
  }
};
const saveTurn = (on: boolean) => {
  try {
    localStorage.setItem(TURN_KEY, on ? "on" : "off");
  } catch {
    // A browser that keeps nothing: the choice lasts this visit.
  }
};

/**
 * A topic's facts with trust and source (contract line C2), for Güven and Kaynak: page by page,
 * newest first, until every fact a dot stands for (`wanted`, in the sheet's order) is found, or
 * none are left. An empty page ends it even if it names a next one.
 */
function mapFactsQuery(slug: string, id: string, wanted: readonly string[]) {
  return {
    queryKey: ["brains", slug, "thing", id, "map-facts", wanted.length] as const,
    queryFn: async ({ signal }: { signal?: AbortSignal }): Promise<MapFact[]> => {
      const missing = new Set(wanted);
      const out: MapFact[] = [];
      let next: string | null | undefined;
      do {
        const page = await api.mapFacts(slug, id, next ?? undefined, signal);
        if (page.facts.length === 0) break;
        for (const f of page.facts) {
          out.push(f);
          missing.delete(f.id);
        }
        next = page.next;
      } while (next && missing.size > 0);
      return out;
    },
    staleTime: 60_000,
  };
}

/** How long the live screen takes to give its place back when the round ends (--nw-panel). */
export const GIVE_BACK_MS = 320;
/** How long "Tur bitti" stands after the round ends. */
export const ENDED_MS = 8_000;

/** A --nw-* colour token's value, as the drawing reads it. */
function cssToken(name: string): string {
  if (typeof document === "undefined") return "";
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

/** Who a dot is, for the tip and the card. */
export function dotName(map: MapReply, placed: Placed, dot: number): { name: string; sub: string } {
  if (dot === 0) return { name: map.brain.name, sub: "" };
  const hole = placed.dots.hole[dot] ?? -1;
  const area = placed.areas[placed.dots.area[dot] ?? -1];
  if (hole >= 0)
    return {
      name: placed.holes[hole]?.label ?? "",
      sub: `${area?.name ?? ""} · ${placed.holes[hole]?.answer ? "Bulundu" : "Bilinmeyen"}`,
    };
  const thing = placed.things[placed.dots.thing[dot] ?? -1];
  // R4.3: a person's square names the count, never a person.
  if (placed.dots.shape[dot] === 2 && thing?.people)
    return { name: `${thing.people.toLocaleString("tr-TR")} çalışan`, sub: area?.name ?? "" };
  return { name: thing?.name ?? "", sub: area?.name ?? "" };
}

/** A topic's count in Gruplar: its bilgi, or a listed thing's rows as "satır" (R4.3), or "boş". */
function rowCount(t: { claims: number; listed: boolean }): string {
  if (!t.claims) return "boş";
  return t.listed ? `${fmt(t.claims)} satır` : fmt(t.claims);
}

type Props = {
  map: MapReply;
  view: MapView;
  /** Sits at the end of the row of tools (the page's one action). */
  end?: ReactNode;
  /** A research round that runs now (R2.2): its sites list takes Gruplar's place, its foot Büyüklük's. */
  live?: LiveState;
};

export function BrainMapView({ map: whole, view, end, live }: Props) {
  const map = useMemo(() => forView(whole, view), [whole, view]);
  const summed = useMemo(() => summarise(map), [map]);
  const placed = useMemo(() => place(summed), [summed]);
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const overlay = useRef<SVGSVGElement>(null);
  const groups = useRef<HTMLDivElement>(null);
  const [handle, setHandle] = useState<MapHandle | null>(null);
  const [failed, setFailed] = useState(false);
  const [selected, setSelected] = useState(-1);
  const [alone, setFilterState] = useState(-1);
  const [open, setOpen] = useState(-1);
  const [shut, setShut] = useState(narrow);
  const [query, setQuery] = useState("");
  // The thing sheet is open for the selected thing: the card gives way, the dot stays selected.
  const [sheet, setSheet] = useState(false);
  const [turning, setTurning] = useState(() => !reducedMotion() && turnSaved());
  const [saved, setLayersState] = useState<Layers>(savedLayers);
  // Above 300 listed topics the Map opens with topics only (part 13). That is this Brain's opening
  // look, not the person's choice: it is never saved, and a press on the switch overrides it here.
  // Listed: the topics the read names one by one (not the ones it only counts as a rest).
  const big = map.things.length > MANY_TOPICS;
  const [topicsHere, setTopicsHere] = useState<boolean | null>(null);
  const brainSlug = whole.brain.slug;
  useEffect(() => {
    void brainSlug;
    setTopicsHere(null);
  }, [brainSlug]);
  const layers: Layers = useMemo(
    () => ({ ...saved, topicsOnly: topicsHere ?? (saved.topicsOnly || big) }),
    [saved, topicsHere, big],
  );
  const [colouring, setColouringState] = useState<Colouring>(savedColouring);
  const setLayers = (next: Layers) => {
    if (next.topicsOnly !== layers.topicsOnly) setTopicsHere(next.topicsOnly);
    // Only a press on the switch itself is saved as the person's choice.
    const keep = {
      ...next,
      topicsOnly: next.topicsOnly !== layers.topicsOnly ? next.topicsOnly : saved.topicsOnly,
    };
    setLayersState(keep);
    saveLayers(keep);
  };
  const setColouring = (next: Colouring) => {
    setColouringState(next);
    saveColouring(next);
  };
  // Güven and Kaynak are offered only when the Map read carries contract line C2 (`checked`).
  const hasC2 = whole.things.some((t) => t.checked !== undefined);
  const offered = COLOURINGS.filter((c) => hasC2 || !NEEDS_C2.includes(c));
  const look: Colouring = offered.includes(colouring) ? colouring : "alan";
  const byFact = look === "güven" || look === "kaynak";

  // A small dot is one fact of its topic and keeps its own card; only a dot of a ball that stands
  // for many topics (a rest ball) gives the card to the ball.
  const toCard = useCallback(
    (dot: number) => {
      if (dot < 0) return -1;
      const th = placed.things[placed.dots.thing[dot] ?? -1];
      if (placed.dots.level[dot] === 2 && th && th.rest > 0) return th.dot;
      return dot;
    },
    [placed],
  );

  // The selected topic's facts, read on selection, take its small dots in order (bind.ts).
  const topicIndex = selected > 0 ? (placed.dots.thing[selected] ?? -1) : -1;
  const topicThing = topicIndex >= 0 ? placed.things[topicIndex] : undefined;
  const realTopic = topicThing && topicThing.rest === 0 ? topicThing : undefined;
  const need = useMemo(
    () => (realTopic ? factDots(placed, topicIndex).length : 0),
    [placed, topicIndex, realTopic],
  );
  const slug = whole.brain.slug;
  const firstRead = useQuery({
    ...thingQuery(slug, realTopic?.id ?? ""),
    enabled: realTopic !== undefined,
  });
  const first = firstRead.data;
  // The pages after the first are read only when the pressed small dot lies past them.
  const pressedAt = realTopic ? factDots(placed, topicIndex).indexOf(selected) : -1;
  const after = first?.claims_next ?? null;
  // Güven and Kaynak colour every small dot of the topic, so they read all its pages.
  const wantMore =
    after !== null && first !== undefined && (byFact || pressedAt >= first.claims.length);
  const moreRead = useQuery({
    ...moreFactsQuery(slug, realTopic?.id ?? "", after ?? "", need - (first?.claims.length ?? 0)),
    enabled: wantMore,
  });
  const more = moreRead.data;
  const topicFacts = useMemo(() => (first ? factsOf(first, more) : undefined), [first, more]);
  const bound = useMemo(
    () =>
      realTopic && topicFacts
        ? bind(placed, topicIndex, topicFacts.claims)
        : new Map<number, FactRef>(),
    [placed, topicIndex, realTopic, topicFacts],
  );
  // Güven and Kaynak: the topic's facts with trust and source. A dot keeps the fact the sheet's
  // order gave it (the card's fact); its colour is that same fact's, found by id.
  const wanted = useMemo(() => [...bound.values()].map((f) => f.id), [bound]);
  const factsRead = useQuery({
    ...mapFactsQuery(slug, realTopic?.id ?? "", wanted),
    enabled: realTopic !== undefined && byFact && wanted.length > 0,
  });
  const trustRead = factsRead.data;
  // While a selected topic's facts are read, or when the read failed, the key says so in one line.
  const failedRead = firstRead.isError || moreRead.isError || factsRead.isError;
  const noFacts = first !== undefined && first.claims.length === 0;
  const keyNote =
    realTopic && byFact && !noFacts && (failedRead || !trustRead)
      ? failedRead
        ? "Okunamadı"
        : "Okunuyor"
      : null;
  const coloured = useMemo(() => {
    const out = new Map<number, MapFact>();
    if (!byFact || !trustRead) return out;
    const byId = new Map(trustRead.map((f) => [f.id, f]));
    for (const [d, ref] of bound) {
      const f = byId.get(ref.id);
      if (f) out.set(d, f);
    }
    return out;
  }, [byFact, trustRead, bound]);
  // Dots of the selected topic left without their fact once the read is in: never a silent grey.
  const missing = useMemo(
    () =>
      realTopic && byFact && trustRead
        ? factDots(placed, topicIndex).filter((d) => !coloured.has(d))
        : [],
    [realTopic, byFact, trustRead, placed, topicIndex, coloured],
  );
  // The hover tip reads it as it is now: a small dot of the selected topic names its fact.
  const boundNow = useRef(bound);
  boundNow.current = bound;

  // Load the drawing part once, where WebGL works.
  useEffect(() => {
    let alive = true;
    let made: MapHandle | null = null;
    const c = canvas.current;
    const w = wrap.current;
    const o = overlay.current;
    if (!c || !w || !o) return;
    import("./BrainMap.js")
      .then((m) => {
        if (!alive) return;
        made = m.createBrainMap(c, w, o, {
          select: (dot) => {
            setSelected(dot);
            setSheet(false);
          },
          turn: (on) => setTurning(on),
          unlit: () => setLitHost(null),
          cover: () => {
            // A panel that lies over the Map (Gizli): its overlap with the Map. In Sabit it has its own room.
            const side = document.querySelector(
              'aside[aria-label="Yan panel"][aria-hidden="false"]',
            );
            if (!side || !w) return 0;
            const a = side.getBoundingClientRect();
            const b = w.getBoundingClientRect();
            return Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
          },
        });
        if (!turnSaved()) made.setTurn(false);
        setHandle(made);
      })
      .catch(() => {
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
      made?.destroy();
    };
  }, []);

  // R4.3: the same Brain read again during a round keeps the view, and a question's mark that a fact just answered
  // turns solid in yellow for 4 s (flash.ts). The first read of a page fills nothing.
  const loaded = useRef<{ slug: string; holes: MapReply["holes"] } | null>(null);
  useEffect(() => {
    if (!handle) return;
    const before = loaded.current?.slug === map.brain.slug ? loaded.current.holes : null;
    handle.load(
      placed,
      (dot) => {
        const fact = boundNow.current.get(dot);
        return fact ? { name: fact.short, sub: TRUST_WORD[fact.trust] } : dotName(map, placed, dot);
      },
      before !== null,
    );
    loaded.current = { slug: map.brain.slug, holes: map.holes };
    const found = new Set(newlyFound(before, map.answered ?? []));
    if (found.size > 0)
      handle.flash(
        placed.holes.filter((h) => h.answer && found.has(h.question_code)).map((h) => h.dot),
      );
    setSelected(-1);
    setSheet(false);
    setFilterState(-1);
  }, [handle, placed, map]);

  // Katmanlar and Görünüm reach the drawing within the frame (look.ts paint). Tazelik: from each
  // topic's newest fact; Güven: from its share checked; a selected topic's dots from their facts.
  const byId = useMemo(() => new Map(summed.things.map((t) => [t.id, t])), [summed]);
  const painted = useMemo(
    () => paint(look, placed, byId, coloured, Date.now(), missing),
    [look, placed, byId, coloured, missing],
  );
  useEffect(() => {
    handle?.setLook(layers, painted);
  }, [handle, layers, painted]);

  // The groups panel keeps its room on the left at desk width.
  // The live sites list (R2.2) takes the same room while a round runs.
  const liveOn = live?.reply != null;
  // The round ended (10.8): every motion stops and the live screen gives its place back in 320 ms, then Gruplar.
  const [leaving, setLeaving] = useState<LiveState | null>(null);
  const [ended, setEnded] = useState<number | null>(null);
  useEffect(() => {
    if (ended === null) return;
    const t = setTimeout(() => setEnded(null), ENDED_MS);
    return () => clearTimeout(t);
  }, [ended]);
  const lastLive = useRef<LiveState | undefined>(undefined);
  if (liveOn) lastLive.current = live;
  useEffect(() => {
    if (liveOn) {
      setLeaving(null);
      setEnded(null);
      return;
    }
    const last = lastLive.current;
    lastLive.current = undefined;
    if (!last) return;
    setLeaving(last);
    // Until R5.1's report window: one line in the top line's place for 8 s, with the round's result to open.
    setEnded(last.reply?.round.counts.facts ?? 0);
    // It ends with its animation (onAnimationEnd below); this only covers a browser that never runs it.
    const still =
      typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    const t = setTimeout(() => setLeaving(null), still ? 0 : GIVE_BACK_MS * 6);
    return () => clearTimeout(t);
  }, [liveOn]);
  useEffect(() => {
    if (!handle) return;
    const width = groups.current?.offsetWidth ?? 0;
    handle.setPadLeft((liveOn || !shut) && !narrow() ? width + 16 : 0);
  }, [handle, shut, liveOn]);

  // Where a pop lands (R2.3): its topic's hub as drawn this frame, in its area's colour. A topic not on the Map (new
  // since the Map was read, or folded into an area's rest) lands on its area's first hub, else on the centre.
  const popTarget = useMemo(() => {
    const byTopic = new Map(placed.things.map((t) => [t.id, t]));
    const areaAt = new Map(placed.areas.map((a, i) => [a.code, i]));
    const firstHub = new Map<number, number>();
    for (const t of placed.things) if (!firstHub.has(t.area)) firstHub.set(t.area, t.dot);
    const colours = [1, 2, 3, 4, 5, 6].map((i) => cssToken(`--nw-data-${i}`));
    const rest = cssToken("--nw-grey-5");
    return (topicId: string | null, area: string | null) => {
      if (!handle) return null;
      const thing = topicId ? byTopic.get(topicId) : undefined;
      const a = thing ? thing.area : area ? (areaAt.get(area) ?? -1) : -1;
      const dot = thing ? thing.dot : (firstHub.get(a) ?? 0);
      const p = handle.pointOf(dot);
      if (!p) return null;
      const c = placed.areas[a]?.colour ?? 7;
      return { ...p, colour: c >= 1 && c <= 6 ? (colours[c - 1] as string) : rest };
    };
  }, [handle, placed]);

  // A site pressed in "Okunan siteler" lights its topics. Lit again as its facts come and when the Map loads
  // again (this effect runs after the load above); let go when the live screen leaves, so the Map never stays dim.
  const [litHost, setLitHost] = useState<string | null>(null);
  const liveEvents = live?.events;
  useEffect(() => {
    if (!liveOn) setLitHost(null);
  }, [liveOn]);
  const wasLit = useRef(false);
  useEffect(() => {
    if (!handle) return;
    if (litHost === null || !liveEvents) {
      if (wasLit.current) handle.setLit(null);
      wasLit.current = false;
      return;
    }
    wasLit.current = true;
    const want = new Set(topicsOf(liveEvents, litHost));
    handle.setLit(placed.things.flatMap((t, at) => (want.has(t.id) ? [at] : [])));
  }, [handle, litHost, liveEvents, placed]);

  const select = (dot: number, fly = false) => {
    const d = toCard(dot);
    setSelected(d);
    setSheet(false);
    if (d >= 0) {
      setFilterState(-1);
      const area = placed.dots.area[d] ?? -1;
      if (area >= 0) setOpen(area);
    }
    handle?.select(d, fly);
  };
  // The quick card stands beside its dot, on the emptier side, inside the Map's box (BrainMap's
  // cardAt). Its place is written as SVG attributes of a foreignObject: no inline style.
  const card = useRef<HTMLDivElement>(null);
  const [cardPos, setCardPos] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => {
    if (selected < 0 || sheet || !handle?.cardAt) {
      setCardPos(null);
      return;
    }
    let frame = 0;
    const step = () => {
      // The card's whole height, the part a short room hides by scrolling included, so the
      // card moves up before it starts to scroll.
      const shown = card.current?.querySelector("section");
      const body = shown?.querySelector(":scope > div");
      const h = (shown?.offsetHeight || 240) + (body ? body.scrollHeight - body.clientHeight : 0);
      const p = handle.cardAt(selected, 320, h);
      setCardPos((was) =>
        p && was && Math.abs(was.x - p.x) < 0.5 && Math.abs(was.y - p.y) < 0.5 ? was : p,
      );
      frame = requestAnimationFrame(step);
    };
    step();
    return () => cancelAnimationFrame(frame);
  }, [selected, sheet, handle]);

  // The drawing part reports a tap: show the card of the thing behind the dot.
  useEffect(() => {
    if (selected < 0) return;
    const d = toCard(selected);
    if (d !== selected) handle?.select(d);
    else {
      const area = placed.dots.area[d] ?? -1;
      if (area >= 0) setOpen(area);
    }
  }, [selected, toCard, handle, placed]);

  const setFilter = (area: number) => {
    setFilterState(area);
    setSelected(-1);
    setSheet(false);
    handle?.setFilter(area);
  };

  // Esc lets go of the card.
  useEffect(() => {
    if (selected < 0 || sheet) return;
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSelected(-1);
        handle?.select(-1);
      }
    };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [selected, sheet, handle]);

  // Each thing's index, taken once.
  const indexed = placed.things.map((t, at) => ({ t, at }));
  // R4.3: a listed thing's rows are not facts: they stay out of every bilgi count.
  const listedRows = (code?: string) =>
    map.things
      .filter((t) => t.listed && (code === undefined || t.section_code === code))
      .reduce((s, t) => s + t.claims, 0);
  const countOf = (code: string) =>
    Math.max(0, (map.sections.find((s) => s.code === code)?.claims ?? 0) - listedRows(code));
  const facts = Math.max(0, map.total.claims - listedRows());
  const order = placed.areas
    .map((a, i) => ({ a, i, n: countOf(a.code) }))
    .sort((x, y) => y.n - x.n || x.a.pos - y.a.pos);
  // The kept sums of the reply (under Onlar, forView sums the areas they see): never a list's length.
  const holes = map.total.holes;
  const total = facts + holes || 1;
  // The head's count: every topic, listed or only counted as an area's rest.
  // The read's own count per area when it sends one; else what was placed (listed, plus each area's rest).
  // T8-4 (page 8): the read lists only subgroups; the things it only counts are "aday" (candidates), not konu.
  const counted = map.sections.every((s) => s.things !== undefined);
  const topics = counted
    ? map.things.length
    : indexed.reduce((n, { t }) => n + (t.rest > 0 ? t.rest : 1), 0);
  const candidates = candidatesOf(map);
  // The search: listed topics whose name holds the words, most bilgi first; null while it is empty.
  const words = query.trim().toLocaleLowerCase("tr");
  const found =
    words === ""
      ? null
      : indexed
          .filter(({ t }) => t.rest === 0 && t.name.toLocaleLowerCase("tr").includes(words))
          .sort((x, y) => y.t.claims - x.t.claims)
          .slice(0, 30);
  const focus = alone >= 0 ? alone : selected > 0 ? (placed.dots.area[selected] ?? -1) : -1;
  const selThing = selected > 0 ? (placed.dots.thing[selected] ?? -1) : -1;

  return (
    <div ref={wrap} data-map="" className="relative h-full min-h-0 overflow-hidden bg-night">
      <canvas
        ref={canvas}
        aria-label="Beyin haritası"
        className="absolute inset-0 block size-full cursor-grab touch-none data-[drag]:cursor-grabbing data-[hit]:cursor-pointer"
      />
      <svg
        ref={overlay}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 size-full"
      />
      {failed && (
        <p className="num absolute top-1/2 left-1/2 -translate-1/2 text-grey-6">
          Harita bu tarayıcıda çizilemiyor.
        </p>
      )}

      {ended !== null && !liveOn && !leaving && (
        <div className="pointer-events-none absolute top-4 left-gutter z-10 flex gap-2">
          <div aria-hidden="true" className="w-[232px] flex-none max-[700px]:hidden" />
          <div
            data-live-ended=""
            aria-live="polite"
            className="rise-in pointer-events-auto flex h-10 items-center gap-3 border border-grey-3 bg-night px-3"
          >
            <span className="text-num text-paper">{`Tur bitti · ${ended.toLocaleString("tr-TR")} bilgi`}</span>
            <Button kind="quiet" size="S" label="Sonucu aç" href={`/brains/${slug}/reports`} />
          </div>
        </div>
      )}
      {leaving && !liveOn ? (
        <div
          data-live-leaving=""
          className="live-give-back pointer-events-none absolute inset-0 z-10"
          onAnimationEnd={(e) => {
            if (e.target === e.currentTarget) setLeaving(null);
          }}
        >
          <LiveRound state={leaving} left={groups} lit={null} onLight={() => {}} />
        </div>
      ) : liveOn && live ? (
        <LiveRound
          state={live}
          left={groups}
          lit={litHost}
          onLight={setLitHost}
          target={popTarget}
        />
      ) : (
        <>
          {/* The groups panel: its own piece, areas with dropdowns. */}
          <div
            ref={groups}
            data-shut={shut ? "" : undefined}
            className="absolute top-4 left-gutter z-10 flex max-h-[calc(100%-100px)] w-[232px] flex-col border border-grey-3 bg-grey-1 opacity-[.999] data-[shut]:w-auto max-[700px]:max-h-[60%]"
          >
            <div className="flex items-center gap-2 border-grey-2 py-1.5 pr-1.5 pl-3 not-data-[shut]:border-b in-data-[shut]:p-0">
              {!shut && (
                <label className="flex min-w-0 flex-1 items-center gap-2 text-grey-5">
                  <Search aria-hidden="true" size={14} strokeWidth={1.4} className="flex-none" />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape" && query !== "") {
                        e.stopPropagation();
                        setQuery("");
                      }
                    }}
                    placeholder="Haritada ara"
                    aria-label="Haritada ara"
                    className="min-w-0 flex-1 bg-transparent text-name text-paper outline-none placeholder:text-grey-5"
                  />
                </label>
              )}
              <button
                type="button"
                aria-label="Grupları aç veya kapat"
                title="Grupları aç veya kapat"
                aria-expanded={!shut}
                onClick={() => setShut((s) => !s)}
                className="grid size-7 cursor-pointer place-items-center text-grey-6 hover:bg-grey-2 hover:text-paper"
              >
                <ListFilter size={16} strokeWidth={1.4} />
              </button>
            </div>
            {!shut && (
              <p
                data-map-count=""
                className="num border-grey-2 border-b px-3 py-1 text-lbl text-grey-5"
              >
                {fmt(facts)} bilgi · {fmt(topics)} konu
                {candidates > 0 ? ` · ${fmt(candidates)} aday` : ""} · {fmt(holes)} bilinmeyen
              </p>
            )}
            {!shut && found !== null && (
              <ul aria-label="Arama sonuçları" className="overflow-auto py-1">
                {found.length === 0 && (
                  <li className="px-3 py-1 text-num text-grey-5">Bulunamadı</li>
                )}
                {found.map(({ t, at }) => {
                  const a = placed.areas[t.area];
                  return (
                    <li key={t.id}>
                      <button
                        type="button"
                        aria-pressed={selThing === at}
                        onClick={() => select(t.dot, true)}
                        className="flex w-full cursor-pointer items-center gap-2 py-1 pr-2.5 pl-3 text-num text-grey-6 hover:bg-grey-2 hover:text-paper aria-pressed:bg-grey-2 aria-pressed:text-paper"
                      >
                        <i
                          aria-hidden="true"
                          className={`size-1.5 flex-none ${a ? pick(AREA_BG, a.colour) : ""}`}
                        />
                        <span className="flex-1 truncate text-left">{t.name}</span>
                        <span className="num text-grey-5">{rowCount(t)}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            {!shut && found === null && (
              <ul aria-label="Gruplar" className="overflow-auto py-1">
                {order.map(({ a, i, n }) => {
                  const isOpen = open === i;
                  const mine = indexed.filter(({ t }) => t.area === i);
                  const things = mine
                    .filter(({ t }) => t.rest === 0)
                    .sort((x, y) => y.t.claims - x.t.claims || (x.t.name < y.t.name ? -1 : 1));
                  const restBall = mine.find(({ t }) => t.rest > 0)?.t;
                  const rest = restBall?.rest ?? 0;
                  return (
                    <li key={a.code}>
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        aria-pressed={alone === i}
                        onClick={() => {
                          if (isOpen && alone === i && selected < 0) {
                            setOpen(-1);
                            setFilter(-1);
                          } else {
                            setOpen(i);
                            setFilter(i);
                          }
                        }}
                        className="group flex w-full cursor-pointer items-center gap-2 py-1.5 pr-2.5 pl-1.5 text-name text-grey-6 hover:bg-grey-2 hover:text-paper aria-pressed:bg-grey-2 aria-pressed:text-paper"
                      >
                        <span className="grid size-[18px] place-items-center text-grey-5 transition-transform group-aria-expanded:rotate-90">
                          <ChevronRight size={14} strokeWidth={1.4} />
                        </span>
                        <i
                          aria-hidden="true"
                          className={`size-[9px] flex-none ${pick(AREA_BG, a.colour)}`}
                        />
                        <span className="flex-1 truncate text-left font-medium">{a.name}</span>
                        <span className="num text-grey-5">{fmt(n)}</span>
                      </button>
                      {isOpen && (
                        <ul
                          aria-label={a.name}
                          className="mb-1 ml-3.5 max-h-[216px] overflow-auto border-l border-grey-3"
                        >
                          {things.map(({ t, at }) => (
                            <li key={t.id}>
                              <button
                                type="button"
                                aria-pressed={selThing === at}
                                onClick={() => select(t.dot, true)}
                                className="group flex w-full cursor-pointer items-center gap-2 py-1 pr-2.5 pl-3 text-num text-grey-6 hover:bg-grey-2 hover:text-paper aria-pressed:bg-grey-2 aria-pressed:text-paper"
                              >
                                <i
                                  aria-hidden="true"
                                  className={`size-1.5 flex-none border ${pick(AREA_BORDER, a.colour)} ${selThing === at ? pick(AREA_BG, a.colour) : ""}`}
                                />
                                <span className="flex-1 truncate text-left">{t.name}</span>
                                <span className="num text-grey-5">{rowCount(t)}</span>
                              </button>
                            </li>
                          ))}
                          {rest > 0 && (
                            <li className="num py-1 pr-2.5 pl-3 text-grey-5">
                              ve {fmt(rest)} {restWord(restBall?.name ?? "")} daha
                            </li>
                          )}
                        </ul>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </>
      )}

      {/* The tools, top right: the slow turn, fit or focus, closer, further; then the page's own
          actions. Icons, each with its word on hover (part 12, point 6). */}
      <div className="absolute top-4 right-gutter z-10 flex items-center gap-2">
        {handle && (
          // biome-ignore lint/a11y/useSemanticElements: a row of buttons, not a form group
          <div
            role="group"
            aria-label="Harita araçları"
            className="flex items-center border border-grey-3 bg-night"
          >
            {!reducedMotion() && (
              <Button
                kind="icon"
                label={turning ? "Durdur" : "Döndür"}
                glyph={turning ? Pause : Play}
                onPress={() => {
                  handle.setTurn(!turning);
                  saveTurn(!turning);
                }}
              />
            )}
            <Button
              kind="icon"
              label={selected >= 0 ? "Odakla" : "Sığdır"}
              glyph={selected >= 0 ? Crosshair : Maximize}
              onPress={() => {
                if (selected >= 0) {
                  handle?.focus();
                  return;
                }
                setOpen(-1);
                setFilter(-1);
                handle?.fit();
              }}
            />
            <Button kind="icon" label="Yakınlaş" glyph={ZoomIn} onPress={() => handle?.zoom(0.8)} />
            <Button
              kind="icon"
              label="Uzaklaş"
              glyph={ZoomOut}
              onPress={() => handle?.zoom(1.25)}
            />
            <i aria-hidden="true" className="mx-0.5 h-5 w-px bg-grey-3" />
            <Menu
              label="Görünüm"
              glyph={Eye}
              items={offered.map((value) => ({
                label: COLOURING_WORD[value],
                current: look === value,
                onPick: () => setColouring(value),
              }))}
            />
            <Menu
              label="Katmanlar"
              glyph={LayersIcon}
              items={[
                ...(
                  [
                    ["yok", "Adlar: yok"],
                    ["büyükler", "Adlar: büyükler"],
                    ["hepsi", "Adlar: hepsi"],
                  ] as [Names, string][]
                ).map(([value, label]) => ({
                  label,
                  current: layers.names === value,
                  onPick: () => setLayers({ ...layers, names: value }),
                })),
                // A Brain with no link: the switch is off and cannot be pressed (part 13).
                placed.ties.length === 0
                  ? { label: "Bağ çizgileri", on: false, divider: true, closed: "bağ yok" }
                  : {
                      label: "Bağ çizgileri",
                      on: layers.ties,
                      divider: true,
                      onPick: () => setLayers({ ...layers, ties: !layers.ties }),
                    },
                {
                  label: "Bilinmeyenler",
                  on: layers.holes,
                  onPick: () => setLayers({ ...layers, holes: !layers.holes }),
                },
                {
                  label: "Yalnız konular",
                  on: layers.topicsOnly,
                  onPick: () => setLayers({ ...layers, topicsOnly: !layers.topicsOnly }),
                },
              ]}
            />
          </div>
        )}
        {end}
      </div>

      {selected >= 0 &&
        !sheet &&
        (() => {
          const quick = (
            <div ref={card} className="flex max-h-full">
              <QuickCard
                map={map}
                placed={placed}
                dot={selected}
                fact={bound.get(selected)}
                topic={realTopic ? topicFacts : undefined}
                onSelect={(d) => select(d, true)}
                onClose={() => select(-1)}
                onSheet={() => setSheet(true)}
                view={view}
                topics={topics}
                onArea={(i) => {
                  setShut(false);
                  setOpen(i);
                  setFilter(i);
                }}
              />
            </div>
          );
          // Without a place (no drawing, or the dot out of sight) it stands top right.
          if (!cardPos)
            return (
              <div className="absolute top-14 right-gutter z-20 max-[700px]:top-auto max-[700px]:bottom-[100px] max-[700px]:left-gutter">
                {quick}
              </div>
            );
          return (
            <svg
              aria-hidden="false"
              className="pointer-events-none absolute inset-0 z-20 size-full"
            >
              <title>Seçilenin kartı</title>
              <foreignObject
                x={Math.round(cardPos.x)}
                y={Math.round(cardPos.y)}
                width={320}
                height={Math.max(
                  0,
                  (wrap.current?.clientHeight ?? 0) - Math.round(cardPos.y) - 140,
                )}
              >
                {quick}
              </foreignObject>
            </svg>
          );
        })()}

      {/* Past 300 links, only the strongest are drawn at rest, and the key says so (part 13). */}
      {layers.ties && placed.ties.length > REST_LINKS && (
        <p
          className={`absolute left-gutter z-10 text-num text-grey-5 ${look !== "alan" ? "bottom-[72px]" : "bottom-12"}`}
        >
          {fmt(REST_LINKS)} / {fmt(Math.max(map.total.ties, placed.ties.length))} bağ gösteriliyor
        </p>
      )}

      {/* The key of Güven, Tazelik and Kaynak, over the size chart: what each shade means. */}
      {look === "güven" && (
        <ul
          aria-label="Güven"
          className="absolute bottom-12 left-gutter z-10 flex gap-4 text-num text-grey-5"
        >
          {keyNote ? (
            <li>{keyNote}</li>
          ) : (
            (coloured.size > 0
              ? FACT_TRUST_STEPS
              : TRUST_STEPS.map((word, i) => [i, word] as const).filter(
                  ([i]) => i < 3 || painted?.thing.includes(3),
                )
            ).map(([i, step]) => (
              <li key={step} className="flex items-center gap-1.5">
                <i aria-hidden="true" className={`size-2 ${TRUST_BG[i]}`} />
                {step}
              </li>
            ))
          )}
          {!keyNote && missing.length > 0 && (
            <li className="flex items-center gap-1.5">
              <i aria-hidden="true" className="size-2 bg-grey-4" />
              {NOT_LOADED}
            </li>
          )}
        </ul>
      )}
      {look === "kaynak" && (
        <ul
          aria-label="Kaynak"
          className="absolute bottom-12 left-gutter z-10 flex gap-4 text-num text-grey-5"
        >
          {!realTopic || keyNote ? (
            <li>{keyNote ?? PICK_TOPIC}</li>
          ) : (
            <>
              {SOURCE_STEPS.map((step, i) => (
                <li key={step} className="flex items-center gap-1.5">
                  <i aria-hidden="true" className={`size-2 ${SOURCE_BG[i]}`} />
                  {step}
                </li>
              ))}
              <li className="flex items-center gap-1.5">
                <i aria-hidden="true" className="size-2 border border-grey-6" />
                {NO_SOURCE}
              </li>
              {missing.length > 0 && (
                <li className="flex items-center gap-1.5">
                  <i aria-hidden="true" className="size-2 bg-grey-4" />
                  {NOT_LOADED}
                </li>
              )}
            </>
          )}
        </ul>
      )}
      {look === "tazelik" && (
        <ul
          aria-label="Tazelik"
          className="absolute bottom-12 left-gutter z-10 flex gap-4 text-num text-grey-5"
        >
          {FRESH_STEPS.map((step, i) => (
            <li key={step} className="flex items-center gap-1.5">
              <i aria-hidden="true" className={`size-2 ${FRESH_BG[i]}`} />
              {step}
            </li>
          ))}
        </ul>
      )}

      {/* The size chart under the Map: each area with its count, and Bilinmeyen. The live foot takes its place. */}
      {!liveOn && !leaving && (
        <ul
          aria-label="Büyüklük"
          className="absolute right-gutter bottom-3 left-gutter z-10 flex gap-0.5"
        >
          {order.map(({ a, i, n }) => (
            <li
              key={a.code}
              className={`min-w-0 min-[1100px]:min-w-max basis-0 grow-${Math.max(Math.round((n / total) * 100), 6)}`}
            >
              <button
                type="button"
                title={a.name}
                aria-pressed={focus === i}
                data-dim={focus >= 0 && focus !== i ? "" : undefined}
                onClick={() => {
                  setOpen(i);
                  setFilter(i);
                }}
                className={`group flex h-7 w-full cursor-pointer flex-wrap items-baseline overflow-hidden border-t-[3px] pt-2 text-left text-num leading-4 text-grey-5 transition-colors data-[dim]:border-grey-3 ${pick(AREA_BORDER, a.colour)}`}
              >
                {/* Whole or absent (M7): an empty first item holds the shown line, so a figure with no
                  room wraps away to the hidden second line instead of standing there cut. */}
                <span aria-hidden="true" data-room="" className="h-4 w-0" />
                <b className="num mr-1.5 whitespace-nowrap font-medium text-paper in-data-[dim]:text-grey-5">
                  <span className="group-hover:hidden">{fmt(n)}</span>
                  <span className="hidden group-hover:inline">
                    %{Math.round((n / total) * 100)}
                  </span>
                </b>
                {/* Every area keeps its name (MAP1): the item is never narrower than its figure and its name, so a small or empty share still reads. Under 700 the names go, by design. */}
                <span className="whitespace-nowrap max-[700px]:hidden">{a.name}</span>
              </button>
            </li>
          ))}
          {holes > 0 && (
            <li
              title="Bilinmeyenler haritada içi boş halkalar."
              data-dim={focus >= 0 ? "" : undefined}
              className={`group flex h-7 min-w-0 min-[1100px]:min-w-max basis-0 flex-wrap items-baseline overflow-hidden border-t-[3px] border-dashed border-grey-4 pt-2 text-num leading-4 text-grey-5 data-[dim]:border-grey-3 grow-${Math.max(Math.round((holes / total) * 100), 9)}`}
            >
              <span aria-hidden="true" data-room="" className="h-4 w-0" />
              <b className="num mr-1.5 whitespace-nowrap font-medium text-paper in-data-[dim]:text-grey-5">
                <span className="group-hover:hidden">{fmt(holes)}</span>
                <span className="hidden group-hover:inline">
                  %{Math.round((holes / total) * 100)}
                </span>
              </b>
              <span className="whitespace-nowrap max-[700px]:hidden">Bilinmeyen</span>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
