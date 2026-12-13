// Son açılan (A2): the Brains opened last in this browser, newest first, at most four. Kept in
// localStorage so the HQ menu shows them after a reload; nothing is sent anywhere.

import { useSyncExternalStore } from "react";
import { RECENT_MAX } from "../ui/parts/hqMenuRows.js";

const KEY = "hq.son-acilan";
const watchers = new Set<() => void>();
let cache: string[] | null = null;

function read(): string[] {
  if (cache) return cache;
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    cache = Array.isArray(raw) ? raw.filter((s): s is string => typeof s === "string") : [];
  } catch {
    cache = [];
  }
  return cache;
}

/** A Brain was entered: it goes first. */
export function opened(slug: string): void {
  const now = read();
  if (now[0] === slug) return;
  cache = [slug, ...now.filter((s) => s !== slug)].slice(0, RECENT_MAX + 2);
  try {
    localStorage.setItem(KEY, JSON.stringify(cache));
  } catch {
    // A browser that keeps nothing still shows them for this visit.
  }
  for (const w of watchers) w();
}

/** For tests: forget them. */
export function forgetRecent(): void {
  cache = [];
  try {
    localStorage.removeItem(KEY);
  } catch {
    // nothing kept
  }
  for (const w of watchers) w();
}

export function useRecent(): string[] {
  return useSyncExternalStore(
    (w) => {
      watchers.add(w);
      return () => watchers.delete(w);
    },
    read,
    read,
  );
}
