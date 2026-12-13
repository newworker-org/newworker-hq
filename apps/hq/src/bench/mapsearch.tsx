// The Map's search and content area on the bench (F1.m): at rest, Alanlar open, an area opened, typing
// with results, a row marked, nothing found. Over a dark stand-in for the Map; sample names only.

import { useState } from "react";
import { type AreaRow, MapSearch, type ThingRow } from "../map/MapSearch.js";
import { place } from "../map/place.js";
import type { MapReply } from "../map/types.js";

export const MAPSEARCH_STATES = ["rest", "alanlar", "alan", "yazma", "isaret", "yok"] as const;
export type MapSearchState = (typeof MAPSEARCH_STATES)[number];

// An invented Map, small, written here: the app's own sample never goes into a production build.
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const AREAS: [string, string, string, string[]][] = [
  [
    "M",
    "Pazar",
    "data-3",
    ["Örnek Kimya", "Örnek Gıda", "Örnek Enerji", "Örnek Yapı", "Örnek Lojistik", "Örnek Mobilya"],
  ],
  ["T", "Teklifler", "data-1", ["Örnek Sunum", "Örnek Sözleşme taslağı", "Örnek Fiyat listesi"]],
  ["O", "Operasyon", "data-4", ["Örnek Sevkiyat", "Örnek Depo"]],
];
let seq = 0;
const sampleMap: MapReply = {
  brain: { slug: "ornek-danismanlik", name: "Örnek Danışmanlık", kind: "company", phase: null },
  sections: AREAS.map(([code, name, color, names], pos) => ({
    code,
    name,
    pos: pos + 1,
    us_only: false,
    color,
    claims: names.reduce((n, _, k) => n + 300 - k * 40, 0),
    holes: 2,
  })),
  things: AREAS.flatMap(([code, , , names]) =>
    names.map((name, k) => ({
      id: uuid(++seq),
      name,
      section_code: code,
      kind: "company",
      claims: 300 - k * 40,
      latest_at: null,
    })),
  ),
  ties: [],
  holes: [],
  total: { claims: 4000, ties: 0, holes: 6 },
};
const placed = place(sampleMap);
const indexed: ThingRow[] = placed.things.map((t, at) => ({ t, at }));
const order: AreaRow[] = placed.areas
  .map((a, i) => ({ a, i, n: sampleMap.sections.find((s) => s.code === a.code)?.claims ?? 0 }))
  .sort((x, y) => y.n - x.n);

export function MapSearchSample({ state, wide }: { state: MapSearchState; wide: boolean }) {
  const [shut, setShut] = useState(state === "rest");
  const [openArea, setOpen] = useState(state === "alan" ? (order[0]?.i ?? -1) : -1);
  const initial =
    state === "yazma"
      ? { query: "Örnek" }
      : state === "isaret"
        ? { query: "Örnek", mark: 1 }
        : state === "yok"
          ? { query: "Örnek Yok" }
          : {};
  return (
    <div
      data-mapsearch-sample={state}
      className={`relative border border-grey-3 bg-night ${wide ? "h-[760px] w-[1040px]" : "h-[560px] w-[760px]"}`}
    >
      <MapSearch
        placed={placed}
        order={order}
        indexed={indexed}
        total={sampleMap.total.claims || 1}
        counts={{
          claims: sampleMap.total.claims,
          topics: indexed.length,
          candidates: 0,
          holes: sampleMap.total.holes,
        }}
        openArea={openArea}
        selThing={-1}
        alone={-1}
        shut={shut}
        setShut={setShut}
        onArea={(i) => setOpen((now) => (now === i ? -1 : i))}
        onTopic={() => {}}
        onLight={() => {}}
        onAsk={() => {}}
        initial={initial}
      />
    </div>
  );
}
