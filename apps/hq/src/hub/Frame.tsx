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
import { useLeft } from "./left.js";
import { useLook } from "./look.js";
import { useNarrow } from "./narrow.js";
import { outside, useHrefs, useHubNav } from "./nav.js";
import { pageAt, place } from "./place.js";
import { SideTabs } from "./SideTabs.js";
import { outbox } from "./sending.js";
import { TheirBar } from "./TheirBar.js";
import { useTools } from "./tools.js";
import { HubWindows } from "./Windows.js";
import { W } from "./words.js";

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
  const left = useLeft();
  useLook("light");

  if (left) return null;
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
  return (
    <div className="relative flex h-full flex-col overflow-clip" data-frame="hub">
      {Top ? (
        <Top frame={frame.data} />
      ) : (
        <TheirBar frame={frame.data} at="hub" address={`${place().base}${path}`} />
      )}
      <PageTabs path={path} go={nav.page} />
      <main
        tabIndex={-1}
        className="min-h-0 min-w-0 flex-1 overflow-auto outline-none [scrollbar-color:var(--color-grey-3)_transparent] [scrollbar-width:thin]"
      >
        <Outlet />
      </main>
      {tools && <tools.Waiting />}
      <WindowLayer follow={false} />
      {tools ? <tools.Windows /> : <HubWindows />}
    </div>
  );
}

/** The seven pages, as tabs under the bar. */
function PageTabs({ path, go }: { path: string; go: (to: string) => void }) {
  const href = useHrefs();
  const all = pages();
  const at = all.findLast((p) => path === p.to || path.startsWith(`${p.to}/`))?.to ?? pageAt();
  return (
    <SideTabs
      items={all.map((p) => ({ label: p.label, href: href(p.to) }))}
      value={href(at)}
      onChange={(next) => go(all.find((p) => href(p.to) === next)?.to ?? pageAt())}
      label={W.pages}
    />
  );
}
