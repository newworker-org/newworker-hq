// The two panels at the top right of the Map on the bench (F2): Görünüm on Tazelik, Katmanlar with
// two layers changed, Kaynak with no topic, a read without C2, a Brain without a link. Drawn in
// place, working; sample names only.

import { useState } from "react";
import { LAYERS_LINE, VIEW_LINE } from "../map/keys.js";
import { changedCount, LayersPanel, ViewPanel } from "../map/LookPanels.js";
import { COLOURING_WORD, type Colouring, LAYERS, type Layers } from "../map/look.js";
import { PickPanelBox, PickPanelButton } from "../ui/parts/PickPanel.js";

export const LOOKS_STATES = ["gorunum", "katmanlar", "kaynak", "c2-yok", "bag-yok"] as const;
export type LooksState = (typeof LOOKS_STATES)[number];

const AREAS = [1, 2, 3, 4, 5, 6];

export function LooksSample({ state }: { state: LooksState }) {
  const [look, setLook] = useState<Colouring>(
    state === "gorunum" ? "tazelik" : state === "kaynak" ? "kaynak" : "alan",
  );
  const [layers, setLayers] = useState<Layers>(
    state === "katmanlar" ? { ...LAYERS, names: "hepsi", holes: false } : { ...LAYERS },
  );
  const view = state !== "katmanlar" && state !== "bag-yok";
  return (
    <div className="flex w-[360px] flex-col items-end gap-1">
      <div className="flex gap-2">
        <PickPanelButton
          open={view}
          label={
            <span>
              Görünüm: <span className="text-paper">{COLOURING_WORD[look]}</span>
            </span>
          }
        />
        <PickPanelButton
          open={!view}
          label={
            <span>
              Katmanlar
              {changedCount(layers) > 0 && (
                <span className="text-paper"> · {changedCount(layers)}</span>
              )}
            </span>
          }
        />
      </div>
      {view ? (
        <PickPanelBox title="Görünüm" line={VIEW_LINE}>
          <ViewPanel
            value={look}
            onPick={setLook}
            hasC2={state !== "c2-yok"}
            hasTopic={false}
            areaColours={AREAS}
          />
        </PickPanelBox>
      ) : (
        <PickPanelBox title="Katmanlar" line={LAYERS_LINE}>
          <LayersPanel
            layers={layers}
            onChange={setLayers}
            ties={state === "bag-yok" ? 0 : 1240}
            holes={37}
            big={false}
          />
        </PickPanelBox>
      )}
    </div>
  );
}
