// The way in the bar ("Marka Araştırma / Örnek Kahve") and the name in the browser's tab. A page says them once; the
// bar reads them. Kept outside React's tree, because the bar stands above the pages.

import { useEffect, useSyncExternalStore } from "react";

export type Crumb = { label: string; to?: string };
let now: Crumb[] = [];
const listeners = new Set<() => void>();
const set = (next: Crumb[]) => {
  now = next;
  for (const tell of listeners) tell();
};

export const useCrumbs = () =>
  useSyncExternalStore(
    (tell) => {
      listeners.add(tell);
      return () => listeners.delete(tell);
    },
    () => now,
  );

/** The way to this page, its own name last. Empty names (still loading) are left out. */
export function useWay(way: Crumb[]) {
  const said = JSON.stringify(way);
  useEffect(() => {
    const steps = (JSON.parse(said) as Crumb[]).filter((step) => step.label);
    set(steps);
    document.title = steps
      .map((step) => step.label)
      .reverse()
      .join(" · ");
  }, [said]);
}
