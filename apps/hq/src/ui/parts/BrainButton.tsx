// The Brain button and the Dış Beyin chip of the top bar (screen book sitting 1, A1.3 and A1.4).
//
// The Brain button: the Brain's colour square (10), its name (16/500), a 1 px grey-3 divider 16 high,
// the six-phase track (six 8 px squares, 3 px apart: passed grey-6, the current one paper with a 1 px
// paper frame 2 px outside it, coming ones a 1 px grey-4 outline) and the phase word in grey-6. When
// the phase's asks are all met the current square is yellow and the word reads "… · geçebilir". Our
// own Brain: a paper square, "newworker", the divider and "Bizim Beyin", no track. One button, one
// hover ground (grey-2), height 32, padding 0 8; tip "Şirket kartı ve yol". Without `onPress` it is
// drawn as plain text: a control that does nothing is never drawn (Onlar, or our own Brain today).
//
// The Dış Beyin chip: 24 high, a 1 px grey-3 edge, a link icon. "Dış Beyin · taslak" in grey-5 while
// no edition is approved; else "Dış Beyin", the five day squares and the time left of a link, when one
// is known. Under 1,700 wide only the icon, the squares and the time (the word "taslak" stays).
// Paylaş (F3) follows the chip on a public Brain; the public tag is `PublicTag.tsx`.

import type { ReactNode } from "react";
import { Icon } from "../../shell/icons.js";
import { type Colour, LINE_BG } from "./Swatch.js";
import { look, press, type State, stateAttrs } from "./state.js";

export type BrainButtonBrain = {
  name: string;
  /** The Brain's colour; null for our own Brain, whose square is paper. */
  colour: Colour | null;
  /** Our own Brain: "Bizim Beyin" and no track. */
  ours: boolean;
  /** 0 to 5, the phase on the road; null for a Brain with no phase. */
  phase: number | null;
  /** The phase's word. */
  word: string;
  /** Every ask of the phase is met: the current square is yellow, "· geçebilir". */
  ready?: boolean;
};

/** The six squares of the road. */
export function PhaseTrack({ at, ready = false }: { at: number; ready?: boolean }) {
  return (
    <span data-track="" aria-hidden="true" className="flex h-4 flex-none items-center gap-[3px]">
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <i
          key={i}
          data-step={i < at ? "passed" : i === at ? (ready ? "ready" : "now") : "coming"}
          className={`relative block size-2 flex-none border ${
            i < at
              ? "border-grey-6 bg-grey-6"
              : i === at
                ? `mx-[3px] ${ready ? "border-yellow bg-yellow" : "border-paper bg-paper"} after:absolute after:-inset-1 after:border after:border-paper after:content-['']`
                : "border-grey-4"
          }`}
        />
      ))}
    </span>
  );
}

/** The Brain's square, 10: its colour, or paper for our own. */
export function BrainSquare10({ colour }: { colour: Colour | null }) {
  return (
    <i
      aria-hidden="true"
      className={`block size-2.5 flex-none ${colour === null ? "bg-paper" : LINE_BG[colour]}`}
    />
  );
}

export function BrainButton({
  brain,
  onPress,
  nameOnly = false,
  force,
  expanded,
}: {
  brain: BrainButtonBrain;
  /** Opens the Brain window (the next task; today the company card). Left out: plain text. */
  onPress?: () => void;
  /** Onlar: the name alone, no square, no track. */
  nameOnly?: boolean;
  /** The bench: one state forced. */
  force?: State;
  expanded?: boolean;
}) {
  const ready = !!brain.ready && brain.phase !== null && !brain.ours;
  const inner: ReactNode = (
    <>
      {!nameOnly && <BrainSquare10 colour={brain.colour} />}
      <span data-brain-name="" className="min-w-0 max-w-[240px] truncate text-lead font-medium">
        {brain.ours ? "newworker" : brain.name}
      </span>
      {!nameOnly && (brain.ours || brain.phase !== null) && (
        <>
          <i aria-hidden="true" className="mx-1 block h-4 w-px flex-none bg-grey-3" />
          {!brain.ours && brain.phase !== null && <PhaseTrack at={brain.phase} ready={ready} />}
          <span data-phase="" className="flex-none text-grey-6">
            {brain.ours ? "Bizim Beyin" : `${brain.word}${ready ? " · geçebilir" : ""}`}
          </span>
        </>
      )}
    </>
  );
  const box =
    "flex h-8 min-w-0 flex-[0_1_auto] items-center gap-2 px-2 text-body whitespace-nowrap";
  if (!onPress) {
    return (
      <span data-part="brain-button" className={`${box} ${nameOnly ? "ml-1" : ""}`}>
        {inner}
      </span>
    );
  }
  return (
    <button
      type="button"
      data-part="brain-button"
      title="Şirket kartı ve yol"
      aria-label={`${brain.ours ? "newworker" : brain.name}: şirket kartı ve yol`}
      aria-haspopup="dialog"
      aria-expanded={expanded}
      {...stateAttrs("rest", force)}
      onPointerDown={press.onPointerDown}
      onClick={onPress}
      className={`${box} cursor-pointer text-paper hov:bg-grey-2 prs:bg-grey-3 ${look.motion} ${look.focus} -outline-offset-2`}
    >
      {inner}
    </button>
  );
}

export type DisState =
  | { state: "draft" }
  /** The link's time has run out (A1.4 bitti): "Dış Beyin · süresi doldu" in grey-5. */
  | { state: "over" }
  /** An approved Dış Beyin: the time left of a link when one is known ("3 gün"), and its days. */
  | { state: "open"; left?: string; days?: number; last?: boolean };

/** The five day squares: one per day left filled paper, spent ones grey-3. */
function Days({ n }: { n: number }) {
  return (
    <span aria-hidden="true" className="inline-flex flex-none gap-0.5">
      {[0, 1, 2, 3, 4].map((i) => (
        <i key={i} className={`block size-1.5 ${i < n ? "bg-paper" : "bg-grey-3"}`} />
      ))}
    </span>
  );
}

/** What the chip says, read aloud and as its tip. */
export const disWords = (s: DisState) =>
  s.state === "draft"
    ? "Dış Beyin · taslak"
    : s.state === "over"
      ? "Dış Beyin · süresi doldu"
      : s.left
        ? `Dış Beyin · ${s.left}`
        : "Dış Beyin";

/** The chip's inside. */
export function DisChipBody({ dis }: { dis: DisState }) {
  return (
    <>
      <Icon name="link" size={12} className="text-grey-5" />
      {dis.state === "draft" ? (
        <>
          <span className="hidden min-[1700px]:inline">Dış Beyin ·</span>
          <span>taslak</span>
        </>
      ) : dis.state === "over" ? (
        <>
          <span className="hidden min-[1700px]:inline">Dış Beyin ·</span>
          <span>süresi doldu</span>
        </>
      ) : (
        <>
          <span className={dis.left ? "hidden min-[1700px]:inline" : ""}>Dış Beyin</span>
          {dis.left && (
            <>
              {dis.days !== undefined && <Days n={dis.days} />}
              <span className={`font-medium ${dis.last ? "text-yellow" : "text-paper"}`}>
                {dis.left}
              </span>
            </>
          )}
        </>
      )}
    </>
  );
}

/** The chip's frame, for the trigger that holds it. */
export function disChipClass(dis: DisState): string {
  return `ml-2 inline-flex h-6 flex-none cursor-pointer items-center gap-2 border border-grey-3 px-2 text-num whitespace-nowrap hov:border-grey-4 hov:bg-grey-2 hov:text-paper prs:bg-grey-3 ${look.motion} ${look.focus} ${
    dis.state === "draft" || dis.state === "over" ? "text-grey-5" : "text-grey-6"
  }`;
}

/** The chip as a button: the bar's, and the bench's. */
export function DisChip({
  dis,
  force,
  onPress,
}: {
  dis: DisState;
  force?: State;
  onPress?: () => void;
}) {
  return (
    <button
      type="button"
      data-part="dis-chip"
      title={disWords(dis)}
      aria-label={disWords(dis)}
      aria-haspopup={onPress ? "dialog" : undefined}
      {...stateAttrs("rest", force)}
      onPointerDown={press.onPointerDown}
      onClick={onPress}
      className={disChipClass(dis)}
    >
      <DisChipBody dis={dis} />
    </button>
  );
}

/** F3: "Paylaş" of a public Brain, right after the chip: Share2 and the word (under 1,700 wide the icon alone). */
export function ShareButton({ force, onPress }: { force?: State; onPress?: () => void }) {
  return (
    <button
      type="button"
      data-part="share-button"
      title="Paylaş"
      aria-label="Paylaş"
      aria-haspopup={onPress ? "dialog" : undefined}
      {...stateAttrs("rest", force)}
      onPointerDown={press.onPointerDown}
      onClick={onPress}
      className={`ml-2 inline-flex h-6 flex-none cursor-pointer items-center gap-2 border border-grey-3 px-2 text-num whitespace-nowrap text-grey-6 hov:border-grey-4 hov:bg-grey-2 hov:text-paper prs:bg-grey-3 ${look.motion} ${look.focus}`}
    >
      <Icon name="share" size={12} />
      <span className="hidden min-[1700px]:inline">Paylaş</span>
    </button>
  );
}

/**
 * The Brain line: 2 px, full width, in the Brain's colour, under the bar. Drawn left to right in 320
 * when a Brain is entered (the caller keys it by the Brain, so it draws again on a new one).
 */
export function BrainLine({ colour }: { colour: Colour }) {
  return (
    <i
      aria-hidden="true"
      data-brain-line=""
      className={`block h-0.5 w-full flex-none ${LINE_BG[colour]} draw-line motion-reduce:animate-none`}
    />
  );
}
