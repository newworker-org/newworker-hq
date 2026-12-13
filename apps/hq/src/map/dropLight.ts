// "Haritada gör" from Ekle's Sonuç (B2, F5.4): the Map of that Brain opens with the drop's new things lit. Ekle asks
// here, outside React, before it goes to the Map; the Map takes the ask once, whether it was already open or opens
// now, and lights the things GET batches/:id/things names.

import { useSyncExternalStore } from "react";

let asked: Readonly<{ slug: string; batch: string }> | null = null;
const listeners = new Set<() => void>();
const subscribe = (tell: () => void) => {
  listeners.add(tell);
  return () => listeners.delete(tell);
};

/** Asks the Map of `slug` to light what drop `batch` wrote. */
export function lightDrop(slug: string, batch: string): void {
  asked = { slug, batch };
  for (const tell of listeners) tell();
}

/** The drop the Map of `slug` is asked to light, or null. */
export function useDropAsked(slug: string): string | null {
  return useSyncExternalStore(subscribe, () => (asked?.slug === slug ? asked.batch : null));
}

/** The Map has taken the ask: it is not taken twice. */
export function dropTaken(): void {
  if (asked === null) return;
  asked = null;
  for (const tell of listeners) tell();
}
