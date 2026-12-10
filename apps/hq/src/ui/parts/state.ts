// The states every part can be in (design/README.md section 11.3), and the small tools the parts
// share to show them. A part takes its state from what happens; the bench alone forces one with
// the prop `force`.

import { type PointerEvent, useEffect, useState } from "react";

export const STATES = [
  "rest",
  "hover",
  "pressed",
  "focus",
  "loading",
  "loading-long",
  "empty",
  "error",
  "done",
  "selected",
] as const;
export type State = (typeof STATES)[number];

/** Pointer and keyboard states: the part shows them by itself, the bench may force them. */
export const TOUCH: State[] = ["hover", "pressed", "focus"];

/**
 * The two data attributes a part carries: data-force when the bench forces a state (the hov, prs
 * and kfoc variants of index.css read it), and data-st for the state it is in now.
 */
export function stateAttrs(now: State, force?: State) {
  const st = force ?? now;
  return {
    "data-force": force,
    "data-st": st === "rest" ? undefined : st,
  };
}

/**
 * Pressed in the same frame: data-pressed goes on at pointerdown, straight on the element, with no
 * render in between, and comes off at release. The look has no transition on the way in.
 */
export const press = {
  onPointerDown(event: PointerEvent<HTMLElement>) {
    if (event.button !== 0) return;
    const el = event.currentTarget;
    el.setAttribute("data-pressed", "");
    const off = () => {
      el.removeAttribute("data-pressed");
      window.removeEventListener("pointerup", off, true);
      window.removeEventListener("pointercancel", off, true);
    };
    window.addEventListener("pointerup", off, true);
    window.addEventListener("pointercancel", off, true);
  },
};

/** True once `on` has held for `ms` (the 10 s wait line). Starts again each time `on` turns on. */
export function useAfter(on: boolean, ms: number): boolean {
  const [past, setPast] = useState(false);
  useEffect(() => {
    setPast(false);
    if (!on) return;
    const timer = setTimeout(() => setPast(true), ms);
    return () => clearTimeout(timer);
  }, [on, ms]);
  return past;
}

/** Ten seconds: after this a loading part says in one line what it waits for. */
export const LONG_WAIT_MS = 10_000;

/**
 * The in-place "Kaydedildi" (and any result word): shown for 2 s where the change was made, never
 * a toast. `mark()` shows it again.
 */
export function useSaved(ms = 2000): [boolean, () => void] {
  const [at, setAt] = useState(0);
  useEffect(() => {
    if (at === 0) return;
    const timer = setTimeout(() => setAt(0), ms);
    return () => clearTimeout(timer);
  }, [at, ms]);
  return [at !== 0, () => setAt(Date.now())];
}

/** The shared look of a state, for any part with a ground. Literal class names, so Tailwind sees them. */
export const look = {
  /** Small changes ease in 180; the pressed look comes in at once and eases out in 180. */
  motion: "transition-colors prs:transition-none",
  /** Keyboard focus: 2 px paper outline, 2 px outside. Never yellow. Takes no space. */
  /** Closing is 180: a popup fades out while Base UI marks it data-ending-style. */
  closing:
    "transition-opacity data-[ending-style]:pointer-events-none data-[ending-style]:opacity-0 data-[closing]:pointer-events-none data-[closing]:opacity-0",
  focus: "outline-none kfoc:outline-2 kfoc:outline-solid kfoc:outline-paper kfoc:outline-offset-2",
} as const;
