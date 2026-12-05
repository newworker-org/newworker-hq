// What the bar shows of the Brain on screen, beside its name: the company card button, the phase as
// six squares (the word only, no code, in the Onlar view), and on a public Brain the "Dış Beyin" chip.
// The bar itself, the tabs and the picker are frame/Bar.tsx. No money and no Durdur here.

import type { BrainCard, Phase } from "@hq/contracts";
import { useState } from "react";
import { CompanyWindow } from "./CompanyWindow.js";
import { frameKind, PHASE_FILL, PHASE_LIST, PHASE_TEXT, PHASE_WORD } from "./kind.js";
import { SAMPLE_LINK_LEFT } from "./sampleCard.js";

/** Six squares, filled up to the phase, in the phase's colour. */
export function PhaseSquares({ phase, their }: { phase: Phase; their: boolean }) {
  const at = PHASE_LIST.indexOf(phase);
  return (
    <span
      data-phase={phase}
      title={PHASE_WORD[phase]}
      className="flex flex-none items-center gap-2 text-[13px] whitespace-nowrap"
    >
      <span aria-hidden="true" className="flex gap-[3px]">
        {PHASE_LIST.map((p, i) => (
          <i
            key={p}
            className={`block size-2 border ${i <= at ? PHASE_FILL[phase] : "border-grey-3"}`}
          />
        ))}
      </span>
      <b className={`font-medium ${PHASE_TEXT[phase]}`}>
        {their ? PHASE_WORD[phase] : `${phase} ${PHASE_WORD[phase]}`}
      </b>
    </span>
  );
}

/** The card drawing: a small grey card with a yellow corner. */
function CardDrawing() {
  return (
    <svg viewBox="0 0 34 24" aria-hidden="true" className="absolute inset-0 size-full">
      <rect x="4" y="5" width="9" height="9" className="fill-grey-4" />
      <path d="M16.5 7h12M16.5 10.5h8M4.5 18.5h24" className="stroke-grey-5" strokeWidth="1.3" />
      <rect x="25" y="16" width="5" height="5" className="fill-yellow" />
    </svg>
  );
}

/**
 * "Dış Beyin" and how long the view link still lives. The copy button waits until a read gives the
 * real view link: copying the HQ's own address would hand out an internal link. (review t3, 1)
 */
function PublicChip() {
  // No read gives the link's time left yet: it is shown only in development, from the sample. (call)
  const left = import.meta.env.DEV ? SAMPLE_LINK_LEFT : null;
  return (
    <span className="flex h-6 flex-none items-center gap-2 border border-grey-3 px-2 text-[12px] whitespace-nowrap text-grey-6">
      Dış Beyin
      {left && (
        <b className="font-medium text-paper" title="Bağlantının kalan süresi">
          {left}
        </b>
      )}
    </span>
  );
}

/** The card button and the company window it opens, the phase, and on a public Brain the chip. */
export function BrainBits({ brain, their }: { brain: BrainCard; their: boolean }) {
  const kind = frameKind(brain);
  const [cardOpen, setCardOpen] = useState(false);
  return (
    <div data-brain-bar={kind} className="flex min-w-0 flex-none items-center gap-3">
      <button
        type="button"
        aria-label="Şirket kartı"
        title="Şirket kartı"
        onClick={() => setCardOpen(true)}
        className="relative block h-6 w-[34px] flex-none cursor-pointer border border-grey-4 transition-colors duration-(--nw-fast) ease-(--nw-ease) hover:border-paper hover:bg-grey-2"
      >
        <CardDrawing />
      </button>
      {brain.phase && <PhaseSquares phase={brain.phase} their={their} />}
      {kind === "public" && <PublicChip />}
      <CompanyWindow
        slug={brain.slug}
        name={brain.name}
        view={their ? "their" : "our"}
        open={cardOpen}
        onOpenChange={setCardOpen}
      />
    </div>
  );
}
