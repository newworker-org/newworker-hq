// Reports and groups (api.md, "Reports (C4)" and "Groups"). Every path starts /brains/:slug/.
// POST reports is the ask (B6B mounts it now that the reporter writes the three scopes).
// GET reports with no query is Raporlar (P.1): every whole-Brain report with its number and kind. A customer (or
// Onlar) gets it without "Bizim görüşümüz", and no scoped read (auth/face.ts).

import {
  groupsReply,
  reportAsk,
  reportListReply,
  reportReply,
  reportsReply,
  slug as slugShape,
  taskStarted,
} from "@hq/contracts";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { viewOf } from "../auth/face.js";
import type { SignedIn } from "../auth/sign-in.js";
import type { Data } from "../data/index.js";
import { MONTH_LOCK_WAIT_MS, monthWindow } from "../model/index.js";
import type { Platform } from "../platform/types.js";
import { reportPdfKey } from "../storage-keys.js";

const ID = z.guid();
/** A report prints to a few pages; a kept file bigger than this is not one of ours. */
const PDF_MAX_BYTES = 20 * 1024 * 1024;
const BODY_LIMIT_BYTES = 16 * 1024;
const readQuery = z.object({
  scope: z.enum(["brain", "group", "thing"]),
  key: z.string().max(200).optional(),
});

export function reportRoutes(platform: Platform, data: Data) {
  const api = new Hono<SignedIn>();
  const small = bodyLimit({
    maxSize: BODY_LIMIT_BYTES,
    onError: (c) => c.json({ error: "bad_request" }, 400),
  });
  const notFound = (c: Context) => c.json({ error: "not_found" }, 404);
  const badRequest = (c: Context) => c.json({ error: "bad_request" }, 400);
  const slugOf = (c: Context) => {
    const slug = c.req.param("slug") ?? "";
    return slugShape.safeParse(slug).success ? slug : null;
  };

  api.get("/brains/:slug/reports", async (c) => {
    const slug = slugOf(c);
    if (slug === null) return notFound(c);
    const queries = Object.entries(c.req.queries());
    const view = viewOf(c);
    if (queries.length === 0) {
      const all = await data.reports.all(slug, view);
      if (all === null) return notFound(c);
      return c.json(reportListReply.parse(all));
    }
    // One scope's editions are ours: a customer opens a report only from Raporlar.
    if (view !== null) return notFound(c);
    const once: Record<string, string> = {};
    for (const [name, values] of queries) {
      if (values.length !== 1) return badRequest(c);
      once[name] = values[0] as string;
    }
    const asked = readQuery.safeParse(once);
    if (!asked.success) return badRequest(c);
    const found = await data.reports.list(slug, asked.data.scope, asked.data.key);
    if (found === "bad") return badRequest(c);
    if (found === null) return notFound(c);
    if (found.unreadable !== null) {
      platform.log(`report ${found.unreadable} has a body that does not read; latest is null`);
    }
    return c.json(reportsReply.parse({ latest: found.latest, editions: found.editions }));
  });

  api.get("/brains/:slug/reports/:id", async (c) => {
    const slug = slugOf(c);
    const id = c.req.param("id") ?? "";
    if (slug === null || !ID.safeParse(id).success) return notFound(c);
    const found = await data.reports.byId(slug, id, viewOf(c));
    if (found === null) return notFound(c);
    if (found.report === null) {
      platform.log(`report ${id} has a body that does not read`);
      return notFound(c);
    }
    return c.json(reportReply.parse({ report: found.report }));
  });

  // P.3: a report's printed file. Ours for us; for a customer (or Onlar) the one printed from what they read, and only
  // for a report their list holds. The worker loop prints it (work/print.ts); until it is kept: 409 not_ready.
  api.get("/brains/:slug/reports/:id/pdf", async (c) => {
    const slug = slugOf(c);
    const id = (c.req.param("id") ?? "").toLowerCase();
    if (slug === null || !ID.safeParse(id).success) return notFound(c);
    const view = viewOf(c);
    const found = await data.reports.byId(slug, id, view);
    const report = found?.report;
    if (!found || !report || report.scope !== "brain" || !report.frozen) return notFound(c);
    if (view !== null && report.kind !== "guest" && report.kind !== "first") return notFound(c);
    const key = reportPdfKey(found.brainId, id, view === null ? "our" : "their");
    const size = await platform.files.size(key);
    if (size === null || size > PDF_MAX_BYTES || platform.files.read === undefined) {
      return c.json({ error: "not_ready" }, 409);
    }
    const bytes = await platform.files.read(key, PDF_MAX_BYTES);
    if (bytes === null) return c.json({ error: "not_ready" }, 409);
    const name = report.number ? `R-${String(report.number).padStart(4, "0")}.pdf` : "rapor.pdf";
    return new Response(bytes, {
      status: 200,
      headers: {
        "content-type": "application/pdf",
        "content-length": String(bytes.byteLength),
        "content-disposition": `attachment; filename="${name}"`,
        "cache-control": "private, no-store",
        "x-content-type-options": "nosniff",
      },
    });
  });

  api.post("/brains/:slug/reports", small, async (c) => {
    const slug = slugOf(c);
    if (slug === null) return notFound(c);
    const asked = reportAsk.safeParse(await c.req.json().catch(() => undefined));
    if (!asked.success) return badRequest(c);
    const started = await data.reports.ask(slug, {
      scope: asked.data.scope,
      key: asked.data.key,
      personId: c.get("person").id,
      month: monthWindow(platform.clock.now()),
      lockWaitMs: MONTH_LOCK_WAIT_MS,
    });
    if (started.kind === "bad") return badRequest(c);
    if (started.kind === "not_found") return notFound(c);
    if (started.kind === "archived") return c.json({ error: "brain_archived" }, 409);
    if (started.kind === "no_room") return c.json({ error: "budget_reached" }, 429);
    return c.json(taskStarted.parse({ task_id: started.taskId }), 202);
  });

  api.get("/brains/:slug/groups", async (c) => {
    const slug = slugOf(c);
    const groups = slug === null ? null : await data.reports.groups(slug);
    if (groups === null) return notFound(c);
    return c.json(groupsReply.parse({ groups }));
  });

  return api;
}
