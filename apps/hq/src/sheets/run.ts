// The order a topic's facts are walked in: the topic sheet's own order (by kind, as KIND_GROUP lists the
// kinds, then as the service sent them), so the arrows of a fact's sheet go where the eye went.

import type { ClaimKind, ClaimRef } from "./types.js";
import { KIND_GROUP } from "./words.js";

const KIND_ORDER = Object.keys(KIND_GROUP) as ClaimKind[];

/** The facts in the topic sheet's order. */
export function walkOrder<T extends Pick<ClaimRef, "kind">>(claims: readonly T[]): T[] {
  return KIND_ORDER.flatMap((kind) => claims.filter((c) => c.kind === kind));
}

/** Where one fact stands in a walk: its place counted from 1, and the ids before and after it. */
export type Step = { at: number; of: number; prev: string | null; next: string | null };

export function stepOf(ids: readonly string[], id: string): Step | null {
  const i = ids.indexOf(id);
  if (i < 0) return null;
  return {
    at: i + 1,
    of: ids.length,
    prev: i > 0 ? (ids[i - 1] ?? null) : null,
    next: i < ids.length - 1 ? (ids[i + 1] ?? null) : null,
  };
}

/**
 * Sırayla bak (designs/work-area.md 11b): a queue through a topic's drafts, so many can be looked at
 * fast. The side panel opens a fact by its id alone, so the queue is kept here, outside React, and a
 * fact's sheet that stands in it shows its place ("Sıra 2 / 3") and walks it. Leaving the queue (Esc,
 * Sıradan çık, or stepping past the last) opens the topic's sheet again.
 */
export type Run = {
  slug: string;
  thing: { id: string; name: string };
  ids: readonly string[];
  /** The fact the queue itself opened last. A fact reached another way (the topic sheet, the Map, the
   * back line) does not stand in the queue, even when it is one of its facts. */
  at?: string;
};

let current: Run | null = null;
const listeners = new Set<() => void>();
const tell = () => {
  for (const listener of listeners) listener();
};

type Opens = {
  open(kind: "fact", payload: { slug: string; id: string }): void;
  open(kind: "thing", payload: { slug: string; id: string; name?: string }): void;
};

export const runs = {
  get: (): Run | null => current,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  /** Starts a queue at its first fact. A queue with nothing in it does not start. */
  start(panel: Opens, run: Run) {
    const first = run.ids[0];
    if (first === undefined) return;
    current = { ...run, at: first };
    tell();
    panel.open("fact", { slug: run.slug, id: first });
  },
  /** Steps the queue to one of its facts. */
  go(panel: Opens, id: string) {
    if (current === null || !current.ids.includes(id)) return;
    current = { ...current, at: id };
    tell();
    panel.open("fact", { slug: current.slug, id });
  },
  /** Leaves the queue and goes back to the topic's sheet. */
  leave(panel: Opens) {
    const was = current;
    current = null;
    tell();
    if (was !== null)
      panel.open("thing", { slug: was.slug, id: was.thing.id, name: was.thing.name });
  },
  /** Drops the queue without moving: the panel closed, a topic sheet opened, and tests. */
  reset() {
    if (current === null) return;
    current = null;
    tell();
  },
};

/** The queue this fact stands in, or null. */
export function runOf(run: Run | null, slug: string, id: string): Run | null {
  return run !== null && run.slug === slug && run.at === id && run.ids.includes(id) ? run : null;
}
