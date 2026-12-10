// The Map of one Brain, as the approved frame (round 3) shows it: the 3D Map filling the middle,
// the groups panel on the left (areas with dropdowns; a thing is a subgroup; it shuts to one
// square), the size chart under the Map with Boşluk, and the card of the dot you pick (name,
// area, bilgi count, ties, Sor). The drawing part (BrainMap.ts, three.js) is loaded with import()
// after the page shows, so the first screen stays light.

import {
  ChevronRight,
  Crosshair,
  Eye,
  Layers as LayersIcon,
  ListFilter,
  Maximize,
  MessageSquare,
  PanelRightOpen,
  Pause,
  Play,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAsk } from "../ask/store.js";
import { usePanel } from "../shell/panel.js";
import { Button } from "../ui/parts/Button.js";
import { Menu } from "../ui/parts/Menu.js";
import type { MapHandle } from "./BrainMap.js";
import { AREA_BG, AREA_BORDER, pick } from "./colours.js";
import {
  type Colouring,
  FRESH_BG,
  FRESH_STEPS,
  freshness,
  type Layers,
  type Names,
  saveColouring,
  savedColouring,
  savedLayers,
  saveLayers,
} from "./look.js";
import { forView, type Placed, place } from "./place.js";
import { summarise } from "./summarise.js";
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

/** Who a dot is, for the tip and the card. */
export function dotName(map: MapReply, placed: Placed, dot: number): { name: string; sub: string } {
  if (dot === 0) return { name: map.brain.name, sub: "" };
  const hole = placed.dots.hole[dot] ?? -1;
  const area = placed.areas[placed.dots.area[dot] ?? -1];
  if (hole >= 0)
    return { name: placed.holes[hole]?.label ?? "", sub: `${area?.name ?? ""} · Boşluk` };
  const thing = placed.things[placed.dots.thing[dot] ?? -1];
  return { name: thing?.name ?? "", sub: area?.name ?? "" };
}

type Props = {
  map: MapReply;
  view: MapView;
  /** Sits at the end of the row of tools (the page's one action). */
  end?: ReactNode;
};

export function BrainMapView({ map: whole, view, end }: Props) {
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
  // The thing sheet is open for the selected thing: the card gives way, the dot stays selected.
  const [sheet, setSheet] = useState(false);
  const [turning, setTurning] = useState(() => !reducedMotion() && turnSaved());
  const [layers, setLayersState] = useState<Layers>(savedLayers);
  const [colouring, setColouringState] = useState<Colouring>(savedColouring);
  const setLayers = (next: Layers) => {
    setLayersState(next);
    saveLayers(next);
  };
  const setColouring = (next: Colouring) => {
    setColouringState(next);
    saveColouring(next);
  };

  // A bilgi dot stands for its thing: the card is the thing's. (call)
  const toCard = useCallback(
    (dot: number) => {
      if (dot < 0) return -1;
      if ((placed.dots.hole[dot] ?? -1) >= 0) return dot;
      if (placed.dots.level[dot] === 2 && (placed.dots.thing[dot] ?? -1) >= 0) {
        return placed.things[placed.dots.thing[dot] ?? 0]?.dot ?? dot;
      }
      return dot;
    },
    [placed],
  );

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

  useEffect(() => {
    handle?.load(placed, (dot) => dotName(map, placed, dot));
    setSelected(-1);
    setSheet(false);
    setFilterState(-1);
  }, [handle, placed, map]);

  // Katmanlar and Görünüm reach the drawing within the frame. Tazelik: each placed thing's step,
  // from its topic's newest fact (the Map read's latest_at; a rest ball takes the newest of its own).
  useEffect(() => {
    if (!handle) return;
    let fresh: number[] | null = null;
    if (colouring === "tazelik") {
      const latest = new Map(summed.things.map((t) => [t.id, t.latest_at]));
      const now = Date.now();
      fresh = placed.things.map((t) => freshness(latest.get(t.id), now));
    }
    handle.setLook(layers, fresh);
  }, [handle, placed, summed, layers, colouring]);

  // The groups panel keeps its room on the left at desk width.
  useEffect(() => {
    if (!handle) return;
    const width = groups.current?.offsetWidth ?? 0;
    handle.setPadLeft(!shut && !narrow() ? width + 16 : 0);
  }, [handle, shut]);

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
  const countOf = (code: string) => map.sections.find((s) => s.code === code)?.claims ?? 0;
  const order = placed.areas
    .map((a, i) => ({ a, i, n: countOf(a.code) }))
    .sort((x, y) => y.n - x.n || x.a.pos - y.a.pos);
  // The kept sums of the reply (under Onlar, forView sums the areas they see): never a list's length.
  const holes = map.total.holes;
  const total = map.total.claims + holes || 1;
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

      {/* The groups panel: its own piece, areas with dropdowns. */}
      <div
        ref={groups}
        data-shut={shut ? "" : undefined}
        className="absolute top-4 left-gutter z-10 flex max-h-[calc(100%-100px)] w-[232px] flex-col border border-grey-3 bg-grey-1 opacity-[.999] data-[shut]:w-auto max-[700px]:max-h-[60%]"
      >
        <div className="flex items-center gap-2 border-grey-2 py-1.5 pr-1.5 pl-3 not-data-[shut]:border-b in-data-[shut]:p-0">
          {!shut && <span className="lbl flex-1 text-grey-5">Gruplar</span>}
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
          <ul aria-label="Gruplar" className="overflow-auto py-1">
            {order.map(({ a, i, n }) => {
              const isOpen = open === i;
              const mine = indexed.filter(({ t }) => t.area === i);
              const things = mine
                .filter(({ t }) => t.rest === 0)
                .sort((x, y) => y.t.claims - x.t.claims || (x.t.name < y.t.name ? -1 : 1));
              const rest = mine.find(({ t }) => t.rest > 0)?.t.rest ?? 0;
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
                            <span className="num text-grey-5">
                              {t.claims ? fmt(t.claims) : "boş"}
                            </span>
                          </button>
                        </li>
                      ))}
                      {rest > 0 && (
                        <li className="num py-1 pr-2.5 pl-3 text-grey-5">
                          ve {fmt(rest)} alt grup daha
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
              items={(
                [
                  ["alan", "Alan"],
                  ["tazelik", "Tazelik"],
                ] as const
              ).map(([value, label]) => ({
                label,
                current: colouring === value,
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
                {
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

      {selected >= 0 && !sheet && (
        <DotCard
          map={map}
          placed={placed}
          dot={selected}
          onSelect={(d) => select(d, true)}
          onClose={() => select(-1)}
          onSheet={() => setSheet(true)}
          onArea={(i) => {
            setShut(false);
            setOpen(i);
            setFilter(i);
          }}
        />
      )}

      {/* Tazelik's key, over the size chart: what each shade means. */}
      {colouring === "tazelik" && (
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

      {/* The size chart under the Map: each area with its count, and Boşluk. */}
      <ul
        aria-label="Büyüklük"
        className="absolute right-gutter bottom-3 left-gutter z-10 flex gap-0.5"
      >
        {order.map(({ a, i, n }) => (
          <li
            key={a.code}
            className={`min-w-0 basis-0 grow-${Math.max(Math.round((n / total) * 100), 6)}`}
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
              className={`group flex h-6 w-full cursor-pointer flex-wrap items-baseline overflow-hidden border-t-[3px] pt-2 text-left text-num leading-4 text-grey-5 transition-colors data-[dim]:border-grey-3 ${pick(AREA_BORDER, a.colour)}`}
            >
              {/* Whole or absent (M7): an empty first item holds the shown line, so a figure with no
                  room wraps away to the hidden second line instead of standing there cut. */}
              <span aria-hidden="true" data-room="" className="h-4 w-0" />
              <b className="num mr-1.5 whitespace-nowrap font-medium text-paper in-data-[dim]:text-grey-5">
                <span className="group-hover:hidden">{fmt(n)}</span>
                <span className="hidden group-hover:inline">%{Math.round((n / total) * 100)}</span>
              </b>
              {/* Whole or absent (M7): a name with no room wraps to a second line the bar does not show. */}
              <span className="whitespace-nowrap max-[700px]:hidden">{a.name}</span>
            </button>
          </li>
        ))}
        {holes > 0 && (
          <li
            title="Boşluklar haritada içi boş halkalar."
            data-dim={focus >= 0 ? "" : undefined}
            className={`group flex h-6 min-w-0 basis-0 flex-wrap items-baseline overflow-hidden border-t-[3px] border-dashed border-grey-4 pt-2 text-num leading-4 text-grey-5 data-[dim]:border-grey-3 grow-${Math.max(Math.round((holes / total) * 100), 6)}`}
          >
            <span aria-hidden="true" data-room="" className="h-4 w-0" />
            <b className="num mr-1.5 whitespace-nowrap font-medium text-paper in-data-[dim]:text-grey-5">
              <span className="group-hover:hidden">{fmt(holes)}</span>
              <span className="hidden group-hover:inline">
                %{Math.round((holes / total) * 100)}
              </span>
            </b>
            <span className="whitespace-nowrap max-[700px]:hidden">Boşluk</span>
          </li>
        )}
      </ul>
    </div>
  );
}

/** The card of one dot: name, area, bilgi count, ties, and Sor. */
function DotCard({
  map,
  placed,
  dot,
  onSelect,
  onClose,
  onSheet,
  onArea,
}: {
  map: MapReply;
  placed: Placed;
  dot: number;
  onSelect(dot: number): void;
  onClose(): void;
  onSheet(): void;
  onArea(area: number): void;
}) {
  const ask = useAsk();
  const panel = usePanel();
  const { name, sub } = dotName(map, placed, dot);
  const areaIndex = placed.dots.area[dot] ?? -1;
  const area = placed.areas[areaIndex];
  const hole = (placed.dots.hole[dot] ?? -1) >= 0;
  const ti = placed.dots.thing[dot] ?? -1;
  const thing = ti >= 0 && !hole ? placed.things[ti] : undefined;

  const rest = thing && thing.rest > 0 ? thing : undefined;

  const tied =
    thing && !rest
      ? placed.ties
          .filter((t) => t.a === ti || t.b === ti)
          .map((t) => ({ other: placed.things[t.a === ti ? t.b : t.a], n: t.n }))
          .filter((x): x is { other: Placed["things"][number]; n: number } => x.other !== undefined)
          .sort((x, y) => y.n - x.n || y.other.claims - x.other.claims)
          .slice(0, 8)
      : [];

  const sor = () => {
    // The existing Ask, with the thing's name in the field. Nothing is sent until the person sends it.
    ask.chooseBrain(map.brain.slug);
    ask.setDraft(`${name} hakkında ne biliyoruz?`);
    panel.open("conversation", { text: "" });
  };

  return (
    <section
      aria-label={name}
      className="absolute top-14 right-gutter z-20 flex max-h-[calc(100%-150px)] w-[270px] flex-col border border-grey-3 bg-grey-1 opacity-[.999] max-[700px]:top-auto max-[700px]:bottom-[100px] max-[700px]:left-gutter max-[700px]:max-h-[46%] max-[700px]:w-auto"
    >
      <header className="flex items-start gap-2.5 border-b border-grey-2 py-3 pr-2 pl-3.5">
        <i
          aria-hidden="true"
          className={`mt-1.5 size-2.5 flex-none ${area ? pick(AREA_BG, area.colour) : "bg-paper"}`}
        />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-head font-medium">{name}</h2>
          {sub && <p className="text-num text-grey-5">{sub}</p>}
        </div>
        <button
          type="button"
          aria-label="Kapat"
          title="Kapat"
          onClick={onClose}
          className="grid size-7 cursor-pointer place-items-center text-grey-6 hover:bg-grey-2 hover:text-paper"
        >
          <X size={16} strokeWidth={1.4} />
        </button>
      </header>
      <div className="overflow-auto px-3.5 py-3">
        <p className="mb-3 text-name text-grey-6">
          {dot === 0 ? (
            <>
              <b className="num font-medium text-paper">{fmt(placed.areas.length)}</b> grup,{" "}
              <b className="num font-medium text-paper">{fmt(map.things.length)}</b> alt grup.
            </>
          ) : rest ? (
            <>
              Bu alanda <b className="num font-medium text-paper">{fmt(rest.rest)}</b> alt grup daha
              var, toplam <b className="num font-medium text-paper">{fmt(rest.claims)}</b> bilgi.
            </>
          ) : hole ? (
            "Bu yer henüz boş."
          ) : thing && thing.claims > 0 ? (
            <>
              <b className="num font-medium text-paper">{fmt(thing.claims)}</b> bilgi
            </>
          ) : (
            "Henüz bilgi yok."
          )}
        </p>
        {tied.length > 0 && (
          <>
            <h3 className="lbl text-grey-5">Bağlı olduğu</h3>
            <ul className="mt-1">
              {tied.map(({ other, n }) => (
                <li key={other.id}>
                  <button
                    type="button"
                    onClick={() => onSelect(other.dot)}
                    className="group flex w-full cursor-pointer items-center gap-2.5 py-1 text-name"
                  >
                    <i
                      aria-hidden="true"
                      className={`size-2 flex-none ${pick(AREA_BG, placed.areas[other.area]?.colour ?? 1)}`}
                    />
                    <span className="flex-1 truncate text-left group-hover:underline">
                      {other.name}
                    </span>
                    <span className="num text-grey-5">{fmt(n)} bağ</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
      {rest && (
        <footer className="flex gap-1 border-t border-grey-2 px-2 py-1.5">
          <button
            type="button"
            onClick={() => onArea(areaIndex)}
            className="flex h-[30px] cursor-pointer items-center gap-1.5 border border-grey-3 px-2.5 text-num text-grey-6 hover:bg-grey-2 hover:text-paper"
          >
            Alanı göster
          </button>
        </footer>
      )}
      {!hole && !rest && (
        <footer className="flex gap-1 border-t border-grey-2 px-2 py-1.5">
          {thing && (
            <button
              type="button"
              onClick={() => {
                panel.open("thing", { slug: map.brain.slug, id: thing.id, name: thing.name });
                onSheet();
              }}
              className="flex h-[30px] cursor-pointer items-center gap-1.5 border border-grey-3 px-2.5 text-num text-grey-6 hover:bg-grey-2 hover:text-paper"
            >
              <PanelRightOpen size={16} strokeWidth={1.4} />
              Aç
            </button>
          )}
          <button
            type="button"
            onClick={sor}
            className="flex h-[30px] cursor-pointer items-center gap-1.5 border border-grey-3 px-2.5 text-num text-grey-6 hover:bg-grey-2 hover:text-paper"
          >
            <MessageSquare size={16} strokeWidth={1.4} />
            Sor
          </button>
        </footer>
      )}
    </section>
  );
}
