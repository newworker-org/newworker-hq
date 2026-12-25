// Signed out, on the way to the door: what was read is forgotten, and the pages are drawn no more. It is kept for the
// memory it belongs to, so an app that starts anew knows nothing of it.

import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";

const left = new WeakSet<QueryClient>();
const listeners = new Set<() => void>();
const subscribe = (tell: () => void) => {
  listeners.add(tell);
  return () => void listeners.delete(tell);
};

export function markLeft(queries: QueryClient) {
  left.add(queries);
  for (const tell of listeners) tell();
}

export function useLeft(): boolean {
  const queries = useQueryClient();
  return useSyncExternalStore(subscribe, () => left.has(queries));
}
