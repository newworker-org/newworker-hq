// Change sets and Kaldır (api.md "Grades, gold cases, change sets"). Every path starts /brains/:slug/.

import {
  CHANGE_SET_EXAMPLES,
  changeDismissReply,
  changeLinesQuery,
  changeLinesReply,
  changeRead,
  changeStarted,
  changesBody,
  changesQuery,
  changesReply,
  removeReply,
  resortBody,
  slug as slugShape,
} from "@hq/contracts";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { mayMake } from "../auth/roles.js";
import type { SignedIn } from "../auth/sign-in.js";
import type { Data } from "../data/index.js";
import { FIX_LIMITS } from "../fix-limits.js";
import type { Platform } from "../platform/types.js";

const ID = z.guid();
const BODY_LIMIT_BYTES = 16 * 1024;

/** Every query value once: a name given twice is refused (null). */
function queryOf(c: Context): Record<string, string> | null {
  const out: Record<string, string> = {};
  for (const [name, values] of Object.entries(c.req.queries())) {
    if (values.length !== 1) return null;
    out[name] = values[0] as string;
  }
  return out;
}

export function changeRoutes(_platform: Platform, data: Data) {
  const api = new Hono<SignedIn>();
  const notFound = (c: Context) => c.json({ error: "not_found" }, 404);
  const badRequest = (c: Context) => c.json({ error: "bad_request" }, 400);
  const pathOf = (c: Context) => {
    const slug = c.req.param("slug") ?? "";
    const id = c.req.param("id") ?? "";
    return slugShape.safeParse(slug).success && ID.safeParse(id).success ? { slug, id } : null;
  };
  const refusal = (c: Context, code: string) => {
    switch (code) {
      case "not_found":
        return notFound(c);
      case "too_late":
        return c.json({ error: "too_late" }, 409);
      case "brain_archived":
        return c.json({ error: "brain_archived" }, 409);
      case "too_many_fixes":
        // api.md lists no 429 for POST changes, so the listed refusal status (409) carries a plain reason.
        return c.json(
          {
            error: "too_many_fixes",
            message:
              "Too many corrections are being prepared or were started today for this Brain. Wait for one to finish, or try again tomorrow.",
          },
          409,
        );
      default:
        return c.json({ error: "already_decided" }, 409);
    }
  };

  const small = bodyLimit({ maxSize: BODY_LIMIT_BYTES, onError: (c) => badRequest(c) });

  // The person's words for the Düzeltici: kept as a typed note, then a task proposes the set (data/changes.ts, startFix).
  api.post("/brains/:slug/changes", small, async (c) => {
    const slug = c.req.param("slug") ?? "";
    if (!slugShape.safeParse(slug).success) return notFound(c);
    const body = changesBody.safeParse(await c.req.json().catch(() => undefined));
    if (!body.success) return badRequest(c);
    // A gap (SW3 review 2, finding 5): no route has a person's own view yet (level and sections), so none is passed
    // and startFix and the run both use the Brain's view of v1 (`fixView`: level 4, every section). Once a
    // person's view exists, pass it here as startFix's `asker` and keep it in the task's input, so the run reads
    // the fact in the same view. On the contract list with SW1's level-3 note.
    const done = await data.changes.start(slug, c.get("person").id, body.data, FIX_LIMITS);
    if ("refused" in done) return refusal(c, done.refused);
    if ("bad_request" in done.ok) return badRequest(c);
    return c.json(changeStarted.parse(done.ok), 202);
  });

  api.get("/brains/:slug/changes", async (c) => {
    const slug = c.req.param("slug") ?? "";
    const raw = queryOf(c);
    const q = raw === null ? null : changesQuery.safeParse(raw);
    if (!slugShape.safeParse(slug).success) return notFound(c);
    if (!q?.success) return badRequest(c);
    const read = await data.changes.list(slug, {
      state: q.data.state,
      before: q.data.before,
      limit: q.data.limit,
    });
    return read === null ? notFound(c) : c.json(changesReply.parse(read));
  });

  api.get("/brains/:slug/changes/:id", async (c) => {
    const at = pathOf(c);
    const read = at === null ? null : await data.changes.read(at.slug, at.id, CHANGE_SET_EXAMPLES);
    return read === null ? notFound(c) : c.json(changeRead.parse(read));
  });

  api.get("/brains/:slug/changes/:id/lines", async (c) => {
    const at = pathOf(c);
    if (at === null) return notFound(c);
    const raw = queryOf(c);
    const q = raw === null ? null : changeLinesQuery.safeParse(raw);
    if (!q?.success) return badRequest(c);
    const read = await data.changes.lines(at.slug, at.id, q.data.after, q.data.limit);
    return read === null ? notFound(c) : c.json(changeLinesReply.parse(read));
  });

  api.post("/brains/:slug/changes/:id/approve", async (c) => {
    const at = pathOf(c);
    if (at === null) return notFound(c);
    const done = await data.changes.approve(at.slug, at.id, c.get("person").id);
    if ("refused" in done) return refusal(c, done.refused);
    return c.json(changeStarted.parse(done.ok), 202);
  });

  api.post("/brains/:slug/changes/:id/dismiss", async (c) => {
    const at = pathOf(c);
    if (at === null) return notFound(c);
    const done = await data.changes.dismiss(at.slug, at.id, c.get("person").id);
    if ("refused" in done) return refusal(c, done.refused);
    return c.json(changeDismissReply.parse(done.ok), 200);
  });

  api.post("/brains/:slug/changes/:id/undo", async (c) => {
    if (!mayMake(c.get("person").role, "removeFile")) return c.json({ error: "not_allowed" }, 403);
    const at = pathOf(c);
    if (at === null) return notFound(c);
    const done = await data.changes.undo(at.slug, at.id, c.get("person").id);
    if ("refused" in done) return refusal(c, done.refused);
    return c.json(changeStarted.parse(done.ok), 202);
  });

  api.post("/brains/:slug/files/:id/remove", async (c) => {
    if (!mayMake(c.get("person").role, "removeFile")) return c.json({ error: "not_allowed" }, 403);
    const at = pathOf(c);
    if (at === null) return notFound(c);
    const done = await data.changes.remove(at.slug, at.id, c.get("person").id);
    if ("refused" in done) return refusal(c, done.refused);
    return c.json(removeReply.parse(done.ok), 202);
  });

  // Yeniden ayır (B10C): the hint is an area code of the Brain's kind. Nothing is moved in place (data/file-actions.ts).
  api.post("/brains/:slug/files/:id/resort", small, async (c) => {
    const at = pathOf(c);
    if (at === null) return notFound(c);
    const body = resortBody.safeParse(await c.req.json().catch(() => undefined));
    if (!body.success) return badRequest(c);
    const done = await data.changes.resort(at.slug, at.id, c.get("person").id, body.data.hint);
    if ("refused" in done) return refusal(c, done.refused);
    if ("bad_request" in done.ok) return badRequest(c);
    return c.json(changeStarted.parse(done.ok), 202);
  });

  return api;
}
