// Making and extending a share link (api.md C11). Signed in. The guest's two calls are routes/share.ts.
// The token and the code are made here, hashed here, and leave only in the 201 reply.

import {
  extendReply,
  guestCapsBody,
  guestCapsReply,
  linkBody,
  linkReply,
  linksReply,
  linksSeenReply,
  SHARE_LINK_EXTEND_DAYS,
  slug as slugShape,
} from "@hq/contracts";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { seesMoney } from "../auth/money-role.js";
import { mayMake } from "../auth/roles.js";
import type { SignedIn } from "../auth/sign-in.js";
import type { Data } from "../data/index.js";
import type { Platform } from "../platform/types.js";
import { sixDigits } from "../share/code.js";

const BODY_LIMIT_BYTES = 16 * 1024;
/** A link lives five days when the screen sends no number. */
const DEFAULT_DAYS = SHARE_LINK_EXTEND_DAYS;

export function linkRoutes(platform: Platform, data: Data) {
  const api = new Hono<SignedIn>();
  const notFound = (c: Context) => c.json({ error: "not_found" }, 404);
  const badRequest = (c: Context) => c.json({ error: "bad_request" }, 400);
  const small = bodyLimit({ maxSize: BODY_LIMIT_BYTES, onError: (c) => badRequest(c) });

  api.post("/brains/:slug/links", small, async (c) => {
    if (!mayMake(c.get("person").role, "makeLink")) return c.json({ error: "not_allowed" }, 403);
    const slug = c.req.param("slug") ?? "";
    if (!slugShape.safeParse(slug).success) return notFound(c);
    const body = linkBody.safeParse(await c.req.json().catch(() => undefined));
    if (!body.success) return badRequest(c);
    const token = platform.crypto.randomToken();
    const code = sixDigits();
    const made = await data.links.make(slug, {
      reportId: body.data.report_id,
      sections: body.data.sections ?? null,
      days: body.data.days ?? DEFAULT_DAYS,
      personId: c.get("person").id,
      tokenHash: await platform.crypto.sha256Hex(token),
      codeHash: await platform.crypto.sha256Hex(code),
      madeFor: body.data.made_for ?? null,
    });
    if ("refused" in made) {
      if (made.refused === "not_found") return notFound(c);
      if (made.refused === "brain_archived") return c.json({ error: "brain_archived" }, 409);
      return badRequest(c);
    }
    c.header("Cache-Control", "no-store");
    return c.json(linkReply.parse({ link: made.link, path: `/p/${token}`, code }), 201);
  });

  // Contract line F3.2 (and S4 need 1): a Brain's links, newest first, with their opens. Signed in; a customer's
  // face does not list this path, so it is never theirs.
  api.get("/brains/:slug/links", async (c) => {
    const slug = c.req.param("slug") ?? "";
    if (!slugShape.safeParse(slug).success) return notFound(c);
    const links = await data.links.list(slug);
    if (links === null) return notFound(c);
    return c.json(linksReply.parse({ links }));
  });

  // Contract line F5.6: Paylaşım's "Kim ne gördü", the Brain's last five openings of its links, page opens and parts.
  // Signed in, like GET links; a customer's face does not list this path.
  api.get("/brains/:slug/links/seen", async (c) => {
    const slug = c.req.param("slug") ?? "";
    if (!slugShape.safeParse(slug).success) return notFound(c);
    const seen = await data.links.seen(slug);
    if (seen === null) return notFound(c);
    return c.json(linksSeenReply.parse({ seen }));
  });

  // Task F5.7: what each link of the Brain may ask ("Beyne sor"): questions and dollars. Signed in; the dollars are
  // null for a role that does not see money. A customer's face does not list this path.
  api.get("/brains/:slug/guest-caps", async (c) => {
    const slug = c.req.param("slug") ?? "";
    if (!slugShape.safeParse(slug).success) return notFound(c);
    const caps = await data.links.guestCaps(slug);
    if (caps === null) return notFound(c);
    const money = seesMoney(c.get("person").role);
    return c.json(
      guestCapsReply.parse({
        questions: caps.questions,
        usd: money ? Number(caps.usd) : null,
        month_usd: money ? Number(caps.monthUsd) : null,
      }),
    );
  });

  // Task F5.7: a founder sets them, for every link of the Brain, old and new.
  api.put("/brains/:slug/guest-caps", small, async (c) => {
    if (!mayMake(c.get("person").role, "setGuestCaps")) {
      return c.json({ error: "not_allowed" }, 403);
    }
    const slug = c.req.param("slug") ?? "";
    if (!slugShape.safeParse(slug).success) return notFound(c);
    const body = guestCapsBody.safeParse(await c.req.json().catch(() => undefined));
    if (!body.success) return badRequest(c);
    const done = await data.links.setGuestCaps(slug, body.data, c.get("person").id);
    if (done === "not_found") return notFound(c);
    if (done === "brain_archived") return c.json({ error: "brain_archived" }, 409);
    return c.json(
      guestCapsReply.parse({
        questions: done.questions,
        usd: Number(done.usd),
        month_usd: Number(done.monthUsd),
      }),
    );
  });

  api.post("/links/:id/extend", async (c) => {
    if (!mayMake(c.get("person").role, "extendLink")) return c.json({ error: "not_allowed" }, 403);
    const done = await data.links.extend(c.req.param("id") ?? "", c.get("person").id);
    if (done === "not_found") return notFound(c);
    if (done === "already_decided") return c.json({ error: "already_decided" }, 409);
    return c.json(extendReply.parse(done));
  });

  return api;
}
