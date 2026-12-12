// A Brain's draft, Taslak, and Onayla (plan 1, task R5.2; migration 0076). Every path starts /brains/:slug/draft.
//   GET  /brains/:slug/draft                              everything the Taslak screen shows, in one read
//   POST /brains/:slug/draft/facts/:id   {basket, reason?}  a fact into a basket, or out of one
//   POST /brains/:slug/draft/things/:id  {hide}            a thing's live facts stay with us, or come back
//   POST /brains/:slug/draft/clashes/:id {kind, decision?} the kind of a clash, and the decision the person tapped
//   POST /brains/:slug/draft/approve                       Onayla; 409 draft_blocked with what stops it
// Ours only: a customer never reaches it (auth/face.ts lists no such path). Founders and engineers act (auth/roles.ts),
// on a Brain that works. The screen is R5.2b.

import {
  draftApproveReply,
  draftClashBody,
  draftClashReply,
  draftFactBody,
  draftFactReply,
  draftReply,
  draftThingBody,
  draftThingReply,
  isClosedLife,
  slug as slugShape,
} from "@hq/contracts";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { type Action, mayMake } from "../auth/roles.js";
import type { SignedIn } from "../auth/sign-in.js";
import type { Data } from "../data/index.js";
import type { Platform } from "../platform/types.js";

const ID = z.guid();

export function draftRoutes(_platform: Platform, data: Data) {
  const api = new Hono<SignedIn>();
  const small = bodyLimit({ maxSize: 1024, onError: (c) => c.json({ error: "bad_request" }, 400) });

  /** The Brain, for our side only; a refusal answers itself. */
  const brainOf = async (c: Context<SignedIn>) => {
    const slug = c.req.param("slug") ?? "";
    if (c.get("viewer").side !== "us") return { refused: c.json({ error: "not_allowed" }, 403) };
    if (!slugShape.safeParse(slug).success) return { refused: c.json({ error: "not_found" }, 404) };
    const brain = await data.brainBySlug(slug);
    if (brain === null) return { refused: c.json({ error: "not_found" }, 404) };
    return { brain };
  };
  /** The same, for an act: the role first (before anything is read), then a Brain that works, then the path's id. */
  const actOf = async (c: Context<SignedIn>, action: Action, withId = true) => {
    if (!mayMake(c.get("person").role, action))
      return { refused: c.json({ error: "not_allowed" }, 403) };
    const got = await brainOf(c);
    if ("refused" in got) return { refused: got.refused };
    if (isClosedLife(got.brain.life)) return { refused: c.json({ error: "brain_archived" }, 409) };
    const id = c.req.param("id") ?? "";
    if (withId && !ID.safeParse(id).success)
      return { refused: c.json({ error: "not_found" }, 404) };
    return { ...got, id };
  };
  const json = async <T extends z.ZodType>(c: Context, schema: T) =>
    schema.safeParse(await c.req.json().catch(() => undefined));
  const refusal = (c: Context, done: { refused: string; blocks?: unknown }) => {
    if (done.refused === "not_found") return c.json({ error: "not_found" }, 404);
    if (done.refused === "bad_request") return c.json({ error: "bad_request" }, 400);
    if (done.refused === "not_allowed") return c.json({ error: "not_allowed" }, 403);
    if (done.refused === "draft_blocked")
      return c.json({ error: "draft_blocked", blocks: done.blocks }, 409);
    return c.json({ error: done.refused }, 409);
  };

  api.get("/brains/:slug/draft", async (c) => {
    const got = await brainOf(c);
    if ("refused" in got) return got.refused;
    const read = await data.draft.read(got.brain.id);
    if (read === null) return c.json({ error: "not_found" }, 404);
    return c.json(draftReply.parse(read));
  });

  api.post("/brains/:slug/draft/facts/:id", small, async (c) => {
    const got = await actOf(c, "sortDraft");
    if ("refused" in got) return got.refused;
    const body = await json(c, draftFactBody);
    if (!body.success) return c.json({ error: "bad_request" }, 400);
    const done = await data.draft.setBasket(got.brain.id, got.id, {
      basket: body.data.basket,
      reason: body.data.reason,
      personId: c.get("person").id,
    });
    if ("refused" in done) return refusal(c, done);
    return c.json(draftFactReply.parse(done.ok));
  });

  api.post("/brains/:slug/draft/things/:id", small, async (c) => {
    const got = await actOf(c, "sortDraft");
    if ("refused" in got) return got.refused;
    const body = await json(c, draftThingBody);
    if (!body.success) return c.json({ error: "bad_request" }, 400);
    const done = await data.draft.hideThing(
      got.brain.id,
      got.id,
      c.get("person").id,
      body.data.hide,
    );
    if ("refused" in done) return refusal(c, done);
    return c.json(draftThingReply.parse(done.ok));
  });

  api.post("/brains/:slug/draft/clashes/:id", small, async (c) => {
    const got = await actOf(c, "sortDraft");
    if ("refused" in got) return got.refused;
    const body = await json(c, draftClashBody);
    if (!body.success) return c.json({ error: "bad_request" }, 400);
    const done = await data.draft.settleClash(got.brain.id, got.id, {
      ...body.data,
      personId: c.get("person").id,
    });
    if ("refused" in done) return refusal(c, done);
    return c.json(draftClashReply.parse(done.ok));
  });

  api.post("/brains/:slug/draft/approve", async (c) => {
    const got = await actOf(c, "approveDraft", false);
    if ("refused" in got) return got.refused;
    const done = await data.draft.approve(got.brain.id, c.get("person").id);
    if ("refused" in done) return refusal(c, done);
    return c.json(draftApproveReply.parse(done.ok));
  });

  return api;
}
