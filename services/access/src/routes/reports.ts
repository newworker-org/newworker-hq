// Reports and groups (api.md, "Reports (C4)" and "Groups"). Every path starts /brains/:slug/.
// POST reports is not here: the contract has no answer for "this scope cannot be written yet" and the writer is B6B's.
// The ask is `data.reports.ask`; B6B mounts the route when its handler writes.

import {
  groupsReply,
  reportReply,
  reportsReply,
  slug as slugShape,
} from "@hq/contracts";
import { type Context, Hono } from "hono";
import { z } from "zod";
import type { SignedIn } from "../auth/sign-in.js";
import type { Data } from "../data/index.js";
import type { Platform } from "../platform/types.js";

const ID = z.guid();
const readQuery = z.object({
  scope: z.enum(["brain", "group", "thing"]),
  key: z.string().max(200).optional(),
});

export function reportRoutes(platform: Platform, data: Data) {
  const api = new Hono<SignedIn>();
  const notFound = (c: Context) => c.json({ error: "not_found" }, 404);
  const badRequest = (c: Context) => c.json({ error: "bad_request" }, 400);
  const slugOf = (c: Context) => {
    const slug = c.req.param("slug") ?? "";
    return slugShape.safeParse(slug).success ? slug : null;
  };

  api.get("/brains/:slug/reports", async (c) => {
    const slug = slugOf(c);
    if (slug === null) return notFound(c);
    const once: Record<string, string> = {};
    for (const [name, values] of Object.entries(c.req.queries())) {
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
    const found = await data.reports.byId(slug, id);
    if (found === null) return notFound(c);
    if (found.report === null) {
      platform.log(`report ${id} has a body that does not read`);
      return notFound(c);
    }
    return c.json(reportReply.parse({ report: found.report }));
  });

  api.get("/brains/:slug/groups", async (c) => {
    const slug = slugOf(c);
    const groups = slug === null ? null : await data.reports.groups(slug);
    if (groups === null) return notFound(c);
    return c.json(groupsReply.parse({ groups }));
  });

  return api;
}
