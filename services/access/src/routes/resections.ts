// A re-sort's preview (plan 6, S3.1 "Önizle"; migration 0073; api.md, "A re-sort's preview"):
//   GET  /api/brains/:slug/resections               the newest drafts, at most 20
//   POST /api/brains/:slug/resections               a draft of new definitions, priced. Nothing live changes
//   GET  /api/brains/:slug/resections/:id           the draft, its counts and examples per section, its first ten moves
//   POST /api/brains/:slug/resections/:id/preview   "Önizle": queues the one run (worker `resection`)
//   POST /api/brains/:slug/resections/:id/apply     "Uygula" (S3.2): a copy, then exactly the previewed set; the
//                                                    moves out of ours only (H, F) only with include_out_of_ours
//   POST /api/brains/:slug/resections/:id/undo      "Geri al" (S3.2): puts it back, for 30 days
// Founders only (auth/roles.ts), checked first. Never a customer: no path is in FACE (auth/face.ts).

import {
  isClosedLife,
  resectionApplyBody,
  resectionBody,
  resectionOverCapReply,
  resectionReply,
  resectionsReply,
  resectionUndoReply,
  slug as slugShape,
} from "@hq/contracts";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { mayMake } from "../auth/roles.js";
import type { SignedIn } from "../auth/sign-in.js";
import type { Data } from "../data/index.js";
import type { Platform } from "../platform/types.js";
import { budgetFor, estimateResection } from "../work/resection-rules.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function resectionRoutes(platform: Platform, data: Data) {
  const api = new Hono<SignedIn>();
  // Eight definitions of 2,000 characters, in JSON, with room.
  const body = bodyLimit({
    maxSize: 64 * 1024,
    onError: (c) => c.json({ error: "bad_request" }, 400),
  });
  const brainOf = async (slug: string) =>
    slugShape.safeParse(slug).success ? data.resections.brain(slug) : null;

  api.get("/brains/:slug/resections", async (c) => {
    if (!mayMake(c.get("person").role, "readResection"))
      return c.json({ error: "not_allowed" }, 403);
    const brain = await brainOf(c.req.param("slug"));
    if (!brain) return c.json({ error: "not_found" }, 404);
    return c.json(resectionsReply.parse({ resections: await data.resections.list(brain.id) }));
  });

  api.post("/brains/:slug/resections", body, async (c) => {
    const person = c.get("person");
    if (!mayMake(person.role, "draftResection")) return c.json({ error: "not_allowed" }, 403);
    const brain = await brainOf(c.req.param("slug"));
    if (!brain) return c.json({ error: "not_found" }, 404);
    if (isClosedLife(brain.life)) return c.json({ error: "brain_archived" }, 409);
    const sent = resectionBody.safeParse(await c.req.json().catch(() => undefined));
    if (!sent.success) return c.json({ error: "bad_request" }, 400);
    const made = await data.resections.draft(
      brain.id,
      sent.data.definitions,
      person.id,
      estimateResection,
      platform.clock.now(),
    );
    if (made === "not_found") return c.json({ error: "not_found" }, 404);
    if (made === "bad_section") return c.json({ error: "bad_request" }, 400);
    if (made === "no_change") return c.json({ error: "no_change" }, 409);
    if (made === "no_price") return c.json({ error: "no_price" }, 503);
    const line = await data.resections.read(brain.id, made.id);
    return c.json(resectionReply.parse({ resection: line }), 201);
  });

  api.get("/brains/:slug/resections/:id", async (c) => {
    if (!mayMake(c.get("person").role, "readResection"))
      return c.json({ error: "not_allowed" }, 403);
    const brain = await brainOf(c.req.param("slug"));
    if (!brain || !UUID.test(c.req.param("id"))) return c.json({ error: "not_found" }, 404);
    const line = await data.resections.read(brain.id, c.req.param("id"));
    if (!line) return c.json({ error: "not_found" }, 404);
    return c.json(resectionReply.parse({ resection: line }));
  });

  api.post("/brains/:slug/resections/:id/preview", async (c) => {
    const person = c.get("person");
    if (!mayMake(person.role, "previewResection")) return c.json({ error: "not_allowed" }, 403);
    const brain = await brainOf(c.req.param("slug"));
    if (!brain || !UUID.test(c.req.param("id"))) return c.json({ error: "not_found" }, 404);
    if (isClosedLife(brain.life)) return c.json({ error: "brain_archived" }, 409);
    const id = c.req.param("id");
    const done = await data.resections.preview(
      brain.id,
      id,
      person.id,
      estimateResection,
      budgetFor,
      platform.clock.now(),
    );
    if (done === "not_found") return c.json({ error: "not_found" }, 404);
    if (done === "not_draft") return c.json({ error: "not_draft" }, 409);
    if (done === "stale") return c.json({ error: "stale" }, 409);
    if (done === "busy") return c.json({ error: "busy" }, 409);
    if (done === "no_card") return c.json({ error: "no_card" }, 503);
    if (done === "no_price") return c.json({ error: "no_price" }, 503);
    if ("overCap" in done) {
      // The new price is kept on the draft: the screen shows it beside the card's cap.
      const priced = await data.resections.read(brain.id, id);
      return c.json(
        resectionOverCapReply.parse({
          error: "over_cap",
          cap_usd: done.overCap,
          resection: priced,
        }),
        409,
      );
    }
    const line = await data.resections.read(brain.id, id);
    return c.json(resectionReply.parse({ resection: line }), 202);
  });

  // S3.2. The refusals of an apply and an undo. A copy that failed is 503: nothing changed, the act did not start.
  const REFUSED: Record<string, [409 | 404 | 503, string]> = {
    not_found: [404, "not_found"],
    not_ready: [409, "not_ready"],
    stale: [409, "stale"],
    set_changed: [409, "set_changed"],
    copy_failed: [503, "copy_failed"],
    not_applied: [409, "not_applied"],
    undo_expired: [409, "undo_expired"],
  };

  for (const step of ["apply", "undo"] as const) {
    api.post(`/brains/:slug/resections/:id/${step}`, body, async (c) => {
      const person = c.get("person");
      if (!mayMake(person.role, step === "apply" ? "applyResection" : "undoResection"))
        return c.json({ error: "not_allowed" }, 403);
      const brain = await brainOf(c.req.param("slug"));
      const id = c.req.param("id");
      if (!brain || !UUID.test(id)) return c.json({ error: "not_found" }, 404);
      if (isClosedLife(brain.life)) return c.json({ error: "brain_archived" }, 409);
      // Uygula's body: empty, or { include_out_of_ours: true } when the founder ticked the moves customers would see.
      let includeOutOfOurs = false;
      if (step === "apply") {
        const text = await c.req.text();
        if (text.trim() !== "") {
          let parsed: unknown;
          try {
            parsed = JSON.parse(text);
          } catch {
            return c.json({ error: "bad_request" }, 400);
          }
          const sent = resectionApplyBody.safeParse(parsed);
          if (!sent.success) return c.json({ error: "bad_request" }, 400);
          includeOutOfOurs = sent.data.include_out_of_ours === true;
        }
      }
      const now = platform.clock.now();
      const done =
        step === "apply"
          ? await data.resections.apply(
              platform.copies ?? null,
              platform.log,
              brain.id,
              id,
              person.id,
              now,
              includeOutOfOurs,
            )
          : await data.resections.undo(brain.id, id, person.id, now);
      if (typeof done === "string") {
        const [status, error] = REFUSED[done] ?? [409, done];
        return c.json({ error }, status);
      }
      const line = await data.resections.read(brain.id, id);
      // An undo also says how many facts it left where they are (moved again since, or no longer for the room).
      if ("left" in done)
        return c.json(resectionUndoReply.parse({ resection: line, left: done.left }));
      return c.json(resectionReply.parse({ resection: line }));
    });
  }

  return api;
}
