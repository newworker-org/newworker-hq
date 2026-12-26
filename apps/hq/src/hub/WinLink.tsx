// A link to a window over the page one is on: a press opens it here, a new tab opens the same address.

import { useQueryClient } from "@tanstack/react-query";
import type { MouseEvent, ReactNode } from "react";
import { look, press } from "../ui/parts/state.js";
import { type HubWindow, writeWindow } from "./address.js";
import { meetingQuery, requestQuery, stageQuery } from "./api.js";
import { useHere, useHrefs, useHubNav } from "./nav.js";

/** What makes a link of it, for a part that draws its own (the marks of the plan are SVG). */
export function useWinLink(to: HubWindow) {
  const nav = useHubNav();
  const href = useHrefs();
  const queries = useQueryClient();
  const { path, urun } = useHere();
  // Asked for when the pointer comes near, so the window opens with its words in it.
  const ready = () => {
    if (to.kind === "meeting")
      void queries.prefetchQuery({ ...meetingQuery(to.no), staleTime: 30_000 });
    if (to.kind === "stage")
      void queries.prefetchQuery({ ...stageQuery(to.no), staleTime: 30_000 });
    if (to.kind === "request")
      void queries.prefetchQuery({ ...requestQuery(to.no), staleTime: 30_000 });
  };
  return {
    href: `${href(path)}?${urun ? `urun=${urun}&` : ""}ac=${writeWindow(to)}`,
    onPointerEnter: ready,
    onFocus: ready,
    onClick: (event: MouseEvent) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey) return;
      event.preventDefault();
      nav.open(to);
    },
  };
}

/** Where a row of a table that opens a window leads: the page one is on, with the window in its search words. */
export function useWinHref() {
  const { path, urun } = useHere();
  return (win: HubWindow) => ({ to: path, search: { urun, ac: writeWindow(win) } });
}

export function WinLink({
  to,
  className = "",
  children,
}: {
  to: HubWindow;
  className?: string;
  children: ReactNode;
}) {
  return (
    <a
      {...useWinLink(to)}
      onPointerDown={press.onPointerDown}
      className={`${look.motion} ${look.focus} ${className}`}
    >
      {children}
    </a>
  );
}

/** The look of a link inside a line of text. */
export const inText = "underline decoration-grey-4 underline-offset-3 hov:decoration-paper";
