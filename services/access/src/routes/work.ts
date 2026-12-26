// The customer's workspace: everything under /api/c/work (docs/contracts/workspace.md has the whole list).
//
// Mounted before the customer's other calls (app.ts), with the same sign-in and cookie. The company, the person and the
// role come from the session (data/work/tx.ts), and no address, body or header names a company. Every answer passes its
// shape of contracts/workspace.ts before it leaves, which also takes away what the shape does not name.
//
// Here stand the reads of the cases, the runs and the pages around them. What a person changes stands in files of its own
// beside this one, each a function that takes the same WorkDoor and adds its calls (see "PARTS").

import {
  WORK_OUTCOMES,
  WORK_RUN_STATES,
  type WorkPatch,
  type WorkRefusal,
  type WorkRole,
  workApprovals,
  workCase,
  workCaseClaims,
  workCasePlaces,
  workCaseQuestions,
  workCaseScore,
  workCases,
  workFrame,
  workHome,
  workLog,
  workOutputs,
  workReport,
  workRun,
  workRunRow,
  workRunSteps,
  workSettings,
  workTeam,
} from "@hq/contracts";
import { type Context, Hono } from "hono";
import { z } from "zod";
import { customerOf, type Found } from "../auth/customer.js";
import { changesOf } from "../customer/work/changes.js";
import { settingsOf } from "../customer/work/settings.js";
import type { Data } from "../data/index.js";
import { answered, waiting } from "../data/work/approvals.js";
import { caseClaims, casePlaces, caseQuestions, caseScore, wholeCase } from "../data/work/case.js";
import { casesOf, NO_OUTCOME, SORTS } from "../data/work/cases.js";
import { picture } from "../data/work/faces.js";
import { caseRow, factsOf } from "../data/work/facts.js";
import { frameOf, homeOf, teamPage } from "../data/work/home.js";
import { LOG_KINDS, logOf } from "../data/work/log.js";
import { outputsOf, reportOf } from "../data/work/report.js";
import { runList, runOf, runSteps, wholeRun } from "../data/work/runs.js";
import type { Team } from "../data/work/teams.js";
import { inWorkspace, teamOf, WorkRefused, type WorkTx } from "../data/work/tx.js";
import type { Platform } from "../platform/types.js";
import { workActs } from "./work-acts.js";

type Theirs = { Variables: { who: Found } };
export type WorkContext = Context<Theirs>;

/** What a file of calls is given: the router and the one way into the database. */
export type WorkDoor = {
  api: Hono<Theirs>;
  platform: Platform;
  /** One read, or one change with "writes", in the workspace of this request's sign-in. */
  inside: <T>(
    c: WorkContext,
    run: (tx: WorkTx) => Promise<T>,
    how?: { needs?: WorkRole; writes?: boolean },
  ) => Promise<T>;
};
/** The files of the other calls. Each adds its own and nothing else. */
const PARTS: ((door: WorkDoor) => void)[] = [workActs];

const STATUS: Record<WorkRefusal, 400 | 401 | 403 | 404 | 409 | 422 | 429> = {
  ...{ not_signed_in: 401, not_open: 403, not_yours: 403, not_found: 404, bad_request: 400 },
  ...{ already_answered: 409, changed_since: 409, not_possible: 422, over_limit: 422 },
  too_many: 429,
};

/** The words after the "?", read with a shape. One it does not take is refused, never guessed. */
export function askedIn<S extends z.ZodType>(c: Context, shape: S): z.output<S> {
  // An empty word is a filter that is not set.
  const given = Object.fromEntries(Object.entries(c.req.query()).filter(([, v]) => v !== ""));
  const read = shape.safeParse(given);
  if (!read.success) throw new WorkRefused("bad_request");
  return read.data;
}
const page = z.coerce.number().int().min(1).max(10_000).default(1);
/** A zero byte is in no text of the database. */
const word = z
  .string()
  .max(100)
  .refine((s) => !s.includes("\0"))
  .optional();

const casesAsked = z.object({
  ...{ q: word, stage: word, sector: word, page },
  outcome: z.enum([...WORK_OUTCOMES, NO_OUTCOME]).optional(),
  sort: z.enum(SORTS).default("waiting"),
});
const runsAsked = z.object({ state: z.enum(WORK_RUN_STATES).optional(), page });
const logAsked = z.object({
  ...{ who: word, team: word, q: word, page },
  kind: z.enum(Object.keys(LOG_KINDS) as [keyof typeof LOG_KINDS]).optional(),
});
const runs = z.object({ rows: z.array(workRunRow), total: z.number().int().nonnegative() });

export function workRoutes(platform: Platform, data: Data) {
  const api = new Hono<Theirs>();

  api.use("*", async (c, next) => {
    const who = await customerOf(c, platform, data);
    if (who === null) return c.json({ error: "not_signed_in" }, 401);
    c.set("who", who);
    return next();
  });
  api.onError((e, c) => {
    if (e instanceof WorkRefused)
      return c.json({ error: e.word, ...(e.line ? { line: e.line } : {}) }, STATUS[e.word]);
    throw e;
  });

  const inside: WorkDoor["inside"] = (c, run, how = {}) =>
    inWorkspace(
      ...([
        platform.db,
        c.get("who").sessionId,
        { ...how, offer: platform.caseRuns },
        run,
      ] as const),
    );
  /** A page of one team. The key is the address's own word. */
  const inTeam = <T>(c: WorkContext, run: (tx: WorkTx, team: Team) => Promise<T>) =>
    inside(c, (tx) => run(tx, teamOf(tx, c.req.param("team") ?? "")));

  // ---------- around the pages ----------
  api.get("/frame", async (c) => {
    const { person, sessionId } = c.get("who");
    const found = await inside(c, frameOf);
    const place = await data.customerPlace(sessionId, person.id);
    return c.json(
      workFrame.parse({
        ...{ ...found, person: { ...found.person, email: person.email } },
        sides: { hub: place?.hub ?? false, panel: Boolean(place?.panel) },
      }),
    );
  });
  api.get("/home", async (c) => c.json(workHome.parse(await inside(c, homeOf))));
  api.get("/approvals", async (c) =>
    c.json(
      workApprovals.parse(
        await inside(c, async (tx) => ({ open: await waiting(tx), answered: await answered(tx) })),
      ),
    ),
  );
  api.get("/log", async (c) => {
    const found = await inside(c, (tx) => {
      const asked = askedIn(c, logAsked);
      if (asked.team) teamOf(tx, asked.team);
      return logOf(tx, asked);
    });
    return c.json(workLog.parse(found));
  });
  api.get("/logos/:id", async (c) => {
    const found = await inside(c, (tx) => picture(tx, c.req.param("id")));
    if (!found) throw new WorkRefused("not_found");
    const tag = `"${found.sha256}"`;
    // The bytes under an id never change, so the browser that was let in may keep them. Nobody between may.
    c.header("cache-control", "private, max-age=86400");
    c.header("etag", tag);
    c.header("x-content-type-options", "nosniff");
    if (c.req.header("if-none-match") === tag) return c.body(null, 304);
    c.header("content-type", found.type);
    return c.body(new Uint8Array(found.bytes));
  });

  // ---------- a team ----------
  api.get("/teams/:team", async (c) => c.json(workTeam.parse(await inTeam(c, teamPage))));
  api.get("/teams/:team/settings", async (c) => {
    const found = await inTeam(c, async (_, t) =>
      settingsOf(t.file, {
        ...{ version: t.version.n, monthUsd: t.monthUsd },
        mostUsd: platform.caseRuns?.limitUsdMost ?? null,
      }),
    );
    return c.json(workSettings.parse(found));
  });
  api.get("/teams/:team/outputs", async (c) =>
    c.json(workOutputs.parse(await inTeam(c, outputsOf))),
  );

  // ---------- its cases ----------
  api.get("/teams/:team/cases", async (c) =>
    c.json(workCases.parse(await inTeam(c, (tx, t) => casesOf(tx, t, askedIn(c, casesAsked))))),
  );
  const inCase = <T>(
    c: WorkContext,
    run: (tx: WorkTx, team: Team, row: Awaited<ReturnType<typeof caseRow>>) => Promise<T>,
  ) => inTeam(c, async (tx, t) => run(tx, t, await caseRow(tx, t, c.req.param("no") ?? "")));
  const one = "/teams/:team/cases/:no";
  api.get(one, async (c) => c.json(workCase.parse(await inCase(c, wholeCase))));
  /** The parts of a case that are made of its facts alone. */
  const ofFacts = (
    path: string,
    shape: z.ZodType,
    make: (f: Awaited<ReturnType<typeof factsOf>>) => unknown,
  ) =>
    api.get(`${one}/${path}`, async (c) =>
      c.json(shape.parse(await inCase(c, async (tx, t, row) => make(await factsOf(tx, t, row))))),
    );
  ofFacts("claims", workCaseClaims, caseClaims);
  ofFacts("score", workCaseScore, caseScore);
  ofFacts("questions", workCaseQuestions, caseQuestions);
  ofFacts("places", workCasePlaces, casePlaces);
  api.get(`${one}/report`, async (c) => c.json(workReport.parse(await inCase(c, reportOf))));
  api.get(`${one}/log`, async (c) => {
    const found = await inCase(c, (tx, _, row) =>
      logOf(tx, {
        ...askedIn(c, logAsked.pick({ who: true, kind: true, page: true })),
        caseId: row.id,
      }),
    );
    return c.json(workLog.parse(found));
  });

  // ---------- its runs ----------
  api.get("/teams/:team/runs", async (c) =>
    c.json(runs.parse(await inTeam(c, (tx, t) => runList(tx, t, askedIn(c, runsAsked))))),
  );
  const run = "/teams/:team/runs/:id";
  api.get(run, async (c) =>
    c.json(workRun.parse(await inTeam(c, (tx, t) => runPage(tx, t, c.req.param("id"))))),
  );
  api.get(`${run}/steps`, async (c) => {
    const found = await inTeam(c, async (tx, t) =>
      runSteps(
        tx,
        await runOf(tx, t, c.req.param("id")),
        askedIn(c, z.object({ stage: word })).stage,
      ),
    );
    return c.json(workRunSteps.parse(found));
  });

  for (const add of PARTS) add({ api, platform, inside });
  // An address that is not here answers like a thing that is not there.
  api.all("*", () => {
    throw new WorkRefused("not_found");
  });
  return api;
}

/** One run whole, with what it asks and what its start changed. The calls that stop it and go on answer with it too. */
export async function runPage(tx: WorkTx, team: Team, id: string) {
  const row = await runOf(tx, team, id);
  const { patch, ...whole } = await wholeRun(tx, team, row);
  const [waits] = await waiting(tx, { team, runId: row.id });
  return {
    ...{ ...whole, waits: waits ?? null },
    changes: patch ? changesOf(team.file, patch as WorkPatch) : [],
  };
}
