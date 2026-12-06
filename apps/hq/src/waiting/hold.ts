// The hold: a decision waits in the browser for 10 seconds before it is sent. Until then nothing is
// written anywhere, so "Geri al" has nothing to put back. The store is a module, not component state:
// a hold keeps running when the person moves to another page of the app. Leaving the page sends every
// held decision at once (pagehide, keepalive). See docs/contracts/api.md, C7, and the brief A2.

import { useMemo, useSyncExternalStore } from "react";
import { type FailureCode, failureCode } from "../api/client.js";
import { clearDraft, type Draft, readDraft, writeDraft } from "./draft.js";

/** An object, so a test can set `HOLD.ms`. */
export const HOLD = { ms: 10_000 };

export type Hold =
  | { phase: "held"; decision: string }
  | { phase: "sending" }
  | { phase: "failed"; code: FailureCode };

/** Where a hold was started, so a sign-in that comes later can lead back to its line. */
export type Where = {
  /** The app's current address (path and search). */
  here: () => string;
  /** Put an address in place of the current one, without a new step in the history. */
  replace: (href: string) => void;
  /** The line or group the hold is about: the address of the page it was started on gets `?is=<id>`. */
  id: string;
};

type Entry = {
  state: Hold;
  timer?: ReturnType<typeof setTimeout>;
  send: (keepalive: boolean) => Promise<unknown>;
  /** The button that was pressed, so Geri al can give the focus back to it. */
  button: string;
  /** The address the hold started on, and the means to go back to it. */
  start?: { href: string; where: Where };
};

const holds = new Map<string, Entry>();
const watchers = new Set<() => void>();
const settledBy = new Map<string, Set<(result: unknown) => void>>();
/** Keys whose hold was taken back: the form focuses the decision button that was pressed. */
const refocus = new Map<string, string>();

const notify = () => {
  for (const w of [...watchers]) w();
};

function subscribe(fn: () => void): () => void {
  watchers.add(fn);
  return () => watchers.delete(fn);
}

/** What the hold of this key is doing: nothing, waiting, sending, or failed. */
export function useHold(key: string): Hold | null {
  return useSyncExternalStore(
    subscribe,
    () => holds.get(key)?.state ?? null,
    () => null,
  );
}

/** The keys of the decisions that are held or sending now (a failed hold does not count). */
export function useHeldKeys(): ReadonlySet<string> {
  const names = useSyncExternalStore(
    subscribe,
    () =>
      [...holds]
        .filter(([, e]) => e.state.phase === "held" || e.state.phase === "sending")
        .map(([k]) => k)
        .sort()
        .join("\n"),
    () => "",
  );
  return useMemo(() => new Set(names === "" ? [] : names.split("\n")), [names]);
}

/** True while any of these keys is held or sending (a failed hold does not count). */
export function useAnyHolding(keys: readonly string[]): boolean {
  const names = keys.join("|");
  return useSyncExternalStore(
    subscribe,
    () =>
      names.split("|").some((k) => {
        const p = holds.get(k)?.state.phase;
        return p === "held" || p === "sending";
      }),
    () => false,
  );
}

/** Called once when the held call has succeeded (even after the component that started it is gone). */
export function onSettled(key: string, fn: (result: unknown) => void): () => void {
  const set = settledBy.get(key) ?? new Set<(result: unknown) => void>();
  settledBy.set(key, set);
  set.add(fn);
  return () => {
    set.delete(fn);
  };
}

function comeBack(entry: Entry): void {
  const from = entry.start;
  if (!from) return;
  const at = new URL(from.where.here(), "http://hq.invalid");
  const was = new URL(from.href, "http://hq.invalid");
  if (at.pathname === was.pathname) return;
  was.searchParams.set("is", from.where.id);
  from.where.replace(`${was.pathname}${was.search}`);
}

async function run(key: string, keepalive: boolean): Promise<void> {
  const entry = holds.get(key);
  if (!entry || entry.state.phase === "sending") return;
  clearTimeout(entry.timer);
  entry.state = { phase: "sending" };
  notify();
  try {
    const result = await entry.send(keepalive);
    holds.delete(key);
    notify();
    for (const fn of [...(settledBy.get(key) ?? [])]) fn(result);
  } catch (error) {
    const code = failureCode(error);
    // Not signed in: the sign-in screen takes over; the draft (unsent) brings the person back. If the
    // person has gone to another page meanwhile, the address goes back to the line's page first, so
    // the sign-in returns to the line.
    if (code === "not_signed_in") {
      holds.delete(key);
      comeBack(entry);
    } else entry.state = { phase: "failed", code };
    notify();
  }
}

/**
 * Hold a decision. One hold per key: a second start while one is held or sending does nothing (the
 * double-click guard). `send` makes the call, reads again what the decision changed and clears the
 * draft, all by itself. `words` say what will happen; `button` is the decision that was pressed.
 */
export function startHold(
  key: string,
  send: (keepalive: boolean) => Promise<unknown>,
  opts: {
    words: string;
    button: string;
    draft: Omit<Draft, "at" | "unsent">;
    where?: Where;
  },
): void {
  const now = holds.get(key);
  if (now && now.state.phase !== "failed") return;
  writeDraft(key, { ...(readDraft(key) ?? {}), ...opts.draft, unsent: true });
  refocus.delete(key);
  const entry: Entry = {
    state: { phase: "held", decision: opts.words },
    send,
    button: opts.button,
    ...(opts.where ? { start: { href: opts.where.here(), where: opts.where } } : {}),
  };
  entry.timer = setTimeout(() => void run(key, false), HOLD.ms);
  holds.set(key, entry);
  notify();
}

/** Geri al: only while held. Nothing was written, so the draft stays (no longer unsent). */
export function cancelHold(key: string): void {
  const entry = holds.get(key);
  if (!entry || entry.state.phase !== "held") return;
  clearTimeout(entry.timer);
  holds.delete(key);
  const d = readDraft(key);
  if (d) {
    const rest: Partial<Draft> = { ...d };
    delete rest.at;
    delete rest.unsent;
    writeDraft(key, rest);
  }
  refocus.set(key, entry.button);
  notify();
}

/** A failed hold has been shown; forget it. */
export function clearHold(key: string): void {
  if (holds.get(key)?.state.phase === "failed") {
    holds.delete(key);
    notify();
  }
}

/** The decision button to focus after Geri al, once; null when the hold was not taken back. */
export function takeRefocus(key: string): string | null {
  const b = refocus.get(key) ?? null;
  refocus.delete(key);
  return b;
}
/** True while a taken-back hold waits for its form to show again. */
export const wasTakenBack = (key: string): boolean => refocus.has(key);

/**
 * Tell the settled listeners of a key that its decision went through (it was found closed), as if the
 * held call had succeeded.
 */
export function settle(key: string): void {
  for (const fn of [...(settledBy.get(key) ?? [])]) fn(undefined);
}

/** The page is going away (or is frozen): every held decision is sent at once, and its draft says it left. */
function leave(): void {
  for (const [key, entry] of [...holds]) {
    if (entry.state.phase !== "held") continue;
    // The success branch cannot run in a page that is going away: the next page must find out whether it landed.
    const d = readDraft(key);
    if (d) {
      const rest: Partial<Draft> = { ...d };
      delete rest.at;
      delete rest.unsent;
      writeDraft(key, { ...rest, left: true });
    }
    void run(key, true);
  }
}

/** Leaving the page sends every held decision at once; a frozen tab (a phone's background) does the same. */
if (typeof window !== "undefined") {
  window.addEventListener("pagehide", leave);
  document.addEventListener("freeze", leave);
}

/** For tests: forget every hold. */
export function resetHolds(): void {
  for (const e of holds.values()) clearTimeout(e.timer);
  holds.clear();
  settledBy.clear();
  refocus.clear();
  notify();
}
