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
import { Live } from "./places/Live.js";
import { BrainSoon, Rules, Teams, Today } from "./places/Soon.js";
import { Gate } from "./shell/Gate.js";

const root = createRootRoute({ component: Gate, notFoundComponent: NotFound });
const at = <const P extends string>(path: P, component: () => ReactNode) =>
  createRoute({ getParentRoute: () => root, path, component });

const brain = createRoute({ getParentRoute: () => root, path: "brains/$slug", component: Brain });

// A tab of a Brain with no page yet ("/brains/<slug>/teams") opens the place that says so.
const brainTab = createRoute({
  getParentRoute: () => root,
  path: "brains/$slug/$tab",
  component: BrainSoon,
});

// "/brains?yeni=1" opens the New Brain dialog (the picker's "Yeni Beyin").
const brains = createRoute({
  getParentRoute: () => root,
  path: "brains",
  component: Brains,
  validateSearch: (search: Record<string, unknown>): { yeni?: 1 } =>
    search.yeni === 1 || search.yeni === "1" ? { yeni: 1 } : {},
});

const routeTree = root.addChildren([
  at("/", Home),
  // Home and Harita of newworker are our own Brain's Map. Bugün has no page yet: it opens the place
  // that says what will be there (no other place shows today's work and what waits).
  at("map", Home),
  at("today", Today),
  brains,
  brain,
  brainTab,
  at("live", Live),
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
