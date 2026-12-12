// Kurallar (plan 4, K.1; contract list 1 item 17): the rules a Brain works under, in plain Turkish. GET rules is the
// house; GET brains/:slug/rules is one Brain. Our people may ask for the customer's read with ?gorunum=onlar; a
// customer's person always gets it. That read has no Sınırlar, no money and no model name. PUT and DELETE
// brains/:slug/rules/:key set and take back one of the Brain's own rules (0058): founders and engineers only.

import { isClosedLife, ownRuleBody, rulesReply, slug as slugShape } from "@hq/contracts";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { moneyOf } from "../auth/face.js";
import type { SignedIn } from "../auth/sign-in.js";
import type { Data } from "../data/index.js";
import type { Platform } from "../platform/types.js";
import { type HouseRules, houseValue, isOwnKey, OWN_KEYS, rulesRead } from "../rules/house.js";

export function rulesRoutes(platform: Platform, data: Data) {
  const api = new Hono<SignedIn>();
  const notLoaded = (c: Context) => c.json({ error: "rules_not_loaded" }, 503);
  const small = bodyLimit({ maxSize: 1024, onError: (c) => c.json({ error: "bad_request" }, 400) });
  /** S6.1: the house's subgroup line, as the Map reads it (config/things.yaml; 0 when no file is loaded). */
  const lineOf = (slug: string | null) => platform.things?.subgroupAt(slug ?? "") ?? 0;
  const viewOf = (c: Context<SignedIn>) =>
    c.get("viewer").side === "customer" || c.req.query("gorunum") === "onlar"
      ? ("theirs" as const)
      : ("ours" as const);

  api.get("/rules", (c) => {
    const house = platform.houseRules;
    if (!house) return notLoaded(c);
    const money = moneyOf(c);
    return c.json(
      rulesReply.parse(
        rulesRead(house, {
          brain: null,
          view: viewOf(c),
          pack: null,
          money,
          subgroupAt: lineOf(null),
        }),
      ),
    );
  });

  const brainOf = async (c: Context) => {
    const slug = c.req.param("slug") ?? "";
    return slugShape.safeParse(slug).success ? data.brainBySlug(slug) : null;
  };
  type Brain = NonNullable<Awaited<ReturnType<typeof brainOf>>>;

  /** One Brain's Kurallar for this person: its package (ours only) and its own values. */
  async function readOf(c: Context<SignedIn>, house: HouseRules, brain: Brain) {
    const view = viewOf(c);
    // The package only for a read that shows Sınırlar, and its money only for a role that sees money.
    const now =
      view === "ours"
        ? await data.packageNow(brain.id, platform.clock.now(), platform.monthZone)
        : null;
    const pack = now?.package ?? null;
    const money = moneyOf(c);
    return rulesReply.parse(
      rulesRead(house, {
        brain: { slug: brain.slug, state: brain.state },
        view,
        money,
        own: await data.ownRules(brain.id),
        subgroupAt: lineOf(brain.slug),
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
    );
  }

  api.get("/brains/:slug/rules", async (c) => {
    const house = platform.houseRules;
    if (!house) return notLoaded(c);
    const brain = await brainOf(c);
    if (brain === null) return c.json({ error: "not_found" }, 404);
    return c.json(await readOf(c, house, brain));
  });

  /** Who may change a Brain's own rules: our people, founders and engineers, on a Brain that works. */
  const mayChange = async (c: Context<SignedIn>) => {
    const house = platform.houseRules;
    if (!house) return { refused: notLoaded(c) };
    const brain = await brainOf(c);
    if (brain === null) return { refused: c.json({ error: "not_found" }, 404) };
    const role = c.get("person").role;
    if (c.get("viewer").side !== "us" || (role !== "founder" && role !== "engineer"))
      return { refused: c.json({ error: "not_allowed" }, 403) };
    if (isClosedLife(brain.life)) return { refused: c.json({ error: "brain_archived" }, 409) };
    const key = c.req.param("key") ?? "";
    if (!isOwnKey(key)) return { refused: c.json({ error: "not_found" }, 404) };
    return { house, brain, key };
  };

  // Set one rule for this Brain (Ayarlar and Bakım will call it; plan 6, plan 3).
  api.put("/brains/:slug/rules/:key", small, async (c) => {
    const may = await mayChange(c);
    if ("refused" in may) return may.refused;
    const body = ownRuleBody.safeParse(await c.req.json().catch(() => undefined));
    const value = body.success ? OWN_KEYS[may.key].safeParse(body.data.value) : null;
    if (value === null || !value.success) return c.json({ error: "bad_request" }, 400);
    // The house's own value is no difference: it takes the Brain's back instead of storing a copy.
    if (value.data === houseValue(may.house, may.key, lineOf(may.brain.slug)))
      await data.resetOwnRule(may.brain.id, c.get("person").id, may.key);
    else await data.setOwnRule(may.brain.id, c.get("person").id, may.key, value.data);
    return c.json(await readOf(c, may.house, may.brain));
  });

  // "geri al": the rule goes back to the house's.
  api.delete("/brains/:slug/rules/:key", async (c) => {
    const may = await mayChange(c);
    if ("refused" in may) return may.refused;
    await data.resetOwnRule(may.brain.id, c.get("person").id, may.key);
    return c.json(await readOf(c, may.house, may.brain));
  });

  return api;
}
