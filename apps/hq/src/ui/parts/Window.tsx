// Window: chat, job, report (design/README.md 11.4). Chat and job 400 × 560 at the bottom right,
// above the strip, side by side to the left; report 720 wide, page-high, centred. Minimum 360 ×
// 320, resized from its corner. Head 32: the Brain's colour and name, the title, Küçült, Sabitle,
// Tam sayfa, Kapat. The page behind is not dimmed and stays usable. At most three: a fourth closes
// the oldest unpinned with "… kapandı · Geri aç". Pinned ones follow every page; unpinned ones
// close on leaving the page. Esc closes the focused one, F6 moves the focus. Copies Gmail's
// compose windows, and macOS Quick Look for the report.

import { useRouterState } from "@tanstack/react-router";
import { type ReactNode, useEffect, useRef, useSyncExternalStore } from "react";
import { LAYER } from "../layers.js";
import { Button } from "./Button.js";
import { type Colour, Swatch } from "./Swatch.js";
import { toasts } from "./Toast.js";

export type WinKind = "chat" | "job" | "report";
export type Win = {
  id: string;
  kind: WinKind;
  title: string;
  /** `fill`: the bar's own square for this Brain (its classes), so the window and the bar agree. */
  brain: { name: string; colour: Colour; fill?: string };
  pinned?: boolean;
  min?: boolean;
  /** Tam sayfa: the same talk or report as its own page. No address, no button. */
  href?: string;
  /** Fading out, 180; removed when the fade ends. */
  closing?: boolean;
  body?: ReactNode;
};

/** A little past the 180 ms fade: a closing window is gone by then, faded or not. */
const CLOSE_MS = 250;
/** The fallback removals still to run, by window: a window opened again before its old one went keeps them off. */
const removals = new Map<string, ReturnType<typeof setTimeout>>();
const cancelRemoval = (id: string) => {
  const t = removals.get(id);
  if (t !== undefined) clearTimeout(t);
  removals.delete(id);
};

/** At most three windows at once. */
export const MAX_WINDOWS = 3;

let open: Win[] = [];
/** What had the focus when each window opened: it gets the focus back when that window closes (G0, 12 Dec). */
const openers = new Map<string, HTMLElement>();
/** Esc or Kapat with the focus inside the window: the focus goes back to what opened it, if it is still drawn. */
function giveBack(id: string) {
  const opener = openers.get(id);
  openers.delete(id);
  const box = document.querySelector(`[data-win-id="${CSS.escape(id)}"]`);
  const active = document.activeElement;
  const lost = active === null || active === document.body || (box?.contains(active) ?? false);
  if (lost && opener?.isConnected) opener.focus();
}
const listeners = new Set<() => void>();
const tell = () => {
  for (const listener of listeners) listener();
};
const set = (next: Win[]) => {
  open = next;
  tell();
};

/** The stack of windows: a small store, outside React, so every page sees the same windows. */
export const windows = {
  get: () => open,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  open(win: Win) {
    const there = open.find((w) => w.id === win.id);
    if (there) {
      // Opened again while it fades: it stays.
      if (there.closing) {
        cancelRemoval(win.id);
        set(open.map((w) => (w.id === win.id ? { ...w, closing: false } : w)));
      }
      return;
    }
    const active = document.activeElement;
    if (active instanceof HTMLElement && active !== document.body) openers.set(win.id, active);
    let next = [...open, win];
    if (next.length > MAX_WINDOWS) {
      const oldest = next.find((w) => !w.pinned && w.id !== win.id);
      if (!oldest) return; // Three pinned: nothing is closed behind the person's back.
      next = next.filter((w) => w !== oldest);
      toasts.show({
        line: `${oldest.title} kapandı`,
        action: { label: "Geri aç", run: () => windows.open(oldest) },
      });
    }
    set(next);
  },
  /** Closes in 180: marked closing; WindowFrame removes it when its fade ends. */
  close: (id: string) => {
    giveBack(id);
    set(open.map((w) => (w.id === id ? { ...w, closing: true } : w)));
    // The fade's end removes it; where no fade runs (reduced motion, no transition), this does.
    cancelRemoval(id);
    removals.set(
      id,
      setTimeout(() => windows.remove(id), CLOSE_MS),
    );
  },
  remove: (id: string) => {
    cancelRemoval(id);
    set(open.filter((w) => w.id !== id));
  },
  toggle: (id: string, key: "pinned" | "min") =>
    set(open.map((w) => (w.id === id ? { ...w, [key]: !w[key] } : w))),
  /** Leaving the page: the unpinned ones close; what they held stays in Sohbet or Raporlar. */
  leavePage: () => set(open.filter((w) => w.pinned)),
  reset: () => {
    openers.clear();
    set([]);
  },
};

const SIDE = ["right-3", "right-[424px]", "right-[836px]"];

/** One window, drawn. `at`: its place among the chat and job windows, right to left. */
export function WindowFrame({
  win,
  at = 0,
  contained = false,
  resizing = false,
  onClose,
  onClosed,
  onToggle,
}: {
  onClosed?: () => void;
  win: Win;
  at?: number;
  contained?: boolean;
  /** The bench: drawn as while a person drags its corner. */
  resizing?: boolean;
  onClose?: () => void;
  onToggle?: (key: "pinned" | "min") => void;
}) {
  const place =
    win.kind === "report"
      ? `top-0 left-1/2 w-[720px] -translate-x-1/2 ${win.min ? "" : "bottom-0"}`
      : `bottom-3 ${SIDE[at] ?? "right-3"} w-[400px] ${win.min ? "" : "h-[560px]"}`;
  return (
    <section
      data-part="window"
      data-window=""
      data-win-id={win.id}
      aria-label={`${win.brain.name} · ${win.title}`}
      tabIndex={-1}
      data-closing={win.closing || undefined}
      onTransitionEnd={(event) => {
        if (win.closing && event.target === event.currentTarget) onClosed?.();
      }}
      onKeyDown={(event) => {
        // A field that cleared on Esc has used the key.
        if (event.key === "Escape" && !event.defaultPrevented) {
          event.stopPropagation();
          onClose?.();
        }
      }}
      className={`${contained ? "absolute" : "fixed"} ${place} ${LAYER.window} rise-in flex flex-col border bg-night transition-opacity data-[closing]:opacity-0 outline-none focus-visible:outline-2 focus-visible:outline-paper ${
        win.min ? "" : "min-h-[320px] min-w-[360px] resize overflow-hidden"
      } ${resizing ? "border-paper" : "border-grey-3"}`}
    >
      <header className="flex h-8 flex-none items-center gap-2 border-b border-grey-2 pl-3">
        {win.brain.fill ? (
          <i
            aria-hidden="true"
            className={`block size-square flex-none border ${win.brain.fill}`}
          />
        ) : (
          <Swatch colour={win.brain.colour} />
        )}
        <span className="lbl text-grey-5">{win.brain.name}</span>
        <span className="min-w-0 flex-1 truncate font-medium">{win.title}</span>
        <Button
          kind="icon"
          size="M"
          icon="shrink"
          label={win.min ? "Aç" : "Küçült"}
          onPress={() => onToggle?.("min")}
        />
        <Button
          kind="icon"
          size="M"
          icon="keep"
          label={win.pinned ? "Sabitlemeyi kaldır" : "Sabitle"}
          onPress={() => onToggle?.("pinned")}
          className={win.pinned ? "text-paper" : ""}
        />
        {win.href && <Button kind="icon" size="M" icon="grow" label="Tam sayfa" href={win.href} />}
        <Button kind="icon" size="M" icon="close" label="Kapat" keys="Esc" onPress={onClose} />
      </header>
      {!win.min && <div className="min-h-0 flex-1 overflow-y-auto p-3">{win.body}</div>}
    </section>
  );
}

/** Every open window, from the store. Closes the unpinned ones when the page changes; F6 cycles. */
export function WindowLayer({ contained = false }: { contained?: boolean }) {
  const list = useSyncExternalStore(windows.subscribe, windows.get);
  const path = useRouterState({ select: (state) => state.location.pathname });
  const first = useRef(path);
  useEffect(() => {
    if (path !== first.current) {
      first.current = path;
      windows.leavePage();
    }
  }, [path]);
  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      if (event.key !== "F6") return;
      const all = [...document.querySelectorAll<HTMLElement>("[data-window]")];
      const main = document.querySelector<HTMLElement>("main") ?? document.body;
      const order = [main, ...all];
      const at = order.findIndex((el) => el.contains(document.activeElement));
      order[(at + 1) % order.length]?.focus();
      event.preventDefault();
    };
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, []);
  let side = 0;
  return (
    <>
      {list.map((win) => (
        <WindowFrame
          key={win.id}
          win={win}
          at={win.kind === "report" ? 0 : side++}
          contained={contained}
          onClose={() => windows.close(win.id)}
          onClosed={() => windows.remove(win.id)}
          onToggle={(key) => windows.toggle(win.id, key)}
        />
      ))}
    </>
  );
}
