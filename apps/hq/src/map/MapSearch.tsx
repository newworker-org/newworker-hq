// The Map's search and its content area (F1.m, SPEC B6). Floats over the Map, top left, 24 from the
// edges; the Map never moves or resizes for it. A field and a list button; under the field the
// Brain's own counts; under both the content area, which opens downward in 180.
//   Alanlar   the areas as rows of 40 (colour, name, count, a 2 px share bar); a press opens an area to
//             its konular (rows of 32). Pointing lights it on the Map. A press on a konu turns the Map to it.
//   Results   typing: "Konular N", the top five and "Hepsi N". The Map's data holds no bilgi sentences and
//             no file names, so "Bilgiler" and "Dosyalar" are not drawn (a gap, listed in the report).
//   Keys      ↑ ↓ move a mark, Enter opens it, Esc puts the whole Map back (search, card, area, look, view).
//   Pointing  lights a row's area or topic on the Map for as long as the pointer stays; only a press moves the view.
// Only what the Map's data already holds in the browser is searched; no endpoint is called.

import { ChevronDown, List, Search, X } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { AREA_BG, AREA_FILL, pick } from "./colours.js";
import type { Placed } from "./place.js";
import { restWord } from "./summarise.js";

const fmt = (n: number) => n.toLocaleString("tr-TR");
/** The most rows a group shows before "Hepsi". */
export const TOP = 5;

export type Light = { area: number } | { thing: number } | null;

export type AreaRow = { a: Placed["areas"][number]; i: number; n: number };
export type ThingRow = { t: Placed["things"][number]; at: number };

type Row =
  | { key: string; kind: "area"; i: number }
  | { key: string; kind: "konu"; at: number; dot: number }
  | { key: string; kind: "hepsi" }
  | { key: string; kind: "sor" };

/** The listed topics whose name holds the words, most bilgi first. */
export function findTopics(things: readonly ThingRow[], query: string): ThingRow[] {
  const words = query.trim().toLocaleLowerCase("tr");
  if (words === "") return [];
  return things
    .filter(({ t }) => t.rest === 0 && t.name.toLocaleLowerCase("tr").includes(words))
    .sort((x, y) => y.t.claims - x.t.claims || (x.t.name < y.t.name ? -1 : 1));
}

type Props = {
  placed: Placed;
  order: readonly AreaRow[];
  indexed: readonly ThingRow[];
  total: number;
  counts: { claims: number; topics: number; candidates: number; holes: number };
  /** The area open in the list (-1 none), and the topic and area the Map has chosen. */
  openArea: number;
  selThing: number;
  alone: number;
  shut: boolean;
  setShut: (shut: boolean) => void;
  onArea: (i: number) => void;
  onTopic: (dot: number) => void;
  /** Pointing: the Map lights it and greys the rest; null lets go. */
  onLight: (light: Light) => void;
  /** "Beyne sor": opens Sor with the words. */
  onAsk: (text: string) => void;
  /** Grows each time Esc puts the Map back: the field empties and the list closes. */
  cleared?: number;
  /** Esc in the field or the list: the whole Map goes back as it opens. */
  onEscape?: () => void;
  /** For the bench: the words and the mark a state starts with. */
  initial?: { query?: string; mark?: number };
  /** The box that holds the panel, read by the Map's frame. */
  boxRef?: React.RefObject<HTMLDivElement | null>;
};

export function MapSearch(p: Props) {
  const { shut, setShut } = p;
  const [query, setQuery] = useState(p.initial?.query ?? "");
  const [all, setAll] = useState(false);
  const [mark, setMark] = useState(p.initial?.mark ?? -1);
  const input = useRef<HTMLInputElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const typing = query.trim() !== "";
  const found = findTopics(p.indexed, query);
  const shown = all ? found : found.slice(0, TOP);

  const areaThings = (i: number) =>
    p.indexed
      .filter(({ t }) => t.area === i && t.rest === 0)
      .sort((x, y) => y.t.claims - x.t.claims || (x.t.name < y.t.name ? -1 : 1));

  // The rows a key can reach, in the order they stand.
  const rows: Row[] = [];
  if (typing) {
    for (const { t, at } of shown) rows.push({ key: `k${t.id}`, kind: "konu", at, dot: t.dot });
    if (!all && found.length > TOP) rows.push({ key: "hepsi", kind: "hepsi" });
    if (found.length === 0) rows.push({ key: "sor", kind: "sor" });
  } else {
    for (const { i } of p.order) {
      rows.push({ key: `a${i}`, kind: "area", i });
      if (p.openArea === i)
        for (const { t, at } of areaThings(i))
          rows.push({ key: `k${t.id}`, kind: "konu", at, dot: t.dot });
    }
  }

  // Esc on the Map: the field and its list start again.
  const cleared = useRef(p.cleared);
  useEffect(() => {
    if (cleared.current === p.cleared) return;
    cleared.current = p.cleared;
    setQuery("");
    setAll(false);
    setMark(-1);
  }, [p.cleared]);

  // A new search starts at its first row; a page's own press moves the mark away.
  const wasQuery = useRef(query);
  useEffect(() => {
    if (wasQuery.current === query) return;
    wasQuery.current = query;
    setAll(false);
    setMark(-1);
  }, [query]);
  useEffect(() => {
    if (mark < 0) return;
    scroll.current?.querySelector("[data-mark]")?.scrollIntoView?.({ block: "nearest" });
  }, [mark]);
  // The area shutting under the pointer sends no "leave": let go of the light then.
  const lit = useRef(false);
  const light = (at: Light) => {
    lit.current = at !== null;
    p.onLight(at);
  };
  useEffect(() => {
    if (shut && lit.current) {
      lit.current = false;
      p.onLight(null);
    }
  }, [shut, p.onLight]);

  const open = !shut;
  const run = (row: Row) => {
    if (row.kind === "area") p.onArea(row.i);
    else if (row.kind === "konu") p.onTopic(row.dot);
    else if (row.kind === "hepsi") setAll(true);
    else p.onAsk(query.trim());
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      if (p.onEscape) {
        // One Esc puts the whole Map back (his word of 14 Dec), from the field as from anywhere on the Map.
        e.preventDefault();
        p.onEscape();
      } else if (query !== "") setQuery("");
      else if (open) setShut(true);
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (rows.length === 0) return;
      e.preventDefault();
      if (!open) setShut(false);
      const step = e.key === "ArrowDown" ? 1 : -1;
      setMark((m) =>
        m < 0 ? (step > 0 ? 0 : rows.length - 1) : (m + step + rows.length) % rows.length,
      );
    } else if (e.key === "Enter") {
      const row = rows[mark];
      if (row) {
        e.preventDefault();
        run(row);
      } else if (typing && found.length === 0) {
        e.preventDefault();
        p.onAsk(query.trim());
      }
    }
  };

  const rowCls = (on: boolean, chosen = false) =>
    `relative flex w-full cursor-pointer items-center gap-3 px-3 text-left text-grey-6 hover:bg-grey-2 hover:text-paper active:bg-grey-3 ${
      on ? "bg-grey-2 text-paper" : ""
    } ${chosen ? "text-paper before:absolute before:inset-y-0 before:left-0 before:w-0.5 before:bg-paper" : ""}`;
  const at = (kind: Row["kind"], key: string) =>
    rows.findIndex((r) => r.key === key && r.kind === kind);

  const konuRow = (t: Placed["things"][number], thing: number, sub: boolean) => {
    const a = p.placed.areas[t.area];
    const i = at("konu", `k${t.id}`);
    return (
      <li key={t.id}>
        <button
          type="button"
          data-konu=""
          data-mark={mark === i ? "" : undefined}
          aria-pressed={p.selThing === thing}
          onClick={() => p.onTopic(t.dot)}
          onPointerEnter={() => light({ thing })}
          onPointerLeave={() => light(null)}
          className={`${rowCls(mark === i, p.selThing === thing)} h-8 text-name ${sub ? "pl-[34px]" : ""}`}
        >
          {t.claims > 0 ? (
            <i
              aria-hidden="true"
              className={`size-2.5 flex-none ${a ? pick(AREA_BG, a.colour) : "bg-grey-5"}`}
            />
          ) : (
            <i
              aria-hidden="true"
              data-unknown=""
              className="size-2.5 flex-none border border-grey-5"
            />
          )}
          <span className="min-w-0 flex-1 truncate">{t.name}</span>
          <span className="num flex-none text-lbl text-grey-5">
            {t.claims ? fmt(t.claims) : "boş"}
          </span>
        </button>
      </li>
    );
  };

  let body: ReactNode;
  if (typing) {
    body =
      found.length === 0 ? (
        <div data-none="">
          <div className="px-3 pt-4 pb-2">
            <p className="text-body text-grey-6">Bulunamadı.</p>
          </div>
          <button
            type="button"
            data-sor=""
            data-mark={mark === 0 ? "" : undefined}
            onClick={() => p.onAsk(query.trim())}
            className={`${rowCls(mark === 0)} h-10 border-grey-2 border-t text-body text-paper`}
          >
            <span className="min-w-0 flex-1 truncate">{`Beyne sor: “${query.trim()}”`}</span>
          </button>
        </div>
      ) : (
        <section aria-label="Konular">
          <div className="sticky top-0 z-[1] flex h-8 items-center gap-2 border-grey-2 border-b bg-grey-1 px-3 text-lbl text-grey-5">
            {all && (
              <button
                type="button"
                onClick={() => setAll(false)}
                className="-ml-2 h-6 cursor-pointer px-2 text-body font-medium text-grey-6 hover:bg-grey-2 hover:text-paper"
              >
                Geri
              </button>
            )}
            <span>Konular</span>
            <span className="num text-grey-6">{fmt(found.length)}</span>
          </div>
          <ul aria-label="Arama sonuçları">
            {shown.map(({ t, at: thing }) => konuRow(t, thing, false))}
          </ul>
          {!all && found.length > TOP && (
            <button
              type="button"
              data-mark={mark === rows.length - 1 ? "" : undefined}
              onClick={() => setAll(true)}
              className={`${rowCls(mark === rows.length - 1)} h-8 text-lbl text-grey-5 hover:text-paper`}
            >
              {`Hepsi ${fmt(found.length)}`}
            </button>
          )}
        </section>
      );
  } else {
    body = (
      <ul aria-label="Gruplar">
        {p.order.map(({ a, i, n }) => {
          const isOpen = p.openArea === i;
          const row = at("area", `a${i}`);
          const mine = p.indexed.filter(({ t }) => t.area === i);
          const restBall = mine.find(({ t }) => t.rest > 0)?.t;
          const rest = restBall?.rest ?? 0;
          return (
            <li key={a.code}>
              <button
                type="button"
                data-area=""
                data-mark={mark === row ? "" : undefined}
                aria-expanded={isOpen}
                aria-pressed={p.alone === i}
                onClick={() => p.onArea(i)}
                onPointerEnter={() => light({ area: i })}
                onPointerLeave={() => light(null)}
                className={`${rowCls(mark === row, p.alone === i)} h-10 text-name aria-expanded:text-paper`}
              >
                <i aria-hidden="true" className={`size-2.5 flex-none ${pick(AREA_BG, a.colour)}`} />
                <span className="min-w-0 flex-1 truncate font-medium">{a.name}</span>
                <span className="num flex-none text-body text-grey-5">{fmt(n)}</span>
                <ChevronDown
                  aria-hidden="true"
                  size={14}
                  strokeWidth={1.4}
                  className={`-mr-1 flex-none text-grey-4 ${isOpen ? "rotate-180" : ""}`}
                />
                <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-px bg-grey-2" />
                <svg
                  aria-hidden="true"
                  data-share=""
                  className="pointer-events-none absolute bottom-0 left-0 h-0.5 w-full"
                >
                  <rect
                    width={`${Math.round((n / p.total) * 100)}%`}
                    height="2"
                    className={pick(AREA_FILL, a.colour)}
                  />
                </svg>
              </button>
              {isOpen && (
                <ul aria-label={a.name}>
                  {areaThings(i).map(({ t, at: thing }) => konuRow(t, thing, true))}
                  {rest > 0 && (
                    <li className="num flex h-8 items-center pl-[34px] text-lbl text-grey-5">
                      ve {fmt(rest)} {restWord(restBall?.name ?? "")} daha
                    </li>
                  )}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    );
  }

  const c = p.counts;
  return (
    <div
      ref={p.boxRef}
      data-map-search=""
      className="pointer-events-none absolute top-6 bottom-[68px] left-6 z-10 flex w-80 flex-col min-[2200px]:w-[400px] max-[700px]:right-6 max-[700px]:w-auto"
    >
      <div className="pointer-events-auto flex h-10 flex-none border border-grey-3 bg-grey-1 focus-within:has-[input:focus]:border-paper">
        <label className="flex min-w-0 flex-1 cursor-text items-center gap-2 pr-1 pl-3 text-grey-5">
          <Search aria-hidden="true" size={14} strokeWidth={1.4} className="flex-none" />
          <input
            ref={input}
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              if (shut) setShut(false);
            }}
            onFocus={() => {
              if (query === "") setShut(false);
            }}
            onKeyDown={onKey}
            placeholder="Haritada ara"
            aria-label="Haritada ara"
            autoComplete="off"
            className="h-full min-w-0 flex-1 bg-transparent text-body text-paper outline-none [&::-webkit-search-cancel-button]:hidden placeholder:text-grey-5"
          />
          {query !== "" && (
            <button
              type="button"
              aria-label="Aramayı boşalt"
              onClick={() => {
                setQuery("");
                input.current?.focus();
              }}
              className="grid size-6 flex-none cursor-pointer place-items-center text-grey-5 hover:bg-grey-2 hover:text-paper"
            >
              <X size={14} strokeWidth={1.4} />
            </button>
          )}
        </label>
        <button
          type="button"
          aria-label="Alanlar"
          title="Alanlar"
          aria-expanded={open}
          onClick={() => setShut(!shut)}
          className="grid w-[39px] flex-none cursor-pointer place-items-center border-grey-3 border-l text-grey-6 hover:bg-grey-2 hover:text-paper active:bg-grey-3 aria-expanded:bg-grey-3 aria-expanded:text-paper"
        >
          <List size={16} strokeWidth={1.4} />
        </button>
      </div>
      {!open && (
        <p
          data-map-count=""
          className="num pointer-events-none mt-3 flex-none self-start bg-night py-0.5 text-lbl text-grey-5"
        >
          {[
            c.claims > 0 ? `${fmt(c.claims)} bilgi` : "",
            c.topics > 0 ? `${fmt(c.topics)} konu` : "",
            c.candidates > 0 ? `${fmt(c.candidates)} aday` : "",
            c.holes > 0 ? `${fmt(c.holes)} bilinmeyen` : "",
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      )}
      {open && (
        <div
          data-area-open=""
          className="drop-in pointer-events-auto mt-2 flex min-h-0 flex-col border border-grey-3 bg-grey-1"
        >
          <div
            ref={scroll}
            className="min-h-0 overflow-auto overscroll-contain [scrollbar-color:var(--color-grey-3)_transparent] [scrollbar-width:thin]"
          >
            {body}
          </div>
        </div>
      )}
    </div>
  );
}
