// The frame of the customer's pages: the bar both sides share, the hub's seven pages as tabs, the page, and over all of
// it the windows. Who the person is, their company and what they may open come from the service (HubFrame), which reads
// them from the sign-in, never from the address.

import type { HubFrame as HubFrameData } from "@hq/contracts";
import { type QueryClient, useQuery, useQueryClient } from "@tanstack/react-query";
import { Outlet, useRouterState } from "@tanstack/react-router";
import { type ComponentType, useEffect } from "react";
import { signOut } from "../door/api.js";
import { Button } from "../ui/parts/Button.js";
import { PageEmpty, PageLoading } from "../ui/parts/PageState.js";
import { Tabs } from "../ui/parts/Tabs.js";
import { WindowLayer, windows } from "../ui/parts/Window.js";
import { codeOf, frameQuery, sayFailure } from "./api.js";
import { Bar, type Side } from "./Bar.js";
import { forgetTyped } from "./kept.js";
import { useLook } from "./look.js";
import { useNarrow } from "./narrow.js";
import { outside, useHrefs, useHubNav } from "./nav.js";
import { pageAt, place } from "./place.js";
import { outbox } from "./sending.js";
import { useTools } from "./tools.js";
import { HubWindows } from "./Windows.js";
import { W } from "./words.js";

export const PANEL = "/panel";
export type PageKey = keyof typeof W.tabs;
const NAMES: [PageKey, string][] = [
  ["home", ""],
  ["plan", "plan"],
  ["meetings", "gorusmeler"],
  ["results", "sonuclar"],
  ["requests", "talepler"],
  ["documents", "belgeler"],
  ["people", "kisiler"],
];
export const pages = () =>
  NAMES.map(([key, name]) => ({ key, to: pageAt(name), label: W.tabs[key] }));

/** Where the person was on each side, for this visit: the switch goes back there. */
const lastAt: Partial<Record<Side, string>> = {};
export const forgetPlaces = () => {
  delete lastAt.hub;
  delete lastAt.panel;
};
const firstOf = (side: Side) => (side === "hub" ? pageAt() : PANEL);

/** Signs out, and leaves nothing of this person in the browser. Where the service did not answer, nothing changes. */
export async function leave(queries: QueryClient, end: () => Promise<unknown> = signOut) {
  await end();
  outbox.clear();
  forgetTyped();
  forgetPlaces();
  windows.reset();
  queries.clear();
  // A browser may keep the left page whole and show it again on "back": then it is read anew, and says who is signed in.
  window.addEventListener("pageshow", (event) => event.persisted && window.location.reload());
  outside.go(place().door);
}

/** The order of the switch, the same on both sides. */
const SIDES: Side[] = ["hub", "panel"];

const sideOf = (path: string): Side =>
  path === PANEL || path.startsWith(`${PANEL}/`) ? "panel" : "hub";

/** The name in the browser's tab. */
export function usePageTitle(name: string) {
  useEffect(() => {
    document.title = name;
  }, [name]);
}

/** `Top`: another bar than the customer's own, on our side. */
export function HubFrame({ Top }: { Top?: ComponentType<{ frame: HubFrameData }> }) {
  const tools = useTools();
  const frame = useQuery(frameQuery);
  const path = useRouterState({ select: (s) => s.location.pathname });
  const href = useHrefs();
  const nav = useHubNav();
  const queries = useQueryClient();
  const side = sideOf(path);
  useLook(side === "hub" ? "light" : "dark");
  useEffect(() => {
    lastAt[side] = path;
  }, [side, path]);

  if (!frame.data) {
    return (
      <div className="p-6">
        {frame.error ? (
          codeOf(frame.error) === "not_signed_in" ? (
            <PageEmpty
              line={W.signedOut}
              action={<Button label={W.signIn} href={place().door} />}
            />
          ) : (
            <PageEmpty
              line={sayFailure(frame.error)}
              action={
                <Button
                  label={W.retry}
                  loading={frame.isFetching}
                  onPress={() => void frame.refetch()}
                />
              }
            />
          )
        ) : (
          <PageLoading blocks={["h-10 w-60", "h-60 w-full"]} />
        )}
      </div>
    );
  }
  const { company, me, sides } = frame.data;
  return (
    <div className="relative flex h-full flex-col overflow-clip" data-frame="hub">
      {Top ? (
        <Top frame={frame.data} />
      ) : (
        <Bar
          company={company}
          person={me}
          at={side}
          sides={SIDES.flatMap((one) => {
            const open = sides[one];
            return open ? [{ side: one, href: href(firstOf(one)), waiting: open.waits }] : [];
          })}
          onSide={(to) => nav.page(lastAt[to] ?? firstOf(to))}
          onSignOut={() => leave(queries)}
        />
      )}
      {side === "hub" && <PageTabs path={path} go={nav.page} />}
      <main
        tabIndex={-1}
        className="min-h-0 min-w-0 flex-1 overflow-auto outline-none [scrollbar-color:var(--color-grey-3)_transparent] [scrollbar-width:thin]"
      >
        <Outlet />
      </main>
      <WindowLayer follow={false} />
      {tools ? <tools.Windows /> : <HubWindows />}
    </div>
  );
}

/** The seven pages, as tabs under the bar. On a phone the first ones, the rest in "Daha". */
function PageTabs({ path, go }: { path: string; go: (to: string) => void }) {
  const href = useHrefs();
  const narrow = useNarrow();
  const all = pages();
  const at = all.findLast((p) => path === p.to || path.startsWith(`${p.to}/`))?.to ?? pageAt();
  // The page one is on always stands in sight: on a phone it takes the last place before "Daha".
  const fit = narrow ? 3 : all.length;
  const first = all.slice(0, fit);
  const shown = first.some((p) => p.to === at)
    ? all
    : [
        ...first.slice(0, -1),
        ...all.filter((p) => p.to === at),
        ...all.filter((p) => p.to !== at && !first.slice(0, -1).includes(p)),
      ];
  const items = shown.map((p) => ({ label: p.label, href: href(p.to), to: p.to }));
  return (
    <div className="flex h-11 flex-none items-center border-b border-grey-2 bg-grey-1 px-4.5 max-rail:px-4">
      <Tabs
        items={items}
        fit={fit}
        value={href(at)}
        onChange={(next) => go(items.find((i) => i.href === next)?.to ?? pageAt())}
        label={W.pages}
      />
    </div>
  );
}
