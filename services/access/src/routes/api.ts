// The calls of docs/contracts/api.md, phases 1 to 3.
// Shapes are in packages/contracts/src/api.ts. Every refusal is { error: code }.

import {
  ANSWER_FILTERS,
  answerReply,
  answersReply,
  askBody,
  askReply,
  type BrainState,
  batchBody,
  batchesQuery,
  batchesReply,
  batchRead,
  batchReply,
  batchThingsReply,
  brainReply,
  brainsReply,
  brainTeamsReply,
  cardReply,
  companyCard,
  conversationsReply,
  countsReply,
  filesQuery,
  filesReply,
  gradesQuery,
  gradesReply,
  identityBody,
  identityReply,
  isClosedLife,
  LIVE_CURSOR,
  liveReply,
  MAX_FILE_BYTES,
  MAX_UPLOAD_BYTES,
  mapQuery,
  mapReply,
  markBody,
  markReply,
  meReply,
  monthReply,
  moveBody,
  moveReply,
  newBrain,
  newBrainReply,
  PARTS_MISSING_LISTED,
  partParams,
  partReply,
  partsMissing,
  phaseReply,
  pickBody,
  pickReply,
  REASON_CODES,
  RESEARCH_DEPTHS,
  recentBatchesQuery,
  recentBatchesReply,
  researchBody,
  researchPlanReply,
  researchReply,
  roundLiveReply,
  seenBody,
  seenReply,
  signOutReply,
  sinceYesterdayReply,
  slug as slugShape,
  startersReply,
  stepsReply,
  storageLevel,
  storageReply,
  suggestionsReply,
  TEAM_KEY,
  taskStarted,
  teamJobsReply,
  teamOutputsReply,
  teamPauseBody,
  teamPauseReply,
  teamsReply,
  teamTasksReply,
  tickBody,
  tickReply,
  todayReply,
  turnsReply,
  UPLOAD_ABORT_DAYS,
  UPLOAD_PART_BYTES,
  UPLOAD_RATE_DAYS,
  uploadFields,
  uploadFinishReply,
  uploadGetReply,
  uploadRatesReply,
  uploadReply,
  uploadStartBody,
  uploadStartReply,
} from "@hq/contracts";
import { type Context, Hono, type MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { face, hideOf, moneyOf } from "../auth/face.js";
import { mayMake } from "../auth/roles.js";
import { type SignedIn, signIn, signOut } from "../auth/sign-in.js";
import { ChangeRefusal } from "../data/changes.js";
import type { Data, LiveRow } from "../data/index.js";
import { trustedDate } from "../data/records.js";
import { isRoundCursor } from "../data/round-live.js";
import { TASK_FILTERS, taskLines } from "../data/teams.js";
import { withTurnRetry } from "../data/turn-retry.js";
import { settledOf, uploadRates, viewOf } from "../data/uploads.js";
import { identify } from "../identity/door.js";
import { identitySearch } from "../identity/search.js";
import { brainMonthOf, MONTH_LOCK_WAIT_MS, monthWindow } from "../model/index.js";
import { usdToAtto } from "../model/price.js";
import { underNeverLoadNames } from "../never-load.js";
import { type Platform, WrongLength } from "../platform/types.js";
import { slugFromName } from "../slug.js";
import { startersOf } from "../starters.js";
import { rawKey, upKey } from "../storage-keys.js";
import { type TeamStep, teamOfBrain } from "../teams.js";
import { readLoopCard } from "../work/card.js";
import { numberFacts, withScopeAndDate } from "../work/card-numbers.js";
import { archiveRoutes } from "./archive.js";
import { cardRoutes } from "./card.js";
import { caseWays } from "./cases.js";
import { changeRoutes } from "./changes.js";
import { copyRoutes } from "./copies.js";
import { dangerRoutes } from "./danger.js";
import { historyRoutes } from "./history.js";
import { hubOursRoutes } from "./hub-ours.js";
import { invitationRoutes } from "./invitations.js";
import { jobRoutes, jobView } from "./jobs.js";
import { linkRoutes } from "./links.js";
import { lookRoutes, lookStep } from "./looks.js";
import { mergeRoutes } from "./merges.js";
import { packageRoutes } from "./package.js";
import { privacyRoutes } from "./privacy.js";
import { queueRoutes } from "./queue.js";
import { reportRoutes } from "./reports.js";
import { resectionRoutes } from "./resections.js";
import { rulesRoutes } from "./rules.js";
import { sectionRoutes } from "./sections.js";
import { shareRoutes } from "./share.js";
import { sheetRoutes } from "./sheets.js";
import { subgroupRoutes } from "./subgroups.js";
import { workerRoutes } from "./workers.js";

/**
 * Contract line F3.6: `today.usd` only for a role that sees money; the route nulls it, not the screen. No role through
 * our door lacks money today (founder and engineer both see it), so this is a belt: test/no-money.test.ts pins it.
 */
export const noMoney = <T extends { today?: { jobs: number; usd: number | null } }>(
  c: T,
  money: boolean,
): T => (money || !c.today ? c : { ...c, today: { ...c.today, usd: null } });

export { isTurnTaken, withTurnRetry } from "../data/turn-retry.js";

/** The worker an Ask queues: the Answerer, and only it. */
const ASK_WORKER = "answerer";

/** Where the screen goes after signing out when Cloudflare Access is in front: its own sign-out. */
export const ACCESS_SIGN_OUT = "/cdn-cgi/access/logout";

/** A JSON body larger than this is refused before it is read. */
const BODY_LIMIT_BYTES = 16 * 1024;

/** A list asks for 1 to 50 rows; 50 when it does not say. */
const LIMIT = z.coerce.number().int().min(1).max(50).default(50);
const DAYS = z.coerce.number().int().min(1).max(90).default(30);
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
/** A2-R1: a step of a team's flow as the screen reads it (contract teamStepView). */
function stepView(s: TeamStep) {
  return {
    id: s.id,
    worker: s.worker,
    planned: s.planned === true,
    service: s.service ?? null,
    next:
      s.next === undefined
        ? null
        : typeof s.next === "string"
          ? { to: s.next, when: null }
          : { to: s.next.to, when: s.next.when },
    loop: s.loop ?? null,
    branch: s.branch ?? null,
    gate: s.gate ?? null,
    // Contract line F7.3: the agent's name and the step's one sentence, as the file gives them.
    name: s.name ?? null,
    line: s.line ?? null,
  };
}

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
    reason: row.reason,
    job:
      row.job_id === null || row.job_worker === null || row.job_kind === null
        ? null
        : { id: row.job_id, worker: row.job_worker, kind: row.job_kind },
  };
}

/** The plan line lists at most this many questions (the contract's cap). */
const PLAN_QUESTIONS_MAX = 100;

/**
 * "signedIn" is the sign-in step; our own (auth/sign-in.ts) unless given. C1.2's tests give one that lets a customer's
 * session in with "data" built on it (memberPool), as the customer's door (C2) will.
 */
export function apiRoutes(
  platform: Platform,
  data: Data,
  signedIn: MiddlewareHandler<SignedIn> = signIn(platform, data),
  options: {
    customer?: boolean;
    /**
     * C2.4: our own data, when `data` is a customer's session (routes/customer.ts). Only POST ask reads it: the house's
     * money (the month, the run, the Ask card) and the Brain's Ask reserve, which a customer's session reads empty.
     */
    house?: Data;
  } = {},
) {
  const api = new Hono<SignedIn>();
  // C2.2: the customer's door (routes/customer.ts) builds these routes on a customer's session, under /api/c. There the
  // health address, our sign-out and the guest door are not served: the door has its own sign-out.
  const ours = options.customer !== true;

  // The health address (page 7, step 4d). It reads the database: the house beats and the queue (alarm 1), and keeps the
  // alarm log in step. 200 when all is well, 503 with the alarm codes when not, and 503 "database" when the database
  // does not answer. Codes only: no Brain, no name, no text. The outside watcher calls it every 5 minutes. Alarms are
  // judged only in production (HQ_ENV): on a laptop and in tests nothing keeps the loop beating.
  if (ours)
    api.get("/health", async (c) => {
      try {
        const house = await data.houseCheck(platform.settings.env === "production");
        return c.json(house, house.ok ? 200 : 503);
      } catch (cause) {
        platform.log(`health: the database did not answer: ${String(cause)}`);
        return c.json({ ok: false, alarms: ["database"] }, 503);
      }
    });

  // No sign-in needed: a browser without a session can always sign out.
  if (ours)
    api.post("/sign-out", async (c) => {
      await signOut(c, platform, data);
      return c.json(
        signOutReply.parse({ next: platform.settings.access ? ACCESS_SIGN_OUT : null }),
      );
    });

  // The guest door: no sign-in, no cookie (src/routes/share.ts). It must stay above the sign-in check.
  // Task F5.7: a prospect's question is weighed as one of ours is (askRefusal below: the Answerer's card, the month, the
  // open run), on our own pool, and the guest's share_ask() is given the Brain's month for its Ask reserve.
  if (ours)
    api.route(
      "/",
      shareRoutes(platform, undefined, async () => {
        const room = await askRefusal(null);
        if ("error" in room) {
          return { refused: room.error === "model_down" ? "model_down" : "brain_cap" };
        }
        const month = brainMonthOf(platform.clock.now(), platform.monthZone ?? "UTC");
        return {
          budgetUsd: room.budgetUsd,
          month: { from: month.from, to: month.to, today: month.today },
        };
      }),
    );

  // Everything below needs a person.
  api.use("*", signedIn);
  // C1.2: who the service answers as. A customer (or one of us looking as one, "Onlar") reads only what
  // auth/face.ts lists, scrubbed; every other call is refused there.
  api.use("*", face(data));
  // C1.3: a read of ours inside a customer's Brain writes its line first (routes/looks.ts).
  api.use("*", lookStep(platform, data));
  api.route("/", lookRoutes(data));
  // C2.2: a founder invites a customer's person to a Brain (routes/invitations.ts).
  api.route("/", invitationRoutes(platform, data));
  // A founder invites a customer's person to the hub, takes it back, ends their access (routes/hub-ours.ts).
  api.route("/", hubOursRoutes(platform));

  api.get("/me", async (c) => {
    const { id, name, email, role } = c.get("person");
    const ownBrain = await data.ownBrain();
    return c.json(meReply.parse({ person: { id, name, email, role }, own_brain: ownBrain }));
  });

  api.get("/brains", async (c) => {
    const money = moneyOf(c);
    const brains = await data.brainCards(platform.clock.now());
    return c.json(brainsReply.parse({ brains: brains.map((b) => noMoney(b, money)) }));
  });

  api.get("/brains/:slug", async (c) => {
    const slug = c.req.param("slug");
    if (!slugShape.safeParse(slug).success) return c.json({ error: "not_found" }, 404);
    const page = await data.brainPage(slug, hideOf(c), platform.clock.now());
    if (!page) return c.json({ error: "not_found" }, 404);
    return c.json(brainReply.parse({ ...page, brain: noMoney(page.brain, moneyOf(c)) }));
  });

  const small = bodyLimit({
    maxSize: BODY_LIMIT_BYTES,
    onError: (c) => c.json({ error: "bad_request" }, 400),
  });

  api.post("/brains", small, async (c) => {
    if (!mayMake(c.get("person").role, "makeBrain")) return c.json({ error: "not_allowed" }, 403);
    const body: unknown = await c.req.json().catch(() => undefined);
    const asked = newBrain.safeParse(body);
    if (!asked.success) return c.json({ error: "bad_request" }, 400);
    const { name, kind, sector, identity } = asked.data;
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
      ...(identity ? { identity } : {}),
    });
    if (made === "slug_taken") return c.json({ error: "slug_taken" }, 409);
    // 0051: the domain is a Brain's identity, and another Brain has it: that one is named.
    if ("domain_taken" in made)
      return c.json({ error: "domain_taken", brain: made.domain_taken }, 409);
    return c.json(newBrainReply.parse({ brain: made }), 201);
  });

  // "Bu mu?" (task R3.1): reads the site given, makes at most one priced web search, calls no model.
  api.post("/identity", small, async (c) => {
    const body: unknown = await c.req.json().catch(() => undefined);
    const asked = identityBody.safeParse(body);
    if (!asked.success) return c.json({ error: "bad_request" }, 400);
    const door = platform.identity;
    if (!door) return c.json({ error: "identity_down" }, 503);
    const person = c.get("person");
    const search = door.search
      ? identitySearch(
          {
            data,
            web: door.search.web,
            serperKey: door.search.serperKey,
            capUsd: door.config.searchCapUsd,
            clock: platform.clock,
            log: platform.log,
            ...(door.search.totalNeeded ? { totalNeeded: true } : {}),
            ...(door.fetch ? { fetch: door.fetch } : {}),
          },
          person.id,
        )
      : null;
    const reply = await identify(asked.data, {
      config: door.config,
      fetch: door.fetch ?? ((url, init) => fetch(url, init)),
      search,
      brainOfDomain: (domain) => data.brainOfDomain(domain),
      today: platform.clock.now().toISOString().slice(0, 10),
    });
    return c.json(
      identityReply.parse({
        ...reply,
        search_usd: moneyOf(c) ? reply.search_usd : null,
      }),
    );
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

  // Contract list 7, line 1: Dünden beri. The Geçmiş lines since yesterday 00:00 Istanbul, per Brain. No money.
  api.get("/live/since-yesterday", async (c) =>
    c.json(sinceYesterdayReply.parse(await data.sinceYesterday(platform.clock.now()))),
  );

  // The month's money for the top bar, in the window the money wrapper counts its caps in.
  api.get("/month", async (c) => {
    const now = platform.clock.now();
    const window = monthWindow(now);
    const { spentUsd, capUsd } = await data.monthMoney(window);
    // Contract list 7, line 3: today's spend, only for a role that sees money.
    const money = moneyOf(c);
    return c.json(
      monthReply.parse({
        month: window.from.toISOString().slice(0, 7),
        spent_usd: Number(spentUsd),
        cap_usd: capUsd === null ? null : Number(capUsd),
        today_usd: money ? Number(await data.spentToday(now)) : null,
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
          ...(counts.get(t.key) ?? {
            working: 0,
            waiting_for_person: 0,
            stopped: 0,
            running: 0,
            queued: 0,
          }),
        })),
      }),
    );
  });

  // CA1: the teams of one Brain (config/teams.yaml, `brains`), with the jobs each can start and its open jobs there.
  api.get("/brains/:slug/teams", async (c) => {
    if (!platform.teams) return c.json({ error: "teams_not_loaded" }, 503);
    const slug = c.req.param("slug");
    if (!slugShape.safeParse(slug).success) return c.json({ error: "not_found" }, 404);
    const found = await data.jobs.ofBrain(slug);
    if (!found) return c.json({ error: "not_found" }, 404);
    const byWorker = new Map(found.open.map((r) => [r.worker, r.n]));
    const pausedOf = new Map(
      found.paused.map((p) => [p.team, { reason: p.reason, by: p.by, at: p.at }]),
    );
    const stats = new Map(found.stats.map((r) => [r.worker, r]));
    const here = platform.teams.filter((t) => teamOfBrain(t, found.brain));
    // Contract line F5.9: one time for each team, from its done jobs of the last 90 days in every Brain.
    const takesOf = new Map(
      (
        await data.jobs.takes(
          here.flatMap((t) =>
            [...new Set(t.steps.map((s) => s.worker))].map((worker) => ({ team: t.key, worker })),
          ),
        )
      ).map((r) => [r.team, { minutes: r.minutes, jobs: r.jobs }]),
    );
    return c.json(
      brainTeamsReply.parse({
        teams: here.map((t) => {
          const workers = [...new Set(t.steps.map((s) => s.worker))];
          const mine = workers.flatMap((w) => {
            const row = stats.get(w);
            return row ? [row] : [];
          });
          const oldest = mine
            .filter((r) => r.oldest_job !== null && r.oldest_since !== null)
            .sort((a, b) => Date.parse(a.oldest_since ?? "") - Date.parse(b.oldest_since ?? ""))[0];
          const last = mine
            .map((r) => r.last_at)
            .filter((at): at is string => at !== null)
            .sort((a, b) => Date.parse(b) - Date.parse(a))[0];
          return {
            key: t.key,
            mark: t.mark,
            name: t.name,
            starts: t.starts_on,
            open_jobs: workers.reduce((n, w) => n + (byWorker.get(w) ?? 0), 0),
            // A2-R1 (contract list 6).
            line: t.line ?? null,
            steps: t.steps.map(stepView),
            waiting: mine.reduce((n, r) => n + r.waiting, 0),
            oldest_waiting:
              oldest?.oldest_job && oldest.oldest_since
                ? { job_id: oldest.oldest_job, since: oldest.oldest_since }
                : null,
            last_job_at: last ?? null,
            // A1.3 (0053).
            paused: pausedOf.get(t.key) ?? null,
            // F5.9.
            takes: takesOf.get(t.key) ?? null,
          };
        }),
      }),
    );
  });

  // A2-R2 (contract list 6): one team's jobs in one Brain, finished ones too, newest first, paged by `before`.
  api.get("/brains/:slug/teams/:key/jobs", async (c) => {
    if (!platform.teams) return c.json({ error: "teams_not_loaded" }, 503);
    const slug = c.req.param("slug");
    if (!slugShape.safeParse(slug).success) return c.json({ error: "not_found" }, 404);
    // The cursor is kept as written (microseconds), with the id of the last job for ties (teamJobsReply).
    const limit = LIMIT.safeParse(one(c, "limit"));
    const before = one(c, "before");
    const beforeId = one(c, "before_id");
    if (
      !limit.success ||
      before === null ||
      beforeId === null ||
      (before !== undefined && !MOMENT.safeParse(before).success) ||
      (beforeId !== undefined && (before === undefined || !ID.safeParse(beforeId).success))
    ) {
      return c.json({ error: "bad_request" }, 400);
    }
    const team = platform.teams.find((t) => t.key === c.req.param("key"));
    if (!team) return c.json({ error: "not_found" }, 404);
    const found = await data.jobs.ofTeam(
      slug,
      { workers: [...new Set(team.steps.map((s) => s.worker))], has: (b) => teamOfBrain(team, b) },
      { before: before ?? null, beforeId: beforeId ?? null, limit: limit.data },
    );
    if (!found) return c.json({ error: "not_found" }, 404);
    const money = moneyOf(c);
    return c.json(
      teamJobsReply.parse({
        jobs: found.jobs.map((j) => {
          const { steps: _s, more: _m, notes: _n, ...line } = jobView(j, money);
          return line;
        }),
        next: found.next,
        next_id: found.next_id,
      }),
    );
  });

  // Contract line F3.5: one team's finished work in one Brain and what became of it. Not in the customer's face
  // (auth/face.ts): a customer is refused, as for any path the list does not hold.
  api.get("/brains/:slug/teams/:key/outputs", async (c) => {
    if (!platform.teams) return c.json({ error: "teams_not_loaded" }, 503);
    const slug = c.req.param("slug");
    if (!slugShape.safeParse(slug).success) return c.json({ error: "not_found" }, 404);
    const limit = LIMIT.safeParse(one(c, "limit"));
    const days = DAYS.safeParse(one(c, "days"));
    const before = one(c, "before");
    const beforeId = one(c, "before_id");
    if (
      !limit.success ||
      !days.success ||
      before === null ||
      beforeId === null ||
      (before !== undefined && !MOMENT.safeParse(before).success) ||
      (beforeId !== undefined && (before === undefined || !ID.safeParse(beforeId).success))
    ) {
      return c.json({ error: "bad_request" }, 400);
    }
    const team = platform.teams.find((t) => t.key === c.req.param("key"));
    if (!team) return c.json({ error: "not_found" }, 404);
    const found = await data.jobs.outputsOfTeam(
      slug,
      { workers: [...new Set(team.steps.map((s) => s.worker))], has: (b) => teamOfBrain(team, b) },
      { days: days.data, before: before ?? null, beforeId: beforeId ?? null, limit: limit.data },
    );
    if (!found) return c.json({ error: "not_found" }, 404);
    const money = moneyOf(c);
    return c.json(
      teamOutputsReply.parse({
        outputs: found.rows.map((r) => {
          const line = jobView(r.job, money);
          return {
            job_id: r.job.id,
            result: r.result,
            for: line.subject ? { kind: line.subject.kind, name: line.subject.name } : null,
            fate: r.fate,
            decided_at: r.decided_at,
            by: r.by,
            ended_at: line.ended_at,
            cost_usd: line.cost_usd,
          };
        }),
        counts: found.counts,
        next: found.next,
        next_id: found.next_id,
      }),
    );
  });

  // Contract list 7, line 9: one team's jobs across every Brain the team has, for the roles that see money only.
  api.get("/teams/:key/jobs", async (c) => {
    // A customer, a guest, or one of us looking as a customer ("Onlar") never reads across Brains: refused first.
    if (!moneyOf(c)) return c.json({ error: "not_allowed" }, 403);
    if (!platform.teams) return c.json({ error: "teams_not_loaded" }, 503);
    const limit = LIMIT.safeParse(one(c, "limit"));
    const before = one(c, "before");
    const beforeId = one(c, "before_id");
    if (
      !limit.success ||
      before === null ||
      beforeId === null ||
      (before !== undefined && !MOMENT.safeParse(before).success) ||
      (beforeId !== undefined && (before === undefined || !ID.safeParse(beforeId).success))
    ) {
      return c.json({ error: "bad_request" }, 400);
    }
    const team = platform.teams.find((t) => t.key === c.req.param("key"));
    if (!team) return c.json({ error: "not_found" }, 404);
    const found = await data.jobs.ofTeamAll(
      [...new Set(team.steps.map((s) => s.worker))],
      team.brains === "all"
        ? { all: true }
        : team.brains === undefined
          ? { own: true }
          : { slugs: team.brains },
      { before: before ?? null, beforeId: beforeId ?? null, limit: limit.data },
    );
    return c.json(
      teamJobsReply.parse({
        jobs: found.jobs.map((j) => {
          const { steps: _s, more: _m, notes: _n, ...line } = jobView(j, true);
          return line;
        }),
        next: found.next,
        next_id: found.next_id,
      }),
    );
  });

  // A1.3 (0053): Duraklat per team per Brain. The team takes no new step of its jobs in this Brain; a step already
  // running finishes. Pausing asks one line of reason; each change writes one audit line. Only a team this Brain has
  // may be paused; any team key may be resumed, so a pause outlives no change to config/teams.yaml.
  for (const [path, paused] of [
    ["pause", true],
    ["resume", false],
  ] as const) {
    api.post(`/brains/:slug/teams/:team/${path}`, small, async (c) => {
      if (!mayMake(c.get("person").role, paused ? "pauseTeam" : "resumeTeam")) {
        return c.json({ error: "not_allowed" }, 403);
      }
      if (!platform.teams) return c.json({ error: "teams_not_loaded" }, 503);
      const slug = c.req.param("slug");
      const key = c.req.param("team");
      if (!slugShape.safeParse(slug).success || !TEAM_KEY.test(key)) {
        return c.json({ error: "not_found" }, 404);
      }
      const personId = c.get("person").id;
      if (!paused) {
        const done = await data.teamPause.resume(slug, { team: key, personId });
        if (done === null) return c.json({ error: "not_found" }, 404);
        return c.json(teamPauseReply.parse({ paused: null }));
      }
      const brain = await data.brainBySlug(slug);
      const team = platform.teams.find((t) => t.key === key);
      const first = team?.steps[0]?.worker;
      if (!brain || !team || !first || !teamOfBrain(team, brain)) {
        return c.json({ error: "not_found" }, 404);
      }
      const body = teamPauseBody.safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json({ error: "bad_request" }, 400);
      const row = await data.teamPause.pause(slug, {
        team: team.key,
        firstWorker: first,
        reason: body.data.reason,
        personId,
      });
      if (!row) return c.json({ error: "not_found" }, 404);
      return c.json(
        teamPauseReply.parse({ paused: { reason: row.reason, by: row.by, at: row.at } }),
      );
    });
  }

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
    return c.json(teamTasksReply.parse(taskLines(rows, next, moneyOf(c))));
  });

  api.route("/", queueRoutes(platform, data));
  api.route("/", privacyRoutes(platform, data));
  api.route("/", sectionRoutes(platform, data));
  api.route("/", resectionRoutes(platform, data));
  api.route("/", workerRoutes(platform, data));
  api.route("/", jobRoutes(platform, data));
  api.route("/", archiveRoutes(platform, data));
  api.route("/", copyRoutes(platform, data));
  api.route("/", dangerRoutes(platform, data));
  api.route("/", packageRoutes(platform, data));
  api.route("/", rulesRoutes(platform, data));

  // ---------- Phase 2: Ask and the frame (api.md; migration 0013) ----------
  // A slug or an id that cannot name a row answers 404, like one that names nothing.
  const notFound = (c: Context) => c.json({ error: "not_found" }, 404);
  const badRequest = (c: Context) => c.json({ error: "bad_request" }, 400);
  // Contract line B-S4: Ask reads only the viewer's own conversations. No role widens it, a founder included.
  const viewerOf = (c: Context<SignedIn>) => ({ id: c.get("person").id });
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

  api.get("/brains/:slug/storage", async (c) => {
    const slug = slugOf(c);
    const brain = slug === null ? null : await data.brainBySlug(slug);
    if (brain === null) return notFound(c);
    const used = await data.storageUsed(brain.id);
    const allowance = await data.storageAllowance(brain.id);
    return c.json(
      storageReply.parse({
        used_bytes: used,
        allowance_bytes: allowance,
        level: storageLevel(used, allowance),
      }),
    );
  });

  // ---------- Phase 3: the Map and the frame (api.md; migration 0015) ----------
  api.get("/brains/:slug/map", async (c) => {
    const slug = slugOf(c);
    const query = mapQuery.safeParse(c.req.query());
    if (!query.success) return c.json({ error: "bad_request" }, 400);
    // Only subgroups get a ball (config/things.yaml, page 8 part 3). No file loaded: every thing, as before T8-4.
    const map =
      slug === null
        ? null
        : await data.brainMap(slug, query.data.per_area, hideOf(c), platform.things?.subgroupAt);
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
    // R4.2: a number shows only with its scope and its date (work/card-numbers.ts).
    if (card !== null && slug !== null) {
      const ids = numberFacts(card);
      card = withScopeAndDate(card, ids.length > 0 ? await data.cardFacts(slug, ids) : new Map());
    }
    return c.json(cardReply.parse({ phase: row.phase, card }));
  });

  api.route("/", sheetRoutes(platform, data));
  api.route("/", reportRoutes(platform, data));
  api.route("/", changeRoutes(platform, data));
  api.route("/", historyRoutes(data));
  api.route("/", mergeRoutes(data));
  api.route("/", subgroupRoutes(platform, data));
  api.route("/", linkRoutes(platform, data));
  api.route("/", cardRoutes(data));
  if (ours) api.route("/", caseWays(platform));
  // ---------- Phases (api.md, "Phases"; migration 0019) ----------
  api.get("/brains/:slug/phase", async (c) => {
    const slug = slugOf(c);
    if (slug === null) return notFound(c);
    // Contract line F3.3: the history is paged as a team's jobs are (`before`, `before_id`, `limit`).
    const limit = LIMIT.safeParse(one(c, "limit"));
    const before = one(c, "before");
    const beforeId = one(c, "before_id");
    if (
      !limit.success ||
      before === null ||
      beforeId === null ||
      (before !== undefined && !MOMENT.safeParse(before).success) ||
      (beforeId !== undefined && (before === undefined || !ID.safeParse(beforeId).success))
    ) {
      return c.json({ error: "bad_request" }, 400);
    }
    const view = await data.phaseView(slug, {
      before: before ?? null,
      beforeId: beforeId ?? null,
      limit: limit.data,
    });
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
    if (!mayMake(c.get("person").role, "movePhase")) return c.json({ error: "not_allowed" }, 403);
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

  // A call whose body is a file must say how long it is (api.md: 411 length_required).
  const needLength: MiddlewareHandler = async (c, next) => {
    if (c.req.header("content-length") === undefined) {
      return c.json({ error: "length_required" }, 411);
    }
    return next();
  };

  api.post("/brains/:slug/files", needLength, bigUpload, async (c) => {
    const slug = slugOf(c);
    const brain = slug === null ? null : await data.brainBySlug(slug);
    if (brain === null) return notFound(c);
    if (isClosedLife(brain.life)) return c.json({ error: "brain_archived" }, 409);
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
      replaces: form.get("replaces") ?? undefined,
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
    // The drop's row first: every file of a drop has an upload line, also a refused one. A batch id
    // that belongs to another Brain is refused here, before a byte is kept.
    const madeBy = c.get("person").id;
    if (!(await data.ensureBatch(brain.id, fields.data.batch_id, madeBy))) return badRequest(c);
    const lastModified = trustedDate(new Date(fields.data.last_modified), platform.clock.now());
    // A new version (B10C): its old file must be in this Brain, not removed, and not under a busy set. Asked before a
    // byte is stored, and again in the piece of work that keeps the record.
    const replaces = fields.data.replaces;
    if (replaces !== undefined && !(await data.changes.replacesOk(brain.id, replaces)))
      return badRequest(c);
    const ledger = {
      batchId: fields.data.batch_id,
      name,
      path,
      bytes: file.size,
      lastModified,
      sha256: null,
      docKind: fields.data.doc_kind ?? null,
      madeBy,
      how: "one_call" as const,
    };
    const listed = underNeverLoadNames([...parts, name], platform.neverLoad);
    if (listed !== null) {
      await data.endedUpload(brain.id, ledger, { state: "refused", reason: "never_load" });
      return c.json(
        { error: "never_load", message: `"${listed}" is never loaded into a Brain` },
        400,
      );
    }
    // The file is read twice as a stream, never copied whole again: once to hash, once into storage.
    const sha256 = await platform.crypto.sha256Stream(file.stream());
    const before = await data.recordWithHash(brain.id, sha256);
    if (before !== null) {
      await data.endedUpload(brain.id, { ...ledger, sha256 }, { state: "seen", recordId: before });
      return c.json(uploadReply.parse({ skipped: "seen" }), 200);
    }
    // Full: nothing is stored, and no `upload` row is written (REASON_CODES has no code for it).
    // The allowance is the Brain's package's storage, or the default (migration 0038).
    const allowance = await data.storageAllowance(brain.id);
    if ((await data.storageUsed(brain.id)) + file.size > allowance)
      return c.json({ error: "storage_full" }, 409);
    const storageKey = rawKey(brain.id, sha256);
    await platform.files.put(storageKey, file.stream(), file.size);
    const fileDate = lastModified;
    if (!fileDate)
      platform.log(`upload: no usable date for "${name}" in Brain ${brain.slug}, left empty`);
    const kept = await data
      .keepFileWithin(
        {
          brainId: brain.id,
          name,
          path: path === "" ? null : path,
          bytes: file.size,
          sha256,
          storageKey,
          batchId: fields.data.batch_id,
          fileDate,
          docKind: fields.data.doc_kind,
          createdBy: madeBy,
          upload: { lastModified },
          ...(replaces === undefined ? {} : { replaces }),
        },
        allowance,
      )
      .catch((cause: unknown) => {
        // The old file stopped being replaceable between the check and the keep: nothing was kept.
        if (cause instanceof ChangeRefusal) return null;
        throw cause;
      });
    if (kept === null) return badRequest(c);
    // Two files at the same moment: the check above passed for both, the locked one in the keep did not.
    if ("full" in kept) return c.json({ error: "storage_full" }, 409);
    if (!kept.kept) return c.json(uploadReply.parse({ skipped: "seen" }), 200);
    return c.json(uploadReply.parse({ id: kept.recordId, state: "received" }), 201);
  });

  // ---------- Drops and uploads (api.md, "Drops and uploads"; task F1) ----------
  const control = (text: string) =>
    Array.from(text).some((ch) => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127);
  /** A dropped folder path as one clean relative path, or null when it cannot be kept. */
  const cleanPath = (raw: string): string | null => {
    if (control(raw)) return null;
    const path = raw.replace(/^[\\/]+|[\\/]+$/g, "").replace(/\\/g, "/");
    if (path !== "" && path.split("/").some((p) => p === "" || p === "." || p === "..")) {
      return null;
    }
    return path;
  };
  const brainOf = async (c: Context) => {
    const slug = slugOf(c);
    return slug === null ? null : await data.brainBySlug(slug);
  };

  api.post("/brains/:slug/batches", small, async (c) => {
    const brain = await brainOf(c);
    if (brain === null) return notFound(c);
    const asked = batchBody.safeParse(await c.req.json().catch(() => undefined));
    if (!asked.success) return badRequest(c);
    if (isClosedLife(brain.life)) return c.json({ error: "brain_archived" }, 409);
    const made = await data.makeBatch(
      brain.id,
      {
        id: asked.data.batch_id,
        hint: asked.data.hint,
        files: asked.data.files,
        bytes: asked.data.bytes,
        pages: asked.data.pages,
      },
      c.get("person").id,
    );
    // An id that belongs to another Brain is not this person's to use.
    if (made === null) return badRequest(c);
    return c.json(batchReply.parse({ batch: made.batch }), made.created ? 201 : 200);
  });

  api.get("/brains/:slug/batches", async (c) => {
    const brain = await brainOf(c);
    if (brain === null) return notFound(c);
    const query = queryOf(c);
    const asked = query === null ? null : batchesQuery.safeParse(query);
    if (asked === null || !asked.success) return badRequest(c);
    const before = asked.data.before === undefined ? null : new Date(asked.data.before);
    const batches = await data.listBatches(brain.id, before, asked.data.limit);
    return c.json(batchesReply.parse({ batches }));
  });

  // Contract line F5.1: what reading a page has cost, measured (Ekle's "yaklaşık" foot). Not in FACE.
  api.get("/upload-rates", async (c) => {
    const f = await data.uploadRateFacts(UPLOAD_RATE_DAYS);
    return c.json(uploadRatesReply.parse(uploadRates(f, new Date(), moneyOf(c))));
  });

  // Contract line F5.2: the newest drops across every Brain (Ekle's "Son yüklemeler" at the HQ). Not in FACE: a
  // customer is answered 403 not_allowed.
  api.get("/batches", async (c) => {
    const query = queryOf(c);
    const asked = query === null ? null : recentBatchesQuery.safeParse(query);
    if (asked === null || !asked.success) return badRequest(c);
    const batches = await data.recentBatches(asked.data.limit);
    return c.json(recentBatchesReply.parse({ batches }));
  });

  api.get("/brains/:slug/batches/:id", async (c) => {
    const brain = await brainOf(c);
    const id = c.req.param("id");
    if (brain === null || !ID.safeParse(id).success) return notFound(c);
    // null: the asker of v1 (level 4, every area) until wave 5; a summary above the asker's level is hidden.
    const read = await data.readBatch(brain.id, id, null);
    if (read === null) return notFound(c);
    const summary = read.summary;
    return c.json(
      batchRead.parse({
        batch: read.batch,
        settled: settledOf(read.counts),
        counts: read.counts,
        summary,
      }),
    );
  });

  // Haritada gör (contract line F5.4): the things and fact ids a drop wrote, for the Map to light.
  api.get("/brains/:slug/batches/:id/things", async (c) => {
    const brain = await brainOf(c);
    const id = c.req.param("id");
    if (brain === null || !ID.safeParse(id).success) return notFound(c);
    const read = await data.batchThings(brain.id, id, hideOf(c));
    if (read === null) return notFound(c);
    return c.json(batchThingsReply.parse(read));
  });

  api.post("/brains/:slug/files/seen", small, async (c) => {
    const brain = await brainOf(c);
    if (brain === null) return notFound(c);
    const asked = seenBody.safeParse(await c.req.json().catch(() => undefined));
    if (!asked.success) return badRequest(c);
    const seen = await data.seenHashes(brain.id, asked.data.sha256);
    return c.json(seenReply.parse({ seen }));
  });

  api.post("/brains/:slug/uploads", small, async (c) => {
    const brain = await brainOf(c);
    if (brain === null) return notFound(c);
    const raw: unknown = await c.req.json().catch(() => undefined);
    // The number is checked first: a file over the limit is 413, whatever else its body says.
    const claimed = (raw as { bytes?: unknown } | undefined)?.bytes;
    if (typeof claimed === "number" && claimed > MAX_FILE_BYTES) {
      return c.json({ error: "too_large" }, 413);
    }
    const asked = uploadStartBody.safeParse(raw);
    if (!asked.success || asked.data.bytes < 1) return badRequest(c);
    const body = asked.data;
    // The contract's name rule lets NUL through, and a name is one segment: a slash would hide a
    // listed folder from the never-load check.
    if (control(body.name) || /[\\/]/.test(body.name)) return badRequest(c);
    const path = cleanPath(body.path);
    if (path === null) return badRequest(c);
    if (isClosedLife(brain.life)) return c.json({ error: "brain_archived" }, 409);
    // A new version (B10C): the upload row keeps `replaces` to its finish, where the set is written.
    if (body.replaces !== undefined && !(await data.changes.replacesOk(brain.id, body.replaces)))
      return badRequest(c);
    const madeBy = c.get("person").id;
    if (!(await data.ensureBatch(brain.id, body.batch_id, madeBy))) return badRequest(c);
    const fields = {
      batchId: body.batch_id,
      name: body.name,
      path,
      bytes: body.bytes,
      lastModified: trustedDate(new Date(body.last_modified), platform.clock.now()),
      sha256: body.sha256,
      docKind: body.doc_kind ?? null,
      madeBy,
      replaces: body.replaces ?? null,
      // A line that ends here has no R2 upload, and the table keeps "parts" for one that has.
      how: "one_call" as const,
    };
    const listed = underNeverLoadNames(
      [...(path === "" ? [] : path.split("/")), body.name],
      platform.neverLoad,
    );
    if (listed !== null) {
      await data.endedUpload(brain.id, fields, { state: "refused", reason: "never_load" });
      return c.json(
        { error: "never_load", message: `"${listed}" is never loaded into a Brain` },
        400,
      );
    }
    const before = await data.recordWithHash(brain.id, body.sha256);
    if (before !== null) {
      await data.endedUpload(brain.id, fields, { state: "seen", recordId: before });
      return c.json(uploadStartReply.parse({ skipped: "seen", record_id: before }), 200);
    }
    if ((await data.storageUsed(brain.id)) + body.bytes > (await data.storageAllowance(brain.id)))
      return c.json({ error: "storage_full" }, 409);
    const id = crypto.randomUUID();
    const storageKey = upKey(brain.id, id);
    const { uploadId } = await platform.files.startParts(storageKey, body.sha256);
    try {
      const row = await data.startedUpload(brain.id, id, fields, {
        storageKey,
        r2UploadId: uploadId,
      });
      return c.json(uploadStartReply.parse({ upload: viewOf(row, []) }), 201);
    } catch (cause) {
      await platform.files.abortParts(storageKey, uploadId).catch(() => {});
      throw cause;
    }
  });

  /** An upload of this Brain by the id in the address, or null (404). */
  const uploadOf = async (c: Context) => {
    const brain = await brainOf(c);
    const id = c.req.param("id") ?? "";
    if (brain === null || !ID.safeParse(id).success) return null;
    const read = await data.readUpload(brain.id, id);
    return read === null ? null : { brain, ...read };
  };

  api.get("/brains/:slug/uploads/:id", async (c) => {
    const found = await uploadOf(c);
    if (found === null) return notFound(c);
    return c.json(
      uploadGetReply.parse({
        upload: viewOf(
          found.upload,
          found.parts.map((p) => p.n),
        ),
      }),
    );
  });

  // The bytes of a part stream from the request into storage: never held whole, and no
  // transaction is open while they come.
  api.put("/brains/:slug/uploads/:id/parts/:n", async (c) => {
    const brain = await brainOf(c);
    const id = c.req.param("id") ?? "";
    if (brain === null || !ID.safeParse(id).success) return notFound(c);
    const params = partParams.safeParse({ n: c.req.param("n") });
    const header = c.req.header("content-length");
    if (header === undefined) return c.json({ error: "length_required" }, 411);
    const found = await data.readUpload(brain.id, id);
    if (found === null) return notFound(c);
    if (isClosedLife(brain.life)) return c.json({ error: "brain_archived" }, 409);
    const { upload } = found;
    if (upload.state !== "sending") return c.json({ error: "upload_closed" }, 409);
    if (!params.success || !/^\d+$/.test(header)) return badRequest(c);
    const n = params.data.n;
    const parts = upload.parts ?? 0;
    if (n > parts || upload.storage_key === null || upload.r2_upload_id === null) {
      return badRequest(c);
    }
    const length = Number(header);
    const expected = n < parts ? UPLOAD_PART_BYTES : upload.bytes - (parts - 1) * UPLOAD_PART_BYTES;
    if (length > expected) return c.json({ error: "too_large" }, 413);
    if (length < expected) return badRequest(c);
    const body = c.req.raw.body;
    if (body === null) return badRequest(c);
    let etag: string;
    try {
      ({ etag } = await platform.files.putPart(
        upload.storage_key,
        upload.r2_upload_id,
        n,
        body,
        length,
      ));
    } catch (cause) {
      // A body that ends short or long: nothing was kept and no row is written. Anything else is
      // the store's own trouble, a 500 the screen sends again.
      if (cause instanceof WrongLength) return badRequest(c);
      throw cause;
    }
    await data.keepPart(brain.id, id, n, length, etag);
    return c.json(partReply.parse({ n, bytes: length }));
  });

  api.post("/brains/:slug/uploads/:id/finish", async (c) => {
    const found = await uploadOf(c);
    if (found === null) return notFound(c);
    const { brain, upload } = found;
    if (isClosedLife(brain.life)) return c.json({ error: "brain_archived" }, 409);
    const again = async (recordId: string | null) => {
      const state = recordId === null ? null : await data.recordState(brain.id, recordId);
      if (recordId === null || state === null) return c.json({ error: "upload_closed" }, 409);
      return c.json(uploadFinishReply.parse({ id: recordId, state }), 201);
    };
    // A finish asked again after the record was kept answers as the first did.
    if (upload.state === "kept") return again(upload.record_id);
    if (upload.state === "seen" && upload.record_id !== null) {
      return c.json(uploadFinishReply.parse({ skipped: "seen", record_id: upload.record_id }), 200);
    }
    if (upload.state !== "sending") return c.json({ error: "upload_closed" }, 409);
    const have = new Set(found.parts.map((p) => p.n));
    const missing: number[] = [];
    for (let n = 1; n <= (upload.parts ?? 0); n++) if (!have.has(n)) missing.push(n);
    if (missing.length > 0) {
      return c.json(
        partsMissing.parse({
          error: "parts_missing",
          missing: missing.slice(0, PARTS_MISSING_LISTED),
        }),
        409,
      );
    }
    if (upload.storage_key === null || upload.r2_upload_id === null || upload.sha256 === null) {
      return c.json({ error: "upload_closed" }, 409);
    }
    const claim = upload.sha256;
    const same = await data.recordWithHash(brain.id, claim);
    if (same !== null) {
      await platform.files.abortParts(upload.storage_key, upload.r2_upload_id);
      await data.seenAtFinish(brain.id, upload.id, same);
      return c.json(uploadFinishReply.parse({ skipped: "seen", record_id: same }), 200);
    }
    // Full already: the parts are thrown away and nothing is joined (the keep below checks again under the lock).
    const full = async (joined: boolean) => {
      await platform.files
        .abortParts(upload.storage_key ?? "", upload.r2_upload_id ?? "")
        .catch(() => {});
      if (joined) {
        // The room check refused after the parts were joined: the joined object (its key is this
        // upload's own) goes in the same request. If that fails, the row stays `sending`, so the
        // clean-up of unfinished uploads finds it after its days and removes the object then.
        const gone = await platform.files.remove(upload.storage_key ?? "").then(
          () => true,
          () => false,
        );
        if (!gone) return c.json({ error: "storage_full" }, 409);
      }
      await data.abortUpload(brain.id, upload.id);
      return c.json({ error: "storage_full" }, 409);
    };
    const allowance = await data.storageAllowance(brain.id);
    if ((await data.storageUsed(brain.id)) + upload.bytes > allowance) return full(false);
    try {
      await platform.files.finishParts(
        upload.storage_key,
        upload.r2_upload_id,
        found.parts.map((p) => ({ n: p.n, etag: p.etag })),
      );
    } catch (cause) {
      // An earlier finish may have completed the object and then been cut off: then go on.
      if ((await platform.files.size(upload.storage_key)) !== upload.bytes) throw cause;
    }
    const fileDate = trustedDate(
      upload.last_modified ?? new Date(Number.NaN),
      platform.clock.now(),
    );
    const kept = await data.keepFinishedWithin(brain.id, upload.id, fileDate, allowance);
    if ("full" in kept) return full(true);
    if (kept.kept) {
      return c.json(uploadFinishReply.parse({ id: kept.recordId, state: kept.state }), 201);
    }
    // Two finishes at once: the other one won. Or the upload was aborted while its parts were joined (S2.3: the
    // Brain was archived): the joined object is this upload's own, so it goes now.
    const now = await data.readUpload(brain.id, upload.id);
    if (now?.upload.state === "aborted") {
      await platform.files.remove(upload.storage_key).catch((cause: unknown) => {
        platform.log(
          `finish: removing the joined file of aborted upload ${upload.id} failed: ${cause instanceof Error ? cause.message : String(cause)}`,
        );
      });
    }
    return now?.upload.state === "kept"
      ? again(now.upload.record_id)
      : c.json({ error: "upload_closed" }, 409);
  });

  api.post("/brains/:slug/uploads/:id/abort", async (c) => {
    const found = await uploadOf(c);
    if (found === null) return notFound(c);
    const { brain, upload } = found;
    if (upload.state === "sending") {
      if (upload.storage_key !== null && upload.r2_upload_id !== null) {
        await platform.files.abortParts(upload.storage_key, upload.r2_upload_id);
      }
      await data.abortUpload(brain.id, upload.id);
    } else if (upload.state !== "aborted") {
      return c.json({ error: "upload_closed" }, 409);
    }
    const now = await data.readUpload(brain.id, upload.id);
    if (now === null) return notFound(c);
    return c.json(
      uploadGetReply.parse({
        upload: viewOf(
          now.upload,
          now.parts.map((p) => p.n),
        ),
      }),
    );
  });

  // The lines of a drop: from its uploads when it has any, else from its records (a drop made
  // before uploads were written). The cursor is the last line's key, as base64url text.
  /** The query as one value for each name; a name given twice makes the whole query wrong (null). */
  const queryOf = (c: Context): Record<string, string> | null => {
    const out: Record<string, string> = {};
    for (const [name, values] of Object.entries(c.req.queries())) {
      if (values.length !== 1) return null;
      out[name] = values[0] ?? "";
    }
    return out;
  };
  const REASONS: readonly string[] = REASON_CODES;
  const cursorOf = (key: [string, string]) =>
    Buffer.from(JSON.stringify(key)).toString("base64url");
  const keyOf = (text: string): [string, string] | null => {
    try {
      const key: unknown = JSON.parse(Buffer.from(text, "base64url").toString("utf8"));
      return Array.isArray(key) &&
        key.length === 2 &&
        typeof key[0] === "string" &&
        typeof key[1] === "string" &&
        ID.safeParse(key[1]).success &&
        !Number.isNaN(Date.parse(key[0]))
        ? [key[0], key[1]]
        : null;
    } catch {
      return null;
    }
  };

  api.get("/brains/:slug/files", async (c) => {
    const brain = await brainOf(c);
    if (brain === null) return notFound(c);
    const query = queryOf(c);
    const asked = query === null ? null : filesQuery.safeParse(query);
    if (asked === null || !asked.success) return badRequest(c);
    const after = asked.data.after === undefined ? null : keyOf(asked.data.after);
    if (asked.data.after !== undefined && after === null) return badRequest(c);
    const page = await data.dropLines(
      brain.id,
      asked.data.batch,
      asked.data.filter,
      after,
      asked.data.limit,
      hideOf(c),
    );
    const files = page.lines.map((l) => ({
      sections: l.sections,
      id: l.id,
      name: l.name,
      state: l.state,
      doc_kind: l.doc_kind,
      claims: l.claims,
      needs_you: l.needs_you,
      ...(l.upload_id === null ? {} : { upload_id: l.upload_id }),
      // A reason that is not a code (an older row, in words) is shown as "other".
      ...(l.reason === null ? {} : { reason: REASONS.includes(l.reason) ? l.reason : "other" }),
      ...(l.bytes === null ? {} : { bytes: l.bytes }),
      ...(l.pages === null ? {} : { pages: l.pages }),
      ...(l.summary === null ? {} : { summary: l.summary }),
    }));
    const last = page.lines.at(-1);
    return c.json(
      filesReply.parse({
        files,
        ...(page.more && last ? { next: cursorOf(last.key) } : {}),
      }),
    );
  });

  // ---------- asking (the engine side; brief w2b3b) ----------

  /**
   * Why no question can be queued now, as a refusal, or null. 503 model_down: no runner (no model key here), or
   * no current Answerer card. 429 budget_reached: the month's money spent and held is at its cap, or the open
   * named run is full. The money wrapper checks every call again; this only keeps a question from waiting on a
   * cap that is spent already.
   */
  const house = options.house ?? data;
  const askRefusal = async (
    customerSlug: string | null,
  ): Promise<
    | { error: "model_down"; status: 503 }
    | { error: "budget_reached"; status: 429 }
    | { budgetUsd: string }
  > => {
    if (!platform.asks) return { error: "model_down", status: 503 };
    // C2.4: a customer's question is weighed on our side (`house`), never in their session.
    const data = house;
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
    // C2.4: a customer asks within the Brain's Ask reserve for the month, and no further. No package in force: no
    // reserve, so no question (the screen says it in one plain line, with no money).
    if (customerSlug !== null) {
      const now = platform.clock.now();
      const left = await data.askReserveLeft(
        customerSlug,
        brainMonthOf(now, platform.monthZone ?? "UTC"),
      );
      if (left === null || usdToAtto(left, "down") <= 0n) {
        return { error: "budget_reached", status: 429 };
      }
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
    // Only a real customer gets here as one (auth/face.ts WRITES); their Brain is their membership's.
    const customer = c.get("viewer").side === "customer";
    const room = await askRefusal(customer ? slug : null);
    if ("error" in room) return c.json({ error: room.error }, room.status);
    const queued = await withTurnRetry(() =>
      data.queueTurn(slug, {
        question: asked.data.question,
        personId: c.get("person").id,
        conversationId: asked.data.conversation_id ?? null,
        budgetUsd: room.budgetUsd,
        // Task F5.10: a customer's reserve is weighed again under the Brain's Ask lock, in the write's transaction.
        ...(customer
          ? { reserveMonth: brainMonthOf(platform.clock.now(), platform.monthZone ?? "UTC") }
          : {}),
      }),
    );
    // Two turns took the same number twice in a row. The contract has no code of its own for it
    // (call: server_error with 409, reported); the screen keeps the typed text, as for any refusal.
    if (queued === "turn_taken") return c.json({ error: "server_error" }, 409);
    // B-S4: someone else's conversation answers 404 too, so the reply does not say it exists.
    if (queued === null || queued.kind === "not_found") return notFound(c);
    if (queued.kind === "no_room") return c.json({ error: "budget_reached" }, 429);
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
    if (!mayMake(c.get("person").role, "startResearch"))
      return c.json({ error: "not_allowed" }, 403);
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
  // R3.2, the plan line: each depth's questions and cap (config/research.yaml, the budget rows run:<depth>), and the
  // questions a round would take, in its order. ?brain=<slug> for a Brain; none for a company not made yet.
  api.get("/research/plan", async (c) => {
    const config = platform.research;
    if (!config) return c.json({ error: "research_down" }, 503);
    const given = c.req.query("brain");
    if (given !== undefined && !slugShape.safeParse(given).success) return notFound(c);
    const most = Math.max(...RESEARCH_DEPTHS.map((d) => config.depths[d].questions));
    const read = await data.researchPlan(given ?? null, {
      limit: Math.min(most, PLAN_QUESTIONS_MAX),
      gapMaxLevel: config.gapMaxLevel,
    });
    if (read === null) return notFound(c);
    const depth = (d: (typeof RESEARCH_DEPTHS)[number]) => ({
      questions: config.depths[d].questions,
      passes: config.depths[d].passes,
      cap_usd: Number(read.caps[d]),
    });
    return c.json(
      researchPlanReply.parse({
        depths: { light: depth("light"), standard: depth("standard"), deep: depth("deep") },
        questions: read.questions,
      }),
    );
  });

  // Contract list 7, line 2: Önerilen. Founders and engineers only (each line carries a cost); read only.
  api.get("/suggestions", async (c) => {
    if (!moneyOf(c)) return c.json({ error: "not_allowed" }, 403);
    const config = platform.research;
    if (!config) return c.json({ error: "research_down" }, 503);
    const now = platform.clock.now();
    const lines = await data.suggestions({
      now,
      month: brainMonthOf(now, platform.monthZone ?? "UTC"),
      settings: config.suggestions,
    });
    return c.json(suggestionsReply.parse({ lines }));
  });

  api.get("/brains/:slug/research", async (c) => {
    const slug = slugOf(c);
    const rounds = slug === null ? null : await data.listRounds(slug);
    if (rounds === null) return notFound(c);
    const money = moneyOf(c);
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
          looked_none: r.lookedNone,
          looked_blocked: r.lookedBlocked,
          make_deck: r.makeDeck,
          cost_usd: money ? Number(r.costUsd) : null,
        })),
      }),
    );
  });

  // R2.1 (contract list 5, L1 to L7): one round as it runs, asked every 2 s by the Brain's Map page. Not in FACE: a
  // customer's session never sees a round. Money only to a role that sees money.
  api.get("/brains/:slug/research/:id/live", async (c) => {
    const slug = slugOf(c);
    const rootId = c.req.param("id");
    if (slug === null || !ID.safeParse(rootId).success) return notFound(c);
    const after = one(c, "after");
    if (after === null || (after !== undefined && !isRoundCursor(after))) {
      return c.json({ error: "bad_request" }, 400);
    }
    // Task F11.7: ?open=1 adds the open questions (the cap card asks once; the Map's 2 s ask leaves it out).
    const open = one(c, "open");
    if (open === null || (open !== undefined && open !== "1")) {
      return c.json({ error: "bad_request" }, 400);
    }
    const depths = platform.research?.depths;
    const read = await data.liveRound({
      slug,
      rootId,
      after: after ?? null,
      now: platform.clock.now(),
      passesOf: (d) => (depths && d in depths ? depths[d as keyof typeof depths].passes : 0),
      ...(open === "1" ? { open: { windows: platform.research?.questionWindows ?? {} } } : {}),
    });
    if (read === null) return notFound(c);
    const money = moneyOf(c);
    const iso = (d: Date | null) => (d === null ? null : d.toISOString());
    return c.json(
      roundLiveReply.parse({
        round: {
          task_id: read.taskId,
          depth: read.depth,
          state: read.state,
          started_at: read.startedAt.toISOString(),
          step: read.step,
          pass: read.pass,
          passes: read.passes,
          waits: read.waits && {
            reason: read.waits.reason,
            ahead: read.waits.ahead,
            next_start: iso(read.waits.nextStart),
            since: read.waits.since.toISOString(),
            stuck: read.waits.stuck,
          },
          now: read.now,
          counts: read.counts,
          cost_usd: money ? Number(read.costUsd) : null,
          cap_usd: money ? Number(read.capUsd) : null,
        },
        sites: read.sites.map((s) => ({
          host: s.host,
          pages: s.pages,
          facts: s.facts,
          state: s.state,
          last_read_at: iso(s.lastReadAt),
        })),
        events: read.events.map((e) => ({
          seq: e.seq,
          at: e.at.toISOString(),
          kind: e.kind,
          claim_id: e.claimId,
          topic_id: e.topicId,
          to_topic_id: e.toTopicId,
          area: e.area,
          question: e.question,
          host: e.host,
          name: e.name,
        })),
        cursor: read.cursor,
        reset: read.reset,
        ...(read.openQuestions ? { open_questions: read.openQuestions } : {}),
      }),
    );
  });

  api.get("/brains/:slug/answers/:answer_id", async (c) => {
    const slug = slugOf(c);
    const answerId = c.req.param("answer_id");
    if (slug === null || !ID.safeParse(answerId).success) return notFound(c);
    // B-S4: someone else's answer is not there (404), a founder's view included.
    const read = await data.answerOf(slug, viewerOf(c), answerId);
    if (read === null || read.kind === "not_found") return notFound(c);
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
    // C2.4 for a customer, B-S4 for everyone: the steps of one's own questions only.
    const read = await data.askSteps(slug, taskId, n.data, viewerOf(c));
    if (read === null || read === undefined) return notFound(c);
    return c.json(stepsReply.parse(read));
  });

  api.get("/brains/:slug/starters", async (c) => {
    const slug = slugOf(c);
    // C2.4: a customer's starters are made only from what they see (the face's view: every area but H and F).
    const viewer = c.get("viewer");
    const theirs = viewer.side === "customer" ? { sections: viewer.view.sections } : null;
    const read = slug === null ? null : await data.starterPicks(slug, theirs);
    if (read === null) return notFound(c);
    return c.json(startersReply.parse({ starters: startersOf(read.picks), empty: read.empty }));
  });

  api.get("/brains/:slug/conversations", async (c) => {
    const slug = slugOf(c);
    if (slug === null) return notFound(c);
    const page = pageOf(c);
    if (page === null) return badRequest(c);
    // C2.4 for a customer, B-S4 for everyone: one's own conversations only, and their count.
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
    // B-S4: someone else's conversation is not there (404).
    if (turns === null || turns.kind === "not_found") return notFound(c);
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
    // B-S4: a mark on someone else's turn is 404; 403 only for a mark the viewer can see that is not theirs.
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
    // B-S4: a question back of someone else's conversation is not there (404).
    if (tap === null || tap.kind === "not_found") return notFound(c);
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

  // ---------- Phase 5: grades (api.md, "Grades, gold cases, change sets") ----------
  // Newest first, from the index grade_brain. The grade rows are added once and never changed.
  api.get("/brains/:slug/grades", async (c) => {
    const slug = slugOf(c);
    if (slug === null) return notFound(c);
    const worker = one(c, "worker");
    const before = one(c, "before");
    const limit = one(c, "limit");
    if (worker === null || before === null || limit === null) return badRequest(c);
    const asked = gradesQuery.safeParse({ worker, before, limit });
    if (!asked.success) return badRequest(c);
    const grades = await data.grades.list(slug, {
      worker: asked.data.worker ?? null,
      before: asked.data.before ? new Date(asked.data.before) : null,
      limit: asked.data.limit,
    });
    if (grades === null) return notFound(c);
    return c.json(
      gradesReply.parse({
        grades: grades.map((g) => ({
          id: g.id,
          task_id: g.taskId,
          report_id: g.reportId,
          output_id: g.outputId,
          worker: g.worker,
          card_n: g.cardN,
          total: g.total,
          passed: g.passed,
          scores: g.scores,
          created_at: (g.createdAt as Date).toISOString(),
        })),
      }),
    );
  });

  api.all("*", (c) => c.json({ error: "not_found" }, 404));

  return api;
}
