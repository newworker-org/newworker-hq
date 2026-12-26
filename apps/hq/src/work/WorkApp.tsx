// The customer's workspace, under /c/alan (docs/workspace/screens.md): one frame for everything newworker runs for a
// company, and one container for each of its teams.

import { type QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createRootRoute,
  createRoute,
  createRouter,
  type RouterHistory,
  RouterProvider,
} from "@tanstack/react-router";
import type { ReactNode } from "react";
import { Button } from "../ui/parts/Button.js";
import { useWay } from "./crumbs.js";
import { BASE, type Search, useGo } from "./go.js";
import { Page } from "./kit/Page.js";
import { PAGES } from "./pages.js";
import { Shell } from "./Shell.js";
import { W } from "./words.js";
import "../hub/hub.css";
import "./work.css";

function NoPage() {
  const go = useGo();
  useWay([{ label: W.noPage }]);
  return (
    <Page title={W.noPage}>
      <div>
        <Button label={W.toHome} onPress={() => go.to("/")} />
      </div>
    </Page>
  );
}

/** Words and numbers after the "?", as words. Anything else is left out. */
const searchOf = (given: Record<string, unknown>): Search =>
  Object.fromEntries(
    Object.entries(given).flatMap(([key, value]) =>
      typeof value === "string" || typeof value === "number" ? [[key, String(value)]] : [],
    ),
  );

export function makeWorkRouter(history?: RouterHistory) {
  const root = createRootRoute({
    component: Shell,
    notFoundComponent: NoPage,
    validateSearch: searchOf,
  });
  const page = ([path, component]: [string, () => ReactNode]) =>
    createRoute({ getParentRoute: () => root, path, component });
  return createRouter({
    routeTree: root.addChildren(PAGES.map(page)),
    history,
    basepath: BASE,
    caseSensitive: true,
  });
}

export function WorkApp({
  router,
  queries,
}: {
  router: ReturnType<typeof makeWorkRouter>;
  queries: QueryClient;
}) {
  return (
    <QueryClientProvider client={queries}>
      <RouterProvider router={router as never} />
    </QueryClientProvider>
  );
}
