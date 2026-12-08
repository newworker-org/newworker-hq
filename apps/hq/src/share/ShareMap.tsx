// The Map for the prospect, read only: the drawing of the HQ's Map without its panels. Pointing at
// a dot shows its name and its count, a tap holds the tip, Esc lets go. Nothing opens. Where the
// browser cannot draw it, the areas stand as a list.

import { useEffect, useMemo, useRef, useState } from "react";
import type { MapHandle } from "../map/BrainMap.js";
import { forView, type Placed, place } from "../map/place.js";
import { summarise } from "../map/summarise.js";
import type { MapReply } from "../map/types.js";
import { areaLine, claimsOf, W } from "./words.js";

/** Who a dot is: a thing's name and its count, a hole's label, the centre's brain. */
export function nameOf(brain: string, placed: Placed, dot: number): { name: string; sub: string } {
  if (dot === 0) return { name: brain, sub: "" };
  const hole = placed.dots.hole[dot] ?? -1;
  if (hole >= 0) return { name: placed.holes[hole]?.label ?? "", sub: "" };
  const thing = placed.things[placed.dots.thing[dot] ?? -1];
  return { name: thing?.name ?? "", sub: thing ? claimsOf(thing.claims) : "" };
}

export function ShareMap({ map }: { map: MapReply }) {
  const view = useMemo(() => forView(map, "their"), [map]);
  // Placing a large Brain takes a moment: the words are on the screen before it starts.
  const [placed, setPlaced] = useState<Placed | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setPlaced(place(summarise(view))), 0);
    return () => clearTimeout(timer);
  }, [view]);
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const overlay = useRef<SVGSVGElement>(null);
  const handle = useRef<MapHandle | null>(null);
  const [failed, setFailed] = useState(false);
  const brain = view.brain.name;

  useEffect(() => {
    let alive = true;
    const c = canvas.current;
    const w = wrap.current;
    const o = overlay.current;
    if (!c || !w || !o) return;
    import("../map/BrainMap.js")
      .then((m) => {
        if (!alive) return;
        try {
          handle.current = m.createBrainMap(c, w, o, { select: () => {}, turn: () => {} });
        } catch {
          setFailed(true);
        }
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
      handle.current?.destroy();
      handle.current = null;
    };
  }, []);

  // The drawing is told what stands on it, once it exists and whenever the Map changes.
  useEffect(() => {
    if (failed || !placed) return;
    const tell = () => handle.current?.load(placed, (dot) => nameOf(brain, placed, dot));
    tell();
    // The drawing part may arrive after the first run: ask again when it is there.
    const timer = setInterval(() => {
      if (handle.current) {
        tell();
        clearInterval(timer);
      }
    }, 100);
    return () => clearInterval(timer);
  }, [placed, brain, failed]);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") handle.current?.select(-1);
    };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, []);

  if (failed) {
    return (
      <div>
        <p className="mb-3 text-name text-grey-6">{W.mapFailed}</p>
        <ul aria-label={W.map}>
          {view.sections.map((s) => (
            <li key={s.code} className="border-b border-grey-2 py-2 text-name text-paper">
              {areaLine(
                s.name,
                s.things ??
                  view.things.reduce((n, t) => n + (t.section_code === s.code ? 1 : 0), 0),
                s.claims,
              )}
            </li>
          ))}
        </ul>
      </div>
    );
  }

  return (
    <div
      ref={wrap}
      className="relative h-[min(62vh,560px)] min-h-[320px] overflow-hidden border border-grey-2 bg-night"
    >
      <canvas
        ref={canvas}
        aria-label={W.map}
        className="absolute inset-0 block size-full cursor-grab touch-none data-[drag]:cursor-grabbing data-[hit]:cursor-pointer"
      />
      <svg
        ref={overlay}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 size-full"
      />
    </div>
  );
}
