import { useEffect } from "react";

/** Keys that move in the list, unless the person is writing or a window is open. */
export function useKeys(keys: Record<string, (() => void) | undefined>) {
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      const on = event.target as HTMLElement;
      if (event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return;
      if (on.closest("input, textarea, select, [role=dialog], [role=menu], [role=listbox]")) return;
      // Enter on a button or a link is that thing's own.
      if (event.key === "Enter" && on.closest("button, a, summary")) return;
      const run = keys[event.key.toLowerCase()];
      if (!run) return;
      event.preventDefault();
      run();
    };
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  });
}
