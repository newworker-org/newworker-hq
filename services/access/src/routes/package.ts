// A Brain's package and its lifts (api.md, "A Brain's package"; migration 0038). Reading is for anyone signed in;
// writing a package and adding a lift are for founders only. The shapes are in packages/contracts (api.ts).

import type { PersonRole } from "@hq/contracts";
import { liftBody, liftReply, packageBody, packageReply, slug as slugShape } from "@hq/contracts";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { moneyOf } from "../auth/face.js";
import { seesMoney } from "../auth/money-role.js";
import type { SignedIn } from "../auth/sign-in.js";
import type { Data } from "../data/index.js";
import type { Platform } from "../platform/types.js";

type PackageNow = Awaited<ReturnType<Data["packageNow"]>>;

/** Money (C10, api.md): a role that does not see money gets null in every money field of the package and its lifts. */
export function packageForRole(reply: PackageNow, role: PersonRole) {
  return packageForMoney(reply, seesMoney(role));
}

/** The same, from whether this request sees money (auth/face.ts, moneyOf: never while one of us looks as a customer). */
export function packageForMoney(reply: PackageNow, money: boolean) {
  if (money) return reply;
  return {
    ...reply,
    package:
      reply.package === null
        ? null
        : { ...reply.package, month_usd: null, per_team_usd: null, ask_reserve_usd: null },
    lifts: reply.lifts.map((l) => ({ ...l, amount_usd: null })),
    // Contract list 7, line 13: the spend and its share are money too.
    spent_usd: null,
    share: null,
  };
}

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
    const now = await data.packageNow(brain.id, platform.clock.now(), platform.monthZone);
    return c.json(packageReply.parse(packageForMoney(now, moneyOf(c))));
  });

  api.put("/brains/:slug/package", small, async (c) => {
    const brain = await brainOf(c);
    if (brain === null) return notFound(c);
    if (!founder(c)) return c.json({ error: "not_allowed" }, 403);
    const body = packageBody.safeParse(await c.req.json().catch(() => undefined));
    if (!body.success) return c.json({ error: "bad_request" }, 400);
    const now = platform.clock.now();
    const today = now.toISOString().slice(0, 10);
    // A package takes effect at once, so it may not start on a later day (UTC).
    if (body.data.starts_on !== undefined && body.data.starts_on > today) {
      return c.json({ error: "bad_request", message: "A package starts today or earlier." }, 400);
    }
    const done = await data.setPackage(brain.id, c.get("person").id, {
      ...body.data,
      starts_on: body.data.starts_on ?? today,
    });
    if ("refused" in done) {
      return c.json(
        { error: "bad_request", message: "A new package starts after the open one started." },
        400,
      );
    }
    const reply = await data.packageNow(brain.id, now, platform.monthZone);
    return c.json(packageReply.parse(packageForRole(reply, c.get("person").role)));
  });

  api.post("/brains/:slug/package/lifts", small, async (c) => {
    const brain = await brainOf(c);
    if (brain === null) return notFound(c);
    if (!founder(c)) return c.json({ error: "not_allowed" }, 403);
    const body = liftBody.safeParse(await c.req.json().catch(() => undefined));
    if (!body.success) return c.json({ error: "bad_request" }, 400);
    const lift = await data.addLift(
      brain.id,
      c.get("person").id,
      body.data,
      platform.clock.now(),
      platform.monthZone,
    );
    return c.json(liftReply.parse({ lift }), 201);
  });

  return api;
}
