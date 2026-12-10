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

import { useQuery } from "@tanstack/react-query";
import { useLocation } from "@tanstack/react-router";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { meQuery } from "../api/queries.js";
import { scopeSlug } from "../frame/scope.js";
import { useView } from "../frame/View.js";
import { workerWord } from "../ui/words.js";
import { Deck, hour, PROBLEM_WORDS, RUNNING_MS } from "./Deck.js";
import { useKeyboard } from "./keyboard.js";
import { type LiveStep, useLiveState } from "./liveFeed.js";
import { glide } from "./room.js";
import { stepLine } from "./stepLine.js";
import { isWaitNote, useWait } from "./wait.js";
import { waitingWords } from "./waitWords.js";
import { useZone } from "./zone.js";

export { hour, RUNNING_MS };
/** How long the pointer rests before the strip grows (frame.md C13). */
export const POINT_MS = 400;
/** The lines shown when the strip has grown. */
export const GROWN_LINES = 7;

/** How long a failure stands in the strip before it is taken as seen (M8 of the walk of 7 Dec 2026). */
export const SEEN_MS = 8000;
const SEEN_KEY = "hq.strip.seen";

function readSeen(): Set<number> {
  try {
    return new Set<number>(JSON.parse(sessionStorage.getItem(SEEN_KEY) ?? "[]") as number[]);
  } catch {
    return new Set();
  }
}

/**
 * A step that failed or was held back is a line nobody can act on from the strip. It is said once, and
 * after SEEN_MS it leaves the strip; it stays in Sorunlar and in Geçmiş. The seen ones are kept for
 * the session, so a reload does not say them again.
 */
function useNewestLine(steps: readonly LiveStep[] | undefined): LiveStep | undefined {
  const [seen, setSeen] = useState<Set<number>>(readSeen);
  const newest = steps?.find(
    (s) => !isWaitNote(s) && !((s.state === "failed" || s.state === "blocked") && seen.has(s.seq)),
  );
  const seq = newest?.seq;
  const bad = newest !== undefined && (newest.state === "failed" || newest.state === "blocked");
  useEffect(() => {
    if (seq === undefined || !bad) return;
    const timer = setTimeout(() => {
      setSeen((last) => {
        const next = new Set(last).add(seq);
        try {
          sessionStorage.setItem(SEEN_KEY, JSON.stringify([...next].slice(-200)));
        } catch {
          // Nothing to keep the seen ones in: they leave this tab's strip anyway.
        }
        return next;
      });
    }, SEEN_MS);
    return () => clearTimeout(timer);
  }, [seq, bad]);
  return newest;
}

/** What the line says: who did what, on what, and for a step that did not go through, why (M8). */
function Line({ step }: { step: LiveStep }) {
  const why = step.reason ? PROBLEM_WORDS[step.reason] : undefined;
  return (
    <>
      <span className="num flex-none text-grey-5">{hour(step.at)}</span>
      <span className="flex-none font-medium">{workerWord(step.worker)}</span>
      <span className="min-w-0 truncate text-grey-6">
        {stepLine(step)}
        {step.state !== "ok" && why !== undefined ? ` (${why})` : ""}
        {step.brain_name ? ` · ${step.brain_name}` : ""}
      </span>
    </>
  );
}

/**
 * What the strip and the deck show. In a customer's Onlar view they are that customer's own: only the
 * steps of the Brain on screen, never another Brain's names or work.
 */
function useShown(): {
  steps: readonly LiveStep[] | undefined;
  only: string | undefined;
  scope: string | undefined;
} {
  const { steps } = useLiveState();
  const path = useLocation({ select: (l) => l.pathname });
  const ownSlug = useQuery(meQuery).data?.own_brain?.slug;
  const slug = scopeSlug(path, ownSlug);
  const [view] = useView(slug);
  const only = slug !== null && view === "their" ? slug : undefined;
  return useMemo(
    () => ({
      steps: only === undefined ? steps : steps?.filter((s) => s.brain_slug === only),
      only,
      scope: slug ?? undefined,
    }),
    [steps, only, slug],
  );
}

export function Strip() {
  const { steps, only, scope } = useShown();
  const { pin } = useKeyboard();
  const [mode, setMode] = useZone("deck");
  const pinned = mode === "pin";
  const setPinned = (on: boolean) => setMode(on ? "pin" : "tuck");
  const [pointed, setPointed] = useState(false);
  const rest = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const { failed } = useLiveState();
  // A wait note is not a line of work, and a failure that was seen has left: the newest line is the newest other step.
  const newest = useNewestLine(steps);
  // Inside a Brain the reason is that Brain's own; in the all-Brains view it is named once.
  const wait = useWait(only, scope);
  const { running, reason } = wait;
  const grown = pinned || pointed;

  // Esc lets go of a deck the pointer has grown. A deck kept Sabit is a choice that stays: Esc never
  // takes it back (keyboard.tsx puts pins before the panel in the Esc order).
  const hover = pointed && !pinned;
  useEffect(() => (hover ? pin(() => setPointed(false)) : undefined), [hover, pin]);

  // Sabit and Gizli change while the deck is grown: the page above takes or gives the room over
  // --nw-panel, not in one frame (room.ts).
  const deck = useRef<HTMLDivElement>(null);
  const spacer = useRef<HTMLDivElement>(null);
  const was = useRef(pinned);
  useLayoutEffect(() => {
    const before = was.current;
    was.current = pinned;
    if (before === pinned || matchMedia?.("(max-width: 759px)").matches) return;
    glide(spacer.current, pinned ? "take" : "give", deck.current?.offsetHeight ?? 0, "y");
  }, [pinned]);
  useEffect(() => () => clearTimeout(rest.current), []);

  return (
    <footer
      data-robot-zone="strip"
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
      <div ref={spacer} aria-hidden="true" data-spacer="" className="flex-none" />
      <div
        ref={deck}
        data-grown={grown}
        className={`overflow-hidden border-grey-2 bg-night transition-[height] duration-(--nw-panel) ease-(--nw-ease) motion-reduce:transition-none max-rail:fixed max-rail:inset-x-0 max-rail:top-(--bar-h) max-rail:bottom-row max-rail:z-20 ${
          pinned
            ? "relative"
            : "absolute right-0 bottom-full left-0 z-20 group-data-[panel=open]/frame:right-panel"
        } ${grown ? "h-[calc(8*var(--spacing-row)+1px)] border-t max-rail:h-auto" : "h-0"}`}
      >
        <div inert={!grown} className="h-full">
          <Deck steps={steps ?? []} failed={failed} wait={wait} />
        </div>
      </div>
      <div
        className={`flex h-row flex-none items-center gap-3 px-gutter ${pinned ? "border-t border-grey-2" : ""}`}
      >
        <button
          type="button"
          aria-pressed={pinned}
          aria-label={`Canlı şerit: ${running ? "çalışıyor" : reason ? "sırada" : "sakin"}`}
          onClick={() => setPinned(!pinned)}
          className="-mx-2 flex h-7 flex-none cursor-pointer items-center gap-2 px-2 hover:bg-grey-2"
        >
          <i
            aria-hidden="true"
            className={`block size-square border border-grey-5 ${running ? "live-blink bg-grey-5" : ""}`}
          />
        </button>
        <p className="flex min-w-0 flex-1 items-center gap-3" aria-live="off">
          {reason === "offline" ? (
            <span className="text-grey-6">{waitingWords("offline")}</span>
          ) : !running && reason ? (
            <span className="text-grey-6">{waitingWords(reason)}</span>
          ) : newest ? (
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
