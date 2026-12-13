// The one side panel slot on the right of every page. The conversation, a fact and "Ayrıntılar"
// (Details) take turns in it, one at a time, with a back line to what it showed before.
// This file is the slot's small API: open with a kind and a payload, back, close (and reopen).
// The conversation, the fact and Details fill it in later tasks (docs of F1: wave 2, batch 2).
//
// The rules:
// - It never opens by itself: only a call to open() or reopen() from a touch or a key opens it.
// - Close lets go of it fully (Esc). What it showed is kept, so reopen() restores it.
//   The scroll place of each thing it showed is kept by SidePanel.tsx.
// - Open with something else while it is open: what it showed goes on the back line.

import { createContext, type ReactNode, useContext, useMemo, useReducer } from "react";

/** What each kind of content carries. Later tasks widen these. */
export type PanelPayloads = {
  /** The typed question. The conversation itself is built in A1. */
  conversation: { text: string };
  /** A fact (bilgi), by its Brain and its id (C3: GET claims/:id). */
  fact: {
    slug: string;
    id: string;
    /** B4B: set when a hand fix just wrote this bilgi; the id of the one it replaced. */
    replaces?: string;
  };
  /** A thing, as a dot on the Map opens it (GET things/:id). */
  thing: {
    slug: string;
    id: string /** The thing's own name: the panel's title. */;
    name?: string;
  };
  /** A source record (GET records/:id). */
  source: { slug: string; id: string };
  /** "Ayrıntılar" of an answer, by the answer's id. */
  details: { about: string };
  /** A numbered mark or chip of an answer: its source line (the proof). */
  proof: { answerId: string; n: number };
  /** One change set of a Brain (B10D): its counts, its ten examples and its full list. */
  change: { slug: string; id: string };
  /** The Brain's change sets, newest first (B10D). */
  changes: { slug: string; recordId?: string };
};
export type PanelKind = keyof PanelPayloads;

export type PanelEntry = {
  [K in PanelKind]: { id: number; kind: K; payload: PanelPayloads[K] };
}[PanelKind];

export type PanelState = {
  open: boolean;
  /** What the slot shows, or showed when it was closed. Null before anything was opened. */
  current: PanelEntry | null;
  /** What it showed before, newest last. The back line goes to the last one. */
  back: readonly PanelEntry[];
  /** The "answer ready" mark on "Sor": set while the panel is closed, cleared when it opens. */
  ready: boolean;
  /** Counts entries, so each one has its own id (its scroll place hangs on it). */
  next: number;
};

export const closedPanel: PanelState = {
  open: false,
  current: null,
  back: [],
  ready: false,
  next: 1,
};

type Action =
  | { type: "open"; kind: PanelKind; payload: PanelPayloads[PanelKind] }
  | { type: "back" }
  | { type: "close" }
  | { type: "reopen" }
  | { type: "ready" };

const same = (a: PanelEntry, kind: PanelKind, payload: unknown) =>
  a.kind === kind && JSON.stringify(a.payload) === JSON.stringify(payload);

export function panelReducer(state: PanelState, action: Action): PanelState {
  switch (action.type) {
    case "open": {
      const entry = { id: state.next, kind: action.kind, payload: action.payload } as PanelEntry;
      if (!state.open || state.current === null) {
        // From closed: a fresh start. The old back line belongs to what was let go.
        return { open: true, current: entry, back: [], ready: false, next: state.next + 1 };
      }
      // Asking for what is already shown changes nothing.
      if (same(state.current, action.kind, action.payload)) return state;
      return {
        open: true,
        current: entry,
        back: [...state.back, state.current],
        ready: false,
        next: state.next + 1,
      };
    }
    case "back": {
      const before = state.back.at(-1);
      if (!state.open || before === undefined) return state;
      return { ...state, current: before, back: state.back.slice(0, -1) };
    }
    case "close":
      return state.open ? { ...state, open: false } : state;
    case "reopen":
      return state.current === null || state.open ? state : { ...state, open: true, ready: false };
    case "ready":
      // Only a closed panel carries the mark: an open one is already showing the answer.
      return state.open || state.ready ? state : { ...state, ready: true };
  }
}

export type Panel = {
  state: PanelState;
  open<K extends PanelKind>(kind: K, payload: PanelPayloads[K]): void;
  back(): void;
  close(): void;
  /** An answer is ready while the panel is closed: "Sor" shows its mark. A1 calls this. */
  markReady(): void;
  /** Opens what it showed last, where it was scrolled to. Does nothing before a first open. */
  reopen(): void;
  /**
   * "Yan yana aç" (side by side), when a page has it, folds the panel away. It is a close: the
   * page takes the whole width, and reopen() brings the panel back as it was.
   */
  foldAway(): void;
};

const PanelContext = createContext<Panel | null>(null);

/** What had the focus outside the panel when it last opened: Esc gives the focus back to it (G0, 12 Dec). */
let opener: HTMLElement | null = null;
function noteOpener() {
  const active = document.activeElement;
  const inside = document.querySelector("aside[aria-label='Yan panel']");
  if (active instanceof HTMLElement && active !== document.body && !inside?.contains(active)) {
    opener = active;
  }
}
/** The element the focus goes back to when the panel closes, while it is still drawn; else null. */
export function panelOpener(): HTMLElement | null {
  return opener?.isConnected ? opener : null;
}

/** C2.3: true in the customer's frame, which has no conversation: nothing there offers to ask ("Sor"). */
const NoTalkContext = createContext(false);
export const NoTalkProvider = ({ children }: { children: ReactNode }) => (
  <NoTalkContext.Provider value={true}>{children}</NoTalkContext.Provider>
);
export const useNoTalk = () => useContext(NoTalkContext);

export function PanelProvider({ children }: { children: ReactNode }) {
  const [state, send] = useReducer(panelReducer, closedPanel);
  const panel = useMemo<Panel>(
    () => ({
      state,
      open: (kind, payload) => {
        noteOpener();
        send({ type: "open", kind, payload });
      },
      back: () => send({ type: "back" }),
      close: () => send({ type: "close" }),
      reopen: () => {
        noteOpener();
        send({ type: "reopen" });
      },
      markReady: () => send({ type: "ready" }),
      foldAway: () => send({ type: "close" }),
    }),
    [state],
  );
  return <PanelContext.Provider value={panel}>{children}</PanelContext.Provider>;
}

/** The panel where there is one (a window drawn on its own, as in a test, has none). */
export function useOptionalPanel(): Panel | null {
  return useContext(PanelContext);
}

export function usePanel(): Panel {
  const panel = useContext(PanelContext);
  if (panel === null) throw new Error("usePanel needs a PanelProvider above it");
  return panel;
}
