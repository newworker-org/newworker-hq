// The customer's side of newworker: İş birliğimiz and the Panel, under /c.
//
//   /c/is-birligi               Ana sayfa
//   /c/is-birligi/plan          Plan, or one product of it: ?urun=newshift
//   /c/is-birligi/gorusmeler    Görüşmeler
//   /c/is-birligi/sonuclar ... talepler, belgeler, kisiler (later rounds)
//   /c/panel                    the dashboard (its own work)
//
// A window over any of them is the search word "ac" (address.ts).

import { type QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createRootRoute,
  createRoute,
  createRouter,
  type RouterHistory,
  RouterProvider,
} from "@tanstack/react-router";
import type { ReactNode } from "react";
import { H1 } from "../ui/bits.js";
import { Button } from "../ui/parts/Button.js";
import { PageEmpty } from "../ui/parts/PageState.js";
import { searchOf } from "./address.js";
import { HubFrame, PANEL, type PageKey, pages, usePageTitle } from "./Frame.js";
import { Home } from "./Home.js";
import { Meetings } from "./Meetings.js";
import { useHubNav } from "./nav.js";
import { Plan } from "./Plan.js";
import { pageAt, place } from "./place.js";
import { W } from "./words.js";
import "./hub.css";

/** A page of a later round: its name and one quiet line. */
function Soon({ name, line }: { name: string; line: string }) {
  usePageTitle(name);
  return (
    <div className="grid gap-3 p-6 max-rail:p-4">
      <H1 className="text-title outline-none">{name}</H1>
      <PageEmpty line={line} />
    </div>
  );
}

function NoPage() {
  const nav = useHubNav();
  usePageTitle(W.hub);
  return (
    <div className="p-6">
      <PageEmpty
        line={W.noPage}
        action={<Button label={W.toHome} onPress={() => nav.page(pageAt())} />}
      />
    </div>
  );
}

type Made = Partial<Record<PageKey, () => ReactNode>>;
/** The pages that are there. The others say that they are being made. */
const MADE: Made = { home: Home, plan: Plan, meetings: Meetings };

const TheirFrame = () => <HubFrame />;
/** The app of one side: `made` and `Shell` are ours where our side draws its own. The Panel is the customer's only. */
export function makeHubRouter(
  history?: RouterHistory,
  { made = MADE, Shell = TheirFrame }: { made?: Made; Shell?: () => ReactNode } = {},
) {
  const root = createRootRoute({
    component: () => <Shell />,
    notFoundComponent: NoPage,
    validateSearch: searchOf,
  });
  const page = (path: string, component: () => ReactNode) =>
    createRoute({ getParentRoute: () => root, path, component });
  const soon = (name: string, line: string) => () => <Soon name={name} line={line} />;
  const tree = root.addChildren([
    ...pages().map(({ key, to, label }) => page(to, made[key] ?? soon(label, W.soon))),
    ...(place().side === "theirs" ? [page(PANEL, soon(W.side.panel, W.panelSoon))] : []),
  ]);
  return createRouter({
    routeTree: tree,
    history,
    basepath: place().base,
    caseSensitive: true,
  });
}

export function HubApp({
  router,
  queries,
}: {
  router: ReturnType<typeof makeHubRouter>;
  queries: QueryClient;
}) {
  return (
    <QueryClientProvider client={queries}>
      <RouterProvider router={router as never} />
    </QueryClientProvider>
  );
}
