// The calls of docs/contracts/api.md, phase 1.
// Shapes are in packages/contracts/src/api.ts. Every refusal is { error: code }.

import {
  type BrainState,
  brainReply,
  brainsReply,
  liveReply,
  meReply,
  monthReply,
  newBrain,
  newBrainReply,
  signOutReply,
  slug as slugShape,
} from "@hq/contracts";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { type SignedIn, signIn, signOut } from "../auth/sign-in.js";
import type { Data, LiveRow } from "../data/index.js";
import { monthWindow } from "../model/index.js";
import type { Platform } from "../platform/types.js";
import { slugFromName } from "../slug.js";

/** Where the screen goes after signing out when Cloudflare Access is in front: its own sign-out. */
export const ACCESS_SIGN_OUT = "/cdn-cgi/access/logout";

/** A JSON body larger than this is refused before it is read. */
const BODY_LIMIT_BYTES = 16 * 1024;

/** A cursor is a step's number as the service sent it: digits only, and it fits in a bigint. */
const CURSOR = /^[0-9]{1,18}$/;

/** One step for the screen: numbers as numbers, the moment as text. "message" is not in a row. */
function liveStepOf(row: LiveRow) {
  return {
    seq: Number(row.seq),
    task_id: row.task_id,
    n: row.n,
    brain_id: row.brain_id,
    worker: row.worker,
    worker_version: row.worker_version,
    kind: row.kind,
    verb: row.verb,
    target: row.target,
    state: row.state,
    model: row.model,
    tokens_in: row.tokens_in,
    tokens_out: row.tokens_out,
    tokens_cache_read: row.tokens_cache_read,
    tokens_cache_write: row.tokens_cache_write,
    tokens_cache_write_1h: row.tokens_cache_write_1h,
    cost_usd: Number(row.cost_usd),
    ms: row.ms,
    claims: row.claims,
    error: row.error,
    at: row.at.toISOString(),
    brain_slug: row.brain_slug,
    brain_name: row.brain_name,
  };
}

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

  // The steps since the cursor, and a short way behind it (src/data/live.ts says how far).
  api.get("/live", async (c) => {
    const given = c.req.queries("after");
    if (given !== undefined && (given.length !== 1 || !CURSOR.test(given[0] ?? ""))) {
      return c.json({ error: "bad_request" }, 400);
    }
    const { rows, cursor } = await data.liveSteps(given?.[0] ?? null);
    return c.json(liveReply.parse({ steps: rows.map(liveStepOf), cursor }));
  });

  // The month's money for the top bar, in the window the money wrapper counts its caps in.
  api.get("/month", async (c) => {
    const window = monthWindow(platform.clock.now());
    const { spentUsd, capUsd } = await data.monthMoney(window);
    return c.json(
      monthReply.parse({
        month: window.from.toISOString().slice(0, 7),
        spent_usd: Number(spentUsd),
        cap_usd: capUsd === null ? null : Number(capUsd),
      }),
    );
  });

  api.all("*", (c) => c.json({ error: "not_found" }, 404));

  return api;
}
