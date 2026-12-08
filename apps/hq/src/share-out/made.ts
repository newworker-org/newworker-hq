// The share links made in this visit, in memory only, by Brain slug (contract need 1: no call reads a
// Brain's links yet). Each keeps its id, its address and when it ends: never the code. A reload
// forgets them all, and with them "5 gün uzat" and the chip's time left.

import { useSyncExternalStore } from "react";

export type MadeLink = { id: string; path: string; expires_at: string; made_at: number };

const bySlug = new Map<string, MadeLink[]>();
const watchers = new Set<() => void>();
// A new array on every change, so useSyncExternalStore sees one.
let version = 0;

function told() {
  version += 1;
  for (const watcher of watchers) watcher();
}

/** A link just made. The newest stands first. */
export function remember(slug: string, link: MadeLink): void {
  bySlug.set(slug, [link, ...(bySlug.get(slug) ?? [])]);
  told();
}

/** Five days more for a link made in this visit. */
export function extended(slug: string, id: string, expiresAt: string): void {
  const links = bySlug.get(slug);
  if (!links) return;
  bySlug.set(
    slug,
    links.map((link) => (link.id === id ? { ...link, expires_at: expiresAt } : link)),
  );
  told();
}

export function newestOf(slug: string): MadeLink | null {
  return bySlug.get(slug)?.[0] ?? null;
}

/** For tests: forget every link. */
export function forgetAll(): void {
  bySlug.clear();
  told();
}

function watch(watcher: () => void) {
  watchers.add(watcher);
  return () => {
    watchers.delete(watcher);
  };
}

/** The newest link made in this visit for a Brain, kept up to date. */
export function useNewest(slug: string): MadeLink | null {
  useSyncExternalStore(
    watch,
    () => version,
    () => version,
  );
  return newestOf(slug);
}

/** "2 gün" from 24 hours up (whole days, to the nearest), "5 saat" under it, "Süresi doldu" after. */
export function timeLeft(expiresAt: string, now: number): string {
  const ms = new Date(expiresAt).getTime() - now;
  if (!(ms > 0)) return "Süresi doldu";
  const hours = Math.floor(ms / 3_600_000);
  if (hours >= 24) return `${Math.round(ms / 86_400_000)} gün`;
  return `${Math.max(hours, 1)} saat`;
}
