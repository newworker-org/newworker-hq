// The customer's hub: everything under /api/c/hub (docs/contracts/api.md, "The customer's hub").
//
//   GET /api/c/hub/frame        whose hub it is, who is signed in, and which sides are open to them
//   GET /api/c/hub/home         the main page. Opening it is the visit from which the next news are counted
//   GET /api/c/hub/plan         every product with its stages, and the tasks of both sides
//   GET /api/c/hub/stages/:no   one stage whole
//   GET /api/c/hub/people       the people of both sides, and who opens which system
//
// Mounted before the customer's other calls (app.ts), with the same sign-in and cookie. Every call here runs in the hub's
// own door (data/hub/tx.ts): the customer comes from the session, and no address, body or header names one. Every answer
// passes its shape of contracts/hub.ts before it leaves, which also takes away what the shape does not name.

import { hubFrame, hubHome, hubPeople, hubPlan, hubStage } from "@hq/contracts";
import { type Context, Hono } from "hono";
import { customerOf, type Found } from "../auth/customer.js";
import { frame } from "../data/hub/frame.js";
import { home } from "../data/hub/home.js";
import { people } from "../data/hub/people.js";
import { plan, stage } from "../data/hub/plan.js";
import { hubWork, NotOpen } from "../data/hub/tx.js";
import type { Data } from "../data/index.js";
import type { Tx } from "../data/tx.js";
import type { Platform } from "../platform/types.js";

type Theirs = { Variables: { who: Found } };

/** A thing of another customer, one that is not there and a call there is not: the same answer, word for word. */
const nothing = (c: Context) => c.json({ error: "not_found" }, 404);

/** The number of a thing in an address ("asama-8" is /stages/8), or null when it cannot be one. */
const numberIn = (text: string) => (/^[1-9][0-9]{0,8}$/.test(text) ? Number(text) : null);

export function hubRoutes(platform: Platform, data: Data) {
  const api = new Hono<Theirs>();

  api.use("*", async (c, next) => {
    const who = await customerOf(c, platform, data);
    if (who === null) return c.json({ error: "not_signed_in" }, 401);
    c.set("who", who);
    return next();
  });

  /** One piece of work in the hub, for the person of this request. */
  const inHub = <T>(c: Context<Theirs>, run: (tx: Tx) => Promise<T>): Promise<T> => {
    if (!platform.hubDb) throw new Error("no hub pool");
    return hubWork(platform.hubDb, c.get("who").sessionId, run);
  };

  api.get("/frame", async (c) => {
    const found = await inHub(c, frame);
    const { person, sessionId } = c.get("who");
    const place = await data.customerPlace(sessionId, person.id);
    // Nothing in the panel waits for a customer today: what it asks of a person, it asks of us.
    const panel = place?.panel ? { waits: 0 } : null;
    return c.json(hubFrame.parse({ ...found, sides: { ...found.sides, panel } }));
  });

  api.get("/home", async (c) => c.json(hubHome.parse(await inHub(c, home))));
  api.get("/plan", async (c) => c.json(hubPlan.parse(await inHub(c, plan))));
  api.get("/people", async (c) => c.json(hubPeople.parse(await inHub(c, people))));

  api.get("/stages/:no", async (c) => {
    const no = numberIn(c.req.param("no"));
    // The door is asked for a number that cannot be one too: who may not come in learns nothing of the address.
    const found = await inHub(c, async (tx) => (no === null ? null : stage(tx, no)));
    return found === null ? nothing(c) : c.json(hubStage.parse(found));
  });

  // Signed in, and no such call: the same words as for a thing that is not there.
  api.all("*", (c) => nothing(c));

  api.onError((cause, c) => {
    if (cause instanceof NotOpen) return c.json({ error: "not_open" }, 403);
    throw cause;
  });

  return api;
}
