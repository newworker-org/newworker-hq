// Task C2.3: the customer's frame, under /c (design page 5, section 4; design/README.md 11.1, "A customer's person").
// Their one Brain, its name, no picker, no HQ, no command bar. The addresses are the HQ's own under /c, so each
// place is the HQ's own place, answered by the service as their role (services/access/src/auth/face.ts):
//
//   /c/bugun                          their first screen: forwards to their Brain's Bugün
//   /c/brains/<slug>/today            Bugün: the next step, and what the Brain holds now
//   /c/brains/<slug>                  Beyin: the Map
//   /c/brains/<slug>/sor              Sor (C2.4): their questions to their Brain (ask/AskPage.tsx, theirs)
//   /c/brains/<slug>/teams            Ekipler (their teams), and one team at /teams/<key>
//   /c/brains/<slug>/live             Geçmiş (their side)
//   /c/brains/<slug>/rules            Kurallar
//   /c/brains/<slug>/reports          Raporlar (reports/Raporlar.tsx, P.2: the guest edition and the first report, as
//                                     cards; one opens in a window), and one report at /reports/<id>
//   /c/brains/<slug>/davet            the Sahip's invitations (places/Invite.tsx); an Üye has no such place
//
// The slug in the address only draws: the service takes their Brain from their membership, and answers 404 for any
// other. A slug that is not theirs goes to their own Bugün.

import {
  createRootRoute,
  createRoute,
  createRouter,
  Navigate,
  type RouterHistory,
  useParams,
} from "@tanstack/react-router";
import { AskPage } from "../ask/AskPage.js";
import { History, historySearchOf } from "../places/History.js";
import { Invite } from "../places/Invite.js";
import { Rules } from "../places/Rules.js";
import { Teams } from "../places/Teams.js";
import { TheirToday } from "../places/TheirToday.js";
import { TeamPage } from "../places/team/Team.js";
import { OneReportPage } from "../reports/Places.js";
import { Raporlar } from "../reports/Raporlar.js";
import { CustomerFrame, TheirMap, TheirNotFound, usePlace } from "./Frame.js";

const STEP_ID = /^[a-z][a-z0-9_-]{0,39}$/;

const root = createRootRoute({ component: CustomerFrame, notFoundComponent: TheirNotFound });

/** /c/bugun, where the door sends a person after the code: their own Brain's Bugün. */
function Home() {
  const place = usePlace();
  return <Navigate to="/brains/$slug/$tab" params={{ slug: place.slug, tab: "today" }} replace />;
}

/** A tab of their Brain. Only the ones their frame has; the Sahip's invitations for the Sahip only. */
function Tab() {
  const { slug, tab } = useParams({ from: "/brains/$slug/$tab" });
  const place = usePlace();
  if (tab === "today") return <TheirToday key={slug} slug={slug} role={place.role} />;
  if (tab === "sor") return <AskPage />;
  if (tab === "teams") return <Teams slug={slug} />;
  if (tab === "live") return <History key={slug} slug={slug} />;
  if (tab === "rules") return <Rules key={slug} slug={slug} />;
  if (tab === "davet" && place.role === "owner") return <Invite key={slug} slug={slug} />;
  return <TheirNotFound />;
}

const routeTree = root.addChildren([
  createRoute({ getParentRoute: () => root, path: "/", component: Home }),
  createRoute({ getParentRoute: () => root, path: "bugun", component: Home }),
  createRoute({ getParentRoute: () => root, path: "brains/$slug", component: TheirMap }),
  createRoute({
    getParentRoute: () => root,
    path: "brains/$slug/$tab",
    component: Tab,
    // Geçmiş keeps its view in the address (places/History.tsx).
    validateSearch: historySearchOf,
  }),
  createRoute({
    getParentRoute: () => root,
    path: "brains/$slug/teams/$key",
    component: TeamPage,
    validateSearch: (search: Record<string, unknown>): { sekme?: "akis"; adim?: string } =>
      search.sekme === "akis"
        ? {
            sekme: "akis",
            ...(typeof search.adim === "string" && STEP_ID.test(search.adim)
              ? { adim: search.adim }
              : {}),
          }
        : {},
  }),
  createRoute({
    getParentRoute: () => root,
    path: "brains/$slug/reports",
    component: () => <Raporlar slug={useParams({ from: "/brains/$slug/reports" }).slug} />,
  }),
  createRoute({
    getParentRoute: () => root,
    path: "brains/$slug/reports/$id",
    component: OneReportPage,
  }),
]);

/** The customer's router: every address under /c. */
export function makeCustomerRouter(history?: RouterHistory) {
  return createRouter({ routeTree, history, basepath: "/c", caseSensitive: true });
}
