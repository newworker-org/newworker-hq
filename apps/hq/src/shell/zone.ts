// How a zone of the frame keeps its room: Sabit ("pin": it takes its room) or Gizli ("tuck": a thin
// handle on its edge, and a short rest of the pointer slides it over the page without moving it).
// The right side and the deck at the bottom each have one, kept in this browser (localStorage, in
// try/catch). The rail has its own store (FrameRail.tsx) with the same two words.

import { useCallback, useSyncExternalStore } from "react";

export type ZoneMode = "pin" | "tuck";
export type ZoneName = "side" | "deck";

/** Where each zone starts. The side opens as a column when something is put in it; the deck stays down until asked. */
export const ZONE_START: Record<ZoneName, ZoneMode> = { side: "pin", deck: "tuck" };

const fallback: Record<ZoneName, ZoneMode | null> = { side: null, deck: null };
const watchers = new Set<() => void>();

function read(zone: ZoneName): ZoneMode {
  try {
    const saved = localStorage.getItem(`hq.${zone}`);
    return saved === "pin" || saved === "tuck" ? saved : ZONE_START[zone];
  } catch {
    return fallback[zone] ?? ZONE_START[zone];
  }
}

export function writeZone(zone: ZoneName, mode: ZoneMode) {
  try {
    localStorage.setItem(`hq.${zone}`, mode);
  } catch {
    // No storage: the choice lasts until the page closes.
    fallback[zone] = mode;
  }
  for (const watcher of watchers) watcher();
}

/** A zone's mode and how to change it. */
export function useZone(zone: ZoneName): [ZoneMode, (mode: ZoneMode) => void] {
  const mode = useSyncExternalStore(
    (watcher) => {
      watchers.add(watcher);
      return () => void watchers.delete(watcher);
    },
    () => read(zone),
    () => ZONE_START[zone],
  );
  return [mode, useCallback((next: ZoneMode) => writeZone(zone, next), [zone])];
}
