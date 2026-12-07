// The drop's state as a hook. The queue itself lives outside React (queue.ts), so it keeps sending while
// the panel is shut and while the person looks elsewhere; this only watches it.

import {
  createContext,
  createElement,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
} from "react";
import type { Picked } from "./collect.js";
import { type Item, moving, type UploadStore, uploads } from "./queue.js";

export type { Item, Phase, PlanState, Why } from "./queue.js";
export { atRest, IDLE_MS, POLL_MS, stoppable } from "./queue.js";
export const AT_ONCE = 4;

const Context = createContext<UploadStore>(uploads);

/**
 * Above the pages. It names the queue the hook watches (the page's own, unless a test gives another), and
 * the pace of its asking.
 */
export function UploadProvider({
  children,
  pollMs,
  store = uploads,
}: {
  children: ReactNode;
  pollMs?: number;
  store?: UploadStore;
}) {
  useEffect(() => {
    if (pollMs !== undefined) store.configure({ pollMs });
  }, [pollMs, store]);
  return createElement(Context.Provider, { value: store }, children);
}

/** The queue the page's hook watches: for a screen that hands it one file of its own (Yeni sürüm). */
export const useUploadStore = (): UploadStore => useContext(Context);

export type Upload = ReturnType<typeof useUpload>;

/** The drop of one Brain: its lines and what can be done with them. */
export function useUpload(slug: string) {
  const store = useContext(Context);
  const all = useSyncExternalStore(store.subscribe, store.snapshot);
  const items = useMemo(
    () => all.items.filter((i) => i.slug === slug && i.replaces === undefined),
    [all.items, slug],
  );
  const claims = useMemo(() => items.reduce((n, i) => n + (i.line?.claims ?? 0), 0), [items]);
  const batches = useMemo(() => [...new Set(items.map((i) => i.batch))], [items]);
  // The Brain's own count of files it has read, when it has given one (GET batches/:id).
  const read = useMemo(
    () => batches.reduce((n, b) => n + (all.counts[b]?.["file:read"] ?? 0), 0),
    [batches, all.counts],
  );
  const stillMoves = all.anyMoving && items.some(moving);
  // After a reload the drop that was still running comes back (once for this Brain).
  useEffect(() => {
    void store.reopen(slug);
  }, [store, slug]);
  return {
    items,
    hidden: all.hidden[slug] ?? 0,
    /** A pick or a drop: it becomes a plan to look at. Nothing is sent until `start`. */
    plan: useCallback((picked: Picked[], h = 0) => void store.plan(slug, picked, h), [store, slug]),
    planned: all.plans[slug] ?? null,
    start: useCallback((hint?: string) => store.start(slug, hint), [store, slug]),
    cancel: useCallback(() => store.cancel(slug), [store, slug]),
    takeOut: useCallback(
      (keys: string[], out: boolean) => store.takeOut(slug, keys, out),
      [store, slug],
    ),
    takeOutFolder: useCallback(
      (folder: string, out: boolean) => store.takeOutFolder(slug, folder, out),
      [store, slug],
    ),
    /** The last drop the Brain made a row for: its id, for the link to its review. Null when none was made. */
    lastBatch: all.made[slug] ?? null,
    /** Why the last start sent nothing (no drop was made), or null. */
    nothing: all.nothing[slug] ?? null,
    retry: store.retry,
    /** The room the storage read says is left: a file larger than it is refused at start, before any byte goes. */
    storageRoom: useCallback((left: number | null) => store.setRoom(slug, left), [store, slug]),
    /** Durdur: the whole drop, or one file by its key. */
    stop: useCallback((key?: string) => store.stop(slug, key), [store, slug]),
    retryAll: useCallback(() => store.retryAll(slug), [store, slug]),
    refresh: store.refresh,
    clear: useCallback(() => store.clear(slug), [store, slug]),
    claims,
    read,
    moving: stillMoves,
    /** Some lines still move on the Brain's side, but we stopped asking: shown grey and still. */
    stalled: all.stalled && items.some(moving),
  };
}

export type { Item as UploadItem, UploadStore };
