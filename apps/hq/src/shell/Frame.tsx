// The frame on every page: the top bar with the places, the page, and the strip of workers.

import { Menu } from "@base-ui/react/menu";
import type { apiPerson } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "@tanstack/react-router";
import { type ReactNode, useEffect, useRef } from "react";
import type { z } from "zod";
import { monthQuery } from "../api/queries.js";
import { Mark, Moved, placeLink } from "../ui/bits.js";
import { monthName } from "../ui/dates.js";
import { cap, spent } from "../ui/money.js";
import { Strip } from "./Strip.js";
import { useSignOut } from "./signOut.js";

const PLACES = [
  { to: "/brains", label: "BRAINS" },
  { to: "/live", label: "LIVE" },
  { to: "/agents", label: "AGENTS" },
  { to: "/queue", label: "QUEUE" },
  { to: "/rules", label: "RULES" },
] as const;

type Person = z.infer<typeof apiPerson>;

function PersonMenu({ person, out }: { person: Person; out: ReturnType<typeof useSignOut> }) {
  return (
    <Menu.Root onOpenChange={(open) => open && out.reset()}>
      <Menu.Trigger className="flex h-7 flex-none cursor-pointer items-center border border-line px-2 font-medium text-quiet hover:bg-hover data-[popup-open]:bg-press max-desk:w-7 max-desk:justify-center desk:max-w-[240px] desk:border-transparent">
        {/* The phone has room for one letter, as it was typed. The whole name is still read out. */}
        <span className="max-desk:sr-only desk:truncate">{person.name}</span>
        <span className="desk:hidden" aria-hidden="true">
          {Array.from(person.name.trim())[0] ?? "?"}
        </span>
      </Menu.Trigger>
      <Menu.Portal>
        {/* Beside the name, inside the bar: it never covers what the page offers. */}
        <Menu.Positioner side="left" align="center" sideOffset={8} className="z-10">
          <Menu.Popup className="border border-line bg-ground outline-none">
            <Menu.Item
              className="flex h-[26px] cursor-pointer items-center px-pad font-medium whitespace-nowrap -outline-offset-2 data-[highlighted]:bg-hover"
              onClick={() => out.mutate()}
            >
              Sign out
            </Menu.Item>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

/**
 * This month's spend against the month's cap, as the preview has it: "$37.59 of $150 · Nov".
 * With no cap, the spend alone. Asked when the page loads, and again when Live sees a new step.
 * Until the first answer, nothing: the bar never shows a figure it was not sent. When a later
 * ask fails, the last figure stays.
 * The preview opens Rules from it. Rules holds nothing yet, so here it is plain text.
 */
function MonthSpend() {
  const month = useQuery(monthQuery).data;
  if (!month) return null;
  return (
    <p
      title="Model and search cost this month across all Brains, against the month cap."
      className="num flex h-7 flex-none items-center px-2 whitespace-nowrap text-quiet max-desk:hidden"
    >
      {/* One box for the line: a flex box would drop the space after the figure. */}
      <span>
        {/* Read out as "Spent this month: $37.59 of $150, Nov". The dot is only for the eye. */}
        <span className="sr-only">Spent this month: </span>
        <b className="font-medium text-text">{spent(month.spent_usd)}</b>
        {month.cap_usd === null ? "" : ` of ${cap(month.cap_usd)}`}
        <span aria-hidden="true"> · </span>
        <span className="sr-only">, </span>
        {monthName(month.month)}
      </span>
    </p>
  );
}

export function Frame({ person, children }: { person: Person; children: ReactNode }) {
  const out = useSignOut();
  // After a move to another address the focus goes to the page's heading.
  const path = useLocation({ select: (location) => location.pathname });
  const last = useRef(path);
  const moved = useRef(false);
  useEffect(() => {
    if (last.current === path) return;
    last.current = path;
    moved.current = true;
    document.querySelector<HTMLElement>("main h1")?.focus();
  }, [path]);

  return (
    <Moved value={moved}>
      <div
        className="flex h-full flex-col"
        onFocusCapture={(event) => {
          if (event.target.tagName !== "H1") moved.current = false;
        }}
      >
        <header className="flex h-bar flex-none items-center justify-between gap-2 border-b border-line px-gutter desk:gap-6">
          <div className="flex min-w-0 items-center gap-2 desk:gap-3">
            <Link
              to="/"
              activeOptions={{ exact: true, includeSearch: false }}
              aria-label="HQ, home"
              className="-mx-2 flex h-7 flex-none items-center gap-3 border-y-2 border-transparent px-2 hover:bg-hover aria-[current=page]:border-b-text"
            >
              <Mark />
              <span className="text-head leading-none font-extrabold tracking-[-0.01em] max-desk:hidden">
                HQ
              </span>
            </Link>
            <nav
              aria-label="Places"
              className="flex min-w-0 overflow-x-auto border-l border-line pl-2 [scrollbar-width:none] desk:ml-1.5 desk:pl-3.5"
            >
              {PLACES.map((place) => (
                <Link key={place.to} to={place.to} className={`${placeLink} px-[5px] desk:px-2.5`}>
                  {place.label}
                </Link>
              ))}
            </nav>
          </div>
          <div className="flex flex-none items-center gap-2">
            <MonthSpend />
            <PersonMenu person={person} out={out} />
          </div>
        </header>
        {out.isError && (
          <p
            role="alert"
            className="flex h-row flex-none items-center border-b border-line px-gutter"
          >
            Sign out did not work.
          </p>
        )}
        <main className="min-h-0 flex-1 overflow-auto [scrollbar-color:var(--color-line)_transparent] [scrollbar-width:thin]">
          {children}
        </main>
        <Strip />
      </div>
    </Moved>
  );
}
