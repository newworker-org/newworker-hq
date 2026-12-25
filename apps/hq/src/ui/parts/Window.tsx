// Window: the one window part, two modes (screen book sitting 1, SPEC B1; ruled 13 Dec 2026).
//
// Every window has the same anatomy: a head of 48 (icon, title 16/500, a grey-5 sub line, the target
// chip: the Brain's colour square and name, or a picker when opened from the HQ; the window's controls
// as icon buttons with tips, then Kapat), tabs of 40 where it has more than one view (a 2 px line
// slides in 180), the body, and a foot of 64 where there is a decision (left the consequence in
// numbers, right Geri and the one main button). Grey-1 ground, 1 px grey-3 edge, no shadow.
//
// odak (deciding): centred in the page box, the page dimmed (night at 74%), one at a time. Esc or a
// press on the dim closes it (once it has stood for half a second); while its job runs it folds into its job tile instead ("Sola al",
// shrinking in 320 toward the element the caller names, or a plain close when there is none). Tab
// stays inside. The first field has the focus on open.
//
// serbest (looking, asking, an agent): opens in the middle of the page box, the page not dimmed and
// usable. Moves by its head, resizes from its lower right corner (at least 360 × 320), and opens next
// time where it was left. Küçült folds it to its head, which rests at the bottom right above the strip.
// Sabitle keeps it across pages and Brains. Büyüt fills the page box less 24 a side. At most three: a
// fourth closes the oldest unpinned with "<title> kapandı · Geri aç".
//
// Motion: opening grows out of the control that opened it (scale from .96, 8 px rise, opacity) in 320;
// the dim comes in 180; closing goes back toward its control in 180, and the focus returns to it.
// Küçült folds in 180. With less motion asked for, nothing moves.
//
// The danger Dialog (Dialog.tsx) is not this part and stays as it is.

import { Menu as Base } from "@base-ui/react/menu";
import { Tabs as BaseTabs } from "@base-ui/react/tabs";
import { useRouterState } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowLeftToLine,
  ChevronDown,
  ExternalLink,
  type LucideIcon,
  Maximize2,
  Minimize2,
  Minus,
  Pin,
  X,
} from "lucide-react";
import {
  type KeyboardEvent,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { LAYER } from "../layers.js";
import { Button } from "./Button.js";
import { type Colour, Swatch } from "./Swatch.js";
import { look, press } from "./state.js";
import { toasts } from "./Toast.js";

export type WinMode = "odak" | "serbest";
export type WinBrain = {
  name: string;
  colour: Colour;
  /** The bar's own square for this Brain (its classes), so the window and the bar agree. */
  fill?: string;
};
/** A Brain the picker offers (a window opened from the HQ works on a named Brain only). */
export type WinPickBrain = WinBrain & { id: string };
export type WinTab = { key: string; label: string; dot?: boolean };
export type WinControl = "fold" | "pin" | "max";
/** w × h at 1536; wl × hl from 2200 wide. "auto": as tall as its content. */
export type WinSize = { w: number; h: number | "auto"; wl?: number; hl?: number | "auto" };

export type Win = {
  id: string;
  /** Default serbest. */
  mode?: WinMode;
  title: string;
  icon?: LucideIcon;
  /** The grey-5 line after the title: words, or a node (the team window's state, with its blink). */
  sub?: ReactNode;
  /** The Brain the window works on: the chip. Null with `pick`: "Hangi Beyne?". */
  brain?: WinBrain | null;
  /** Opened from the HQ: the chip is a picker over these Brains. */
  pick?: WinPickBrain[];
  /** The picker is open when the window opens: the chip reads it once, then the store clears it. */
  pickOpen?: boolean;
  /** The id of the Brain picked so far. */
  picked?: string;
  onPick?: (id: string) => void;
  /** The icon controls. Default: Küçült, Sabitle, Büyüt for serbest; none for odak. */
  controls?: WinControl[];
  /** Its job runs now: Esc and "Sola al" fold it into the job's tile instead of closing it. */
  running?: boolean;
  /** Where "Sola al" shrinks to (the job's tile on the left strip). None: a plain close. */
  foldTo?: () => Element | null;
  /** odak: the inside was reached from another one: an arrow at the head's start goes back to it. */
  back?: { label: string; run: () => void };
  /**
   * odak: names what the window holds now. When it changes, the inside was replaced: the window is placed again at its
   * new size and the focus goes into the new inside.
   */
  step?: string;
  /** Where the focus lands when it opens. "window": on the window itself, for a thing to read first. */
  focus?: "field" | "window";
  /**
   * odak: "all" lets it stand over the bars too, not only over the page, and under 760 px wide it fills the whole layer
   * (the customer's pages, hub/).
   */
  over?: "all";
  /** odak: the walk through several items (the decision window's "2 / 10", Önceki, Sonraki), at the head's right. */
  walk?: ReactNode;
  tabs?: WinTab[];
  tab?: string;
  body?: ReactNode | ((win: Win) => ReactNode);
  /** Where there is a decision. `sum`: the consequence in numbers; `actions`: Geri and the main button. */
  foot?:
    | { sum?: ReactNode; actions: ReactNode }
    | ((win: Win) => { sum?: ReactNode; actions: ReactNode });
  size?: WinSize;
  /**
   * serbest: the window grows `by` px at its `side` while a body needs the room (Sor's source paper).
   * Set by `windows.resize`; only given where the room is there, else `data-grown` is not set.
   */
  grow?: { by: number; side: "start" };
  /** Tam sayfa: the same thing as its own page. */
  href?: string;
  pinned?: boolean;
  /** serbest: folded to its head. */
  folded?: boolean;
  /** serbest: Büyüt. */
  max?: boolean;
  /** Going away, 180; removed when the motion ends. */
  closing?: boolean;
  /** Shrinking into its job tile, 320. */
  folding?: boolean;
  /** Called once when it goes: closed, folded into its tile, replaced, evicted or left behind. */
  onClose?: (why: CloseWhy) => void;
};
export type CloseWhy = "close" | "esc" | "fold" | "replace" | "evict" | "page";

/** At most three serbest windows at once. */
export const MAX_WINDOWS = 3;
/** A little past the 180 ms motion: a closing window is gone by then, moved or not. */
const CLOSE_MS = 250;
const FOLD_MS = 420;
/** The smallest a serbest window may be made. */
export const MIN_W = 360;
export const MIN_H = 320;
/** Under this width a window with over: "all" takes the whole layer. */
export const PHONE_W = 760;
const EASE = "cubic-bezier(0.2, 0, 0, 1)";

export const modeOf = (win: Win): WinMode => win.mode ?? "serbest";
export const controlsOf = (win: Win): WinControl[] =>
  (win.controls ?? (modeOf(win) === "serbest" ? ["fold", "pin", "max"] : [])).filter(
    (c) =>
      modeOf(win) === "serbest" ||
      // odak: no Sabitle, no Büyüt; Sola al only while its job runs.
      (c === "fold" && win.running),
  );

type Place = { x: number; y: number; w: number; h: number | "auto" };

/** A double press is two within half a second. */
const STAND_MS = 500;

/**
 * The stack of windows: a small store outside React, so every page sees the same windows. The app has
 * one (`windows`); the bench makes one per drawn state.
 */
export function createWindows() {
  let open: (Win & { z: number; foldAt?: number })[] = [];
  let z = 0;
  const listeners = new Set<() => void>();
  /** What had the focus when each window opened: it gets the focus back when the window goes. */
  const openers = new Map<string, HTMLElement>();
  /** serbest: where each window was left, by id, for this visit. */
  const places = new Map<string, Place>();
  const removals = new Map<string, ReturnType<typeof setTimeout>>();
  const cancelRemoval = (id: string) => {
    const t = removals.get(id);
    if (t !== undefined) clearTimeout(t);
    removals.delete(id);
  };
  const set = (next: typeof open) => {
    open = next;
    for (const listener of listeners) listener();
  };
  const patch = (id: string, change: Partial<Win>) =>
    set(open.map((w) => (w.id === id ? { ...w, ...change } : w)));
  const live = () => open.filter((w) => !w.closing && !w.folding);

  function giveBack(id: string) {
    const opener = openers.get(id);
    openers.delete(id);
    const box = document.querySelector(`[data-win-id="${CSS.escape(id)}"]`);
    const active = document.activeElement;
    const lost = active === null || active === document.body || (box?.contains(active) ?? false);
    if (lost && opener?.isConnected) opener.focus({ preventScroll: true });
  }

  const store = {
    /**
     * How long a window stands still before a press counts, in ms. The second press of a double press lands on what the
     * first one brought: beside a smaller window, or on a button that was not there before.
     */
    standMs: STAND_MS,
    get: () => open,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    opener: (id: string) => openers.get(id) ?? null,
    place: (id: string) => places.get(id),
    remember(id: string, at: Place) {
      places.set(id, at);
    },
    open(win: Win, from?: HTMLElement | null) {
      const there = open.find((w) => w.id === win.id);
      if (there) {
        // Opened again while it was going: the pending removal is cancelled (the frame's own motion
        // end checks the window is still closing), and it gets its opener back for the focus.
        cancelRemoval(win.id);
        const back = from ?? document.activeElement;
        if (!openers.has(win.id) && back instanceof HTMLElement && back !== document.body)
          openers.set(win.id, back);
        // Opened again: it comes to the front, unfolded, with what it was given now.
        patch(win.id, { ...win, closing: false, folding: false, folded: false, z: ++z } as Win);
        return;
      }
      const active = from ?? document.activeElement;
      if (active instanceof HTMLElement && active !== document.body) openers.set(win.id, active);
      let next = [...open];
      if (modeOf(win) === "odak") {
        // One at a time: a new odak window takes the place of the old one at once.
        for (const old of next.filter((w) => modeOf(w) === "odak")) {
          old.onClose?.("replace");
          openers.delete(old.id);
        }
        next = next.filter((w) => modeOf(w) !== "odak");
      } else {
        const serbest = next.filter((w) => modeOf(w) === "serbest" && !w.closing);
        if (serbest.length >= MAX_WINDOWS) {
          const oldest = [...serbest].sort((a, b) => a.z - b.z).find((w) => !w.pinned);
          if (!oldest) {
            // Three pinned: nothing is closed behind the person's back, and the person is told.
            toasts.show({ line: "Üç sabit pencere açık. Birini kapatın." });
            return;
          }
          next = next.filter((w) => w !== oldest);
          oldest.onClose?.("evict");
          openers.delete(oldest.id);
          const { z: _z, foldAt: _f, closing: _c, folding: _g, ...again } = oldest;
          toasts.show({
            line: `${oldest.title} kapandı`,
            action: { label: "Geri aç", run: () => store.open({ ...again, folded: false }) },
          });
        }
      }
      set([...next, { ...win, closing: false, folding: false, z: ++z }]);
    },
    /** Closes in 180: marked closing; the frame removes it when its motion ends. */
    close(id: string, why: CloseWhy = "close") {
      const win = open.find((w) => w.id === id);
      if (!win || win.closing) return;
      giveBack(id);
      win.onClose?.(why);
      patch(id, { closing: true });
      cancelRemoval(id);
      removals.set(
        id,
        setTimeout(() => store.remove(id), CLOSE_MS),
      );
    },
    /** Esc, or a press on the dim: a running odak job folds into its tile; anything else closes. */
    escape(id: string) {
      const win = open.find((w) => w.id === id);
      if (!win) return;
      if (win.running) store.fold(id);
      else store.close(id, "esc");
    },
    /** Küçült (serbest: to its head) or Sola al (a running job: into its tile). */
    fold(id: string) {
      const win = open.find((w) => w.id === id);
      if (!win || win.closing || win.folding) return;
      if (win.running) {
        const tile = win.foldTo?.() ?? null;
        if (!tile) return store.close(id, "fold");
        win.onClose?.("fold");
        openers.delete(id);
        patch(id, { folding: true });
        cancelRemoval(id);
        removals.set(
          id,
          setTimeout(() => store.remove(id), FOLD_MS),
        );
        return;
      }
      if (modeOf(win) === "odak") return store.close(id, "fold");
      set(
        open.map((w) =>
          w.id === id ? { ...w, folded: true, max: false, foldAt: ++z, z: ++z } : w,
        ),
      );
    },
    unfold: (id: string) =>
      set(open.map((w) => (w.id === id ? { ...w, folded: false, z: ++z } : w))),
    remove(id: string) {
      cancelRemoval(id);
      set(open.filter((w) => w.id !== id));
    },
    toggle: (id: string, key: "pinned" | "max") => {
      const win = open.find((w) => w.id === id);
      if (win) patch(id, { [key]: !win[key] });
    },
    tab: (id: string, key: string) => patch(id, { tab: key }),
    /**
     * Grows a serbest window `by` px toward `side` (start: to the left), or gives it back (`grow: 0`).
     * The frame keeps it inside the room: with none, the window stays as it is and has no `data-grown`.
     */
    resize(id: string, to: { grow: number; side?: "start" }) {
      const win = open.find((w) => w.id === id);
      if (!win || modeOf(win) !== "serbest") return;
      const now = win.grow?.by ?? 0;
      if (now === to.grow) return;
      patch(id, { grow: to.grow > 0 ? { by: to.grow, side: to.side ?? "start" } : undefined });
    },
    /** The picker was opened on arrival: it does not open again when the chip is drawn again. */
    settle(id: string) {
      if (open.find((w) => w.id === id)?.pickOpen) patch(id, { pickOpen: false });
    },
    pick(id: string, brain: string) {
      const win = open.find((w) => w.id === id);
      const found = win?.pick?.find((b) => b.id === brain);
      if (!win || !found) return;
      patch(id, { picked: brain, brain: found });
      win.onPick?.(brain);
    },
    /** A press anywhere on a serbest window brings it to the front. */
    front(id: string) {
      const win = open.find((w) => w.id === id);
      if (!win || modeOf(win) === "odak" || win.z === z) return;
      patch(id, { z: ++z } as Partial<Win>);
    },
    /** Leaving the page or the Brain: the unpinned ones close; the pinned stay. */
    leavePage() {
      for (const w of open) {
        if (w.pinned) continue;
        w.onClose?.("page");
        cancelRemoval(w.id);
        openers.delete(w.id);
      }
      set(open.filter((w) => w.pinned));
    },
    /** The open ones that are not on their way out. */
    live,
    reset() {
      for (const t of removals.values()) clearTimeout(t);
      removals.clear();
      openers.clear();
      places.clear();
      set([]);
    },
  };
  return store;
}

export type Windows = ReturnType<typeof createWindows>;

/** The app's windows. */
export const windows = createWindows();

// ---------- measuring and moving ----------

const reduced = () =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** A motion token in ms, also as the bench's slow motion writes it ("calc(320ms * 5)"). */
function tokenMs(el: Element, name: "--nw-fast" | "--nw-panel", fallback: number): number {
  const raw = getComputedStyle(el).getPropertyValue(name);
  const ms = Number.parseFloat(/([\d.]+)\s*ms/.exec(raw)?.[1] ?? "");
  const times = Number.parseFloat(/\*\s*([\d.]+)/.exec(raw)?.[1] ?? "1");
  return Number.isFinite(ms) ? ms * (Number.isFinite(times) ? times : 1) : fallback;
}

function move(el: HTMLElement, frames: Keyframe[], ms: number, done?: () => void) {
  if (reduced() || typeof el.animate !== "function") {
    done?.();
    return undefined;
  }
  const motion = el.animate(frames, { duration: ms, easing: EASE });
  if (done) motion.finished.then(done, done);
  return motion;
}

/**
 * The one place the window part writes a size or a place on an element: where a window stands and how
 * big it is are the person's (dragged, resized, remembered), not the look's, so they cannot come from
 * index.css. Only the four custom properties the classes of the window read. (look.test.ts names this line.)
 */
const put = (el: HTMLElement, k: string, v: string) => el.style.setProperty(`--win-${k}`, v);

type Box = { x: number; y: number; w: number; h: number };
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, Math.max(lo, hi)));

/** The layer, the app around it (the viewport, or the bench's stage) and the page box, in the layer's frame. */
function frameOf(layer: HTMLElement, stage: boolean): { app: Box; page: Box; room: Box } {
  const l = layer.getBoundingClientRect();
  const room = { x: 0, y: 0, w: l.width, h: l.height };
  const app = stage ? room : { x: -l.left, y: -l.top, w: window.innerWidth, h: window.innerHeight };
  const main = layer.parentElement?.querySelector<HTMLElement>(":scope > main, [data-page-box]");
  const m = main?.getBoundingClientRect();
  const page =
    m && m.width > 0 ? { x: m.left - l.left, y: m.top - l.top, w: m.width, h: m.height } : room;
  return { app, page, room };
}

function wanted(win: Win, page: Box) {
  const wide = window.innerWidth >= 2200;
  const size = win.size ?? { w: 720, h: 640 };
  let w = (wide && size.wl) || size.w;
  let h: number | "auto" = (wide && size.hl) || size.h;
  w = Math.min(w, page.w - 48);
  if (h !== "auto") h = Math.min(h, page.h - 48);
  return { w, h };
}

/** Sets where a window stands, from its mode, its state and what is remembered. Returns its box. */
function layout(
  el: HTMLElement,
  win: Win,
  ctx: { layer: HTMLElement; stage: boolean; store: Windows; keepY?: number | null },
): Box {
  const { app, page: main, room } = frameOf(ctx.layer, ctx.stage);
  const all = win.over === "all" && modeOf(win) === "odak";
  const page = all ? room : main;
  const middle = all ? room : app;
  const list = ctx.store.get();
  if (win.folded) {
    const folded = list
      .filter((w) => w.folded && !w.closing)
      .sort((a, b) => (a.foldAt ?? 0) - (b.foldAt ?? 0));
    const i = Math.max(
      0,
      folded.findIndex((w) => w.id === win.id),
    );
    const box = {
      x: page.x + page.w - 24 - 280 - i * 288,
      y: page.y + page.h - 16 - 48,
      w: 280,
      h: 48,
    };
    setBox(el, box, "48px");
    return box;
  }
  if (win.max) {
    const box = { x: page.x + 24, y: page.y + 24, w: page.w - 48, h: page.h - 48 };
    setBox(el, box);
    return box;
  }
  const serbest = modeOf(win) === "serbest";
  if (all && room.w < PHONE_W) {
    setBox(el, room);
    return room;
  }
  let { w, h } = wanted(win, page);
  const kept = serbest ? ctx.store.place(win.id) : undefined;
  if (kept) {
    w = kept.w;
    h = kept.h;
  }
  // What is remembered is the window without its growth (see `drag`), so the growth is added once.
  if (serbest) {
    w = clamp(w, MIN_W, room.w);
    if (h !== "auto") h = clamp(h, MIN_H, room.h);
  }
  put(el, "w", `${Math.round(w)}px`);
  if (h === "auto") {
    put(el, "h", "auto");
    put(el, "max-h", `${Math.max(240, page.h - (all ? 48 : 96))}px`);
    put(el, "min-h", "240px");
  } else {
    put(el, "h", `${Math.round(h)}px`);
    put(el, "max-h", "none");
    put(el, "min-h", "0px");
  }
  const tall = h === "auto" ? el.offsetHeight || 240 : h;
  let x: number;
  let y: number;
  if (!serbest) {
    // Centred on the app, kept inside the page box.
    x = clamp(middle.x + (middle.w - w) / 2, page.x + 24, page.x + page.w - 24 - w);
    y = ctx.keepY ?? middle.y + (middle.h - tall) / 2;
    y = clamp(y, page.y + 24, page.y + page.h - 24 - tall);
  } else if (kept) {
    x = clamp(kept.x, 0, room.w - w);
    y = clamp(kept.y, 0, room.h - tall);
  } else {
    x = page.x + (page.w - w) / 2;
    y = page.y + (page.h - tall) / 2;
    // Never exactly over another: 32 down and right, at most six times.
    const others = list.filter((o) => o.id !== win.id && modeOf(o) === "serbest" && !o.folded);
    const taken = (px: number, py: number) =>
      others.some((o) => {
        const at = ctx.store.place(o.id) ?? spots.get(o.id);
        return at !== undefined && Math.abs(at.x - px) < 8 && Math.abs(at.y - py) < 8;
      });
    for (let n = 0; n < 6 && taken(x, y); n++) {
      x += 32;
      y += 32;
    }
    x = clamp(x, 0, room.w - w);
    y = clamp(y, 0, room.h - tall);
  }
  // Grown from its body (Sor's source paper): the width is added at the start side, only where the
  // room is (not past the page's left edge); else it stays as it was, without `data-grown`.
  const by = serbest && win.grow ? win.grow.by : 0;
  if (by > 0 && x - by >= page.x - 8) {
    x -= by;
    w += by;
    put(el, "w", `${Math.round(w)}px`);
    el.setAttribute("data-grown", String(by));
  } else el.removeAttribute("data-grown");
  put(el, "x", `${Math.round(x)}px`);
  put(el, "y", `${Math.round(y)}px`);
  const box = { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(tall) };
  spots.set(win.id, { ...box, h: h === "auto" ? "auto" : box.h });
  return box;
}
/** Where each drawn window stands now (for "never exactly over another"). */
const spots = new Map<string, Place>();

function setBox(el: HTMLElement, box: Box, h?: string) {
  put(el, "x", `${Math.round(box.x)}px`);
  put(el, "y", `${Math.round(box.y)}px`);
  put(el, "w", `${Math.round(box.w)}px`);
  put(el, "h", h ?? `${Math.round(box.h)}px`);
  put(el, "max-h", "none");
  put(el, "min-h", "0px");
}

/** Where the focus goes in a window that opened, or whose inside was replaced. */
function land(el: HTMLElement, win: Win) {
  const field =
    win.focus === "window" ? null : el.querySelector<HTMLElement>(`[data-win-body] :is(${FIELD})`);
  (field ?? el).focus({ preventScroll: true });
}

/** The transform origin that makes a window grow out of (or go back to) its control. */
function originOf(el: HTMLElement, from: HTMLElement | null): string {
  if (!from?.isConnected || from.getClientRects().length === 0) return "50% 50%";
  const a = el.getBoundingClientRect();
  const b = from.getBoundingClientRect();
  return `${Math.round(b.left + b.width / 2 - a.left)}px ${Math.round(b.top + b.height / 2 - a.top)}px`;
}

const FOCUSABLE =
  'button:not([disabled]),input:not([disabled]):not([type=hidden]),textarea:not([disabled]),select:not([disabled]),a[href],[tabindex]:not([tabindex="-1"])';
/** Focusables that can be reached now: not hidden, inert, display none, or inside hidden="until-found". */
function reachable(root: HTMLElement): HTMLElement[] {
  const measured = root.getClientRects().length > 0;
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((node) => {
    if (node.closest("[hidden],[inert]")) return false;
    for (let n: HTMLElement | null = node; n && n !== root.parentElement; n = n.parentElement)
      if (getComputedStyle(n).display === "none" || getComputedStyle(n).visibility === "hidden")
        return false;
    // Zero size, where the room can be measured at all (jsdom has no layout).
    if (measured && node.getClientRects().length === 0) return false;
    return true;
  });
}
const FIELD =
  "input:not([type=hidden]):not([disabled]),textarea:not([disabled]),[autofocus],[data-autofocus]";

// ---------- drawing ----------

const RANK = [LAYER.window, "z-21", "z-22", "z-23", "z-24", "z-25"];

const glyph = (Icon: LucideIcon, size = 16) => (
  <Icon
    aria-hidden="true"
    size={size}
    strokeWidth={1.6}
    strokeLinecap="square"
    strokeLinejoin="miter"
    className="flex-none"
  />
);

/** The target chip: the Brain's colour square and name; a picker over the Brains from the HQ. */
function TargetChip({ win, store, open }: { win: Win; store: Windows; open?: boolean }) {
  const brain = win.brain ?? null;
  const square = brain ? (
    brain.fill ? (
      <i aria-hidden="true" className={`block size-square flex-none border ${brain.fill}`} />
    ) : (
      <Swatch colour={brain.colour} />
    )
  ) : null;
  const words = <span className="truncate">{brain ? brain.name : "Hangi Beyne?"}</span>;
  // The picker was asked open on arrival: once. The store clears the field, so a chip drawn again
  // (the window folded and unfolded) starts closed.
  const asked = useRef(win.pickOpen);
  useEffect(() => {
    if (win.pickOpen) store.settle(win.id);
  }, [win.pickOpen, win.id, store]);
  const chip =
    "text-num inline-flex h-6 max-w-[240px] flex-none items-center gap-1.5 border border-grey-3 px-2 text-grey-6 whitespace-nowrap";
  if (!win.pick) {
    if (!brain) return null;
    return (
      <span data-win-chip="" className={chip}>
        {square}
        {words}
      </span>
    );
  }
  return (
    <Base.Root modal={false} defaultOpen={open ?? asked.current}>
      <Base.Trigger
        data-win-chip=""
        aria-label={brain ? `Beyin: ${brain.name}. Beyin seç` : "Beyin seç"}
        onPointerDown={press.onPointerDown}
        className={`${chip} cursor-pointer hov:bg-grey-2 hov:text-paper prs:bg-grey-3 data-[popup-open]:bg-grey-2 data-[popup-open]:text-paper ${look.motion} ${look.focus}`}
      >
        {square}
        {words}
        {glyph(ChevronDown, 12)}
      </Base.Trigger>
      <Base.Portal>
        <Base.Positioner sideOffset={8} align="start" className={LAYER.menu}>
          <Base.Popup
            data-win-pick=""
            className={`flex max-h-[320px] w-[280px] flex-col overflow-auto border border-grey-4 bg-grey-1 outline-none ${look.closing}`}
          >
            {win.pick.map((b) => {
              const on = b.id === (win.picked ?? null);
              return (
                <Base.Item
                  key={b.id}
                  aria-current={on || undefined}
                  onClick={() => store.pick(win.id, b.id)}
                  className="flex h-9 flex-none cursor-pointer items-center gap-2 border-l-2 border-transparent px-3 whitespace-nowrap text-grey-6 outline-none transition-colors data-[highlighted]:bg-grey-2 data-[highlighted]:text-paper aria-[current]:border-paper aria-[current]:bg-grey-2 aria-[current]:text-paper"
                >
                  {b.fill ? (
                    <i
                      aria-hidden="true"
                      className={`block size-square flex-none border ${b.fill}`}
                    />
                  ) : (
                    <Swatch colour={b.colour} />
                  )}
                  <span className="min-w-0 flex-1 truncate">{b.name}</span>
                </Base.Item>
              );
            })}
          </Base.Popup>
        </Base.Positioner>
      </Base.Portal>
    </Base.Root>
  );
}

const CONTROL: Record<WinControl, (win: Win) => { icon: LucideIcon; label: string }> = {
  fold: (win) =>
    win.running ? { icon: ArrowLeftToLine, label: "Sola al" } : { icon: Minus, label: "Küçült" },
  pin: (win) => ({ icon: Pin, label: win.pinned ? "Sabiti kaldır" : "Sabitle" }),
  max: (win) =>
    win.max ? { icon: Minimize2, label: "Küçült" } : { icon: Maximize2, label: "Büyüt" },
};

/** The head, 48: what the window is, what it works on, its controls. Drags a serbest window. */
function Head({
  win,
  store,
  pickOpen,
  onDrag,
}: {
  win: Win;
  store: Windows;
  pickOpen?: boolean;
  onDrag?: (event: ReactPointerEvent<HTMLElement>) => void;
}) {
  const folded = !!win.folded;
  const content = (
    <>
      {!folded && win.back && (
        <span className="-ml-2 flex flex-none">
          <Button
            kind="icon"
            size="M"
            glyph={ArrowLeft}
            label={win.back.label}
            onPress={win.back.run}
          />
        </span>
      )}
      {win.icon && <span className="text-paper">{glyph(win.icon)}</span>}
      <h2 id={`win-title-${win.id}`} className="min-w-0 shrink truncate text-lead font-medium">
        {win.title}
      </h2>
      {!folded && win.sub && (
        <span className="text-body min-w-0 shrink truncate text-grey-5">{win.sub}</span>
      )}
      {!folded && <TargetChip win={win} store={store} open={pickOpen} />}
      <span className="min-w-2 flex-1" />
    </>
  );
  const controls = folded ? [] : controlsOf(win);
  return (
    <header
      data-win-head=""
      onPointerDown={folded ? undefined : onDrag}
      className={`relative flex h-12 min-w-0 flex-none items-center gap-3 pr-2 pl-4 select-none ${
        folded ? "" : "border-b border-grey-2"
      } ${modeOf(win) === "serbest" && !folded && !win.max ? "cursor-move touch-none" : ""}`}
    >
      {folded ? (
        // Folded: the head is one press that opens it again.
        <button
          type="button"
          data-win-unfold=""
          aria-label={`${win.title}: aç`}
          onPointerDown={press.onPointerDown}
          onClick={() => store.unfold(win.id)}
          className={`-my-px -ml-4 flex h-12 min-w-0 flex-1 cursor-pointer items-center gap-3 pl-4 text-left hov:bg-grey-2 prs:bg-grey-3 ${look.motion} ${look.focus}`}
        >
          {content}
        </button>
      ) : (
        content
      )}
      <span className="flex flex-none items-center">
        {!folded && win.walk}
        {controls.map((c) => {
          const { icon, label } = CONTROL[c](win);
          return (
            <Button
              key={c}
              kind="icon"
              size="M"
              glyph={icon}
              label={label}
              pressed={c === "pin" ? !!win.pinned : undefined}
              className={c === "pin" && win.pinned ? "text-paper" : ""}
              onPress={() =>
                c === "fold"
                  ? store.fold(win.id)
                  : store.toggle(win.id, c === "pin" ? "pinned" : "max")
              }
            />
          );
        })}
        {!folded && win.href && (
          <Button kind="icon" size="M" glyph={ExternalLink} label="Tam sayfa" href={win.href} />
        )}
        <Button
          kind="icon"
          size="M"
          glyph={X}
          label="Kapat"
          keys="Esc"
          onPress={() => store.close(win.id)}
        />
      </span>
    </header>
  );
}

/** The tabs, 40: words of the body size, the 2 px line under the chosen one slides in 180. */
function WinTabs({ win, store }: { win: Win; store: Windows }) {
  const tabs = win.tabs ?? [];
  const value = win.tab ?? tabs[0]?.key;
  return (
    <BaseTabs.Root value={value} onValueChange={(next) => store.tab(win.id, String(next))}>
      <BaseTabs.List
        aria-label={`${win.title}: görünümler`}
        className="relative flex h-10 flex-none items-stretch gap-1 border-b border-grey-2 px-1"
      >
        {tabs.map((t) => (
          <BaseTabs.Tab
            key={t.key}
            value={t.key}
            onPointerDown={press.onPointerDown}
            className={`text-body flex cursor-pointer items-center gap-2 px-3 font-medium whitespace-nowrap text-grey-5 hov:text-paper prs:bg-grey-2 data-[active]:text-paper ${look.motion} ${look.focus}`}
          >
            {t.label}
            {t.dot && <i aria-hidden="true" className="block size-1.5 flex-none bg-yellow" />}
          </BaseTabs.Tab>
        ))}
        <BaseTabs.Indicator className="absolute -bottom-px left-[calc(var(--active-tab-left)+12px)] h-0.5 w-[calc(var(--active-tab-width)-24px)] bg-paper transition-[left,width] motion-reduce:transition-none" />
      </BaseTabs.List>
    </BaseTabs.Root>
  );
}

/** One window, drawn, placed and moved. */
export function WindowFrame({
  win,
  store = windows,
  layer,
  stage = false,
  tick = 0,
  pickOpen,
}: {
  win: Win & { z?: number };
  store?: Windows;
  /** The layer it stands in. */
  layer: HTMLElement | null;
  /** The bench: the stage is the app. */
  stage?: boolean;
  /** Changes when the room changes size: the window is placed again. */
  tick?: number;
  /** The bench: the picker drawn open. */
  pickOpen?: boolean;
}) {
  const ref = useRef<HTMLElement>(null);
  const odak = modeOf(win) === "odak";
  const keepY = useRef<number | null>(null);
  const first = useRef(true);
  const was = useRef({ folded: !!win.folded, max: !!win.max, grown: "", step: win.step });
  /** Ends a drag in progress (listeners off), also when the frame goes away in the middle of it. */
  const endDrag = useRef<(() => void) | null>(null);
  useEffect(() => () => endDrag.current?.(), []);

  // Placed before it is painted; placed again when it folds, grows, changes tab or the room changes.
  // biome-ignore lint/correctness/useExhaustiveDependencies: these are the changes that move it.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !layer || win.closing || win.folding) return;
    const stepped = !first.current && was.current.step !== win.step;
    // Another inside, another size: it stands in the middle again.
    if (stepped) keepY.current = null;
    const before = first.current ? null : el.getBoundingClientRect();
    const x0 = el.offsetLeft;
    const w0 = el.offsetWidth;
    const box = layout(el, win, { layer, stage, store, keepY: keepY.current });
    if (odak && keepY.current === null) keepY.current = box.y;
    if (first.current) {
      first.current = false;
      // Opening: out of the control that opened it, 8 px rise, scale from .96, in 320.
      const origin = originOf(el, store.opener(win.id));
      move(
        el,
        [
          { opacity: 0, transform: "translateY(8px) scale(.96)", transformOrigin: origin },
          { opacity: 1, transform: "none", transformOrigin: origin },
        ],
        tokenMs(el, "--nw-panel", 320),
      );
      land(el, win);
      return;
    }
    // Only its answer came (step), and somebody is writing in it already: the hand stays where it is.
    const writing = el.querySelector(`[data-win-body] :is(${FIELD}):focus`);
    if (stepped && !writing) land(el, win);
    const changed = was.current.folded !== !!win.folded || was.current.max !== !!win.max;
    const grew = was.current.grown !== (el.getAttribute("data-grown") ?? "");
    was.current = {
      folded: !!win.folded,
      max: !!win.max,
      grown: el.getAttribute("data-grown") ?? "",
      step: win.step,
    };
    if (grew && !changed) {
      // Grown or given back: left edge and width move together, in 320 like the paper that asked.
      move(
        el,
        [
          { left: `${x0}px`, width: `${w0}px` },
          { left: `${box.x}px`, width: `${box.w}px` },
        ],
        tokenMs(el, "--nw-panel", 320),
      );
    }
    if (changed && before) {
      // Küçült and back, Büyüt and back: it slides from where it stood, in 180.
      const after = el.getBoundingClientRect();
      move(
        el,
        [
          { transform: `translate(${before.left - after.left}px, ${before.top - after.top}px)` },
          { transform: "none" },
        ],
        tokenMs(el, "--nw-fast", 180),
      );
      if (win.folded && el.contains(document.activeElement)) el.focus({ preventScroll: true });
    }
  }, [
    layer,
    tick,
    win.folded,
    win.max,
    win.tab,
    win.brain,
    win.closing,
    win.folding,
    win.grow?.by,
    win.step,
    win.size?.w,
  ]);

  // As tall as its content, and the content grew (an answer came, a line was added): kept inside the page.
  // biome-ignore lint/correctness/useExhaustiveDependencies: watched again when the inside or its size changes.
  useEffect(() => {
    const el = ref.current;
    if (!el || !layer || !odak || win.size?.h !== "auto" || typeof ResizeObserver === "undefined")
      return;
    const watch = new ResizeObserver(() => {
      if (!el.hasAttribute("data-closing"))
        layout(el, win, { layer, stage, store, keepY: keepY.current });
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, [layer, odak, win.size?.h, win.size?.w, win.step]);

  // Going: back toward its control in 180, or into its job tile in 320.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (win.closing) {
      const origin = originOf(el, store.opener(win.id));
      // Opened again while it goes: the effect's cleanup cancels this motion and its end does nothing.
      let stale = false;
      const motion = move(
        el,
        [
          { opacity: 1, transform: "none", transformOrigin: origin },
          { opacity: 0, transform: "translateY(8px) scale(.96)", transformOrigin: origin },
        ],
        tokenMs(el, "--nw-fast", 180),
        () => {
          if (!stale) store.remove(win.id);
        },
      );
      return () => {
        stale = true;
        motion?.cancel();
      };
    } else if (win.folding) {
      const tile = win.foldTo?.() ?? null;
      const done = () => {
        store.remove(win.id);
        if (tile instanceof HTMLElement && tile.isConnected) tile.focus({ preventScroll: true });
      };
      if (!tile) return done();
      const a = el.getBoundingClientRect();
      const b = tile.getBoundingClientRect();
      move(
        el,
        [
          { transform: "none", opacity: 1, transformOrigin: "50% 50%" },
          {
            transform: `translate(${b.left + b.width / 2 - (a.left + a.width / 2)}px, ${b.top + b.height / 2 - (a.top + a.height / 2)}px) scale(${b.width / (a.width || 1)}, ${b.height / (a.height || 1)})`,
            opacity: 0,
            transformOrigin: "50% 50%",
          },
        ],
        tokenMs(el, "--nw-panel", 320),
        done,
      );
    }
  }, [win.closing, win.folding, store, win.id, win.foldTo]);

  /** Drag by the head, or size from the corner: the window follows the pointer and remembers. */
  function drag(event: ReactPointerEvent<HTMLElement>, sizing: boolean) {
    const el = ref.current;
    if (!el || !layer || event.button !== 0 || odak || win.folded || win.max) return;
    if (
      !sizing &&
      (event.target as Element).closest("button,a,input,textarea,select,[data-win-chip]")
    )
      return;
    event.preventDefault();
    const room = layer.getBoundingClientRect();
    const x0 = el.offsetLeft;
    const y0 = el.offsetTop;
    const w0 = el.offsetWidth;
    const h0 = el.offsetHeight;
    const sx = event.clientX;
    const sy = event.clientY;
    el.setAttribute("data-moving", sizing ? "size" : "move");
    const follow = (ev: PointerEvent) => {
      const dx = ev.clientX - sx;
      const dy = ev.clientY - sy;
      if (sizing) {
        put(el, "w", `${Math.round(clamp(w0 + dx, MIN_W, room.width - x0))}px`);
        put(el, "h", `${Math.round(clamp(h0 + dy, MIN_H, room.height - y0))}px`);
        put(el, "max-h", "none");
        put(el, "min-h", "0px");
      } else {
        put(el, "x", `${Math.round(clamp(x0 + dx, 0, room.width - w0))}px`);
        put(el, "y", `${Math.round(clamp(y0 + dy, 0, room.height - h0))}px`);
      }
    };
    const stop = () => {
      window.removeEventListener("pointermove", follow);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      endDrag.current = null;
    };
    const up = () => {
      stop();
      el.removeAttribute("data-moving");
      // Without the growth: it is added again when the window is placed.
      const grown = Number(el.getAttribute("data-grown")) || 0;
      store.remember(win.id, {
        x: el.offsetLeft + grown,
        y: el.offsetTop,
        w: el.offsetWidth - grown,
        h: el.offsetHeight,
      });
    };
    endDrag.current = stop;
    window.addEventListener("pointermove", follow);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }

  function keys(event: KeyboardEvent<HTMLElement>) {
    const el = ref.current;
    // Only keys from the window's own elements (a menu's popup lies elsewhere in the page).
    if (!el?.contains(event.target as Node)) return;
    if (event.key === "Escape" && !event.defaultPrevented) {
      event.stopPropagation();
      store.escape(win.id);
      return;
    }
    if (event.key === "Tab" && odak) {
      // Tab stays inside an odak window, over what can be reached and seen.
      const all = reachable(el);
      if (all.length === 0) {
        event.preventDefault();
        el.focus();
        return;
      }
      const at = all.indexOf(document.activeElement as HTMLElement);
      if (event.shiftKey && (at <= 0 || document.activeElement === el)) {
        event.preventDefault();
        all[all.length - 1]?.focus();
      } else if (!event.shiftKey && at === all.length - 1) {
        event.preventDefault();
        all[0]?.focus();
      }
    }
  }

  const body = typeof win.body === "function" ? win.body(win) : win.body;
  const foot = typeof win.foot === "function" ? win.foot(win) : win.foot;
  const rank = odak ? LAYER.dialog : (RANK[rankOf(store, win.id)] ?? LAYER.window);
  return (
    <section
      ref={ref}
      data-part="window"
      data-window=""
      data-win-id={win.id}
      data-mode={modeOf(win)}
      data-folded={win.folded || undefined}
      data-max={win.max || undefined}
      data-pinned={win.pinned || undefined}
      data-closing={win.closing || win.folding || undefined}
      {...(odak ? { role: "dialog", "aria-modal": true } : {})}
      aria-label={`${win.brain?.name ? `${win.brain.name} · ` : ""}${win.title}`}
      tabIndex={-1}
      onKeyDown={keys}
      onPointerDownCapture={() => store.front(win.id)}
      className={`pointer-events-auto absolute top-(--win-y) left-(--win-x) flex h-(--win-h) max-h-(--win-max-h) min-h-(--win-min-h) w-(--win-w) min-w-0 flex-col border border-grey-3 bg-grey-1 outline-none data-[closing]:pointer-events-none data-[moving]:select-none ${rank}`}
    >
      <Head win={win} store={store} pickOpen={pickOpen} onDrag={(e) => drag(e, false)} />
      {!win.folded && (win.tabs?.length ?? 0) > 1 && <WinTabs win={win} store={store} />}
      {!win.folded && (
        <div data-win-body="" className="relative min-h-0 flex-auto overflow-auto">
          {body}
        </div>
      )}
      {!win.folded && foot && (
        <footer
          data-win-foot=""
          className="flex h-16 min-w-0 flex-none items-center gap-3 border-t border-grey-2 pr-4 pl-6"
        >
          <div className="flex min-w-0 flex-1 items-center gap-4 overflow-hidden whitespace-nowrap text-grey-6 [&_b]:font-medium [&_b]:text-paper">
            {foot.sum}
          </div>
          {foot.actions}
        </footer>
      )}
      {modeOf(win) === "serbest" && !win.folded && !win.max && (
        // The corner that sizes it, 16.
        <i
          aria-hidden="true"
          data-win-size=""
          onPointerDown={(e) => drag(e, true)}
          className="absolute right-0 bottom-0 z-2 size-4 cursor-nwse-resize touch-none after:absolute after:right-[3px] after:bottom-[3px] after:size-[7px] after:border-r after:border-b after:border-grey-4 hover:after:border-paper"
        />
      )}
    </section>
  );
}

/** A serbest window's place in the stack: 0 at the back. */
function rankOf(store: Windows, id: string): number {
  return store
    .get()
    .filter((w) => modeOf(w) === "serbest")
    .sort((a, b) => a.z - b.z)
    .findIndex((w) => w.id === id);
}

/** The dim behind an odak window: night at 74%, in 180; a press on it is Esc. */
function Dim({
  leaving,
  stage,
  onPress,
}: {
  leaving: boolean;
  stage: boolean;
  onPress: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el) move(el, [{ opacity: 0 }, { opacity: 0.74 }], tokenMs(el, "--nw-fast", 180));
  }, []);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el && leaving) move(el, [{ opacity: 0.74 }, { opacity: 0 }], tokenMs(el, "--nw-fast", 180));
  }, [leaving]);
  return (
    <div
      ref={ref}
      aria-hidden="true"
      data-win-dim=""
      data-leaving={leaving || undefined}
      onPointerDown={(event) => {
        if (event.button === 0 && !leaving) onPress();
      }}
      className={`${stage ? "absolute" : "fixed"} pointer-events-auto inset-0 bg-night opacity-74 data-[leaving]:pointer-events-none data-[leaving]:opacity-0 ${LAYER.dialog}`}
    />
  );
}

/**
 * Every open window of a store. Unpinned ones close when the page or the Brain changes; F6 moves the
 * focus between the page and the windows. `stage`: the bench's box stands in for the app (the dim
 * covers the box, not the screen).
 */
export function WindowLayer({
  store = windows,
  stage = false,
  follow = true,
  pickOpen,
}: {
  store?: Windows;
  stage?: boolean;
  /** Close the unpinned ones on a page change (the bench draws without a router: off). */
  follow?: boolean;
  /** The bench: the picker of the first window drawn open. */
  pickOpen?: boolean;
  /** Old name: the frames' layer has always stood inside its box. */
  contained?: boolean;
}) {
  const list = useSyncExternalStore(store.subscribe, store.get, store.get);
  const [layer, setLayer] = useState<HTMLDivElement | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!layer || typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(() => setTick((t) => t + 1));
    watch.observe(layer);
    const main = layer.parentElement?.querySelector(":scope > main, [data-page-box]");
    if (main) watch.observe(main);
    return () => watch.disconnect();
  }, [layer]);
  useEffect(() => {
    const keys = (event: globalThis.KeyboardEvent) => {
      if (event.key === "F6") {
        const all = [...document.querySelectorAll<HTMLElement>("[data-window]")];
        const main = document.querySelector<HTMLElement>("main") ?? document.body;
        const order = [main, ...all];
        const at = order.findIndex((el) => el.contains(document.activeElement));
        order[(at + 1) % order.length]?.focus();
        event.preventDefault();
        return;
      }
      // Tab with the focus on the page behind an odak window's dim: it comes into the window.
      if (event.key === "Tab") {
        const odak = store.live().find((w) => modeOf(w) === "odak");
        const box = odak
          ? document.querySelector<HTMLElement>(`[data-win-id="${CSS.escape(odak.id)}"]`)
          : null;
        const away = document.activeElement;
        // A menu's popup lies elsewhere in the page and keeps its own Tab.
        if (
          box &&
          !box.contains(away) &&
          !away?.closest("[role=menu],[role=listbox],[data-win-pick]") &&
          !event.defaultPrevented
        ) {
          const all = reachable(box);
          event.preventDefault();
          (event.shiftKey ? all[all.length - 1] : all[0])?.focus();
          if (!all.length) box.focus();
        }
        return;
      }
      // Esc with the focus nowhere (after a press on the page) still reaches an odak window.
      if (event.key === "Escape" && !event.defaultPrevented) {
        const active = document.activeElement;
        const odak = store.live().find((w) => modeOf(w) === "odak");
        if (odak && (active === null || active === document.body)) {
          event.preventDefault();
          store.escape(odak.id);
        }
      }
    };
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, [store]);
  const odak = list.find((w) => modeOf(w) === "odak");
  // Since when the window has stood as it is: opened, or its inside replaced.
  const since = useRef(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: these are the changes that start it anew.
  useLayoutEffect(() => {
    since.current = performance.now();
  }, [odak?.id, odak?.step]);
  const stands = () => performance.now() - since.current >= store.standMs;
  return (
    <div
      ref={setLayer}
      data-win-layer=""
      className="pointer-events-none absolute inset-0"
      // Where an inside replaces another (step), the next one's button may lie under the pointer: a press made for the
      // one before does not reach it. The keyboard's presses (detail 0) do.
      onClickCapture={(event) => {
        if (odak?.step === undefined || event.detail === 0 || stands()) return;
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      {follow && <FollowPage store={store} />}
      {odak && (
        <Dim
          key={odak.id}
          stage={stage}
          leaving={!!(odak.closing || odak.folding)}
          onPress={() => {
            if (stands()) store.escape(odak.id);
          }}
        />
      )}
      {layer &&
        list.map((win, i) => (
          <WindowFrame
            key={win.id}
            win={win}
            store={store}
            layer={layer}
            stage={stage}
            tick={tick}
            pickOpen={pickOpen && i === 0}
          />
        ))}
    </div>
  );
}

/** A changed page closes what is not pinned. */
function FollowPage({ store }: { store: Windows }) {
  const path = useRouterState({ select: (state) => state.location.pathname });
  const first = useRef(path);
  useEffect(() => {
    if (path !== first.current) {
      first.current = path;
      store.leavePage();
    }
  }, [path, store]);
  return null;
}
