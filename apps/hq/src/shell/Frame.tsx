// The frame on every page: the top bar with the places, the page, and the strip of workers.

import { Menu } from "@base-ui/react/menu";
import type { apiPerson } from "@hq/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import type { z } from "zod";
import { api } from "../api/client.js";
import { Mark, placeLink } from "../ui/bits.js";
import { Strip } from "./Strip.js";

const PLACES = [
  { to: "/brains", label: "BRAINS" },
  { to: "/live", label: "LIVE" },
  { to: "/agents", label: "AGENTS" },
  { to: "/queue", label: "QUEUE" },
  { to: "/rules", label: "RULES" },
] as const;

/** Ends the session, then asks again who is there. That shows the sign-in screen. */
export function useSignOut(): () => Promise<void> {
  const queries = useQueryClient();
  return async () => {
    try {
      await api.signOut();
    } finally {
      await queries.resetQueries();
    }
  };
}

function PersonMenu({ person }: { person: z.infer<typeof apiPerson> }) {
  const signOut = useSignOut();
  return (
    <Menu.Root>
      <Menu.Trigger className="flex h-7 flex-none cursor-pointer items-center border border-line px-2 font-medium text-quiet hover:bg-hover data-[popup-open]:bg-press max-desk:w-7 max-desk:justify-center desk:max-w-[240px] desk:border-transparent">
        {/* The phone has room for one letter. The whole name is still read out. */}
        <span className="max-desk:sr-only desk:truncate">{person.name}</span>
        <span className="desk:hidden" aria-hidden="true">
          {Array.from(person.name.trim())[0] ?? "?"}
        </span>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner align="end" sideOffset={8} className="z-10">
          <Menu.Popup className="min-w-[208px] border border-line bg-ground outline-none">
            <Menu.Item
              className="flex h-row cursor-pointer items-center px-pad font-medium -outline-offset-1 data-[highlighted]:bg-hover"
              onClick={() => void signOut()}
            >
              Sign out
            </Menu.Item>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

export function Frame({
  person,
  children,
}: {
  person: z.infer<typeof apiPerson>;
  children: ReactNode;
}) {
  return (
    <div className="flex h-full flex-col">
      <header className="flex h-bar flex-none items-center justify-between gap-2 border-b border-line px-gutter desk:gap-6">
        <div className="flex min-w-0 items-center gap-2 desk:gap-3">
          <Link
            to="/"
            activeOptions={{ exact: true }}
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
        <PersonMenu person={person} />
      </header>
      <main className="min-h-0 flex-1 overflow-auto [scrollbar-color:var(--color-line)_transparent] [scrollbar-width:thin]">
        {children}
      </main>
      <Strip />
    </div>
  );
}
