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
import { BrainSoon, Rules, Teams } from "./places/Soon.js";
import { BrainReport, GroupReport, OwnReport, ThingReport } from "./reports/Places.js";
import { Review } from "./review/Review.js";
import { Gate } from "./shell/Gate.js";
import { TracePage } from "./trace/TracePage.js";
import { Bekleyen } from "./waiting/Bekleyen.js";
import { KIND_FILTERS, type KindFilter } from "./waiting/words.js";

const root = createRootRoute({ component: Gate, notFoundComponent: NotFound });
const at = <const P extends string>(path: P, component: () => ReactNode) =>
  createRoute({ getParentRoute: () => root, path, component });

/** The open line of Bekleyen lives in the address too: ?is=<id of a line or a clash group>. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isOf = (search: Record<string, unknown>): string | undefined =>
  typeof search.is === "string" && UUID.test(search.is) ? search.is : undefined;

/** The filters of Bekleyen live in the address: ?tur=<kind>, and on /today ?beyin=<slug>. */
const kindOf = (search: Record<string, unknown>): KindFilter | undefined =>
  KIND_FILTERS.find((k) => k !== "all" && k === search.tur);

const brain = createRoute({ getParentRoute: () => root, path: "brains/$slug", component: Brain });

// A tab of a Brain with no page yet ("/brains/<slug>/teams") opens the place that says so.
const brainTab = createRoute({
  getParentRoute: () => root,
  path: "brains/$slug/$tab",
  component: BrainSoon,
  validateSearch: (search: Record<string, unknown>): { tur?: KindFilter; is?: string } => {
    const tur = kindOf(search);
    const is = isOf(search);
    return { ...(tur ? { tur } : {}), ...(is ? { is } : {}) };
  },
});

const today = createRoute({
  getParentRoute: () => root,
  path: "today",
  component: () => <Bekleyen />,
  validateSearch: (
    search: Record<string, unknown>,
  ): { tur?: KindFilter; beyin?: string; is?: string } => {
    const tur = kindOf(search);
    const beyin =
      typeof search.beyin === "string" && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(search.beyin)
        ? search.beyin
        : undefined;
    const is = isOf(search);
    return { ...(tur ? { tur } : {}), ...(beyin ? { beyin } : {}), ...(is ? { is } : {}) };
  },
});

// One drop's review: /brains/<slug>/uploads/<batch id>, the tab in ?sekme=dosyalar.
const review = createRoute({
  getParentRoute: () => root,
  path: "brains/$slug/uploads/$batch",
  component: Review,
  validateSearch: (search: Record<string, unknown>): { sekme?: "dosyalar" } =>
    search.sekme === "dosyalar" ? { sekme: "dosyalar" } : {},
});

// "/brains?yeni=1" opens the New Brain dialog (the picker's "Yeni Beyin").
const brains = createRoute({
  getParentRoute: () => root,
  path: "brains",
  component: Brains,
  validateSearch: (search: Record<string, unknown>): { yeni?: 1; arastir?: 1 } => ({
    ...(search.yeni === 1 || search.yeni === "1" ? { yeni: 1 as const } : {}),
    ...(search.arastir === 1 || search.arastir === "1" ? { arastir: 1 as const } : {}),
  }),
});

// Reports: the whole Brain, a group (its type's key), a thing (its id), and ?baski=<report id> for an older edition.
const baskiOf = (search: Record<string, unknown>): { baski?: string } =>
  typeof search.baski === "string" && UUID.test(search.baski) ? { baski: search.baski } : {};
const reportAt = <const P extends string>(path: P, component: () => ReactNode) =>
  createRoute({ getParentRoute: () => root, path, component, validateSearch: baskiOf });

const routeTree = root.addChildren([
  at("/", Home),
  // Home and Harita of newworker are our own Brain's Map. Bugün is Bekleyen: what waits for a person.
  at("map", Home),
  today,
  brains,
  brain,
  reportAt("brains/$slug/reports", BrainReport),
  reportAt("brains/$slug/reports/group/$key", GroupReport),
  reportAt("brains/$slug/reports/thing/$id", ThingReport),
  reportAt("report", OwnReport),
  brainTab,
  review,
  at("live", Live),
  at("ask", AskPage),
  at("teams", Teams),
  at("rules", Rules),
  // One task and what it did, step by step (T3). Anything but a uuid is the not-found place.
  at("tasks/$id", TracePage),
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
