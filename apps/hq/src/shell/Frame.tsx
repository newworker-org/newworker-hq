// The frame on every page. Every edge has one owner:
//   top     the command bar (CommandBar.tsx)
//   bottom  the live strip (Strip.tsx)
//   left and middle  the page's own content
//   right   one side panel slot, shared by the conversation, a fact and Ayrıntılar (SidePanel.tsx)

import { Menu } from "@base-ui/react/menu";
import type { apiPerson } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "@tanstack/react-router";
import { type ReactNode, useEffect, useRef } from "react";
import type { z } from "zod";
import { brainQuery } from "../api/queries.js";
import { AskProvider } from "../ask/store.js";
import { Mark, Moved, Tip } from "../ui/bits.js";
import { GitList } from "./GitList.js";
import { Icon } from "./icons.js";
import { KeyMap } from "./KeyMap.js";
import { KeyboardProvider, useKeyboard } from "./keyboard.js";
import { LiveProvider } from "./liveFeed.js";
import { PanelProvider, usePanel } from "./panel.js";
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

/** The page's name, top left: a place, or the Brain whose page it is. */
function usePageName(address: string): string {
  const path = address.replace(/\/+$/, "") || "/";
  const slug = /^\/brains\/([^/]+)$/.exec(path)?.[1];
  // The Brain page asks for the same thing: this is one call, not two.
  const brain = useQuery({ ...brainQuery(slug ?? ""), enabled: slug !== undefined }).data;
  if (slug !== undefined) return brain?.brain.name ?? "";
  if (path === "/") return "Ana sayfa";
  if (path === "/brains") return "Beyinler";
  if (path === "/live") return "Canlı";
  if (path === "/ask") return "Konuşma";
  return "";
}

/** The key map's `?`, one of the four controls at rest. */
function KeyMapButton() {
  const { openKeyMap } = useKeyboard();
  return (
    <button
      type="button"
      aria-label="Tuşlar"
      onClick={openKeyMap}
      className="group relative flex h-7 flex-none cursor-pointer items-center gap-1.5 px-2 text-grey-6 hover:bg-grey-2"
    >
      <span aria-hidden="true" className="font-medium">
        ?
      </span>
      <Tip name="Tuşlar" keys="?" />
    </button>
  );
}

/**
 * "Sor" (ask), key `,`: opens the panel, or lets go of it. It holds the "answer ready" mark while
 * the panel is closed, so there is one control for the panel, not two.
 */
function SorButton() {
  const { state, open, close, reopen } = usePanel();
  const press = () => {
    if (state.open) close();
    else if (state.current !== null) reopen();
    else open("conversation", { text: "" });
  };
  return (
    <button
      type="button"
      data-sor=""
      aria-pressed={state.open}
      aria-label={state.ready ? "Sor: cevap hazır" : "Sor"}
      onClick={press}
      className="group relative flex h-7 flex-none cursor-pointer items-center gap-2 px-2 text-grey-6 hover:bg-grey-2 aria-pressed:bg-grey-3 aria-pressed:text-paper"
    >
      <Icon name="ask" />
      <span className="max-desk:sr-only">Sor</span>
      <Tip name="Sor" keys="," />
      {state.ready && (
        // The grey mark: an answer waits behind the closed panel.
        <i aria-hidden="true" className="absolute top-0.5 right-0.5 size-1.5 bg-paper" />
      )}
    </button>
  );
}

function Bars({ person, children }: { person: Person; children: ReactNode }) {
  const out = useSignOut();
  // After a move to another address the focus goes to the page's heading.
  const path = useLocation({ select: (location) => location.pathname });
  const last = useRef(path);
  const moved = useRef(false);
  const pageName = usePageName(path);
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
        <header className="flex h-bar flex-none items-center justify-between gap-2 border-b border-grey-2 px-gutter desk:gap-6">
          <div className="flex min-w-0 flex-1 items-center gap-2 desk:gap-3">
            <Link
              to="/"
              activeOptions={{ exact: true, includeSearch: false }}
              aria-label="HQ, ana sayfa"
              className="-mx-2 flex h-7 flex-none items-center gap-3 border-y-2 border-transparent px-2 hover:bg-grey-2 aria-[current=page]:border-b-paper"
            >
              <Mark plain />
              <span className="text-head leading-none font-medium tracking-[-0.01em] max-desk:hidden">
                HQ
              </span>
            </Link>
            <p className="min-w-0 truncate font-medium text-grey-6 max-desk:hidden">{pageName}</p>
          </div>
          <div className="flex flex-none items-center gap-1 desk:gap-2">
            <GitList />
            <SorButton />
            <KeyMapButton />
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
            <Bars person={person}>{children}</Bars>
          </LiveProvider>
        </KeyboardProvider>
      </AskProvider>
    </PanelProvider>
  );
}
