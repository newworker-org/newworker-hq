// The customer's hub: everything under /api/c/hub (docs/contracts/api.md, "The customer's hub").
//
//   GET /api/c/hub/frame   whose hub it is, who is signed in, and which sides are open to them
//
// Mounted before the customer's other calls (app.ts), with the same sign-in and cookie. Every call here runs in the hub's
// own door (data/hub/tx.ts): the customer comes from the session, and no address, body or header names one. Every answer
// passes its shape of contracts/hub.ts before it leaves, which also takes away what the shape does not name.

import { hubFrame } from "@hq/contracts";
import { type Context, Hono } from "hono";
import { customerOf, type Found } from "../auth/customer.js";
import { frame } from "../data/hub/frame.js";
import { hubWork, NotOpen } from "../data/hub/tx.js";
import type { Data } from "../data/index.js";
import type { Tx } from "../data/tx.js";
import type { Platform } from "../platform/types.js";

type Theirs = { Variables: { who: Found } };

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
    const found = await inHub(c, (tx) => frame(tx, platform.clock.now()));
    const { person, sessionId } = c.get("who");
    const place = await data.customerPlace(sessionId, person.id);
    // Nothing in the panel waits for a customer today: what it asks of a person, it asks of us.
    const panel = place?.panel ? { waits: 0 } : null;
    return c.json(hubFrame.parse({ ...found, sides: { ...found.sides, panel } }));
  });

  // Signed in, and no such call: the same words as for a thing that is not there.
  api.all("*", (c) => c.json({ error: "not_found" }, 404));

  api.onError((cause, c) => {
    if (cause instanceof NotOpen) return c.json({ error: "not_open" }, 403);
    throw cause;
  });

  return api;
}
