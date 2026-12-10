// The four calls of C3 (api.md): the sheets behind a dot, and the fix by hand.
// Mounted by api.ts after sign-in. Every path starts /brains/:slug/.

import {
  claimSheet,
  mapFactsQuery,
  mapFactsReply,
  recordPagesQuery,
  recordPagesReply,
  recordSheet,
  replaceBody,
  replaceReply,
  slug as slugShape,
  thingClaimsQuery,
  thingClaimsReply,
  thingSheet,
} from "@hq/contracts";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import type { SignedIn } from "../auth/sign-in.js";
import type { Data } from "../data/index.js";
import type { Platform } from "../platform/types.js";

const ID = z.guid();
const BODY_LIMIT_BYTES = 16 * 1024;

export function sheetRoutes(_platform: Platform, data: Data) {
  const sheets = new Hono<SignedIn>();
  const small = bodyLimit({
    maxSize: BODY_LIMIT_BYTES,
    onError: (c) => c.json({ error: "bad_request" }, 400),
  });
  const notFound = (c: Context) => c.json({ error: "not_found" }, 404);
  const badRequest = (c: Context) => c.json({ error: "bad_request" }, 400);
  /** The slug and the id of the path, or null when either has the wrong shape. */
  const pathOf = (c: Context) => {
    const slug = c.req.param("slug") ?? "";
    const id = c.req.param("id") ?? "";
    return slugShape.safeParse(slug).success && ID.safeParse(id).success ? { slug, id } : null;
  };

  sheets.get("/brains/:slug/things/:id", async (c) => {
    const at = pathOf(c);
    const found = at === null ? null : await data.sheets.thing(at.slug, at.id);
    if (found === null) return notFound(c);
    return c.json(thingSheet.parse(found));
  });

  // The facts of a thing after the sheet's first page, and a source's text after its first page.
  sheets.get("/brains/:slug/things/:id/claims", async (c) => {
    const at = pathOf(c);
    if (at === null) return notFound(c);
    const asked = thingClaimsQuery.safeParse(c.req.query());
    if (!asked.success) return badRequest(c);
    const found = await data.sheets.thingClaims(at.slug, at.id, asked.data.after, asked.data.limit);
    if (found === null) return notFound(c);
    if (found === "bad_cursor") return badRequest(c);
    return c.json(thingClaimsReply.parse(found));
  });

  // Contract line C2: a topic's facts, compact, for the Map's dots.
  sheets.get("/brains/:slug/map/things/:id/facts", async (c) => {
    const at = pathOf(c);
    if (at === null) return notFound(c);
    const asked = mapFactsQuery.safeParse(c.req.query());
    if (!asked.success) return badRequest(c);
    const found = await data.sheets.mapFacts(at.slug, at.id, asked.data.after, asked.data.limit);
    if (found === null) return notFound(c);
    if (found === "bad_cursor") return badRequest(c);
    return c.json(mapFactsReply.parse(found));
  });

  sheets.get("/brains/:slug/records/:id/pages", async (c) => {
    const at = pathOf(c);
    if (at === null) return notFound(c);
    const asked = recordPagesQuery.safeParse(c.req.query());
    if (!asked.success) return badRequest(c);
    const found = await data.sheets.recordPages(at.slug, at.id, asked.data.after, asked.data.limit);
    if (found === null) return notFound(c);
    if (found === "bad_cursor") return badRequest(c);
    return c.json(recordPagesReply.parse(found));
  });

  sheets.get("/brains/:slug/claims/:id", async (c) => {
    const at = pathOf(c);
    const found = at === null ? null : await data.sheets.claim(at.slug, at.id);
    if (found === null) return notFound(c);
    return c.json(claimSheet.parse(found));
  });

  sheets.get("/brains/:slug/records/:id", async (c) => {
    const at = pathOf(c);
    const found = at === null ? null : await data.sheets.record(at.slug, at.id);
    if (found === null) return notFound(c);
    return c.json(recordSheet.parse(found));
  });

  // The fix by hand: a new claim replaces the old one (rule 2). No change set (that is B10's).
  sheets.post("/brains/:slug/claims/:id/replace", small, async (c) => {
    const at = pathOf(c);
    if (at === null) return notFound(c);
    const asked = replaceBody.safeParse(await c.req.json().catch(() => undefined));
    if (!asked.success) return badRequest(c);
    const made = await data.sheets.replace(at.slug, at.id, c.get("person").id, asked.data);
    if (made === null) return notFound(c);
    if (made === "archived") return c.json({ error: "brain_archived" }, 409);
    if (made === "not_live" || made === "bad_dates") return badRequest(c);
    return c.json(replaceReply.parse(made), 201);
  });

  return sheets;
}
