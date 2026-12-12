// A re-sort's preview (plan 6, S3.1 "Önizle"; migration 0074; api.md, "A re-sort's preview"):
//   GET  /api/brains/:slug/resections               the newest drafts, at most 20
//   POST /api/brains/:slug/resections               a draft of new definitions, priced. Nothing live changes
//   GET  /api/brains/:slug/resections/:id           the draft, its counts and examples per section, its first ten moves
//   POST /api/brains/:slug/resections/:id/preview   "Önizle": queues the one run (worker `resection`)
// Founders only (auth/roles.ts), checked first. Never a customer: no path is in FACE (auth/face.ts).

import {
  isClosedLife,
  resectionBody,
  resectionOverCapReply,
  resectionReply,
  resectionsReply,
  slug as slugShape,
} from "@hq/contracts";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { mayMake } from "../auth/roles.js";
import type { SignedIn } from "../auth/sign-in.js";
import type { Data } from "../data/index.js";
import type { Platform } from "../platform/types.js";
import { budgetFor, estimateResection } from "../work/resection-rules.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function resectionRoutes(platform: Platform, data: Data) {
  const api = new Hono<SignedIn>();
  // Eight definitions of 2,000 characters, in JSON, with room.
  const body = bodyLimit({
    maxSize: 64 * 1024,
    onError: (c) => c.json({ error: "bad_request" }, 400),
  });
  const brainOf = async (slug: string) =>
    slugShape.safeParse(slug).success ? data.resections.brain(slug) : null;

  api.get("/brains/:slug/resections", async (c) => {
    if (!mayMake(c.get("person").role, "readResection"))
      return c.json({ error: "not_allowed" }, 403);
    const brain = await brainOf(c.req.param("slug"));
    if (!brain) return c.json({ error: "not_found" }, 404);
    return c.json(resectionsReply.parse({ resections: await data.resections.list(brain.id) }));
  });

  api.post("/brains/:slug/resections", body, async (c) => {
    const person = c.get("person");
    if (!mayMake(person.role, "draftResection")) return c.json({ error: "not_allowed" }, 403);
    const brain = await brainOf(c.req.param("slug"));
    if (!brain) return c.json({ error: "not_found" }, 404);
    if (isClosedLife(brain.life)) return c.json({ error: "brain_archived" }, 409);
    const sent = resectionBody.safeParse(await c.req.json().catch(() => undefined));
    if (!sent.success) return c.json({ error: "bad_request" }, 400);
    const made = await data.resections.draft(
      brain.id,
      sent.data.definitions,
      person.id,
      estimateResection,
      platform.clock.now(),
    );
    if (made === "not_found") return c.json({ error: "not_found" }, 404);
    if (made === "bad_section") return c.json({ error: "bad_request" }, 400);
    if (made === "no_change") return c.json({ error: "no_change" }, 409);
    if (made === "no_price") return c.json({ error: "no_price" }, 503);
    const line = await data.resections.read(brain.id, made.id);
    return c.json(resectionReply.parse({ resection: line }), 201);
  });

  api.get("/brains/:slug/resections/:id", async (c) => {
    if (!mayMake(c.get("person").role, "readResection"))
      return c.json({ error: "not_allowed" }, 403);
    const brain = await brainOf(c.req.param("slug"));
    if (!brain || !UUID.test(c.req.param("id"))) return c.json({ error: "not_found" }, 404);
    const line = await data.resections.read(brain.id, c.req.param("id"));
    if (!line) return c.json({ error: "not_found" }, 404);
    return c.json(resectionReply.parse({ resection: line }));
  });

  api.post("/brains/:slug/resections/:id/preview", async (c) => {
    const person = c.get("person");
    if (!mayMake(person.role, "previewResection")) return c.json({ error: "not_allowed" }, 403);
    const brain = await brainOf(c.req.param("slug"));
    if (!brain || !UUID.test(c.req.param("id"))) return c.json({ error: "not_found" }, 404);
    if (isClosedLife(brain.life)) return c.json({ error: "brain_archived" }, 409);
    const id = c.req.param("id");
    const done = await data.resections.preview(
      brain.id,
      id,
      person.id,
      estimateResection,
      budgetFor,
      platform.clock.now(),
    );
    if (done === "not_found") return c.json({ error: "not_found" }, 404);
    if (done === "not_draft") return c.json({ error: "not_draft" }, 409);
    if (done === "stale") return c.json({ error: "stale" }, 409);
    if (done === "busy") return c.json({ error: "busy" }, 409);
    if (done === "no_card") return c.json({ error: "no_card" }, 503);
    if (done === "no_price") return c.json({ error: "no_price" }, 503);
    if ("overCap" in done) {
      // The new price is kept on the draft: the screen shows it beside the card's cap.
      const priced = await data.resections.read(brain.id, id);
      return c.json(
        resectionOverCapReply.parse({
          error: "over_cap",
          cap_usd: done.overCap,
          resection: priced,
        }),
        409,
      );
    }
    const line = await data.resections.read(brain.id, id);
    return c.json(resectionReply.parse({ resection: line }), 202);
  });

  return api;
}
