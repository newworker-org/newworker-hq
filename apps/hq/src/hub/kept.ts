// What a person typed and has not sent: it survives a closed window, a change of page and a reload, and goes when it is
// sent. Kept in this browser tab only (sessionStorage), under the person it belongs to. Where a page may keep nothing
// (a frame without storage) it is kept in memory for this visit.

import { useCallback, useSyncExternalStore } from "react";

const memory = new Map<string, string>();
const listeners = new Set<() => void>();
const PREFIX = "hub.typed.";

/** A typed text, or another small thing of this person, by its name. */
export function typed(key: string): string {
  const there = memory.get(key);
  if (there !== undefined) return there;
  let stored = "";
  try {
    stored = sessionStorage.getItem(PREFIX + key) ?? "";
  } catch {
    // Nothing may be kept here.
  }
  memory.set(key, stored);
  return stored;
}

export function keep(key: string, value: string) {
  memory.set(key, value);
  try {
    if (value === "") sessionStorage.removeItem(PREFIX + key);
    else sessionStorage.setItem(PREFIX + key, value);
  } catch {
    // Memory holds it.
  }
  for (const tell of listeners) tell();
}

/** Forgets everything typed: another person, or signed out. */
export function forgetTyped() {
  memory.clear();
  try {
    for (const key of Object.keys(sessionStorage))
      if (key.startsWith(PREFIX)) sessionStorage.removeItem(key);
  } catch {
    // Nothing was kept.
  }
  for (const tell of listeners) tell();
}

const subscribe = (tell: () => void) => {
  listeners.add(tell);
  return () => void listeners.delete(tell);
};

/** A typed text by its name: every place that asks for the same name sees the same words. */
export function useTyped(key: string): [string, (value: string) => void] {
  const value = useSyncExternalStore(
    subscribe,
    () => typed(key),
    () => "",
  );
  return [value, useCallback((next: string) => keep(key, next), [key])];
}

/** The same for a small list (chosen times, chosen people). A stored thing that is not a list reads as none. */
export function useTypedList(key: string): [string[] | null, (value: string[] | null) => void] {
  const [raw, set] = useTyped(key);
  let list: string[] | null = null;
  try {
    const found: unknown = raw === "" ? null : JSON.parse(raw);
    if (Array.isArray(found)) list = found.filter((one) => typeof one === "string");
  } catch {
    list = null;
  }
  return [
    list,
    useCallback((next: string[] | null) => set(next === null ? "" : JSON.stringify(next)), [set]),
  ];
}
