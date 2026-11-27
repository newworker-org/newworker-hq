// The calls of docs/contracts/api.md, phase 1, except Live (task A1b).
// Shapes are in packages/contracts/src/api.ts. Every refusal is { error: code }.

import {
  type BrainState,
  brainReply,
  brainsReply,
  meReply,
  newBrain,
  newBrainReply,
  signOutReply,
  slug as slugShape,
} from "@hq/contracts";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { type SignedIn, signIn, signOut } from "../auth/sign-in.js";
import type { Data } from "../data/index.js";
import type { Platform } from "../platform/types.js";
import { slugFromName } from "../slug.js";

/** Where the screen goes after signing out when Cloudflare Access is in front: its own sign-out. */
export const ACCESS_SIGN_OUT = "/cdn-cgi/access/logout";

/** A JSON body larger than this is refused before it is read. */
const BODY_LIMIT_BYTES = 16 * 1024;

export function apiRoutes(platform: Platform, data: Data) {
  const api = new Hono<SignedIn>();

  api.get("/health", (c) => c.json({ ok: true }));

  // No sign-in needed: a browser without a session can always sign out.
  api.post("/sign-out", async (c) => {
    await signOut(c, platform, data);
    return c.json(signOutReply.parse({ next: platform.settings.access ? ACCESS_SIGN_OUT : null }));
  });

  // Everything below needs a person.
  api.use("*", signIn(platform, data));

  api.get("/me", (c) => {
    const { id, name, email, role } = c.get("person");
    return c.json(meReply.parse({ person: { id, name, email, role } }));
  });

  api.get("/brains", async (c) => c.json(brainsReply.parse({ brains: await data.brainCards() })));

  api.get("/brains/:slug", async (c) => {
    const slug = c.req.param("slug");
    if (!slugShape.safeParse(slug).success) return c.json({ error: "not_found" }, 404);
    const page = await data.brainPage(slug);
    if (!page) return c.json({ error: "not_found" }, 404);
    return c.json(brainReply.parse(page));
  });

  const small = bodyLimit({
    maxSize: BODY_LIMIT_BYTES,
    onError: (c) => c.json({ error: "bad_request" }, 400),
  });

  api.post("/brains", small, async (c) => {
    const body: unknown = await c.req.json().catch(() => undefined);
    const asked = newBrain.safeParse(body);
    if (!asked.success) return c.json({ error: "bad_request" }, 400);
    const { name, kind, sector } = asked.data;
    // "ours" is the state of our own Brain, and there is only one of those.
    if (asked.data.state === "ours") return c.json({ error: "bad_request" }, 400);
    const slug = slugFromName(name);
    if (!slugShape.safeParse(slug).success) return c.json({ error: "bad_request" }, 400);
    const state: BrainState = asked.data.state ?? (kind === "sector" ? "sector" : "target");
    const made = await data.makeBrain({
      slug,
      name,
      kind,
      state,
      sector: sector ?? null,
      madeBy: c.get("person").id,
    });
    if (made === "slug_taken") return c.json({ error: "slug_taken" }, 409);
    return c.json(newBrainReply.parse({ brain: made }), 201);
  });

  api.all("*", (c) => c.json({ error: "not_found" }, 404));

  return api;
}
