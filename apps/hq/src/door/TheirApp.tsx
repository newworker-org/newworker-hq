// Everything of a customer's person behind the sign-in: the Panel (Frame.tsx) and İş birliğimiz (src/hub/). Two apps,
// each with its own router and look, over one history and one memory of what was read: the switch changes the one for
// the other without a new page, so nothing blinks, and a file on its way goes on.

import type { QueryClient } from "@tanstack/react-query";
import type { RouterHistory } from "@tanstack/react-router";
import { lazy, Suspense, useLayoutEffect, useState, useSyncExternalStore } from "react";
import { windows } from "../ui/parts/Window.js";
import { CustomerApp } from "./Frame.js";
import { sideOf } from "./paths.js";
import { makeCustomerRouter } from "./routes.js";

type One = { history: RouterHistory; queries: QueryClient };

function Panel({ history, queries }: One) {
  const [router] = useState(() => makeCustomerRouter(history));
  return <CustomerApp router={router} queries={queries} />;
}

// The hub comes with its own look (hub.css), so it is loaded only for a person who has it.
const Hub = lazy(async () => {
  const { HubApp, makeHubRouter } = await import("../hub/HubApp.js");
  return {
    default: ({ history, queries }: One) => {
      const [router] = useState(() => makeHubRouter(history));
      return <HubApp router={router} queries={queries} />;
    },
  };
});

export function TheirApp({ history, queries }: One) {
  const side = useSyncExternalStore(history.subscribe, () => sideOf(history.location.pathname));
  // The windows of one side do not stand over the other.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the side changes.
  useLayoutEffect(() => () => windows.reset(), [side]);
  return side === "hub" ? (
    <Suspense>
      <Hub history={history} queries={queries} />
    </Suspense>
  ) : (
    <Panel history={history} queries={queries} />
  );
}
