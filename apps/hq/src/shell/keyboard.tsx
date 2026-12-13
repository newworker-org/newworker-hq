// The keyboard of the frame. One listener for the whole page:
// - single letters do nothing while the cursor is in any place that takes text (Esc still works);
// - `/` opens Git, `,` is "Sor" (opens the panel and puts the cursor in its field), `?` opens the key map, `g` and a letter goes to a place;
// - Esc lets go, in this order: the key map, the text field, the side panel (fully);
// - Backspace goes back on the panel's back line;
// - a verb's key calls the handler a screen gave it with useVerb. A verb nobody handles does nothing.

import { useLocation, useNavigate } from "@tanstack/react-router";
import {
  createContext,
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { scopeSlug } from "../frame/scope.js";
import { BRAIN_PLACE_KEYS, comboOf, PLACES, typingIn, VERBS } from "./keys.js";
import { panelOpener, usePanel } from "./panel.js";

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
  /** The verbs a screen has given a handler right now (read when asked; never state). */
  handledNow(): ReadonlySet<string>;
  /** Tells `run` each time a verb gains or loses its handler. Returns the way to stop. */
  watch(run: Handler): () => void;
  /** Does what a screen gave the verb, as its key would. False when no screen gave it one. */
  run(verb: string): boolean;
  /** A pinned block says how to let go of it. Esc lets go of the newest pin first. */
  pin(letGo: Handler): () => void;
};

const KeyboardContext = createContext<Keyboard | null>(null);

/** How long `g` waits for its letter. */
export const CHORD_MS = 1500;

/**
 * `quiet` (C2.3, the customer's frame): only Esc works (it lets go, in the same order). No `,` (no Sor), no `/`, no
 * `?`, no `g` jumps and no verbs' keys: their frame has no command bar, no conversation and no key map.
 */
export function KeyboardProvider({
  children,
  quiet = false,
}: {
  children: ReactNode;
  quiet?: boolean;
}) {
  const [keyMapOpen, setKeyMapOpen] = useState(false);
  const [gitOpen, setGitOpen] = useState(false);
  const bar = useRef<HTMLInputElement>(null);
  const gitButton = useRef<HTMLButtonElement>(null);
  const handlers = useRef(new Map<string, Handler>());
  const pins = useRef<Handler[]>([]);
  const watchers = useRef(new Set<Handler>());
  const panel = usePanel();
  const navigate = useNavigate();
  const path = useLocation({ select: (location) => location.pathname });
  // Read by the listener, which is set once.
  const live = useRef({ keyMapOpen, panel, navigate, path });
  live.current = { keyMapOpen, panel, navigate, path };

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
          // So it moves first to what opened the panel, else to "Sor", the button that opens it again. In a Brain that is the
          // Sor bar's open button, drawn again as the column closes (frame/AskBar.tsx); until it is
          // drawn the focus rests on the body, and the bar takes it.
          const inside = document.querySelector("aside[aria-label='Yan panel']");
          // After the first Esc left the field the focus is on the page's body: it goes there too.
          const active = document.activeElement;
          if (inside?.contains(active) || active === document.body || active === null) {
            // Back to what opened the panel, where the person was (G0, 12 Dec); else to "Sor".
            const back = panelOpener() ?? document.querySelector<HTMLElement>("[data-sor]");
            if (back) back.focus();
            else if (active instanceof HTMLElement) active.blur();
          }
          now.panel.close();
          event.preventDefault();
        }
        return;
      }
      if (quiet) return;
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
        // Inside a Brain, a letter of BRAIN_PLACE_KEYS goes to that place of the same Brain.
        const inBrain = BRAIN_PLACE_KEYS.find((p) => p.key === combo);
        const slug = scopeSlug(live.current.path);
        if (!place && inBrain && slug !== null) {
          event.preventDefault();
          void live.current.navigate({ to: `/brains/${slug}/${inBrain.place}` });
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
        // "Sor": opens the panel (as it was, or empty), and puts the cursor in its one field. With
        // the panel open it only moves the cursor there; Esc is what lets go (frame review R2-6).
        // On the Ask page the conversation is the page: the cursor goes to its field.
        event.preventDefault();
        const { panel, path } = live.current;
        const field = () => document.querySelector<HTMLElement>("[data-ask-field]");
        if (path === "/ask") field()?.focus();
        else if (panel.state.open && panel.state.current?.kind === "conversation") field()?.focus();
        else if (panel.state.open) panel.open("conversation", { text: "" });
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
  }, [quiet]);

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
      handledNow: () => new Set(handlers.current.keys()),
      run: (verb) => {
        const run = handlers.current.get(verb);
        run?.();
        return run !== undefined;
      },
      watch: (run) => {
        watchers.current.add(run);
        return () => void watchers.current.delete(run);
      },
      handle: (verb, run) => {
        handlers.current.set(verb, run);
        for (const w of watchers.current) w();
        return () => {
          if (handlers.current.get(verb) !== run) return;
          handlers.current.delete(verb);
          for (const w of watchers.current) w();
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

/** Whether a screen on show has given `verb` a handler: a starter on the strip is drawn only then. */
export function useHandled(verb: string): boolean {
  const { watch, handledNow } = useKeyboard();
  return useSyncExternalStore(
    watch,
    () => handledNow().has(verb),
    () => false,
  );
}

/** Gives a verb its job while the screen that calls this is shown. */
export function useVerb(verb: string, run: Handler, enabled = true) {
  const { handle } = useKeyboard();
  const latest = useRef(run);
  latest.current = run;
  useEffect(() => {
    if (enabled) return handle(verb, () => latest.current());
  }, [handle, verb, enabled]);
}
