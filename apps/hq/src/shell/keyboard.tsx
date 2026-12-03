// The keyboard of the frame. One listener for the whole page:
// - single letters do nothing while the cursor is in any place that takes text (Esc still works);
// - `/` opens Git, `,` is "Sor" (the panel), `?` opens the key map, `g` and a letter goes to a place;
// - Esc lets go, in this order: the key map, the text field, the side panel (fully);
// - Backspace goes back on the panel's back line;
// - a verb's key calls the handler a screen gave it with useVerb. A verb nobody handles does nothing.

import { useNavigate } from "@tanstack/react-router";
import {
  createContext,
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { comboOf, PLACES, typingIn, VERBS } from "./keys.js";
import { usePanel } from "./panel.js";

type Handler = () => void;

type Keyboard = {
  keyMapOpen: boolean;
  openKeyMap(): void;
  closeKeyMap(): void;
  /** "Git" is open (its list and field are on screen). `/` opens it. */
  gitOpen: boolean;
  openGit(): void;
  closeGit(): void;
  /** The Git list's field, and the Git button (the focus goes back to it). */
  bar: RefObject<HTMLInputElement | null>;
  gitButton: RefObject<HTMLButtonElement | null>;
  /** Screens hand over what a verb does. Returns the way to take it back. */
  handle(verb: string, run: Handler): () => void;
  /** A pinned block says how to let go of it. Esc lets go of the newest pin first. */
  pin(letGo: Handler): () => void;
};

const KeyboardContext = createContext<Keyboard | null>(null);

/** How long `g` waits for its letter. */
export const CHORD_MS = 1500;

export function KeyboardProvider({ children }: { children: ReactNode }) {
  const [keyMapOpen, setKeyMapOpen] = useState(false);
  const [gitOpen, setGitOpen] = useState(false);
  const bar = useRef<HTMLInputElement>(null);
  const gitButton = useRef<HTMLButtonElement>(null);
  const handlers = useRef(new Map<string, Handler>());
  const pins = useRef<Handler[]>([]);
  const panel = usePanel();
  const navigate = useNavigate();
  // Read by the listener, which is set once.
  const live = useRef({ keyMapOpen, panel, navigate });
  live.current = { keyMapOpen, panel, navigate };

  useEffect(() => {
    let chord: ReturnType<typeof setTimeout> | undefined;
    let waiting = false;
    const stopChord = () => {
      clearTimeout(chord);
      waiting = false;
    };

    function onKey(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing) return;
      if (event.key === "Escape") {
        stopChord();
        const now = live.current;
        if (now.keyMapOpen) {
          setKeyMapOpen(false);
          event.preventDefault();
        } else if (typingIn(event.target)) {
          // First Esc: leave the text field. The panel stays (frame.md, Esc order).
          (event.target as HTMLElement).blur();
          event.preventDefault();
        } else if (pins.current.length > 0) {
          // Second: let go of a pin (the live strip, pinned open).
          pins.current.at(-1)?.();
          event.preventDefault();
        } else if (now.panel.state.open) {
          // The panel goes inert when it closes: a focus left inside it would fall to the body.
          // So it moves to "Sor" first, the button that opens the panel again.
          const inside = document.querySelector("aside[aria-label='Yan panel']");
          if (inside?.contains(document.activeElement)) {
            document.querySelector<HTMLElement>("[data-sor]")?.focus();
          }
          now.panel.close();
          event.preventDefault();
        }
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      // Dead while the cursor is in a place that takes text.
      if (typingIn(event.target)) return;
      const combo = comboOf(event);
      if (live.current.keyMapOpen) return;

      if (waiting) {
        stopChord();
        const place = PLACES.find((p) => p.key === combo);
        if (place) {
          event.preventDefault();
          void live.current.navigate({ to: place.to });
        }
        return;
      }
      if (combo === "Backspace" && live.current.panel.state.back.length > 0) {
        // The back line is a click or Backspace, never Esc.
        event.preventDefault();
        live.current.panel.back();
        return;
      }
      if (combo === ",") {
        // "Sor": lets go of the panel when it is open, brings it back as it was when it is not,
        // and opens it empty when it never held anything.
        event.preventDefault();
        const { panel } = live.current;
        if (panel.state.open) panel.close();
        else if (panel.state.current !== null) panel.reopen();
        else panel.open("conversation", { text: "" });
        return;
      }
      if (combo === "g") {
        event.preventDefault();
        waiting = true;
        chord = setTimeout(stopChord, CHORD_MS);
        return;
      }
      if (combo === "?") {
        event.preventDefault();
        setKeyMapOpen(true);
        return;
      }
      if (combo === "/") {
        event.preventDefault();
        setGitOpen(true);
        return;
      }
      const verb = VERBS.find((v) => v.key === combo);
      const run = verb && handlers.current.get(verb.id);
      if (run) {
        event.preventDefault();
        run();
      }
    }
    document.addEventListener("keydown", onKey);
    return () => {
      stopChord();
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  const value = useMemo<Keyboard>(
    () => ({
      keyMapOpen,
      openKeyMap: () => setKeyMapOpen(true),
      closeKeyMap: () => setKeyMapOpen(false),
      gitOpen,
      openGit: () => setGitOpen(true),
      closeGit: () => setGitOpen(false),
      bar,
      pin: (letGo) => {
        pins.current.push(letGo);
        return () => {
          pins.current = pins.current.filter((p) => p !== letGo);
        };
      },
      gitButton,
      handle: (verb, run) => {
        handlers.current.set(verb, run);
        return () => {
          if (handlers.current.get(verb) === run) handlers.current.delete(verb);
        };
      },
    }),
    [keyMapOpen, gitOpen],
  );
  return <KeyboardContext.Provider value={value}>{children}</KeyboardContext.Provider>;
}

export function useKeyboard(): Keyboard {
  const keyboard = useContext(KeyboardContext);
  if (keyboard === null) throw new Error("useKeyboard needs a KeyboardProvider above it");
  return keyboard;
}

/** Gives a verb its job while the screen that calls this is shown. */
export function useVerb(verb: string, run: Handler) {
  const { handle } = useKeyboard();
  const latest = useRef(run);
  latest.current = run;
  useEffect(() => handle(verb, () => latest.current()), [handle, verb]);
}
