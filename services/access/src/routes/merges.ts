// Geri al on a merge (contract list 1, line 42; task T8-5c; api.md "Bekleyen"). Every path starts /brains/:slug/.
//   GET  /brains/:slug/merges/:item_id        the two things the card named, and whether Geri al would take it back
//   POST /brains/:slug/merges/:item_id/undo   the merge a person made with "Aynı" on an "Aynı mı?" card, taken back
// Ours only: a customer never reaches it (auth/face.ts lists no such path), and only founders and engineers may.

import { mergeRead, mergeUndoReply, slug as slugShape } from "@hq/contracts";
import { Hono } from "hono";
import { z } from "zod";
import type { SignedIn } from "../auth/sign-in.js";
import type { Data } from "../data/index.js";

const ID = z.guid();
const MAY: readonly string[] = ["founder", "engineer"];

export function mergeRoutes(data: Data) {
  const api = new Hono<SignedIn>();
  api.get("/brains/:slug/merges/:item_id", async (c) => {
    const slug = c.req.param("slug") ?? "";
    const item = c.req.param("item_id") ?? "";
    if (!slugShape.safeParse(slug).success || !ID.safeParse(item).success)
      return c.json({ error: "not_found" }, 404);
    if (c.get("viewer").side !== "us" || !MAY.includes(c.get("person").role))
      return c.json({ error: "not_allowed" }, 403);
    const read = await data.mergeOfItem(slug, item);
    return read === null ? c.json({ error: "not_found" }, 404) : c.json(mergeRead.parse(read), 200);
  });
  api.post("/brains/:slug/merges/:item_id/undo", async (c) => {
    const slug = c.req.param("slug") ?? "";
    const item = c.req.param("item_id") ?? "";
    if (!slugShape.safeParse(slug).success || !ID.safeParse(item).success)
      return c.json({ error: "not_found" }, 404);
    if (c.get("viewer").side !== "us" || !MAY.includes(c.get("person").role))
      return c.json({ error: "not_allowed" }, 403);
    const done = await data.undoMergeOfItem(slug, item, c.get("person").id);
    if ("refused" in done) {
      const status = done.refused === "not_found" ? 404 : 409;
      return c.json({ error: done.refused }, status);
    }
    return c.json(mergeUndoReply.parse({ undone: true, match_id: done.ok.match_id }), 200);
  });
  return api;
}
