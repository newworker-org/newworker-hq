// The band (work area, designs/work-area.md parts 11a and 12): under the bar inside a Brain, for
// newworker's own people only, never in the Onlar view. 56 high. No label and no icon: the dashed edge
// alone says that only we see it. Two tiles now:
//   Şirket kartı  the card's drawing, how many fields are filled and how many confirmed; opens the
//                 company window (CompanyWindow).
//   Yol           the six phase squares and the phase's name; opens the phase panel in the middle
//                 (PhasePanel). Only a Brain that has a phase.
// Room is kept for two more tiles (Sağlık and Gece bakımı, task W6.1); they are not drawn until the
// health reads exist. Our own Brain has neither a card nor a phase, so it has no band yet.

import type { BrainCard } from "@hq/contracts";
import { CardTile, TILE } from "./BrainBar.js";
import { frameKind } from "./kind.js";
import { PhaseTile, usePhaseSource } from "./PhasePanel.js";

function YolTile({ brain }: { brain: BrainCard }) {
  const source = usePhaseSource(brain);
  if (brain.phase === null) return null;
  return <PhaseTile brain={{ ...brain, phase: brain.phase }} source={source} tile={TILE} />;
}

/** Whether a Brain gets the band in a view: never in Onlar, never for our own Brain (nothing to draw yet). */
export function hasBand(brain: BrainCard, their: boolean): boolean {
  return !their && frameKind(brain) !== "own";
}

export function Band({ brain }: { brain: BrainCard }) {
  return (
    <div
      data-band=""
      // Read aloud: what the band is, since it shows no word on screen.
      role="region"
      aria-label="Yalnız bizim gördüklerimiz"
      className="flex h-14 flex-none items-center gap-2 overflow-x-auto border-t border-dashed border-grey-3 px-3 [scrollbar-width:none] desk:px-4"
    >
      <CardTile brain={brain} />
      <YolTile brain={brain} />
    </div>
  );
}
