// The Brain's parts of the bar as the app reads them: the Brain's name in Onlar, the host of the Brain window, and the
// Dış Beyin chip. The Brain window opens from the picker's first row (frame/Bar.tsx); the seam `onOpenBrain`: given, the bar calls it instead.
//
// The Dış Beyin chip shows `brain.share` (F3.2) and nothing else: taslak, "Dış Beyin" with the days and time
// left of the open link (yellow in its last day), or süresi doldu. A press opens the Brain window on Paylaşım.

import type { BrainCard } from "@hq/contracts";
import {
  BrainButton,
  type BrainButtonBrain,
  DisChip,
  ShareButton,
} from "../ui/parts/BrainButton.js";
import type { ScopeBrain } from "../ui/parts/HqMenu.js";
import { colourOf } from "../ui/parts/Swatch.js";
import { askBrainWindow, type BrainTab, BrainWindowHost } from "./BrainWindow.js";
import { PHASE_LIST, PHASE_WORD } from "./kind.js";
import { askPayFocus, disOf } from "./payWords.js";
import { usePhaseSource } from "./phaseSource.js";
import { missingOf } from "./phases.js";

export type { BrainTab };
/** The seam to the Brain window (next task): which tab to open it on. */
export type OpenBrain = (slug: string, tab: BrainTab) => void;

/** A Brain as the Brain button draws it. */
export function buttonBrain(brain: BrainCard, ready = false): BrainButtonBrain {
  const own = brain.kind === "own";
  return {
    name: brain.name,
    colour: own ? null : colourOf(brain.id),
    ours: own,
    phase: brain.phase ? PHASE_LIST.indexOf(brain.phase) : null,
    word: brain.phase ? PHASE_WORD[brain.phase] : "",
    ready,
  };
}

/**
 * The Brain's place in the bar. In Onlar the name alone, opening nothing. Else nothing is drawn here: the
 * Brain is the bar's one switch (frame/Bar.tsx), whose first row opens the Brain window on Şirket kartı;
 * only the window's own host stands here.
 */
/** The Brain as the bar's switch names it: colour, name, the six squares of its phase and whether it can move on. */
export function useScopeBrain(brain: BrainCard): ScopeBrain {
  const source = usePhaseSource(brain);
  const writable = source.tick !== undefined && source.move !== undefined;
  const ready =
    writable &&
    brain.phase !== null &&
    brain.phase !== "P5" &&
    missingOf(brain.phase, source.ticks).length === 0;
  const b = buttonBrain(brain, ready);
  return {
    name: b.name,
    colour: b.colour,
    ours: b.ours,
    phase: b.phase,
    word: b.word,
    ready: !!b.ready,
  };
}

export function LiveBrainButton({ brain, their }: { brain: BrainCard; their: boolean }) {
  if (their) return <BrainButton brain={buttonBrain(brain)} nameOnly />;
  return <BrainWindowHost brain={brain} />;
}

/** The Dış Beyin chip of a public Brain (P0, P1): its state from `brain.share` only; a press opens Paylaşım. */
export function LiveDisChip({ brain }: { brain: BrainCard }) {
  const dis = disOf(brain.share, Date.now());
  if (!dis) return null;
  return (
    <>
      <DisChip dis={dis} onPress={() => askBrainWindow(brain.slug, "pay")} />
      {brain.share?.state === "open" && (
        <ShareButton
          onPress={() => {
            // Paylaşım, with the focus on its copy action (a fresh link) or else on Yeni bağlantı.
            askPayFocus();
            askBrainWindow(brain.slug, "pay");
          }}
        />
      )}
    </>
  );
}
