// A Brain's square as the lists draw it: a Brain with a phase takes its phase colour, one without a
// grey edge, our own paper. The bar's Brain button and the HQ menu now draw the Brain's own colour
// (ui/parts/BrainButton.tsx, ui/parts/HqMenu.tsx); the HQ menu took the picker's place (S3.1b).

import type { BrainCard } from "@hq/contracts";
import { PHASE_FILL } from "./kind.js";

/** The classes of a Brain's square at rest, as the bar draws it; a window's head takes the same. */
export function squareFill(brain: Pick<BrainCard, "kind" | "phase">): string {
  if (brain.kind === "own") return "border-paper bg-paper";
  return brain.phase ? PHASE_FILL[brain.phase] : "border-grey-3";
}
