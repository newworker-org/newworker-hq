// A Brain's own sections (api.md, "A Brain's sections"; 0039). GET reads them; PATCH and reset are for newworker's own
// people, the roles founder and engineer. They write a name and a colour; a definition only through a re-sort (S3.3). The shapes are in packages/contracts (api.ts).

import {
  brainSectionBody,
  brainSectionReply,
  brainSectionsReply,
  slug as slugShape,
} from "@hq/contracts";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { SignedIn } from "../auth/sign-in.js";
import type { Data } from "../data/index.js";
import type { Platform } from "../platform/types.js";

/** A section letter: one capital. Anything else names no section. */
const CODE = /^[A-Z]$/;

export function sectionRoutes(_platform: Platform, data: Data) {
  const api = new Hono<SignedIn>();
  const small = bodyLimit({
    maxSize: 8 * 1024,
    onError: (c) => c.json({ error: "bad_request" }, 400),
  });
  const mayEdit = (role: string) => role === "founder" || role === "engineer";

  api.get("/brains/:slug/sections", async (c) => {
    if (!slugShape.safeParse(c.req.param("slug")).success) {
      return c.json({ error: "not_found" }, 404);
    }
    const view = await data.sections.list(c.req.param("slug"));
    if (view === null) return c.json({ error: "not_found" }, 404);
    return c.json(brainSectionsReply.parse(view));
  });

  api.patch("/brains/:slug/sections/:code", small, async (c) => {
    if (!slugShape.safeParse(c.req.param("slug")).success || !CODE.test(c.req.param("code"))) {
      return c.json({ error: "not_found" }, 404);
    }
    if (!mayEdit(c.get("person").role)) return c.json({ error: "not_allowed" }, 403);
    const body = brainSectionBody.safeParse(await c.req.json().catch(() => undefined));
    if (!body.success) return c.json({ error: "bad_request" }, 400);
    // A definition is the Reader's wording: it goes live only through a re-sort's Önizle and Uygula (S3.3).
    if ("definition" in body.data) return c.json({ error: "use_resection" }, 409);
    const done = await data.sections.set(
      c.req.param("slug"),
      c.req.param("code"),
      body.data,
      c.get("person").id,
    );
    if (done === "not_found") return c.json({ error: "not_found" }, 404);
    if (done === "brain_archived") return c.json({ error: "brain_archived" }, 409);
    return c.json(brainSectionReply.parse(done));
  });

  api.post("/brains/:slug/sections/:code/reset", async (c) => {
    if (!slugShape.safeParse(c.req.param("slug")).success || !CODE.test(c.req.param("code"))) {
      return c.json({ error: "not_found" }, 404);
    }
    if (!mayEdit(c.get("person").role)) return c.json({ error: "not_allowed" }, 403);
    const done = await data.sections.reset(
      c.req.param("slug"),
      c.req.param("code"),
      c.get("person").id,
    );
    if (done === "not_found") return c.json({ error: "not_found" }, 404);
    if (done === "brain_archived") return c.json({ error: "brain_archived" }, 409);
    return c.json(brainSectionReply.parse(done));
  });

  return api;
}
