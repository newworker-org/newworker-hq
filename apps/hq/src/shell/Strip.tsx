// The live strip at the bottom of every page (product/specs/frame.md, "The live strip").
//   left    a square: grey and hard-blinking while something runs, hollow and still when quiet.
//           It is never yellow. It is also the strip's own handle: a click pins the strip open.
//   middle  the newest line: hour, who, what, on what.
//   right   "bugün N satır" is left out: the steps /api/live sends are the newest ones only, so
//           a day's count cannot be made from them. It needs a count from the service (F1 report).
// New lines pop in (--nw-fast). Pointing grows the strip upward over the page into the deck
// (Deck.tsx: Şimdi, Sırada, Sorunlar; --nw-panel), and never moves the page. Click pins it
// (Sabit: it takes its room, 240 px, and the page shrinks); the choice is kept in this browser. Esc
// lets go. Under 760 px the deck is a sheet from the bar to the strip. The feed asks only while the
// tab is in view (liveFeed.tsx).

import { useEffect, useRef, useState } from "react";
import { stepWords, workerWord } from "../ui/words.js";
import { Deck, hour, RUNNING_MS } from "./Deck.js";
import { useKeyboard } from "./keyboard.js";
import { type LiveStep, useLiveState } from "./liveFeed.js";
import { useZone } from "./zone.js";

export { hour, RUNNING_MS };
/** How long the pointer rests before the strip grows (frame.md C13). */
export const POINT_MS = 400;
/** The lines shown when the strip has grown. */
export const GROWN_LINES = 7;

/** What the line says: who did what, on what. */
function Line({ step }: { step: LiveStep }) {
  return (
    <>
      <span className="num flex-none text-grey-5">{hour(step.at)}</span>
      <span className="flex-none font-medium">{workerWord(step.worker)}</span>
      <span className="min-w-0 truncate text-grey-6">
        {stepWords(step.verb, step.target)}
        {step.brain_name ? ` · ${step.brain_name}` : ""}
      </span>
    </>
  );
}

/** True while the newest step is younger than RUNNING_MS. It turns false by itself. */
function useRunning(newest: LiveStep | undefined): boolean {
  const [now, setNow] = useState(() => Date.now());
  const at = newest ? new Date(newest.at).getTime() : null;
  useEffect(() => {
    setNow(Date.now());
    if (at === null) return;
    const left = at + RUNNING_MS - Date.now();
    if (left <= 0) return;
    const timer = setTimeout(() => setNow(Date.now()), left + 50);
    return () => clearTimeout(timer);
  }, [at]);
  return at !== null && now - at < RUNNING_MS;
}

export function Strip() {
  const { steps } = useLiveState();
  const { pin } = useKeyboard();
  const [mode, setMode] = useZone("deck");
  const pinned = mode === "pin";
  const setPinned = (on: boolean) => setMode(on ? "pin" : "tuck");
  const [pointed, setPointed] = useState(false);
  const rest = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const newest = steps?.[0];
  const running = useRunning(newest);
  const grown = pinned || pointed;

  // While pinned, Esc lets go of it (keyboard.tsx puts pins before the panel in the Esc order).
  useEffect(() => (pinned ? pin(() => setMode("tuck")) : undefined), [pinned, pin, setMode]);
  useEffect(() => () => clearTimeout(rest.current), []);

  return (
    <footer
      className="relative flex flex-none flex-col border-t border-grey-2 bg-night"
      onPointerEnter={() => {
        clearTimeout(rest.current);
        rest.current = setTimeout(() => setPointed(true), POINT_MS);
      }}
      onPointerLeave={() => {
        clearTimeout(rest.current);
        setPointed(false);
      }}
    >
      {/* Grown, the deck. Pointed at, it lies over the page, upward, and stops at the panel's left
          edge at every width: where the panel lies over the page there is no room left. Sabit, it
          stands in the column above the strip and takes its room (the same height, 8 rows and a
          line). Under 760 px it is a sheet from the bar to the strip. */}
      <div
        data-grown={grown}
        className={`overflow-hidden border-grey-2 bg-night transition-[height] duration-(--nw-panel) ease-(--nw-ease) motion-reduce:transition-none max-rail:fixed max-rail:inset-x-0 max-rail:top-(--bar-h) max-rail:bottom-row max-rail:z-20 ${
          pinned
            ? "relative"
            : "absolute right-0 bottom-full left-0 z-20 group-data-[panel=open]/frame:right-panel"
        } ${grown ? "h-[calc(8*var(--spacing-row)+1px)] border-t max-rail:h-auto" : "h-0"}`}
      >
        <div inert={!grown} className="h-full">
          <Deck steps={steps ?? []} />
        </div>
      </div>
      <div
        className={`flex h-row flex-none items-center gap-3 px-gutter ${pinned ? "border-t border-grey-2" : ""}`}
      >
        <button
          type="button"
          aria-pressed={pinned}
          aria-label={running ? "Canlı şerit: çalışıyor" : "Canlı şerit: sakin"}
          onClick={() => setPinned(!pinned)}
          className="-mx-2 flex h-7 flex-none cursor-pointer items-center gap-2 px-2 hover:bg-grey-2"
        >
          <i
            aria-hidden="true"
            className={`block size-square border border-grey-5 ${running ? "live-blink bg-grey-5" : ""}`}
          />
        </button>
        <p className="flex min-w-0 flex-1 items-center gap-3" aria-live="off">
          {newest ? (
            // A new line pops in: the key is its number, so each one is a new box.
            <span
              key={newest.seq}
              data-newest=""
              className="flex min-w-0 flex-1 items-center gap-3 transition-opacity duration-(--nw-fast) ease-(--nw-ease) starting:opacity-0"
            >
              <Line step={newest} />
            </span>
          ) : (
            <span className="text-grey-5">{steps === undefined ? "" : "Henüz bir satır yok."}</span>
          )}
        </p>
      </div>
    </footer>
  );
}
