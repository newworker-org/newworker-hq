// The calls of docs/contracts/api.md, phases 1 to 3.
// Shapes are in packages/contracts/src/api.ts. Every refusal is { error: code }.

import {
  ANSWER_FILTERS,
  answerReply,
  answersReply,
  askBody,
  askReply,
  type BrainState,
  brainReply,
  brainsReply,
  cardReply,
  companyCard,
  conversationsReply,
  countsReply,
  filesReply,
  LIVE_CURSOR,
  liveReply,
  MAX_UPLOAD_BYTES,
  mapReply,
  markBody,
  markReply,
  meReply,
  monthReply,
  moveBody,
  moveReply,
  newBrain,
  newBrainReply,
  phaseReply,
  pickBody,
  pickReply,
  researchBody,
  researchReply,
  signOutReply,
  slug as slugShape,
  startersReply,
  stepsReply,
  taskStarted,
  teamsReply,
  teamTasksReply,
  tickBody,
  tickReply,
  todayReply,
  turnsReply,
  uploadFields,
  uploadReply,
} from "@hq/contracts";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { seesMoney } from "../auth/money-role.js";
import { type SignedIn, signIn, signOut } from "../auth/sign-in.js";
import type { Data, LiveRow } from "../data/index.js";
import { trustedDate } from "../data/records.js";
import { TASK_FILTERS, taskLines } from "../data/teams.js";
import { withTurnRetry } from "../data/turn-retry.js";
import { MONTH_LOCK_WAIT_MS, monthWindow } from "../model/index.js";
import { usdToAtto } from "../model/price.js";
import { underNeverLoadNames } from "../never-load.js";
import type { Platform } from "../platform/types.js";
import { slugFromName } from "../slug.js";
import { startersOf } from "../starters.js";
import { rawKey } from "../storage-keys.js";
import { readLoopCard } from "../work/card.js";

export { isTurnTaken, withTurnRetry } from "../data/turn-retry.js";

/** The worker an Ask queues: the Answerer, and only it. */
const ASK_WORKER = "answerer";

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

  // ---------- C6: teams. A team is a file (config/teams.yaml); the calls count and list its tasks. ----------
  // Only founder and engineer see money (auth/money-role.ts): anyone else gets null in cost_usd.

  api.get("/teams", async (c) => {
    if (!platform.teams) return c.json({ error: "teams_not_loaded" }, 503);
    const counts = await data.teamCounts(
      platform.teams.map((t) => ({ key: t.key, workers: t.steps.map((s) => s.worker) })),
    );
    return c.json(
      teamsReply.parse({
        teams: platform.teams.map((t) => ({
          key: t.key,
          mark: t.mark,
          name: t.name,
          ...(counts.get(t.key) ?? { working: 0, waiting_for_person: 0, stopped: 0 }),
        })),
      }),
    );
  });

  api.get("/teams/:team/tasks", async (c) => {
    if (!platform.teams) return c.json({ error: "teams_not_loaded" }, 503);
    const team = platform.teams.find((t) => t.key === c.req.param("team"));
    if (!team) return c.json({ error: "not_found" }, 404);
    const page = pageOf(c);
    const state = one(c, "state");
    if (page === null || state === null || (state !== undefined && !TASK_FILTERS.includes(state))) {
      return c.json({ error: "bad_request" }, 400);
    }
    const { rows, next } = await data.teamTasks(
      team.steps.map((s) => s.worker),
      { ...page, state: state ?? null },
    );
    return c.json(teamTasksReply.parse(taskLines(rows, next, seesMoney(c.get("person").role))));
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

  // ---------- Phase 3: the Map and the frame (api.md; migration 0015) ----------
  api.get("/brains/:slug/map", async (c) => {
    const slug = slugOf(c);
    const map = slug === null ? null : await data.brainMap(slug);
    if (map === null) return notFound(c);
    return c.json(mapReply.parse(map));
  });

  // A stored card of the wrong shape answers card: null and goes to the log, never a 500:
  // the frame still opens, with the card empty.
  api.get("/brains/:slug/card", async (c) => {
    const slug = slugOf(c);
    const row = slug === null ? null : await data.brainCompanyCard(slug);
    if (row === null) return notFound(c);
    let card = null;
    if (row.card !== null) {
      const checked = companyCard.safeParse(row.card);
      if (checked.success) card = checked.data;
      else platform.log(`GET /api/brains/${slug}/card: the stored card has the wrong shape`);
    }
    return c.json(cardReply.parse({ phase: row.phase, card }));
  });

  // ---------- Phases (api.md, "Phases"; migration 0019) ----------
  api.get("/brains/:slug/phase", async (c) => {
    const slug = slugOf(c);
    const view = slug === null ? null : await data.phaseView(slug);
    if (view === null) return notFound(c);
    return c.json(phaseReply.parse(view));
  });

  api.post("/brains/:slug/phase/ticks", small, async (c) => {
    const slug = slugOf(c);
    if (slug === null) return notFound(c);
    const asked = tickBody.safeParse(await c.req.json().catch(() => undefined));
    if (!asked.success) return badRequest(c);
    const done = await data.tickItem(slug, c.get("person").id, asked.data);
    if (done === "not_found") return notFound(c);
    if (done === "archived") return c.json({ error: "brain_archived" }, 409);
    return c.json(tickReply.parse(done));
  });

  api.post("/brains/:slug/phase/move", small, async (c) => {
    const slug = slugOf(c);
    if (slug === null) return notFound(c);
    const asked = moveBody.safeParse(await c.req.json().catch(() => undefined));
    if (!asked.success) return badRequest(c);
    const done = await data.movePhase(slug, c.get("person").id, asked.data);
    if (done === "not_found") return notFound(c);
    if (done === "archived") return c.json({ error: "brain_archived" }, 409);
    if (done === "same") return badRequest(c);
    return c.json(moveReply.parse(done));
  });

  // ---------- Upload from the screen (api.md, "Upload from the screen"; C2) ----------
  // One file per call: the same Keep step as "pnpm file:keep" (data.keepFile), with the bytes
  // hashed here instead of read from a folder. Room for the file and the small fields around it.
  const bigUpload = bodyLimit({
    maxSize: MAX_UPLOAD_BYTES + 256 * 1024,
    onError: (c) => c.json({ error: "too_large" }, 413),
  });

  api.post("/brains/:slug/files", bigUpload, async (c) => {
    const slug = slugOf(c);
    const brain = slug === null ? null : await data.brainBySlug(slug);
    if (brain === null) return notFound(c);
    if (brain.state === "archived") return c.json({ error: "brain_archived" }, 409);
    let form: FormData;
    try {
      form = await c.req.formData();
    } catch {
      return badRequest(c);
    }
    const file = form.get("file");
    if (!(file instanceof File)) return badRequest(c);
    if (file.size > MAX_UPLOAD_BYTES) return c.json({ error: "too_large" }, 413);
    if (form.getAll("file").length !== 1) return badRequest(c);
    // The raw text must be whole digits: a missing or odd value is refused, not read as 0 or NaN.
    const rawModified = form.get("last_modified");
    if (typeof rawModified !== "string" || !/^\d+$/.test(rawModified)) return badRequest(c);
    const fields = uploadFields.safeParse({
      batch_id: form.get("batch_id"),
      path: form.get("path") ?? "",
      last_modified: Number(rawModified),
      doc_kind: form.get("doc_kind") ?? undefined,
    });
    if (!fields.success) return badRequest(c);
    const name = file.name.split(/[\\/]/).pop() ?? "";
    if (name === "" || name.length > 255) return badRequest(c);
    // A NUL or another control letter cannot be kept (the database refuses NUL): 400, never a 500.
    const control = (text: string) =>
      Array.from(text).some((ch) => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127);
    if (control(name) || control(fields.data.path)) return badRequest(c);
    const path = fields.data.path.replace(/^[\\/]+|[\\/]+$/g, "").replace(/\\/g, "/");
    // Hidden names (a dot at the start) are not filtered here: the person chose the files on the
    // screen, and the command line's filter is for a walk of a whole folder. The exam's folders are
    // never loaded, also under a dropped folder (E6).
    const parts = path === "" ? [] : path.split("/");
    if (parts.some((part) => part === "" || part === "." || part === "..")) return badRequest(c);
    const listed = underNeverLoadNames([...parts, name], platform.neverLoad);
    if (listed !== null) {
      return c.json(
        { error: "bad_request", message: `"${listed}" is never loaded into a Brain` },
        400,
      );
    }
    // The file is read twice as a stream, never copied whole again: once to hash, once into storage.
    const sha256 = await platform.crypto.sha256Stream(file.stream());
    if ((await data.seenBefore(brain.id, sha256)) !== null) {
      return c.json(uploadReply.parse({ skipped: "seen" }), 200);
    }
    const storageKey = rawKey(brain.id, sha256);
    await platform.files.put(storageKey, file.stream(), file.size);
    const fileDate = trustedDate(new Date(fields.data.last_modified), platform.clock.now());
    if (!fileDate)
      platform.log(`upload: no usable date for "${name}" in Brain ${brain.slug}, left empty`);
    const kept = await data.keepFile({
      brainId: brain.id,
      name,
      path: path === "" ? null : path,
      bytes: file.size,
      sha256,
      storageKey,
      batchId: fields.data.batch_id,
      fileDate,
      docKind: fields.data.doc_kind,
      createdBy: c.get("person").id,
    });
    if (!kept.kept) return c.json(uploadReply.parse({ skipped: "seen" }), 200);
    return c.json(uploadReply.parse({ id: kept.recordId, state: "received" }), 201);
  });

  api.get("/brains/:slug/files", async (c) => {
    const slug = slugOf(c);
    const brain = slug === null ? null : await data.brainBySlug(slug);
    if (brain === null) return notFound(c);
    const batch = one(c, "batch");
    if (typeof batch !== "string" || !ID.safeParse(batch).success) return badRequest(c);
    return c.json(filesReply.parse({ files: await data.batchFiles(brain.id, batch) }));
  });

  // ---------- asking (the engine side; brief w2b3b) ----------

  /**
   * Why no question can be queued now, as a refusal, or null. 503 model_down: no runner (no model key here), or
   * no current Answerer card. 429 budget_reached: the month's money spent and held is at its cap, or the open
   * named run is full. The money wrapper checks every call again; this only keeps a question from waiting on a
   * cap that is spent already.
   */
  const askRefusal = async (): Promise<
    | { error: "model_down"; status: 503 }
    | { error: "budget_reached"; status: 429 }
    | { budgetUsd: string }
  > => {
    if (!platform.asks) return { error: "model_down", status: 503 };
    const row = await data.currentCard(ASK_WORKER);
    if (!row) return { error: "model_down", status: 503 };
    let budgetUsd: string;
    try {
      budgetUsd = String(readLoopCard(ASK_WORKER, row.card, row.n).budgetUsd ?? "0");
    } catch {
      return { error: "model_down", status: 503 };
    }
    const month = await data.monthSpend(monthWindow(platform.clock.now()));
    if (
      month.monthCapUsd !== null &&
      usdToAtto(month.month, "up") >= usdToAtto(month.monthCapUsd, "down")
    ) {
      return { error: "budget_reached", status: 429 };
    }
    const run = await data.openRun();
    if (
      run !== null &&
      (run.full ||
        usdToAtto(run.spentUsd, "up") + usdToAtto(run.heldUsd, "up") >=
          usdToAtto(run.capUsd, "down"))
    ) {
      return { error: "budget_reached", status: 429 };
    }
    return { budgetUsd };
  };

  // A question: a turn and the Answerer's task, then the runner runs it. The reply does not wait for the answer.
  api.post("/brains/:slug/ask", small, async (c) => {
    const slug = slugOf(c);
    if (slug === null) return notFound(c);
    const asked = askBody.safeParse(await c.req.json().catch(() => undefined));
    if (!asked.success) return badRequest(c);
    if ((await data.brainBySlug(slug)) === null) return notFound(c);
    const room = await askRefusal();
    if ("error" in room) return c.json({ error: room.error }, room.status);
    const queued = await withTurnRetry(() =>
      data.queueTurn(slug, {
        question: asked.data.question,
        personId: c.get("person").id,
        conversationId: asked.data.conversation_id ?? null,
        budgetUsd: room.budgetUsd,
      }),
    );
    // Two turns took the same number twice in a row. The contract has no code of its own for it
    // (call: server_error with 409, reported); the screen keeps the typed text, as for any refusal.
    if (queued === "turn_taken") return c.json({ error: "server_error" }, 409);
    if (queued === null || queued.kind === "not_found") return notFound(c);
    if (queued.kind === "not_allowed") return c.json({ error: "not_allowed" }, 403);
    // Not awaited: the runner logs its own end, and a failure ends the task, never the reply.
    void platform.asks?.start(queued.task_id);
    const { kind: _kind, ...reply } = queued;
    return c.json(askReply.parse(reply), 202);
  });

  // ---------- C5: research rounds (api.md, "Research rounds (C5)") ----------
  // A note may be up to 20,000 characters: more than the small limit of the other calls.
  const researchBodyLimit = bodyLimit({
    maxSize: 128 * 1024,
    onError: (c) => c.json({ error: "bad_request" }, 400),
  });

  // Starts a round: the note, the card fields and the round's task, with the depth's cap as its
  // budget. The runner (pnpm work:run) takes the task. The reply does not wait for anything.
  api.post("/brains/:slug/research", researchBodyLimit, async (c) => {
    const slug = slugOf(c);
    if (slug === null) return notFound(c);
    const asked = researchBody.safeParse(await c.req.json().catch(() => undefined));
    if (!asked.success) return badRequest(c);
    const started = await data.startRound(slug, {
      body: asked.data,
      personId: c.get("person").id,
      month: monthWindow(platform.clock.now()),
      lockWaitMs: MONTH_LOCK_WAIT_MS,
    });
    if (started.kind === "not_found") return notFound(c);
    if (started.kind === "archived") return c.json({ error: "brain_archived" }, 409);
    if (started.kind === "no_room") return c.json({ error: "budget_reached" }, 429);
    if (started.kind === "card_unreadable") {
      return c.json(
        {
          error: "card_unreadable",
          reason: "the Brain's card does not read as a company card; it was left as it is",
        },
        409,
      );
    }
    return c.json(taskStarted.parse({ task_id: started.taskId }), 202);
  });

  // The Brain's newest rounds. The counts are the newest "checked" step's: nothing is counted here.
  api.get("/brains/:slug/research", async (c) => {
    const slug = slugOf(c);
    const rounds = slug === null ? null : await data.listRounds(slug);
    if (rounds === null) return notFound(c);
    const money = seesMoney(c.get("person").role);
    return c.json(
      researchReply.parse({
        rounds: rounds.map((r) => ({
          task_id: r.taskId,
          depth: r.depth,
          state: r.state,
          started_at: r.startedAt.toISOString(),
          questions_asked: r.asked,
          questions_answered: r.answered,
          pages_read: r.pagesRead,
          new_claims: r.newClaims,
          gaps_left: r.gapsLeft,
          make_deck: r.makeDeck,
          cost_usd: money ? Number(r.costUsd) : null,
        })),
      }),
    );
  });

  api.get("/brains/:slug/answers/:answer_id", async (c) => {
    const slug = slugOf(c);
    const answerId = c.req.param("answer_id");
    if (slug === null || !ID.safeParse(answerId).success) return notFound(c);
    const read = await data.answerOf(slug, viewerOf(c), answerId);
    if (read === null || read.kind === "not_found") return notFound(c);
    if (read.kind === "not_allowed") return c.json({ error: "not_allowed" }, 403);
    return c.json(answerReply.parse({ answer: read.answer }));
  });

  api.get("/brains/:slug/tasks/:task_id/steps", async (c) => {
    const slug = slugOf(c);
    const taskId = c.req.param("task_id");
    if (slug === null || !ID.safeParse(taskId).success) return notFound(c);
    const after = one(c, "after");
    const n =
      after === undefined
        ? { success: true as const, data: 0 }
        : z
            .string()
            .regex(/^\d{1,9}$/)
            .transform(Number)
            .safeParse(after);
    if (after === null || !n.success) return badRequest(c);
    const read = await data.askSteps(slug, taskId, n.data);
    if (read === null || read === undefined) return notFound(c);
    return c.json(stepsReply.parse(read));
  });

  api.get("/brains/:slug/starters", async (c) => {
    const slug = slugOf(c);
    const read = slug === null ? null : await data.starterPicks(slug);
    if (read === null) return notFound(c);
    return c.json(startersReply.parse({ starters: startersOf(read.picks), empty: read.empty }));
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

  // A tap on a question back. The route stores the choice only: no turn, no task, no money (F3-1).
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
    // With tap_next_turn on (config/ask.yaml) the runner adds the next turn now. Off: nothing more than the tap.
    // Not awaited: the runner logs its own end, and a failure never changes the tap's reply.
    const tapped = platform.asks?.tapped;
    if (tapped) {
      const brain = await data.brainBySlug(slug);
      if (brain) void tapped.call(platform.asks, brain.id, answerId);
    }
    return c.json(pickReply.parse({ ask_back: tap.ask_back }), 200);
  });

  api.all("*", (c) => c.json({ error: "not_found" }, 404));

  return api;
}
