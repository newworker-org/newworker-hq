// The Map's search and content area on the bench (F1.m): at rest, Alanlar open, an area opened, typing
// with results, a row marked, nothing found. Over a dark stand-in for the Map; sample names only.

import { useState } from "react";
import { type AreaRow, MapSearch, type ThingRow } from "../map/MapSearch.js";
import { place } from "../map/place.js";
import { sampleMap } from "../map/sample.js";

export const MAPSEARCH_STATES = ["rest", "alanlar", "alan", "yazma", "isaret", "yok"] as const;
export type MapSearchState = (typeof MAPSEARCH_STATES)[number];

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
