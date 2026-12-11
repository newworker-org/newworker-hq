// The frame on every page. Every edge has one owner:
//   top     the bar, 44 px (frame/Bar.tsx): the mark, the scope name that is the Brain picker, the
//           tabs of the scope, the counts, Biz and Onlar, search (Git) and the person; on a phone two
//           rows, with the Ask rail's button first on the Ask page
//   left    the rail, 48 px slim and 220 px open (FrameRail.tsx), the person's own teams and pins
//   bottom  the live strip (Strip.tsx)
//   left and middle  the page's own content
//   right   one side panel slot, shared by the conversation, a fact and Ayrıntılar (SidePanel.tsx)

import { Menu } from "@base-ui/react/menu";
import type { apiPerson } from "@hq/contracts";
import { useLocation } from "@tanstack/react-router";
import { type ReactNode, useEffect, useRef } from "react";
import type { z } from "zod";
import { AskProvider } from "../ask/store.js";
import { Bar } from "../frame/Bar.js";
import { ViewProvider } from "../frame/View.js";
import { Moved } from "../ui/bits.js";
import { ToastLayer } from "../ui/parts/Toast.js";
import { WindowLayer } from "../ui/parts/Window.js";
import { FrameRail, usePinnedRail } from "./FrameRail.js";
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
  // A pinned rail takes 220 px: the page middle counts from the main area that is left (index.css, page-left).
  const pinned = usePinnedRail();
  useEffect(() => {
    if (last.current === path) return;
    last.current = path;
    moved.current = true;
    document.querySelector<HTMLElement>("main h1")?.focus();
  }, [path]);

  return (
    <Moved value={moved}>
      <div
        className="group/frame flex h-full flex-col overflow-clip"
        data-panel={panelOpen ? "open" : "closed"}
        data-rail-pinned={pinned ? "" : undefined}
        onFocusCapture={(event) => {
          if (event.target.tagName !== "H1") moved.current = false;
        }}
      >
        <Bar lead={path === "/ask" ? <RailButton /> : undefined}>
          {/* Search (Git) is in the bar; Sor lives in the Brain, as one bar at the bottom right.
              `,` still opens it anywhere, and `?` still opens the keys. */}
          <PersonMenu person={person} out={out} />
        </Bar>
        {out.isError && (
          <p
            role="alert"
            className="flex h-row flex-none items-center border-b border-grey-2 px-gutter"
          >
            Çıkış yapılamadı.
          </p>
        )}
        {/* The windows (report, P.2) sit over the page box, between the bar and the strip. */}
        <div className="relative flex min-h-0 flex-1 overflow-clip">
          <WindowLayer contained />
          <FrameRail />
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
        {/* News that answers a press (a closed window offered back, a PDF not printed yet), over the strip. */}
        <ToastLayer />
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
              <ViewProvider>
                <Bars person={person}>{children}</Bars>
              </ViewProvider>
            </RailProvider>
          </LiveProvider>
        </KeyboardProvider>
      </AskProvider>
    </PanelProvider>
  );
}
