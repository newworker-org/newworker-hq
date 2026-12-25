// Calls about no customer yet: templates and a new customer (hub-ours.ts). Each asks oursOnly first. An act in a customer's
// hub needs no route of its own: it stands in data/hub/ours/setup.ts and contracts/hub-ours-setup.ts.
//
//   GET  /api/customers/templates     the newest template of every product, and whose plan stands on which version
//   POST /api/customers/templates     its next version
//   POST /api/customers/plan          the days a plan would have. Writes nothing
//   POST /api/customers               a new customer with its whole plan, nobody invited

import {
  hubNewCustomerBody,
  hubNewCustomerReply,
  hubPlanBody,
  hubPlanReply,
  hubTemplateBody,
  hubTemplateReply,
  hubTemplates,
} from "@hq/contracts";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { SignedIn } from "../auth/sign-in.js";
import { makeCustomer, planOf } from "../data/hub/ours/new-customer.js";
import { saveTemplate, templates } from "../data/hub/ours/templates.js";
import type { Platform } from "../platform/types.js";
import { oursOnly, refused } from "./hub-ours-door.js";

export function setupRoutes(platform: Platform) {
  const api = new Hono<SignedIn>();
  const limit = bodyLimit({
    maxSize: 256 * 1024,
    onError: (c) => c.json({ error: "bad_request" }, 400),
  });

  api.get("/customers/templates", oursOnly, async (c) =>
    c.json(hubTemplates.parse(await templates(platform.db))),
  );
  api.post("/customers/templates", oursOnly, limit, async (c) => {
    const body = hubTemplateBody.safeParse(await c.req.json().catch(() => undefined));
    if (!body.success) return refused(c, "bad_request");
    const n = await saveTemplate(platform.db, c.get("person").id, body.data);
    if (n === null) return refused(c, "not_found");
    if (n === "changed") return c.json({ error: n }, 409);
    return c.json(hubTemplateReply.parse({ ok: true, n }));
  });
  api.post("/customers/plan", oursOnly, limit, async (c) => {
    const body = hubPlanBody.safeParse(await c.req.json().catch(() => undefined));
    if (!body.success) return refused(c, "bad_request");
    return c.json(hubPlanReply.parse(await planOf(platform.db, body.data)));
  });
  api.post("/customers", oursOnly, limit, async (c) => {
    const body = hubNewCustomerBody.safeParse(await c.req.json().catch(() => undefined));
    if (!body.success) return refused(c, "bad_request");
    const word = await makeCustomer(platform.db, c.get("person").id, body.data);
    if (word === "bad_request") return refused(c, word);
    if (word) return c.json({ error: word }, 409);
    return c.json(hubNewCustomerReply.parse({ ok: true, short: body.data.short }), 201);
  });
  return api;
}
