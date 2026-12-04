// The frame on every page. Every edge has one owner:
//   top     the bar, 56 px: on a phone the Ask rail's button, the lockup (the mark on a phone),
//           the row of places (frame round 3), then search (Git) and the person
//   bottom  the live strip (Strip.tsx)
//   left and middle  the page's own content
//   right   one side panel slot, shared by the conversation, a fact and Ayrıntılar (SidePanel.tsx)

import { Menu } from "@base-ui/react/menu";
import type { apiPerson } from "@hq/contracts";
import { Link, useLocation } from "@tanstack/react-router";
import { type ReactNode, useEffect, useRef } from "react";
import type { z } from "zod";
import { AskProvider } from "../ask/store.js";
import { Lockup, Mark, Moved } from "../ui/bits.js";
import { GitList } from "./GitList.js";
import { Icon } from "./icons.js";
import { KeyMap } from "./KeyMap.js";
import { KeyboardProvider } from "./keyboard.js";
import { LiveProvider } from "./liveFeed.js";
import { PanelProvider, usePanel } from "./panel.js";
import { RailProvider, useRail } from "./rail.js";
import { SidePanel } from "./SidePanel.js";
import { Strip } from "./Strip.js";
import { useSignOut } from "./signOut.js";

type Person = z.infer<typeof apiPerson>;

function PersonMenu({ person, out }: { person: Person; out: ReturnType<typeof useSignOut> }) {
  return (
    <Menu.Root onOpenChange={(open) => open && out.reset()}>
      <Menu.Trigger
        aria-label={person.name}
        title={person.name}
        className="flex h-7 min-w-7 flex-none cursor-pointer items-center justify-center border border-grey-2 px-1.5 font-medium text-grey-6 hover:bg-grey-2 data-[popup-open]:bg-grey-3"
      >
        {/* Only the first letter shows. The whole name is in the tooltip and is read out. */}
        <span aria-hidden="true">{Array.from(person.name.trim())[0] ?? "?"}</span>
      </Menu.Trigger>
      <Menu.Portal>
        {/* Beside the name, inside the bar: it never covers what the page offers. */}
        <Menu.Positioner side="left" align="center" sideOffset={8} className="z-10">
          <Menu.Popup className="border border-grey-2 bg-night outline-none">
            <Menu.Item
              className="flex h-[26px] cursor-pointer items-center px-pad font-medium whitespace-nowrap -outline-offset-2 data-[highlighted]:bg-grey-2"
              onClick={() => out.mutate()}
            >
              Çıkış
            </Menu.Item>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

/**
 * The row of places (frame round 3): Bugün, Beyinler, Ekipler, Geçmiş, Kurallar. The current one is
 * underlined in paper. Until page 5b, Bugün is our own Brain and Geçmiş is the live list, as today;
 * Ekipler and Kurallar say "sonraki sette".
 */
const PLACES = [
  { to: "/", name: "Bugün", exact: true },
  { to: "/brains", name: "Beyinler", exact: false },
  { to: "/teams", name: "Ekipler", exact: true },
  { to: "/live", name: "Geçmiş", exact: true },
  { to: "/rules", name: "Kurallar", exact: true },
] as const;

function Places({ path }: { path: string }) {
  return (
    <nav
      aria-label="Yerler"
      className="flex min-w-0 gap-1 overflow-x-auto [scrollbar-width:none] max-desk:gap-0"
    >
      {PLACES.map((place) => (
        <Link
          key={place.to}
          to={place.to}
          activeOptions={{ exact: place.exact, includeSearch: false }}
          // Asking happens in a Brain: on the Ask page Beyinler is underlined, as in the preview.
          data-here={place.to === "/brains" && path === "/ask" ? "" : undefined}
          className="flex h-[34px] flex-none items-center border-y-2 border-transparent px-2.5 text-[14px] whitespace-nowrap max-desk:px-2 text-grey-5 hover:text-paper aria-[current=page]:border-b-paper aria-[current=page]:text-paper data-[here]:border-b-paper data-[here]:text-paper"
        >
          {place.name}
        </Link>
      ))}
    </nav>
  );
}

/** On a phone, on the Ask page: opens the rail of questions as a drawer, and closes it again. */
function RailButton() {
  const rail = useRail();
  return (
    <button
      type="button"
      aria-label="Sorular"
      aria-expanded={rail.open}
      aria-controls="ask-rail"
      onClick={() => rail.setOpen(!rail.open)}
      className="grid size-[34px] flex-none cursor-pointer place-items-center text-grey-6 hover:bg-grey-2 hover:text-paper aria-expanded:bg-grey-2 aria-expanded:text-paper desk:hidden"
    >
      <Icon name="menu" />
    </button>
  );
}

function Bars({ person, children }: { person: Person; children: ReactNode }) {
  const out = useSignOut();
  // After a move to another address the focus goes to the page's heading.
  const path = useLocation({ select: (location) => location.pathname });
  const last = useRef(path);
  const moved = useRef(false);
  const panelOpen = usePanel().state.open;
  useEffect(() => {
    if (last.current === path) return;
    last.current = path;
    moved.current = true;
    document.querySelector<HTMLElement>("main h1")?.focus();
  }, [path]);

  return (
    <Moved value={moved}>
      <div
        className="group/frame flex h-full flex-col"
        data-panel={panelOpen ? "open" : "closed"}
        onFocusCapture={(event) => {
          if (event.target.tagName !== "H1") moved.current = false;
        }}
      >
        <header className="flex h-14 flex-none items-center justify-between gap-3 border-b border-grey-2 pr-3 pl-3 desk:gap-7 desk:pr-5 desk:pl-6">
          <div className="flex min-w-0 flex-1 items-center gap-3 desk:gap-7">
            {path === "/ask" && <RailButton />}
            <Link
              to="/"
              activeOptions={{ exact: true, includeSearch: false }}
              aria-label="HQ, ana sayfa"
              className="-mx-2 flex h-7 flex-none items-center gap-3 px-2 hover:bg-grey-2"
            >
              <Lockup className="h-[19px] max-desk:hidden" />
              <Mark className="size-[20px] desk:hidden" />
            </Link>
            <Places path={path} />
          </div>
          <div className="flex flex-none items-center gap-1 desk:gap-2">
            {/* Search and the account mark only (frame round 3). Sor lives in the Brain, as one bar
                at the bottom right; `,` still opens it anywhere, and `?` still opens the keys. */}
            <GitList />
            <PersonMenu person={person} out={out} />
          </div>
        </header>
        {out.isError && (
          <p
            role="alert"
            className="flex h-row flex-none items-center border-b border-grey-2 px-gutter"
          >
            Çıkış yapılamadı.
          </p>
        )}
        <div className="flex min-h-0 flex-1">
          <main
            tabIndex={-1}
            className="min-h-0 min-w-0 flex-1 overflow-auto outline-none [scrollbar-color:var(--color-grey-2)_transparent] [scrollbar-width:thin]"
          >
            {children}
          </main>
          <SidePanel />
        </div>
        <Strip />
        <KeyMap />
      </div>
    </Moved>
  );
}

export function Frame({ person, children }: { person: Person; children: ReactNode }) {
  return (
    <PanelProvider>
      <AskProvider>
        <KeyboardProvider>
          <LiveProvider>
            <RailProvider>
              <Bars person={person}>{children}</Bars>
            </RailProvider>
          </LiveProvider>
        </KeyboardProvider>
      </AskProvider>
    </PanelProvider>
  );
}
