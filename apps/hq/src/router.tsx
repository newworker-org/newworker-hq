// The places and their addresses. Two levels: the HQ (Bugün /today, Beyinler /brains, Geçmiş /live)
// and a Brain (/brains/<slug>/…, ours too). "/" is the HQ's Bugün; "/map" and "/report", the old
// addresses of our own Brain, forward to it.

import {
  createRootRoute,
  createRoute,
  createRouter,
  type RouterHistory,
  redirect,
} from "@tanstack/react-router";
import type { ReactNode } from "react";
import { AskPage } from "./ask/AskPage.js";
import { Bench } from "./bench/Bench.js";
import { Files } from "./files/Files.js";
import { BUILT } from "./frame/built.js";
import { Brain, Home, NotFound } from "./places/Brain.js";
import { Brains } from "./places/Brains.js";
import { History, type HistorySearch, historySearchOf } from "./places/History.js";
import { JobPage } from "./places/Job.js";
import { BrainSoon, Rules, Teams } from "./places/Soon.js";
import { Today } from "./places/Today.js";
import { TeamPage } from "./places/team/Team.js";
import {
  BrainReport,
  GroupReport,
  OneReportPage,
  OwnReport,
  ThingReport,
} from "./reports/Places.js";
import { Review } from "./review/Review.js";
import { Gate } from "./shell/Gate.js";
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

/**
 * The chat page's address (sheet 02): ?c=<conversation id> opens that chat. In development and tests ?ask= and ?open=
 * pick a recording (ask/store.tsx reads them from the address), so they pass through.
 */
const chatSearch = (
  search: Record<string, unknown>,
): { c?: string; ask?: string; open?: string } => ({
  ...(typeof search.c === "string" && UUID.test(search.c) ? { c: search.c } : {}),
  ...(typeof search.ask === "string" ? { ask: search.ask } : {}),
  ...(search.open === 1 || search.open === "1" ? { open: "1" } : {}),
});

const brain = createRoute({ getParentRoute: () => root, path: "brains/$slug", component: Brain });

// Dosyalar of a Brain (sheet 13, F1): a real route, so the tab route below never takes "files".
const brainFiles = createRoute({
  getParentRoute: () => root,
  path: "brains/$slug/files",
  component: () => (BUILT.files ? <Files /> : <NotFound />),
});

// A Brain's own chats: a real route, so the tab route below never takes "sor".
const brainSor = createRoute({
  getParentRoute: () => root,
  path: "brains/$slug/sor",
  component: AskPage,
  validateSearch: chatSearch,
});

// A tab of a Brain with no page yet ("/brains/<slug>/teams") opens the place that says so.
const brainTab = createRoute({
  getParentRoute: () => root,
  path: "brains/$slug/$tab",
  component: BrainSoon,
  // Bekleyen's chips (?tur, ?is) and Geçmiş's view (places/History.tsx) share the tab's address.
  validateSearch: (
    search: Record<string, unknown>,
  ): { tur?: KindFilter; is?: string } & HistorySearch => {
    const tur = kindOf(search);
    const is = isOf(search);
    return { ...historySearchOf(search), ...(tur ? { tur } : {}), ...(is ? { is } : {}) };
  },
});

const today = createRoute({
  getParentRoute: () => root,
  path: "today",
  component: Today,
  validateSearch: (
    search: Record<string, unknown>,
  ): { hepsi?: 1; tur?: KindFilter; beyin?: string; is?: string } => {
    const tur = kindOf(search);
    const beyin =
      typeof search.beyin === "string" && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(search.beyin)
        ? search.beyin
        : undefined;
    const is = isOf(search);
    return {
      ...(search.hepsi === 1 || search.hepsi === "1" ? { hepsi: 1 as const } : {}),
      ...(tur ? { tur } : {}),
      ...(beyin ? { beyin } : {}),
      ...(is ? { is } : {}),
    };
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

// One team in a Brain: /brains/<slug>/teams/<key>, the tab in ?sekme=akis and the open step in ?adim=<id>.
const STEP_ID = /^[a-z][a-z0-9_-]{0,39}$/;
const team = createRoute({
  getParentRoute: () => root,
  path: "brains/$slug/teams/$key",
  component: () => (BUILT.teams ? <TeamPage /> : <NotFound />),
  validateSearch: (search: Record<string, unknown>): { sekme?: "akis"; adim?: string } =>
    search.sekme === "akis"
      ? {
          sekme: "akis",
          ...(typeof search.adim === "string" && STEP_ID.test(search.adim)
            ? { adim: search.adim }
            : {}),
        }
      : {},
});

// "/brains?yeni=1" (the picker's "Yeni Beyin") and "/brains?arastir=1" open the one door, Yeni Beyin (R3.3).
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
  createRoute({
    getParentRoute: () => root,
    path: "/",
    beforeLoad: () => {
      throw redirect({ to: "/today", replace: true });
    },
  }),
  // The old address of our own Brain's Map. Bugün is Bekleyen: what waits for a person.
  at("map", Home),
  today,
  brains,
  brain,
  reportAt("brains/$slug/reports", BrainReport),
  reportAt("brains/$slug/reports/group/$key", GroupReport),
  reportAt("brains/$slug/reports/thing/$id", ThingReport),
  // One report's own page: the window's Tam sayfa (P.2).
  reportAt("brains/$slug/reports/$id", OneReportPage),
  reportAt("report", OwnReport),
  brainSor,
  brainFiles,
  brainTab,
  team,
  review,
  // One job: its steps, its notes, what it waits on (designs/4-agent-area.md, step 4c).
  at("jobs/$id", JobPage),
  // Geçmiş at the HQ: every Brain and the house; the view in the address (places/History.tsx).
  createRoute({
    getParentRoute: () => root,
    path: "live",
    component: () => <History slug={null} />,
    validateSearch: historySearchOf,
  }),
  // Sor's chat page at the HQ; the old address forwards to it with its search kept.
  createRoute({
    getParentRoute: () => root,
    path: "sor",
    component: AskPage,
    validateSearch: chatSearch,
  }),
  createRoute({
    getParentRoute: () => root,
    path: "ask",
    validateSearch: chatSearch,
    beforeLoad: () => {
      throw redirect({
        to: "/sor",
        search: (prev: Record<string, unknown>) => prev,
        replace: true,
      });
    },
  }),
  at("teams", Teams),
  at("rules", Rules),
  // The bench: every part in every state, for our seats only (design/README.md 11.6).
  at("bench", Bench),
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
