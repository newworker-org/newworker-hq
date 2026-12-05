// The tabs of the scope. One line under the active tab travels from tab to tab (320 ms): the active
// tab is the anchor, the line is placed on it, and its place is what moves. Where the browser has no
// anchors the active tab draws its own line instead, so the place is always marked.

import { Link } from "@tanstack/react-router";
import type { Tab } from "./scope.js";

export function Tabs({ tabs, active }: { tabs: readonly Tab[]; active: number }) {
  return (
    <nav
      aria-label="Yerler"
      className="relative flex h-full min-w-0 [scrollbar-width:none] max-[759px]:w-full max-[759px]:overflow-x-auto"
    >
      {tabs.map((tab, i) => (
        <Link
          key={tab.to}
          to={tab.to}
          activeOptions={{ exact: true, includeSearch: false }}
          // Asking happens in a Brain, so on the Ask page the line stays under Beyinler.
          aria-current={i === active ? "page" : undefined}
          className={`flex h-full flex-none items-center px-2.5 text-[14px] whitespace-nowrap -outline-offset-2 hover:text-paper max-[759px]:px-3 ${
            i === active
              ? "text-paper [anchor-name:--tab] supports-[not(anchor-name:--a)]:border-b-2 supports-[not(anchor-name:--a)]:border-paper"
              : "text-grey-5"
          }`}
        >
          {tab.name}
        </Link>
      ))}
      {active >= 0 && (
        <i
          aria-hidden="true"
          data-line=""
          className="pointer-events-none absolute bottom-0 block h-0.5 bg-paper [inset-inline:anchor(--tab_left)_anchor(--tab_right)] [position-anchor:--tab] transition-[inset-inline] duration-(--nw-panel) ease-(--nw-ease) supports-[not(anchor-name:--a)]:hidden"
        />
      )}
    </nav>
  );
}
