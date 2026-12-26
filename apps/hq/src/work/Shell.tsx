// The frame of the workspace: the bar every side shares, the menu, the page. Who the person is, their company, its
// teams and what they may do come from the service, never from the address.

import type { WorkFrame } from "@hq/contracts";
import { type QueryClient, useQuery, useQueryClient } from "@tanstack/react-query";
import { Outlet, useRouter } from "@tanstack/react-router";
import { createContext, useContext, useEffect, useState } from "react";
import { FIRST, type Side as SideKey } from "../door/paths.js";
import { Bar } from "../hub/Bar.js";
import { keep, typed } from "../hub/kept.js";
import { useLeft } from "../hub/left.js";
import { useDesk } from "../hub/look.js";
import { leave } from "../hub/TheirBar.js";
import { ToastLayer } from "../ui/parts/Toast.js";
import { WindowLayer } from "../ui/parts/Window.js";
import { frameQuery } from "./api.js";
import { useCrumbs } from "./crumbs.js";
import { at, BASE, L, usePath } from "./go.js";
import { Failed, Waits } from "./kit/Ask.js";
import { Logo } from "./kit/Face.js";
import { MenuButton, Side } from "./kit/Menu.js";
import { Menu } from "./Menu.js";
import { Search } from "./Search.js";
import { W } from "./words.js";

const Frame = createContext<WorkFrame | null>(null);
/** Whose workspace it is and what this person may do. Only pages inside the frame ask. */
export function useFrame(): WorkFrame {
  const frame = useContext(Frame);
  if (!frame) throw new Error("useFrame stands outside the frame");
  return frame;
}

export function Shell() {
  useDesk();
  const frame = useQuery(frameQuery);
  if (useLeft()) return null;
  if (!frame.data)
    return (
      <div className="mx-auto max-w-140 p-8">
        {frame.error ? (
          <Failed error={frame.error} again={() => void frame.refetch()} />
        ) : (
          <Waits rows={6} />
        )}
      </div>
    );
  return (
    <Frame value={frame.data}>
      <Inside frame={frame.data} />
    </Frame>
  );
}

function Inside({ frame }: { frame: WorkFrame }) {
  const [menu, setMenu] = useState(false);
  const path = usePath();
  return (
    <div data-frame="work" className="flex h-full flex-col overflow-clip bg-night">
      <div data-noprint="">
        <TopBar frame={frame} onMenu={() => setMenu(true)} />
      </div>
      {!frame.setup.done && frame.can.manage && path !== at.setup && <SetupLine frame={frame} />}
      <div className="relative flex min-h-0 flex-1">
        <Side open={menu} onClose={() => setMenu(false)}>
          {(onGo) => <Menu frame={frame} onGo={onGo} />}
        </Side>
        <main
          tabIndex={-1}
          className="min-h-0 min-w-0 flex-1 overflow-auto outline-none [scrollbar-color:var(--color-grey-3)_transparent] [scrollbar-width:thin]"
        >
          <Outlet />
        </main>
      </div>
      <WindowLayer follow={false} />
      <ToastLayer />
    </div>
  );
}

function SetupLine({ frame: { setup } }: { frame: WorkFrame }) {
  return (
    <div
      data-noprint=""
      className="flex h-10 flex-none items-center gap-4 border-b border-grey-2 bg-grey-1 px-4"
    >
      <span className="text-grey-6">{W.setupLine(setup.step, setup.of)}</span>
      <L to={at.setup} className="font-medium text-paper underline underline-offset-4">
        {W.goOn}
      </L>
    </div>
  );
}

const SIDES: SideKey[] = ["work", "hub", "panel"];

function TopBar({ frame, onMenu }: { frame: WorkFrame; onMenu: () => void }) {
  const { history } = useRouter();
  const queries: QueryClient = useQueryClient();
  const path = usePath();
  const { person, workspace, sides } = frame;
  const key = (side: SideKey) => `${person.id}.at.${side}`;
  const here = `${BASE}${path}`;
  useEffect(() => keep(`${person.id}.at.work`, here), [person.id, here]);
  const goal = (side: SideKey) => typed(key(side)) || FIRST[side];
  const open = { work: true, hub: sides.hub, panel: sides.panel };
  return (
    <Bar
      company={{ name: workspace.name, mark: null }}
      logo={<Logo face={{ name: workspace.name, logo: workspace.logo }} />}
      person={{ id: person.id, name: person.name, title: person.title, side: "theirs" }}
      at="work"
      sides={SIDES.filter((side) => open[side]).map((side) => ({
        side,
        href: history.createHref(goal(side)),
        waiting: 0,
      }))}
      onSide={(side) => history.push(goal(side))}
      onSignOut={() => leave(queries)}
      before={<MenuButton onPress={onMenu} />}
    >
      <Way />
      <div className="ml-auto">
        <Search frame={frame} />
      </div>
    </Bar>
  );
}

function Way() {
  const way = useCrumbs();
  return (
    <nav aria-label="Yol" className="min-w-0 flex-1 max-rail:hidden">
      <ol className="flex min-w-0 items-center">
        {way.map((step, i) => (
          <li key={`${step.label}${step.to}`} className="flex min-w-0 items-center">
            {i > 0 && (
              <span aria-hidden="true" className="px-2 text-grey-4">
                /
              </span>
            )}
            {step.to && i < way.length - 1 ? (
              <L to={step.to} className="truncate text-grey-5 hov:text-paper">
                {step.label}
              </L>
            ) : (
              <span aria-current="page" className="truncate text-paper">
                {step.label}
              </span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
