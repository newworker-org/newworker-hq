// What the bar shows of the Brain on screen, beside its name: the company card (small, always on
// screen, with its field counts), the phase with its panel (frame/PhasePanel.tsx; only newworker's
// own people see phases: in the Onlar view there is none), and on a public Brain the "Dış Beyin" chip.
// The bar itself, the tabs and the picker are frame/Bar.tsx. No money and no Durdur here.

import type { BrainCard, FieldState } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { cardQuery } from "../api/queries.js";
import { CompanyWindow, STATE_WORD } from "./CompanyWindow.js";
import { frameKind } from "./kind.js";
import { PhaseBits, usePhaseSource } from "./PhasePanel.js";
import { SAMPLE_LINK_LEFT } from "./sampleCard.js";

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
 * It is a label, not a control: no frame, so only the phase name beside it reads as a button.
 */
function PublicChip() {
  // No read gives the link's time left yet: it is shown only in development, from the sample. (call)
  const left = import.meta.env.DEV ? SAMPLE_LINK_LEFT : null;
  return (
    <span className="flex h-6 flex-none items-center gap-2 text-num whitespace-nowrap text-grey-6">
      Dış Beyin
      {left && (
        <b className="font-medium text-paper" title="Bağlantının kalan süresi">
          {left}
        </b>
      )}
    </span>
  );
}

/**
 * The company card, small and always on screen inside a company Brain: the card's drawing, and from
 * 760 px how many of its fields were found by research (Bulundu), are ours (Bizden) and are
 * confirmed (Onaylı). A press opens the company window. The counts come from the card the bar asks
 * for; until it has come, or when none is stored, the drawing stands alone.
 */
export function CardChip({ brain, their }: { brain: BrainCard; their: boolean }) {
  const [cardOpen, setCardOpen] = useState(false);
  const card = useQuery(cardQuery(brain.slug, brain.name)).data?.card ?? null;
  const fields = card
    ? [...card.groups.flatMap((g) => g.fields), ...(card.voice ? [card.voice] : [])]
    : [];
  const count = (state: FieldState) =>
    fields.filter((f) => f.value !== null && f.state === state).length;
  return (
    <div data-card-chip="" className="flex flex-none items-center gap-2">
      <button
        type="button"
        aria-label="Şirket kartı"
        title="Şirket kartı"
        onClick={() => setCardOpen(true)}
        className="relative block h-6 w-[34px] flex-none cursor-pointer border border-grey-4 transition-colors duration-(--nw-fast) ease-(--nw-ease) hover:border-paper hover:bg-grey-2"
      >
        <CardDrawing />
      </button>
      {card && !their && (
        <ul
          aria-label="Kart alanları"
          className="num hidden items-center gap-2.5 text-grey-5 min-[1360px]:flex"
        >
          {(["found", "ours", "confirmed"] as const).map((state) => (
            <li key={state} title={STATE_WORD[state]} className="flex items-center gap-1">
              <i
                aria-hidden="true"
                className={`block size-[7px] flex-none ${
                  state === "found"
                    ? "border border-grey-5"
                    : state === "ours"
                      ? "bg-grey-5"
                      : "bg-data-5"
                }`}
              />
              <span className="sr-only">{STATE_WORD[state]} </span>
              {count(state)}
            </li>
          ))}
        </ul>
      )}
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

/** The phase with the service behind it. Drawn only for newworker's own view, so the phase is asked for only there. */
function PhaseOfService({ brain }: { brain: BrainCard }) {
  return <PhaseBits brain={brain} source={usePhaseSource(brain)} />;
}

/**
 * The Brain's own parts in the bar. The card is always there. The phase (newworker's view only: never
 * in Onlar) and, on a public Brain, the chip stand beside it from 1100 px; under that they are in the
 * menu, which asks for them with `menu`.
 */
export function BrainBits({
  brain,
  their,
  menu = false,
  pin,
}: {
  brain: BrainCard;
  their: boolean;
  menu?: boolean;
  /** Sabitle: beside the phase, from 1100 px. */
  pin?: ReactNode;
}) {
  const kind = frameKind(brain);
  const rest = (
    <>
      {brain.phase && !their && <PhaseOfService brain={brain} />}
      {kind === "public" && <PublicChip />}
    </>
  );
  return (
    <div data-brain-bar={kind} className="flex min-w-0 flex-none items-center gap-3">
      {menu ? (
        rest
      ) : (
        <>
          <CardChip brain={brain} their={their} />
          <div className="flex items-center gap-3 max-bar:hidden">
            {rest}
            {pin}
          </div>
        </>
      )}
    </div>
  );
}
