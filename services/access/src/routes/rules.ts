// Kurallar (plan 4, K.1; contract list 1 item 17): the rules a Brain works under, in plain Turkish. GET rules is the
// house; GET brains/:slug/rules is one Brain. Our people may ask for the customer's read with ?gorunum=onlar; a
// customer's person always gets it. That read has no Sınırlar, no money and no model name.

import { rulesReply, slug as slugShape } from "@hq/contracts";
import { type Context, Hono } from "hono";
import { seesMoney } from "../auth/money-role.js";
import type { SignedIn } from "../auth/sign-in.js";
import type { Data } from "../data/index.js";
import type { Platform } from "../platform/types.js";
import { rulesRead } from "../rules/house.js";

export function rulesRoutes(platform: Platform, data: Data) {
  const api = new Hono<SignedIn>();
  const notLoaded = (c: Context) => c.json({ error: "rules_not_loaded" }, 503);
  const viewOf = (c: Context<SignedIn>) =>
    c.get("person").role === "customer" || c.req.query("gorunum") === "onlar"
      ? ("theirs" as const)
      : ("ours" as const);

  api.get("/rules", (c) => {
    const house = platform.houseRules;
    if (!house) return notLoaded(c);
    const money = seesMoney(c.get("person").role);
    return c.json(
      rulesReply.parse(rulesRead(house, { brain: null, view: viewOf(c), pack: null, money })),
    );
  });

  api.get("/brains/:slug/rules", async (c) => {
    const house = platform.houseRules;
    if (!house) return notLoaded(c);
    const slug = c.req.param("slug");
    const brain = slugShape.safeParse(slug).success ? await data.brainBySlug(slug) : null;
    if (brain === null) return c.json({ error: "not_found" }, 404);
    const view = viewOf(c);
    // The package only for a read that shows Sınırlar, and its money only for a role that sees money.
    const now =
      view === "ours"
        ? await data.packageNow(brain.id, platform.clock.now(), platform.monthZone)
        : null;
    const pack = now?.package ?? null;
    const money = seesMoney(c.get("person").role);
    return c.json(
      rulesReply.parse(
        rulesRead(house, {
          brain: { slug: brain.slug, state: brain.state },
          view,
          money,
          pack:
            pack === null
              ? null
              : {
                  month_usd: money ? Number(pack.month_usd) : null,
                  per_team_usd:
                    money && pack.per_team_usd !== null ? Number(pack.per_team_usd) : null,
                  ask_reserve_usd:
                    money && pack.ask_reserve_usd !== null ? Number(pack.ask_reserve_usd) : null,
                  storage_bytes: Number(pack.storage_bytes),
                  seats: pack.seats,
                  teams: pack.teams,
                  rounds: pack.rounds,
                },
        }),
      ),
    );
  });

  return api;
}
