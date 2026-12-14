// Şirket kartı by hand (contract line F5.8, his yes of 13 Dec 2026, 9:27 PM; migration 0082): a person sets or
// removes one field of a Brain's company card, adds or removes a tag (contract line F7.5, migration 0085), and reads the
// card's history of such edits. Signed in; founders and
// engineers only (auth/roles.ts, editCard). A customer's face lists neither path, so neither is ever theirs.
// Nothing of a label or a value goes to a log line.

import {
  CARD_HISTORY_MAX,
  cardFieldBody,
  cardFieldReply,
  cardHistoryReply,
  cardTagBody,
  slug as slugShape,
} from "@hq/contracts";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { mayMake } from "../auth/roles.js";
import type { SignedIn } from "../auth/sign-in.js";
import type { CardEdited } from "../data/card-edits.js";
import type { Data } from "../data/index.js";
import { numberFacts, withScopeAndDate } from "../work/card-numbers.js";

const BODY_LIMIT_BYTES = 4 * 1024;
const HISTORY_LIMIT = z.coerce
  .number()
  .int()
  .min(1)
  .max(CARD_HISTORY_MAX)
  .default(CARD_HISTORY_MAX);

export function cardRoutes(data: Data) {
  const api = new Hono<SignedIn>();
  const notFound = (c: Context) => c.json({ error: "not_found" }, 404);
  const badRequest = (c: Context) => c.json({ error: "bad_request" }, 400);
  /** An edit's reply: a refusal, or the stored card as GET card reads it (R4.2: a number only with its scope and day). */
  const answer = async (c: Context, slug: string, done: CardEdited) => {
    if ("refused" in done) {
      if (done.refused === "not_found") return notFound(c);
      if (done.refused === "no_field" || done.refused === "no_tag")
        return c.json({ error: done.refused }, 404);
      return c.json({ error: done.refused }, 409);
    }
    const ids = numberFacts(done.card);
    const card = withScopeAndDate(
      done.card,
      ids.length > 0 ? await data.cardFacts(slug, ids) : new Map(),
    );
    return c.json(cardFieldReply.parse({ card }));
  };

  api.put(
    "/brains/:slug/card/field",
    bodyLimit({ maxSize: BODY_LIMIT_BYTES, onError: (c) => badRequest(c) }),
    async (c) => {
      if (!mayMake(c.get("person").role, "editCard")) return c.json({ error: "not_allowed" }, 403);
      const slug = c.req.param("slug") ?? "";
      if (!slugShape.safeParse(slug).success) return notFound(c);
      const body = cardFieldBody.safeParse(await c.req.json().catch(() => undefined));
      if (!body.success) return badRequest(c);
      return answer(c, slug, await data.cardEdits.edit(slug, c.get("person").id, body.data));
    },
  );

  // Contract line F7.5: one tag added or removed. The same lock, history and reply as a field.
  api.put(
    "/brains/:slug/card/tag",
    bodyLimit({ maxSize: BODY_LIMIT_BYTES, onError: (c) => badRequest(c) }),
    async (c) => {
      if (!mayMake(c.get("person").role, "editCard")) return c.json({ error: "not_allowed" }, 403);
      const slug = c.req.param("slug") ?? "";
      if (!slugShape.safeParse(slug).success) return notFound(c);
      const body = cardTagBody.safeParse(await c.req.json().catch(() => undefined));
      if (!body.success) return badRequest(c);
      return answer(c, slug, await data.cardEdits.tag(slug, c.get("person").id, body.data));
    },
  );

  api.get("/brains/:slug/card/history", async (c) => {
    if (!mayMake(c.get("person").role, "editCard")) return c.json({ error: "not_allowed" }, 403);
    const slug = c.req.param("slug") ?? "";
    if (!slugShape.safeParse(slug).success) return notFound(c);
    const limit = HISTORY_LIMIT.safeParse(c.req.query("limit"));
    if (!limit.success) return badRequest(c);
    const edits = await data.cardEdits.history(slug, limit.data);
    if (edits === null) return notFound(c);
    return c.json(cardHistoryReply.parse({ edits }));
  });

  return api;
}
