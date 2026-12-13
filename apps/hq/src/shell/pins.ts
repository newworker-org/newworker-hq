// The person's own pins: a Brain, a task or a saved question, kept in this browser only
// (localStorage, in try/catch). The rail lists them under the teams. Only Brains can be pinned from
// the left strip (SPEC A4.3: Sabit is the one place a pin is made, seen or removed): Brains and teams.

import { useCallback, useSyncExternalStore } from "react";

export type PinKind = "brain" | "team" | "task" | "question";
export type Pin = { kind: PinKind; id: string; name: string; to: string };

const KEY = "hq.pins";
const listeners = new Set<() => void>();
let cache: { raw: string | null; list: Pin[] } | null = null;

function read(): Pin[] {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {
    // No storage: the pins live until the page closes.
  }
  if (cache && cache.raw === raw) return cache.list;
  let list: Pin[] = [];
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) {
      list = parsed.filter(
        (p): p is Pin =>
          typeof p === "object" &&
          p !== null &&
          ["brain", "team", "task", "question"].includes(p.kind) &&
          typeof p.id === "string" &&
          typeof p.name === "string" &&
          typeof p.to === "string" &&
          p.to.startsWith("/"),
      );
    }
  } catch {
    // A broken value is the same as none.
  }
  cache = { raw, list };
  return list;
}

function write(list: Pin[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // No storage: nothing is kept.
  }
  cache = null;
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export function usePins() {
  const pins = useSyncExternalStore(subscribe, read, read);
  const isPinned = useCallback(
    (kind: PinKind, id: string) => pins.some((p) => p.kind === kind && p.id === id),
    [pins],
  );
  const toggle = useCallback((pin: Pin) => {
    const now = read();
    const has = now.some((p) => p.kind === pin.kind && p.id === pin.id);
    write(has ? now.filter((p) => !(p.kind === pin.kind && p.id === pin.id)) : [...now, pin]);
  }, []);
  return { pins, isPinned, toggle };
}
