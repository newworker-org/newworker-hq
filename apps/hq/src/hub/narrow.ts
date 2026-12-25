import { useSyncExternalStore } from "react";

const QUERY = "(max-width: 759px)";
const list = () => (typeof matchMedia === "function" ? matchMedia(QUERY) : null);

/** A phone's width: the same line as the "rail" step of index.css. */
export function useNarrow(): boolean {
  return useSyncExternalStore(
    (tell) => {
      const watched = list();
      watched?.addEventListener("change", tell);
      return () => watched?.removeEventListener("change", tell);
    },
    () => list()?.matches ?? false,
    () => false,
  );
}
