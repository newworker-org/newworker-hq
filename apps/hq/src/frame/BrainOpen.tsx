// The Brain's parts of the bar as the app reads them: the Brain button (ui/parts/BrainButton.tsx) with
// its phase and whether it can move on, and the Dış Beyin chip.
//
// The press of the Brain button opens the Brain window (BrainWindow.tsx). The seam `onOpenBrain`: given, the bar calls it instead.
//
// The Dış Beyin chip shows what the data gives today: "taslak" while the Brain has no approved room
// edition, else "Dış Beyin" and, for a link made in this visit (share-out/made.ts), its days and time
// left. A share link's time left and openings read from the service are a contract read not built yet
// (SPEC D3): `DisState` is where they go. A press opens "Paylaş" (the Brain window's Paylaşım next).

import type { BrainCard } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { reportsQuery } from "../api/queries.js";
import { useNewest } from "../share-out/made.js";
import { ShareDialog, shareable } from "../share-out/ShareDialog.js";
import {
  BrainButton,
  type BrainButtonBrain,
  DisChipBody,
  type DisState,
  disChipClass,
} from "../ui/parts/BrainButton.js";
import { colourOf } from "../ui/parts/Swatch.js";
import { windows } from "../ui/parts/Window.js";
import { askBrainWindow, type BrainTab, BrainWindowHost } from "./BrainWindow.js";
import { PHASE_LIST, PHASE_WORD } from "./kind.js";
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
 * The Brain button in the bar. In Onlar the name alone, opening nothing. Else a button that opens the
 * Brain window (frame/BrainWindow.tsx) on Şirket kartı; `onOpenBrain`, when the caller gives it,
 * is called instead. The window's own host stands beside the button.
 */
export function LiveBrainButton({
  brain,
  their,
  onOpenBrain,
}: {
  brain: BrainCard;
  their: boolean;
  onOpenBrain?: OpenBrain | undefined;
}) {
  const source = usePhaseSource(brain);
  const open = useSyncExternalStore(windows.subscribe, windows.get);
  if (their) return <BrainButton brain={buttonBrain(brain)} nameOnly />;
  const writable = source.tick !== undefined && source.move !== undefined;
  const ready =
    writable &&
    brain.phase !== null &&
    brain.phase !== "P5" &&
    missingOf(brain.phase, source.ticks).length === 0;
  return (
    <>
      <BrainButton
        brain={buttonBrain(brain, ready)}
        expanded={open.some((w) => w.id === `brain:${brain.slug}`)}
        onPress={() =>
          onOpenBrain ? onOpenBrain(brain.slug, "kart") : askBrainWindow(brain.slug, "kart")
        }
      />
      <BrainWindowHost brain={brain} />
    </>
  );
}

const DAY = 86_400_000;

/** The chip's time left (A1.4): "3 gün 4 sa", "3 gün" on the hour, "5 sa" in the last day. */
export function chipTime(ms: number): string {
  const days = Math.floor(ms / DAY);
  const hours = Math.floor((ms % DAY) / 3_600_000);
  if (days === 0) return `${Math.max(hours, 1)} sa`;
  return hours === 0 ? `${days} gün` : `${days} gün ${hours} sa`;
}

/** The chip's state from the editions read and the link made in this visit. */
export function disState(
  hasApproved: boolean,
  link: { expires_at: string } | null,
  now: number,
): DisState {
  // A link made in this visit says the Brain is shared, whatever the editions read said.
  if (!link) return hasApproved ? { state: "open" } : { state: "draft" };
  const ms = new Date(link.expires_at).getTime() - now;
  if (!(ms > 0)) return { state: "over" };
  return {
    state: "open",
    left: chipTime(ms),
    days: Math.max(0, Math.min(5, Math.ceil(ms / DAY))),
    last: ms > 0 && ms < DAY,
  };
}

/** The Dış Beyin chip of a public Brain (P0, P1). Drawn once its editions have answered. */
export function LiveDisChip({ brain }: { brain: BrainCard }) {
  const editions = useQuery(reportsQuery(brain.slug, "brain", ""));
  const newest = useNewest(brain.slug);
  if (editions.isPending) return null;
  // A read that failed says nothing of a draft: the chip stays the plain way to Paylaş.
  const approved = editions.data ? shareable(editions.data.editions) !== null : true;
  const dis = disState(approved, newest, Date.now());
  return (
    <ShareDialog
      slug={brain.slug}
      name={brain.name}
      triggerClass={disChipClass(dis)}
      trigger={<DisChipBody dis={dis} />}
    />
  );
}
