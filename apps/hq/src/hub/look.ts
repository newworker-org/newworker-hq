import { useLayoutEffect } from "react";

export type Look = "light" | "dark";

/**
 * The colour of the bar both sides share. One setting: the bar keeps it when a person switches, so it does not change
 * under the hand. Dark follows the board; "light" is the other choice (not ruled yet, 25 Dec 2026).
 */
export const BAR_LOOK: Look = "dark";

/** The look of the page under the bar (hub.css): the hub is light, the Panel is dark. Menus and tips take it too. Null: the HQ's own. */
export function useLook(look: Look | null) {
  useLayoutEffect(() => {
    const root = document.documentElement;
    if (look) root.setAttribute("data-look", look);
    return () => root.removeAttribute("data-look");
  }, [look]);
}
