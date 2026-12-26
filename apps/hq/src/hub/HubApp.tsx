// The customer's hub: İş birliğimiz, under /c. The Panel beside it is an app of its own (door/TheirApp.tsx).
//
//   /c/is-birligi               Ana sayfa
//   /c/is-birligi/plan          Plan, or one product of it: ?urun=newshift
//   /c/is-birligi/gorusmeler    Görüşmeler
//   /c/is-birligi/sonuclar ... talepler, belgeler, kisiler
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
import { HubFrame, type PageKey, pages, usePageTitle } from "./Frame.js";
import { Home } from "./Home.js";
import { Meetings } from "./Meetings.js";
import { useHubNav } from "./nav.js";
import { Papers } from "./Papers.js";
import { PeoplePage } from "./PeoplePage.js";
import { Plan } from "./Plan.js";
import { pageAt, place } from "./place.js";
import { Requests } from "./Requests.js";
import { Results } from "./Results.js";
import { W } from "./words.js";
import "./hub.css";
import "../work/work.css";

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
/** The pages of both sides. Our side puts its own in place of some (ours/OursApp.tsx). */
export const MADE: Made = {
  home: Home,
  plan: Plan,
  meetings: Meetings,
  results: Results,
  requests: Requests,
  documents: Papers,
  people: PeoplePage,
};

const TheirFrame = () => <HubFrame />;
/** The app of one side: `made` and `Shell` are ours where our side draws its own. */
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
