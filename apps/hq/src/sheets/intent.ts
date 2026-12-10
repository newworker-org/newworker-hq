// A wish to open a fact's sheet with its fix form already open: the quick card's Düzelt on the Map
// (designs/work-area.md 12, point 1). The side panel opens a fact by its id alone, so the wish waits
// here for the sheet of that fact, which takes it once. Asking again for the fact already shown starts
// its form too.

import type { Panel } from "../shell/panel.js";

const wanted = new Set<string>();
const listeners = new Set<() => void>();

/** Opens the fact's sheet in the side panel with Düzelt already pressed. */
export function openFixing(panel: Pick<Panel, "open">, slug: string, id: string): void {
  wanted.add(id);
  panel.open("fact", { slug, id });
  for (const listener of listeners) listener();
}

/** True once for a fact someone asked to fix: the wish is taken. */
export function takeFixing(id: string): boolean {
  return wanted.delete(id);
}

/** Hears a new wish (the fact may already be on screen). */
export function onFixing(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
