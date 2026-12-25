// "Müşterinin gözünden": the same pages without anything of ours, until it is pressed again.

import { useSyncExternalStore } from "react";

let on = false;
const listeners = new Set<() => void>();
export const theirEyes = {
  set: (next: boolean) => {
    on = next;
    for (const tell of listeners) tell();
  },
};
const subscribe = (tell: () => void) => {
  listeners.add(tell);
  return () => void listeners.delete(tell);
};
export const useTheirEyes = () => useSyncExternalStore(subscribe, () => on);
