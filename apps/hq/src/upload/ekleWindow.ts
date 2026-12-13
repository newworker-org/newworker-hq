// Whether a Brain's Ekle window is open, outside React: the Brain page's Ekle button opens it, and the
// page opens it again on arrival while a drop runs. Closing or folding it leaves the drop running.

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

// An upload whose Sonuç the window shows from its job's numbers (SON YÜKLEMELER, a finished tile), by Brain.
let shown: Readonly<Record<string, string>> = {};

/** Opens the Ekle window of a Brain on one upload's Sonuç, even when the queue holds none of its files. */
export function openEkleResult(slug: string, batch: string) {
  shown = { ...shown, [slug]: batch };
  for (const tell of listeners) tell();
  openEkle(slug);
}

/** Sets the upload whose Sonuç a Brain's window shows, without opening that Brain's window (the HQ's own Ekle). */
export function showEkleResult(slug: string, batch: string) {
  shown = { ...shown, [slug]: batch };
  for (const tell of listeners) tell();
}

/** The upload whose Sonuç this Brain's window shows, and the way back to Dosyalar (null). */
export function useEkleResult(slug: string): [string | null, (batch: string | null) => void] {
  const batch = useSyncExternalStore(subscribe, () => shown[slug] ?? null);
  const change = useCallback(
    (next: string | null) => {
      const { [slug]: _gone, ...rest } = shown;
      shown = next === null ? rest : { ...shown, [slug]: next };
      for (const tell of listeners) tell();
    },
    [slug],
  );
  return [batch, change];
}
