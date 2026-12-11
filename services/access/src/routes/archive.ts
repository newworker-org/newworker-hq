// POST /api/brains/:slug/archive (api.md, "Archive a Brain (C12)"), and the moves of a Brain's life
// (migration 0037): pause, resume, unarchive. The shape is archiveReply in packages/contracts (api.ts).
// Calling one again answers the same card.
// Who may (lead ruling, 11 Dec 2026): pause and resume, founders and engineers; archive and unarchive,
// founders only. Anyone else is 403 not_allowed before the data module is touched, so a refused call
// changes nothing and writes no audit line.

import { archiveReply, type PersonRole, slug as slugShape } from "@hq/contracts";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { SignedIn } from "../auth/sign-in.js";
import type { Data } from "../data/index.js";
import type { Platform } from "../platform/types.js";

type Move = "archive" | "pause" | "resume" | "unarchive";

/** The roles that may make each move. Same inline form as sections.ts and package.ts. */
const mayMove: Record<Move, readonly PersonRole[]> = {
  pause: ["founder", "engineer"],
  resume: ["founder", "engineer"],
  archive: ["founder"],
  unarchive: ["founder"],
};
const mayMakeMove = (role: PersonRole, move: Move): boolean => mayMove[move].includes(role);

/** S2.3. The uploads of an archived Brain that are still sending, read this many at a time. */
const ABORT_AT_ONCE = 100;

/**
 * S2.3. An archived Brain's uploads that are still sending end at once: their open parts are thrown away and each ends
 * `aborted` (the loop's abort round reads only active Brains, so nothing else would). A finish asked after the archive
 * is refused already (routes/api.ts, brain_archived). A part that fails to go is logged; the archive stands.
 */
async function abortSending(platform: Platform, data: Data, brainId: string): Promise<number> {
  let done = 0;
  for (;;) {
    const batch = await data.staleUploads(brainId, 0, ABORT_AT_ONCE);
    const before = done;
    for (const u of batch) {
      try {
        if (u.storage_key !== null && u.r2_upload_id !== null) {
          await platform.files.abortParts(u.storage_key, u.r2_upload_id);
          await platform.files.remove(u.storage_key);
        }
        await data.abortUpload(brainId, u.id);
        done += 1;
      } catch (cause) {
        platform.log(
          `archive: abort of upload ${u.id} failed, the loop's round does not reach it: ${cause instanceof Error ? cause.message : String(cause)}`,
        );
      }
    }
    // A batch that was not full, or one where nothing went: the rest (if any) failed and is logged.
    if (batch.length < ABORT_AT_ONCE || done === before) return done;
  }
}

export function archiveRoutes(platform: Platform, data: Data) {
  const api = new Hono<SignedIn>();
  const small = bodyLimit({
    maxSize: 1024,
    onError: (c) => c.json({ error: "bad_request" }, 400),
  });

  api.post("/brains/:slug/archive", small, async (c) => {
    const slug = c.req.param("slug");
    if (!mayMakeMove(c.get("person").role, "archive")) return c.json({ error: "not_allowed" }, 403);
    if (!slugShape.safeParse(slug).success) return c.json({ error: "not_found" }, 404);
    const done = await data.archive(slug, c.get("person").id);
    if (done === "not_found") return c.json({ error: "not_found" }, 404);
    if (done === "own") return c.json({ error: "not_allowed" }, 403);
    // Running calls finish as they are; uploads still sending stop now, after the archive is written, so no finish
    // can start between the two.
    await abortSending(platform, data, done.brainId);
    const page = await data.brainPage(slug);
    if (!page) return c.json({ error: "not_found" }, 404);
    return c.json(archiveReply.parse({ brain: page.brain }));
  });

  for (const move of ["pause", "resume", "unarchive"] as const) {
    api.post(`/brains/:slug/${move}`, small, async (c) => {
      const slug = c.req.param("slug");
      if (!mayMakeMove(c.get("person").role, move)) return c.json({ error: "not_allowed" }, 403);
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
