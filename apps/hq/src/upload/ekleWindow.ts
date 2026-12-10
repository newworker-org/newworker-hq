// Whether a Brain's Ekle window is open, outside React: the Brain page's Ekle button opens it, and so can
// the left strip's job tile (open it, then go to the Brain). Closing or folding it leaves the drop running.

import { useCallback, useSyncExternalStore } from "react";

let open: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();

const set = (next: ReadonlySet<string>) => {
  open = next;
  for (const tell of listeners) tell();
};

/** Opens the Ekle window of a Brain (it shows when that Brain's page is on screen). */
export function openEkle(slug: string) {
  if (!open.has(slug)) set(new Set([...open, slug]));
}

/** Closes or folds it. The drop goes on. */
export function closeEkle(slug: string) {
  if (open.has(slug)) set(new Set([...open].filter((s) => s !== slug)));
}

const subscribe = (tell: () => void) => {
  listeners.add(tell);
  return () => listeners.delete(tell);
};

export function useEkleOpen(slug: string): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore(subscribe, () => open.has(slug));
  const change = useCallback((next: boolean) => (next ? openEkle(slug) : closeEkle(slug)), [slug]);
  return [on, change];
}
