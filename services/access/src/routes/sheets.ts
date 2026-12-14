// The four calls of C3 (api.md): the sheets behind a dot, and the fix by hand; since contract line C3 (10 Dec), the
// acts on a fact and their undo.
// Mounted by api.ts after sign-in. Every path starts /brains/:slug/.

import {
  claimActBody,
  claimActReply,
  claimActsReply,
  claimRestsReply,
  claimSheet,
  mapFactsQuery,
  mapFactsReply,
  mapSearchQuery,
  mapSearchReply,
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
import { viewOf } from "../auth/face.js";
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
    const found = at === null ? null : await data.sheets.thing(at.slug, at.id, viewOf(c));
    if (found === null) return notFound(c);
    return c.json(thingSheet.parse(found));
  });

  // The facts of a thing after the sheet's first page, and a source's text after its first page.
  sheets.get("/brains/:slug/things/:id/claims", async (c) => {
    const at = pathOf(c);
    if (at === null) return notFound(c);
    const asked = thingClaimsQuery.safeParse(c.req.query());
    if (!asked.success) return badRequest(c);
    const found = await data.sheets.thingClaims(
      at.slug,
      at.id,
      asked.data.after,
      asked.data.limit,
      viewOf(c),
    );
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
    const found = await data.sheets.mapFacts(
      at.slug,
      at.id,
      asked.data.after,
      asked.data.limit,
      viewOf(c),
    );
    if (found === null) return notFound(c);
    if (found === "bad_cursor") return badRequest(c);
    return c.json(mapFactsReply.parse(found));
  });

  // Task F7.4: the Map's search over topics, facts and files.
  sheets.get("/brains/:slug/map/search", async (c) => {
    const slug = c.req.param("slug") ?? "";
    if (!slugShape.safeParse(slug).success) return notFound(c);
    const asked = mapSearchQuery.safeParse(c.req.query());
    if (!asked.success) return badRequest(c);
    const found = await data.sheets.mapSearch(slug, asked.data.q, asked.data.limit, viewOf(c));
    if (found === null) return notFound(c);
    return c.json(mapSearchReply.parse(found));
  });

  sheets.get("/brains/:slug/records/:id/pages", async (c) => {
    const at = pathOf(c);
    if (at === null) return notFound(c);
    const asked = recordPagesQuery.safeParse(c.req.query());
    if (!asked.success) return badRequest(c);
    const found = await data.sheets.recordPages(
      at.slug,
      at.id,
      asked.data.after,
      asked.data.limit,
      viewOf(c),
    );
    if (found === null) return notFound(c);
    if (found === "bad_cursor") return badRequest(c);
    return c.json(recordPagesReply.parse(found));
  });

  sheets.get("/brains/:slug/claims/:id", async (c) => {
    const at = pathOf(c);
    const found =
      at === null ? null : await data.sheets.claim(at.slug, at.id, viewOf(c), c.get("person").id);
    if (found === null) return notFound(c);
    return c.json(claimSheet.parse(found));
  });

  sheets.get("/brains/:slug/records/:id", async (c) => {
    const at = pathOf(c);
    const found = at === null ? null : await data.sheets.record(at.slug, at.id, viewOf(c));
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

  // Contract line C3: a person's acts on a fact (Onayla, Yanlış, Eski, Başka konuya taşı), each one undone by Geri al.
  const actRefused: Record<string, [number, string]> = {
    archived: [409, "brain_archived"],
    own_fact: [409, "own_fact"],
    not_live: [409, "not_live"],
    in_queue: [409, "in_queue"],
    no_change: [409, "no_change"],
    bad_date: [400, "bad_request"],
    not_undoable: [409, "not_undoable"],
  };
  const refused = (c: Context, why: string) => {
    const [status, error] = actRefused[why] ?? [400, "bad_request"];
    return c.json({ error }, status as 400 | 409);
  };

  sheets.get("/brains/:slug/claims/:id/acts", async (c) => {
    const at = pathOf(c);
    const found = at === null ? null : await data.sheets.acts(at.slug, at.id);
    if (found === null) return notFound(c);
    return c.json(claimActsReply.parse(found));
  });

  // Contract line C4: what rests on the fact, and what a fix would touch.
  sheets.get("/brains/:slug/claims/:id/rests", async (c) => {
    const at = pathOf(c);
    const found = at === null ? null : await data.sheets.rests(at.slug, at.id, c.get("person").id);
    if (found === null) return notFound(c);
    return c.json(claimRestsReply.parse(found));
  });

  sheets.post("/brains/:slug/claims/:id/acts", small, async (c) => {
    const at = pathOf(c);
    if (at === null) return notFound(c);
    const asked = claimActBody.safeParse(await c.req.json().catch(() => undefined));
    if (!asked.success) return badRequest(c);
    const done = await data.sheets.act(
      at.slug,
      at.id,
      c.get("person").id,
      c.get("session") ?? null,
      asked.data,
    );
    if (done === null) return notFound(c);
    if (typeof done === "string") return refused(c, done);
    return c.json(claimActReply.parse(done), 201);
  });

  sheets.post("/brains/:slug/claims/:id/acts/:act/undo", small, async (c) => {
    const at = pathOf(c);
    const actId = c.req.param("act") ?? "";
    if (at === null || !ID.safeParse(actId).success) return notFound(c);
    const done = await data.sheets.undoAct(at.slug, at.id, actId, c.get("person").id);
    if (done === null) return notFound(c);
    if (typeof done === "string") return refused(c, done);
    return c.json(claimActReply.parse(done));
  });

  return sheets;
}
