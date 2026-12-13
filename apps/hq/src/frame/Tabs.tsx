// The tabs of the scope (A1, middle zone): 14/500, grey-5, the open one paper. One 2 px line under the
// open tab's word travels from tab to tab (180 ms): the active
// tab is the anchor, the line is placed on it, and its place is what moves. Where the browser has no
// anchors the active tab draws its own line instead, so the place is always marked.

import { Link } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import type { Tab } from "./scope.js";

export function Tabs({ tabs, active }: { tabs: readonly Tab[]; active: number }) {
  // The line travels only when the tab changes. On the first draw (and when the tabs have just
  // come) it simply stands under its tab; it never grows from nothing.
  const before = useRef(-1);
  const moves = active >= 0 && before.current >= 0 && before.current !== active;
  useEffect(() => {
    if (active >= 0) before.current = active;
  }, [active]);
  return (
    <nav
      aria-label="Yerler"
      // The row scrolls sideways at every width when the tabs do not fit; the tabs never run under the buttons.
      className="relative flex h-full min-w-0 gap-1 overflow-x-auto overflow-y-hidden [scrollbar-width:none]"
    >
      {tabs.map((tab, i) => (
        <Link
          key={tab.to}
          to={tab.to}
          activeOptions={{ exact: true, includeSearch: false }}
          // Asking happens in a Brain, so on the Ask page the line stays under Beyinler.
          aria-current={i === active ? "page" : undefined}
          className={`flex h-full flex-none items-center px-2.5 text-body font-medium whitespace-nowrap transition-colors -outline-offset-2 hover:text-paper active:text-paper max-rail:px-3 ${
            i === active
              ? "text-paper [anchor-name:--tab] supports-[not(anchor-name:--a)]:border-b-2 supports-[not(anchor-name:--a)]:border-paper"
              : "text-grey-5"
          }`}
        >
          {tab.name}
          {tab.count !== undefined && " "}
          {tab.count !== undefined && (
            <span className="num ml-1.5 text-grey-5">{tab.count.toLocaleString("tr-TR")}</span>
          )}
        </Link>
      ))}
      {active >= 0 && (
        <i
          aria-hidden="true"
          data-line=""
          data-moves={moves ? "" : undefined}
          className={`pointer-events-none absolute bottom-0 block h-0.5 bg-paper [left:calc(anchor(--tab_left)_+_10px)] [right:calc(anchor(--tab_right)_+_10px)] [position-anchor:--tab] supports-[not(anchor-name:--a)]:hidden ${moves ? "transition-[left,right] duration-(--nw-fast) ease-(--nw-ease) motion-reduce:transition-none" : ""}`}
        />
      )}
    </nav>
  );
}
