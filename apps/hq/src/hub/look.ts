import { useEffect, useLayoutEffect } from "react";

export type Look = "light" | "dark";

/**
 * The look of everything a customer sees behind the sign-in: the workspace, İş birliğimiz, the bar over both. One
 * setting: dark for now. The light values stay in hub.css, for the switch that comes later.
 */
export const LOOK: Look = "dark";

/** Names the look on the page (hub.css). Menus and tips take it too. Null: the HQ's own. */
export function useLook(look: Look | null) {
  useLayoutEffect(() => {
    const root = document.documentElement;
    if (look) root.setAttribute("data-look", look);
    return () => root.removeAttribute("data-look");
  }, [look]);
}

/** The workspace and the hub are one house: the same look, and the same sizes (work/work.css, data-desk). */
export function useDesk() {
  useLook(LOOK);
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute("data-desk", "");
    return () => root.removeAttribute("data-desk");
  }, []);
}
