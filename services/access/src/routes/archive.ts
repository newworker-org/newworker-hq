// POST /api/brains/:slug/archive (api.md, "Archive a Brain (C12)"), and the moves of a Brain's life
// (migration 0037): pause, resume, unarchive. The shape is archiveReply in packages/contracts (api.ts).
// Calling one again answers the same card.

import { archiveReply, slug as slugShape } from "@hq/contracts";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { SignedIn } from "../auth/sign-in.js";
import type { Data } from "../data/index.js";
import type { Platform } from "../platform/types.js";

export function archiveRoutes(_platform: Platform, data: Data) {
  const api = new Hono<SignedIn>();
  const small = bodyLimit({
    maxSize: 1024,
    onError: (c) => c.json({ error: "bad_request" }, 400),
  });

  api.post("/brains/:slug/archive", small, async (c) => {
    const slug = c.req.param("slug");
    if (!slugShape.safeParse(slug).success) return c.json({ error: "not_found" }, 404);
    const done = await data.archive(slug, c.get("person").id);
    if (done === "not_found") return c.json({ error: "not_found" }, 404);
    if (done === "own") return c.json({ error: "not_allowed" }, 403);
    const page = await data.brainPage(slug);
    if (!page) return c.json({ error: "not_found" }, 404);
    return c.json(archiveReply.parse({ brain: page.brain }));
  });

  for (const move of ["pause", "resume", "unarchive"] as const) {
    api.post(`/brains/:slug/${move}`, small, async (c) => {
      const slug = c.req.param("slug");
      if (!slugShape.safeParse(slug).success) return c.json({ error: "not_found" }, 404);
      const done = await data.moveLife(slug, move, c.get("person").id);
      if (done === "not_found") return c.json({ error: "not_found" }, 404);
      if (done === "not_allowed") return c.json({ error: "not_allowed" }, 409);
      const page = await data.brainPage(slug);
      if (!page) return c.json({ error: "not_found" }, 404);
      return c.json(archiveReply.parse({ brain: page.brain }));
    });
  }

  return api;
}
