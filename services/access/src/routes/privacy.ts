// POST /api/brains/:slug/privacy (api.md, "Personal data and the model"): the Brain's switch that
// holds level 3 text back from models. The shapes are in packages/contracts (api.ts).

import { privacyBody, privacyReply, slug as slugShape } from "@hq/contracts";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { SignedIn } from "../auth/sign-in.js";
import type { Data } from "../data/index.js";
import type { Platform } from "../platform/types.js";

export function privacyRoutes(_platform: Platform, data: Data) {
  const api = new Hono<SignedIn>();
  const small = bodyLimit({
    maxSize: 4 * 1024,
    onError: (c) => c.json({ error: "bad_request" }, 400),
  });

  api.post("/brains/:slug/privacy", small, async (c) => {
    // A slug that is not a slug names no Brain, as on every other /brains/:slug route.
    if (!slugShape.safeParse(c.req.param("slug")).success) {
      return c.json({ error: "not_found" }, 404);
    }
    const body = privacyBody.safeParse(await c.req.json().catch(() => undefined));
    if (!body.success) return c.json({ error: "bad_request" }, 400);
    const done = await data.setHoldLevel3(
      c.req.param("slug"),
      c.get("person").id,
      body.data.hold_level3,
    );
    if (done === "not_found") return c.json({ error: "not_found" }, 404);
    if (done === "brain_archived") return c.json({ error: "brain_archived" }, 409);
    if ("refused" in done) return c.json({ error: "not_allowed" }, 403);
    return c.json(privacyReply.parse(done));
  });

  return api;
}
