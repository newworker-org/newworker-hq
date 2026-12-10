// A Brain's package and its lifts (api.md, "A Brain's package"; migration 0035). Reading is for anyone signed in;
// writing a package and adding a lift are for founders only. The shapes are in packages/contracts (api.ts).

import { liftBody, liftReply, packageBody, packageReply, slug as slugShape } from "@hq/contracts";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { SignedIn } from "../auth/sign-in.js";
import type { Data } from "../data/index.js";
import type { Platform } from "../platform/types.js";

export function packageRoutes(platform: Platform, data: Data) {
  const api = new Hono<SignedIn>();
  const small = bodyLimit({
    maxSize: 4096,
    onError: (c) => c.json({ error: "bad_request" }, 400),
  });
  const notFound = (c: Context) => c.json({ error: "not_found" }, 404);
  const brainOf = async (c: Context) => {
    const slug = c.req.param("slug") ?? "";
    return slugShape.safeParse(slug).success ? data.brainBySlug(slug) : null;
  };
  const founder = (c: Context<SignedIn>) => c.get("person").role === "founder";

  api.get("/brains/:slug/package", async (c) => {
    const brain = await brainOf(c);
    if (brain === null) return notFound(c);
    return c.json(packageReply.parse(await data.packageNow(brain.id, platform.clock.now())));
  });

  api.put("/brains/:slug/package", small, async (c) => {
    const brain = await brainOf(c);
    if (brain === null) return notFound(c);
    if (!founder(c)) return c.json({ error: "not_allowed" }, 403);
    const body = packageBody.safeParse(await c.req.json().catch(() => undefined));
    if (!body.success) return c.json({ error: "bad_request" }, 400);
    const now = platform.clock.now();
    const done = await data.setPackage(brain.id, c.get("person").id, {
      ...body.data,
      starts_on: body.data.starts_on ?? now.toISOString().slice(0, 10),
    });
    if ("refused" in done) {
      return c.json(
        { error: "bad_request", message: "A new package starts after the open one started." },
        400,
      );
    }
    return c.json(packageReply.parse(await data.packageNow(brain.id, now)));
  });

  api.post("/brains/:slug/package/lifts", small, async (c) => {
    const brain = await brainOf(c);
    if (brain === null) return notFound(c);
    if (!founder(c)) return c.json({ error: "not_allowed" }, 403);
    const body = liftBody.safeParse(await c.req.json().catch(() => undefined));
    if (!body.success) return c.json({ error: "bad_request" }, 400);
    const lift = await data.addLift(brain.id, c.get("person").id, body.data, platform.clock.now());
    return c.json(liftReply.parse({ lift }), 201);
  });

  return api;
}
