// The danger acts (plan 6, task S4.1; api.md, "The danger acts"): one way for every act of the Yok et level.
//   GET  /api/brains/:slug/danger                the acts built, their numbers (and price), the requests that wait
//   POST /api/brains/:slug/danger                { action, name }: the act asked, the Brain's name typed
//   POST /api/brains/:slug/danger/:id/confirm    Onayla on a request that waited from before 0088
//   POST /api/brains/:slug/danger/:id/cancel     any founder's Reddet or Vazgeç, while it waits
// Founders only (auth/roles.ts), checked first. Never a customer, never "Onlar": no path is in FACE. An agent, a key
// and an Ask command never reach these acts: only this file calls data.danger (test/danger-reach.test.ts).
// The log gets ids and numbers only, never a Brain's name.

import { dangerAskBody, dangerReply, dangerRequestReply, slug as slugShape } from "@hq/contracts";
import type { Context } from "hono";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { mayMake } from "../auth/roles.js";
import type { SignedIn } from "../auth/sign-in.js";
import { CountedFailure, type DangerDone, type DangerRefusal } from "../data/danger.js";
import type { Data } from "../data/index.js";
import type { Platform } from "../platform/types.js";

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The answer for each refusal. A copy that failed is 503: nothing changed, the act did not start. */
const REFUSED: Record<DangerRefusal, [number, string]> = {
  not_built: [409, "not_allowed"],
  own: [403, "not_allowed"],
  life: [409, "not_allowed"],
  wrong_name: [400, "wrong_name"],
  waiting: [409, "in_queue"],
  own_request: [403, "own_request"],
  already_decided: [409, "already_decided"],
  not_found: [404, "not_found"],
  copy_failed: [503, "copy_failed"],
  second_needed: [409, "not_allowed"],
  price_changed: [409, "not_allowed"],
};

export function dangerRoutes(platform: Platform, data: Data) {
  const api = new Hono<SignedIn>();
  const small = bodyLimit({
    maxSize: 2048,
    onError: (c) => c.json({ error: "bad_request" }, 400),
  });

  const brainOf = async (c: Context<SignedIn>) => {
    const slug = c.req.param("slug") ?? "";
    if (!slugShape.safeParse(slug).success) return null;
    return data.danger.brain(slug);
  };

  /** The request's answer with the Brain as it is now; then the work for after the commit (files to remove). */
  const answer = async (c: Context<SignedIn>, done: DangerDone | DangerRefusal) => {
    if (typeof done === "string") {
      const [status, error] = REFUSED[done];
      return c.json({ error }, status as 400);
    }
    if (done.after) {
      await done.after({ files: platform.files }).catch((cause: unknown) => {
        platform.log(
          `danger ${done.request.id}: the work after the act failed: ${cause instanceof CountedFailure ? cause.message : cause instanceof Error ? cause.name : "error"}`,
        );
      });
    }
    const page = await data.brainPage(c.req.param("slug") ?? "");
    if (!page) return c.json({ error: "not_found" }, 404);
    return c.json(dangerRequestReply.parse({ request: done.request, brain: page.brain }));
  };

  /** The house's wait days (config/danger.yaml), when this service read them. */
  const waits = () => platform.houseRules?.danger.wait_days ?? null;

  api.get("/brains/:slug/danger", async (c) => {
    if (!mayMake(c.get("person").role, "readDanger")) return c.json({ error: "not_allowed" }, 403);
    const brain = await brainOf(c);
    if (!brain) return c.json({ error: "not_found" }, 404);
    return c.json(dangerReply.parse(await data.danger.read(brain, waits())));
  });

  api.post("/brains/:slug/danger", small, async (c) => {
    const person = c.get("person");
    if (!mayMake(person.role, "askDanger")) return c.json({ error: "not_allowed" }, 403);
    const body = dangerAskBody.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: "bad_request" }, 400);
    const brain = await brainOf(c);
    if (!brain) return c.json({ error: "not_found" }, 404);
    // No copy store: an act that runs now answers copy_failed; a customer's ask that only waits still goes in.
    return answer(
      c,
      await data.danger.ask(platform.copies ?? null, brain, {
        action: body.data.action,
        typedName: body.data.name,
        personId: person.id,
        waits: waits(),
      }),
    );
  });

  for (const step of ["confirm", "cancel"] as const) {
    api.post(`/brains/:slug/danger/:id/${step}`, small, async (c) => {
      const person = c.get("person");
      if (!mayMake(person.role, step === "confirm" ? "confirmDanger" : "cancelDanger"))
        return c.json({ error: "not_allowed" }, 403);
      const id = c.req.param("id");
      const brain = await brainOf(c);
      if (!brain || !ID.test(id)) return c.json({ error: "not_found" }, 404);
      if (step === "cancel")
        return answer(c, await data.danger.cancel(brain, { requestId: id, personId: person.id }));
      return answer(
        c,
        await data.danger.confirm(platform.copies ?? null, brain, {
          requestId: id,
          personId: person.id,
          waits: waits(),
        }),
      );
    });
  }

  // Plan 6, S4.3: any founder stops a Brain's wait before its erase; it goes back to archived, as it was.
  api.post("/brains/:slug/delete-wait/cancel", small, async (c) => {
    const person = c.get("person");
    if (!mayMake(person.role, "cancelDanger")) return c.json({ error: "not_allowed" }, 403);
    const brain = await brainOf(c);
    if (!brain) return c.json({ error: "not_found" }, 404);
    return answer(c, await data.danger.cancelWait(brain, person.id));
  });

  return api;
}
