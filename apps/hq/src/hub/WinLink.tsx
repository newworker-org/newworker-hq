// A link to a window over the page one is on: a press opens it here, a new tab opens the same address.

import { useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { look, press } from "../ui/parts/state.js";
import { type HubWindow, writeWindow } from "./address.js";
import { meetingQuery, stageQuery } from "./api.js";
import { useHere, useHrefs, useHubNav } from "./nav.js";

export function WinLink({
  to,
  className = "",
  children,
}: {
  to: HubWindow;
  className?: string;
  children: ReactNode;
}) {
  const nav = useHubNav();
  const href = useHrefs();
  const queries = useQueryClient();
  const { path } = useHere();
  // Asked for when the pointer comes near, so the window opens with its words in it.
  const ready = () => {
    if (to.kind === "meeting")
      void queries.prefetchQuery({ ...meetingQuery(to.no), staleTime: 30_000 });
    if (to.kind === "stage")
      void queries.prefetchQuery({ ...stageQuery(to.no), staleTime: 30_000 });
  };
  return (
    <a
      href={`${href(path)}?ac=${writeWindow(to)}`}
      onPointerEnter={ready}
      onFocus={ready}
      onPointerDown={press.onPointerDown}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey) return;
        event.preventDefault();
        nav.open(to);
      }}
      className={`${look.motion} ${look.focus} ${className}`}
    >
      {children}
    </a>
  );
}

/** The look of a link inside a line of text. */
export const inText = "underline decoration-grey-4 underline-offset-3 hov:decoration-paper";
