// The places and their addresses. Home is our own Brain. A Brain has three views.

import {
  createRootRoute,
  createRoute,
  createRouter,
  type RouterHistory,
} from "@tanstack/react-router";
import type { ReactNode } from "react";
import { Brain, Home, NotFound } from "./places/Brain.js";
import { Brains } from "./places/Brains.js";
import { Live } from "./places/Live.js";
import { Gate } from "./shell/Gate.js";
import { Note, Page } from "./ui/bits.js";

/** A place or a view with nothing in it yet: one quiet line. */
const says = (line: string, title?: string) => () =>
  title === undefined ? (
    <Note>{line}</Note>
  ) : (
    <Page title={title}>
      <Note>{line}</Note>
    </Page>
  );

const root = createRootRoute({ component: Gate, notFoundComponent: NotFound });
const at = <const P extends string>(path: P, component: () => ReactNode) =>
  createRoute({ getParentRoute: () => root, path, component });

const brain = createRoute({ getParentRoute: () => root, path: "brains/$slug", component: Brain });
const view = <const P extends string>(path: P, line: string) =>
  createRoute({ getParentRoute: () => brain, path, component: says(line) });

const routeTree = root.addChildren([
  at("/", Home),
  at("brains", Brains),
  brain.addChildren([
    view("/", "No cloud yet."),
    view("report", "No report yet."),
    view("sources", "No sources yet."),
  ]),
  at("live", Live),
  at("agents", says("No workers yet.", "Agents")),
  at("queue", says("Nothing needs you.", "Queue")),
  at("rules", says("No rules yet.", "Rules")),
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
