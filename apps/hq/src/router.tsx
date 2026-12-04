// The places and their addresses. Home is our own Brain.

import {
  createRootRoute,
  createRoute,
  createRouter,
  type RouterHistory,
} from "@tanstack/react-router";
import type { ReactNode } from "react";
import { AskPage } from "./ask/AskPage.js";
import { Brain, Home, NotFound } from "./places/Brain.js";
import { Brains } from "./places/Brains.js";
import { History } from "./places/History.js";
import { Rules, Teams } from "./places/Soon.js";
import { Gate } from "./shell/Gate.js";

const root = createRootRoute({ component: Gate, notFoundComponent: NotFound });
const at = <const P extends string>(path: P, component: () => ReactNode) =>
  createRoute({ getParentRoute: () => root, path, component });

const brain = createRoute({ getParentRoute: () => root, path: "brains/$slug", component: Brain });

const routeTree = root.addChildren([
  at("/", Home),
  at("brains", Brains),
  brain,
  at("live", History),
  at("ask", AskPage),
  at("teams", Teams),
  at("rules", Rules),
]);

export function makeRouter(history?: RouterHistory) {
  // "/BRAINS" is no place. Addresses are read exactly as written.
  return createRouter({ routeTree, history, caseSensitive: true });
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof makeRouter>;
  }
}
