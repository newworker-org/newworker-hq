// The one panel at the top right of the Map on the bench (F2, B2): Görünüm in four blocks, on Durum,
// with two layers changed, Kaynak with no topic, a read without C2, a Brain without a link. Drawn in
// place, working; sample names only.

import { useState } from "react";
import { VIEW_LINE } from "../map/keys.js";
import { changedCount, LookPanel } from "../map/LookPanels.js";
import {
  COLOURING_WORD,
  type Colouring,
  FILTERS,
  type Filters,
  LAYERS,
  type Layers,
} from "../map/look.js";
import { PickPanelBox, PickPanelButton } from "../ui/parts/PickPanel.js";

export const LOOKS_STATES = ["gorunum", "katmanlar", "kaynak", "c2-yok", "bag-yok"] as const;
export type LooksState = (typeof LOOKS_STATES)[number];

const AREAS = [1, 2, 3, 4, 5, 6];

export function LooksSample({ state }: { state: LooksState }) {
  const [look, setLook] = useState<Colouring>(
    state === "gorunum" ? "dikkat" : state === "kaynak" ? "kaynak" : "alan",
  );
  const [filters, setFilters] = useState<Filters>(FILTERS);
  const [layers, setLayers] = useState<Layers>(
    state === "katmanlar" ? { ...LAYERS, names: "hepsi", holes: false } : { ...LAYERS },
  );
  return (
    <div className="flex w-[360px] flex-col items-end gap-1">
      <PickPanelButton
        open
        label={
          <span>
            Görünüm: <span className="text-paper">{COLOURING_WORD[look]}</span>
            {changedCount(layers, filters) > 0 && (
              <span className="text-paper"> · {changedCount(layers, filters)}</span>
            )}
          </span>
        }
      />
      <PickPanelBox title="Görünüm" line={VIEW_LINE}>
        <LookPanel
          value={look}
          onPick={setLook}
          hasC2={state !== "c2-yok"}
          hasAttention
          hasTopic={false}
          areaColours={AREAS}
          filters={filters}
          onFilters={setFilters}
          oldCount={12}
          layers={layers}
          onLayers={setLayers}
          ties={state === "bag-yok" ? 0 : 1240}
          holes={37}
          big={false}
          onReset={() => {
            setLook("alan");
            setFilters(FILTERS);
            setLayers({ ...LAYERS });
          }}
        />
      </PickPanelBox>
    </div>
  );
}
