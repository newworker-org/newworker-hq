// A Brain's copies (plan 3, task U2.1; migration 0064), for the danger zone's Kopyala level:
//   GET  /api/brains/:slug/copies   the copies still kept, newest first: when, why, who, size, rows, until when
//   POST /api/brains/:slug/copies   "Şimdi yedek al": one copy now, by a founder's hand
// Founders only (auth/roles.ts), and never a customer: neither path is in FACE (auth/face.ts), so a customer's session
// and "Onlar" get 403 there. A copy that fails answers 503 copy_failed and keeps nothing; the screen says
// "Yedek alınamadı." The danger acts (plan 6, S4.1, next) will make their copy first through data/copies.ts copyFirst;
// nothing calls it yet. Resorting a file (routes/changes.ts) takes no copy yet either: that waits for plan 3.

import { COPY_KEEP_DAYS, copiesReply, copyMadeReply, slug as slugShape } from "@hq/contracts";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { mayMake } from "../auth/roles.js";
import type { SignedIn } from "../auth/sign-in.js";
import type { CopyRow } from "../data/copies.js";
import type { Data } from "../data/index.js";
import type { Platform } from "../platform/types.js";

/** How many copies the list shows: 35 days of one a day, and room. */
export const COPIES_SHOWN = 50;

export const copyLineOf = (r: CopyRow) => ({
  id: r.id,
  made_at: r.made_at.toISOString(),
  why: r.why,
  made_by: r.made_by,
  bytes: r.bytes,
  rows: r.rows,
  kept_until: r.kept_until,
});

/** The last day a copy made at `at` is kept: its UTC day plus 35, as brain_copy.kept_until works it out. */
export function keptUntil(at: Date): string {
  const day = new Date(
    Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate() + COPY_KEEP_DAYS),
  );
  return day.toISOString().slice(0, 10);
}

export function copyRoutes(platform: Platform, data: Data) {
  const api = new Hono<SignedIn>();
  const small = bodyLimit({
    maxSize: 1024,
    onError: (c) => c.json({ error: "bad_request" }, 400),
  });

  api.get("/brains/:slug/copies", async (c) => {
    if (!mayMake(c.get("person").role, "readCopies")) return c.json({ error: "not_allowed" }, 403);
    const slug = c.req.param("slug");
    if (!slugShape.safeParse(slug).success) return c.json({ error: "not_found" }, 404);
    const brain = await data.copies.brain(slug);
    if (!brain) return c.json({ error: "not_found" }, 404);
    const rows = await data.copies.list(brain.id, COPIES_SHOWN);
    return c.json(
      copiesReply.parse({ copies: rows.map(copyLineOf), store: platform.copies !== undefined }),
    );
  });

  api.post("/brains/:slug/copies", small, async (c) => {
    const person = c.get("person");
    if (!mayMake(person.role, "makeCopy")) return c.json({ error: "not_allowed" }, 403);
    const slug = c.req.param("slug");
    if (!slugShape.safeParse(slug).success) return c.json({ error: "not_found" }, 404);
    const brain = await data.copies.brain(slug);
    if (!brain) return c.json({ error: "not_found" }, 404);
    const store = platform.copies;
    if (!store) return c.json({ error: "copy_failed" }, 503);
    let made: Awaited<ReturnType<typeof data.copies.make>>;
    try {
      made = await data.copies.make(store, {
        brainId: brain.id,
        why: "hand",
        personId: person.id,
      });
    } catch (cause) {
      // Counts and ids only in the log: a Brain's name never.
      platform.log(
        `copy of brain ${brain.id} failed: ${cause instanceof Error && cause.cause instanceof Error ? cause.cause.name : "error"}`,
      );
      return c.json({ error: "copy_failed" }, 503);
    }
    // The copy is kept from here on: its line is built from what was made, never "failed".
    const rows = Object.values(made.counts).reduce((n, v) => n + v, 0);
    return c.json(
      copyMadeReply.parse({
        copy: copyLineOf({
          id: made.id,
          made_at: made.made_at,
          why: "hand",
          made_by: { id: person.id, name: person.name },
          bytes: made.bytes,
          kept_until: keptUntil(made.made_at),
          rows,
        }),
      }),
    );
  });

  return api;
}
