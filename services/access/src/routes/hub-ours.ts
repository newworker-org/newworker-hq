// Our side of the customer's hub (docs/contracts/api.md, "Our side of the hub"), behind our own sign-in:
//
//   GET  /api/customers                          every customer, by name
//   GET  /api/customers/:short/hub/frame, home, plan, stages/:no, people, requests, documents, results, changes
//                                                what the customer reads, and beside it what only we see
//   GET  /api/customers/:short/hub/setup         who may sign in, who of us is there, and the settings
//   GET  /api/customers/:short/hub/files/:no     a file, also one that is not shown yet
//   POST /api/customers/:short/hub/acts/:act     what one of us does there (HUB_OURS_ACTS)
//
// A founder or an engineer, as for a customer's cases. The founder's calls about sign-ins are in hub-ours-access.ts.
// Two pieces of work put their calls in files of their own: hub-ours-meetings.ts and hub-ours-setup.ts.

import {
  HUB_OURS_ACTS,
  type HubOursRefusal,
  hubDocuments,
  hubOursChanges,
  hubOursCustomers,
  hubOursFrame,
  hubOursHome,
  hubOursPeople,
  hubOursPlan,
  hubOursSetup,
  hubOursStage,
  hubRequests,
  hubResults,
} from "@hq/contracts";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { SignedIn } from "../auth/sign-in.js";
import { idOfShort } from "../data/customer/tx.js";
import { download } from "../data/hub/files.js";
import { isOursAct, oursActs, refusalOfOurs } from "../data/hub/ours/acts.js";
import { oursChanges } from "../data/hub/ours/changes.js";
import {
  oursCustomers,
  oursFrame,
  oursHome,
  oursPeople,
  oursPlan,
  oursStage,
} from "../data/hub/ours/reads.js";
import { oursSetup } from "../data/hub/ours/setup.js";
import { OursRefused, type OursTx } from "../data/hub/ours/tx.js";
import { documents } from "../data/hub/papers.js";
import { requests } from "../data/hub/requests.js";
import { results } from "../data/hub/results.js";
import type { Platform } from "../platform/types.js";
import { accessRoutes } from "./hub-ours-access.js";
import { type InOursHub, inOurs, oursOnly, refused } from "./hub-ours-door.js";
import { meetingRoutes } from "./hub-ours-meetings.js";
import { setupRoutes } from "./hub-ours-setup.js";
import { numberIn, sendFile } from "./hub-parts.js";

/** The longest text an act takes is 5,000 letters. */
const ACT_LIMIT_BYTES = 64 * 1024;

export function hubOursRoutes(platform: Platform) {
  const api = new Hono<SignedIn>();
  // First: they ask for a founder, and answer in the order they always did.
  api.route("/", accessRoutes(platform));
  api.get("/customers", oursOnly, async (c) =>
    c.json(hubOursCustomers.parse(await oursCustomers(platform.db))),
  );
  api.route("/", setupRoutes(platform));

  const hub = new Hono<InOursHub>();
  hub.use("*", oursOnly, async (c, next) => {
    const customerId = await idOfShort(platform.db, c.req.param("short") ?? "");
    if (customerId === null) return refused(c, "not_found");
    c.set("customerId", customerId);
    return next();
  });
  const reads = <T>(c: Context<InOursHub>, run: (tx: OursTx) => Promise<T>) =>
    inOurs(platform, c, "reads", run);

  hub.get("/frame", async (c) => c.json(hubOursFrame.parse(await reads(c, oursFrame))));
  hub.get("/home", async (c) => c.json(hubOursHome.parse(await reads(c, oursHome))));
  hub.get("/plan", async (c) => c.json(hubOursPlan.parse(await reads(c, oursPlan))));
  hub.get("/people", async (c) => c.json(hubOursPeople.parse(await reads(c, oursPeople))));
  // The same three pages as the customer has them: what waits, what was handed over, what was measured.
  hub.get("/requests", async (c) => c.json(hubRequests.parse(await reads(c, requests))));
  hub.get("/documents", async (c) => c.json(hubDocuments.parse(await reads(c, documents))));
  hub.get("/results", async (c) => c.json(hubResults.parse(await reads(c, results))));
  hub.get("/changes", async (c) => c.json(hubOursChanges.parse(await reads(c, oursChanges))));
  hub.get("/setup", async (c) => c.json(hubOursSetup.parse(await reads(c, oursSetup))));
  hub.get("/stages/:no", async (c) => {
    const no = numberIn(c.req.param("no"));
    const found = no === null ? null : await reads(c, (tx) => oursStage(tx, no));
    return found === null ? refused(c, "not_found") : c.json(hubOursStage.parse(found));
  });
  hub.get("/files/:no", async (c) => {
    const no = numberIn(c.req.param("no"));
    const found = no === null ? null : await reads(c, (tx) => download(tx, no));
    const sent = found && (await sendFile(platform, found, c.req.method === "HEAD"));
    return sent ?? refused(c, "not_found");
  });

  hub.post(
    "/acts/:act",
    bodyLimit({ maxSize: ACT_LIMIT_BYTES, onError: (c) => c.json({ error: "bad_request" }, 400) }),
    async (c) => {
      const name = c.req.param("act");
      if (!isOursAct(name)) return refused(c, "not_found");
      const body = HUB_OURS_ACTS[name].body.safeParse(await c.req.json().catch(() => undefined));
      if (!body.success) return refused(c, "bad_request");
      // The name picks the shape and the act together. TypeScript cannot follow one name through two lists.
      const act = oursActs[name] as (tx: OursTx, body: unknown) => Promise<unknown>;
      const done = await inOurs(platform, c, "writes", (tx) => act(tx, body.data));
      return c.json(HUB_OURS_ACTS[name].answer.parse(done));
    },
  );
  hub.route("/", meetingRoutes(platform));
  hub.all("*", (c) => refused(c, "not_found"));
  hub.onError((cause, c) => {
    const word: HubOursRefusal | null =
      cause instanceof OursRefused ? cause.word : refusalOfOurs(cause);
    if (word !== null) return refused(c, word);
    throw cause;
  });
  api.route("/customers/:short/hub", hub);
  return api;
}
