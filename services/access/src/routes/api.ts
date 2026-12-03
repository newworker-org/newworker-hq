// The calls of docs/contracts/api.md, phase 1.
// Shapes are in packages/contracts/src/api.ts. Every refusal is { error: code }.

import {
  ANSWER_FILTERS,
  answersReply,
  type BrainState,
  brainReply,
  brainsReply,
  conversationsReply,
  countsReply,
  LIVE_CURSOR,
  liveReply,
  markBody,
  markReply,
  meReply,
  monthReply,
  newBrain,
  newBrainReply,
  pickBody,
  pickReply,
  signOutReply,
  slug as slugShape,
  todayReply,
  turnsReply,
} from "@hq/contracts";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { type SignedIn, signIn, signOut } from "../auth/sign-in.js";
import type { Data, LiveRow } from "../data/index.js";
import { monthWindow } from "../model/index.js";
import type { Platform } from "../platform/types.js";
import { slugFromName } from "../slug.js";

/** Where the screen goes after signing out when Cloudflare Access is in front: its own sign-out. */
export const ACCESS_SIGN_OUT = "/cdn-cgi/access/logout";

/** A JSON body larger than this is refused before it is read. */
const BODY_LIMIT_BYTES = 16 * 1024;

/** A list asks for 1 to 50 rows; 50 when it does not say. */
const LIMIT = z.coerce.number().int().min(1).max(50).default(50);
const MOMENT = z.iso.datetime({ offset: true });
const ID = z.guid();
/** A search asks with 2 to 200 characters. */
const SEARCH = z.string().trim().min(2).max(200);

/** One query value: missing is undefined; given twice is refused (null). */
function one(c: Context, name: string): string | undefined | null {
  const all = c.req.queries(name);
  if (all === undefined) return undefined;
  return all.length === 1 ? (all[0] ?? null) : null;
}

/** "before" and "limit" of a list, or null when either is wrong. */
function pageOf(c: Context): { before: Date | null; limit: number } | null {
  const before = one(c, "before");
  const limit = one(c, "limit");
  if (before === null || limit === null) return null;
  const at = before === undefined ? null : MOMENT.safeParse(before);
  const n = LIMIT.safeParse(limit);
  if ((at && !at.success) || !n.success) return null;
  return { before: at?.success ? new Date(at.data) : null, limit: n.data };
}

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

  api.get("/me", async (c) => {
    const { id, name, email, role } = c.get("person");
    const ownBrain = await data.ownBrain();
    return c.json(meReply.parse({ person: { id, name, email, role }, own_brain: ownBrain }));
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

  // The steps since the cursor, and the range behind it again when a step was saved late there
  // (src/data/live.ts says how).
  api.get("/live", async (c) => {
    const given = c.req.queries("after");
    if (given !== undefined && (given.length !== 1 || !LIVE_CURSOR.test(given[0] ?? ""))) {
      return c.json({ error: "bad_request" }, 400);
    }
    const { rows, cursor, reset } = await data.liveSteps(given?.[0] ?? null);
    return c.json(liveReply.parse({ steps: rows.map(liveStepOf), cursor, reset }));
  });

  // "bugün N satır": the day in Europe/Istanbul, and the steps written since it began.
  api.get("/live/today", async (c) =>
    c.json(todayReply.parse(await data.stepsToday(platform.clock.now()))),
  );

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

  // ---------- Phase 2: Ask and the frame (api.md; migration 0013) ----------
  // A slug or an id that cannot name a row answers 404, like one that names nothing.
  const notFound = (c: Context) => c.json({ error: "not_found" }, 404);
  const badRequest = (c: Context) => c.json({ error: "bad_request" }, 400);
  const viewerOf = (c: Context<SignedIn>) => {
    const person = c.get("person");
    return { id: person.id, admin: person.role === "founder" };
  };
  const slugOf = (c: Context) => {
    const slug = c.req.param("slug") ?? "";
    return slugShape.safeParse(slug).success ? slug : null;
  };

  api.get("/brains/:slug/counts", async (c) => {
    const slug = slugOf(c);
    const counts = slug === null ? null : await data.brainCounts(slug);
    if (counts === null) return notFound(c);
    return c.json(countsReply.parse(counts));
  });

  api.get("/brains/:slug/conversations", async (c) => {
    const slug = slugOf(c);
    if (slug === null) return notFound(c);
    const page = pageOf(c);
    if (page === null) return badRequest(c);
    const list = await data.conversations(slug, viewerOf(c), page);
    if (list === null) return notFound(c);
    return c.json(conversationsReply.parse(list));
  });

  api.get("/brains/:slug/conversations/:id/turns", async (c) => {
    const slug = slugOf(c);
    const id = c.req.param("id");
    if (slug === null || !ID.safeParse(id).success) return notFound(c);
    const page = pageOf(c);
    const before = one(c, "before_turn");
    const beforeTurn =
      before === undefined ? undefined : z.coerce.number().int().min(1).safeParse(before);
    if (page === null || one(c, "before") !== undefined || (beforeTurn && !beforeTurn.success)) {
      return badRequest(c);
    }
    const turns = await data.conversationTurns(slug, viewerOf(c), id, {
      beforeTurn: beforeTurn?.success ? beforeTurn.data : null,
      limit: page.limit,
    });
    if (turns === null || turns.kind === "not_found") return notFound(c);
    if (turns.kind === "not_allowed") return c.json({ error: "not_allowed" }, 403);
    const { kind: _kind, ...reply } = turns;
    return c.json(turnsReply.parse(reply));
  });

  // Search on question text, and the lists "Kaydedilenler", "İşaretli" and "Yorumlu". Turns only.
  api.get("/brains/:slug/answers", async (c) => {
    const slug = slugOf(c);
    if (slug === null) return notFound(c);
    const page = pageOf(c);
    const q = one(c, "q");
    const filter = one(c, "filter");
    const words = q === undefined || q === null ? null : SEARCH.safeParse(q);
    const which =
      filter === undefined || filter === null ? null : z.enum(ANSWER_FILTERS).safeParse(filter);
    if (page === null || q === null || filter === null || (words && !words.success)) {
      return badRequest(c);
    }
    if (which && !which.success) return badRequest(c);
    const found = await data.findTurns(slug, viewerOf(c), {
      q: words?.success ? words.data : null,
      filter: which?.success ? which.data : null,
      ...page,
    });
    if (found === null) return notFound(c);
    return c.json(answersReply.parse(found));
  });

  api.post("/brains/:slug/marks", small, async (c) => {
    const slug = slugOf(c);
    if (slug === null) return notFound(c);
    const asked = markBody.safeParse(await c.req.json().catch(() => undefined));
    if (!asked.success) return badRequest(c);
    const made = await data.addMark(slug, c.get("person").id, asked.data);
    if (made === null || made.kind === "not_found") return notFound(c);
    if (made.kind === "bad_request") return badRequest(c);
    return c.json(markReply.parse({ mark: made.mark }), made.kind === "added" ? 201 : 200);
  });

  api.post("/brains/:slug/marks/:mark_id/undo", async (c) => {
    const slug = slugOf(c);
    const markId = c.req.param("mark_id");
    if (slug === null || !ID.safeParse(markId).success) return notFound(c);
    const undone = await data.undoMark(slug, viewerOf(c), markId);
    if (undone === null || undone.kind === "not_found") return notFound(c);
    if (undone.kind === "not_allowed") return c.json({ error: "not_allowed" }, 403);
    return c.json(markReply.parse({ mark: undone.mark }), undone.kind === "undone" ? 201 : 200);
  });

  // A tap on a question back. It stores the choice only: no turn, no task, no money (F3-1).
  api.post("/brains/:slug/answers/:answer_id/pick", small, async (c) => {
    const slug = slugOf(c);
    const answerId = c.req.param("answer_id");
    if (slug === null || !ID.safeParse(answerId).success) return notFound(c);
    const asked = pickBody.safeParse(await c.req.json().catch(() => undefined));
    if (!asked.success) return badRequest(c);
    const tap = await data.pickChoice(slug, viewerOf(c), answerId, asked.data.n);
    if (tap === null || tap.kind === "not_found") return notFound(c);
    if (tap.kind === "not_allowed") return c.json({ error: "not_allowed" }, 403);
    if (tap.kind === "wrong_choice") return c.json({ error: "wrong_choice" }, 400);
    if (tap.kind === "already_tapped" || tap.kind === "not_a_question_back") {
      return c.json({ error: tap.kind }, 409);
    }
    return c.json(pickReply.parse({ ask_back: tap.ask_back }), 200);
  });

  api.all("*", (c) => c.json({ error: "not_found" }, 404));

  return api;
}
