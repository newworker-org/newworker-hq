// A1.3 (migration 0053): Duraklat per team per Brain. A team paused in Brain A takes no step of its jobs there and
// still takes them in Brain B; a step that was running when the team was paused ends cleanly; the routes ask one line
// of reason and write audit lines; the teams read says which are paused. Against the real database, with made-up
// teams and workers that live in this file only (code steps, no model). Own database (vitest.config.ts): the house
// check and the loop's paused notes read every pause. Örnek data only.

import { brain, brainTeamPause, brainTeamsReply, teamPauseReply } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createData, type Data } from "../../src/data/index.js";
import { nodePool } from "../../src/platform/node.js";
import type { Team } from "../../src/teams.js";
import { type Handler, type LoopDeps, tick } from "../../src/work/run.js";
import { FakeModel } from "../support/model.js";
import { devSettings, TestClock } from "../support/platform.js";
import { ACCESS_URL, addPerson, asOwner, harness, unique } from "./support.js";

const FIRST = unique("ornek-pause-first");
const NEXT = unique("ornek-pause-next");
const OTHER = unique("ornek-pause-other");
const TEAM = "ornek-ekip";
const TEAMS: Team[] = [
  {
    key: TEAM,
    mark: "OE",
    name: "Örnek ekip",
    starts_on: ["hand"],
    brains: "all",
    steps: [
      { id: "first", worker: FIRST },
      { id: "next", worker: NEXT },
    ],
  } as unknown as Team,
  {
    key: "ornek-yalniz",
    mark: "OY",
    name: "Örnek yalnız",
    starts_on: ["hand"],
    brains: ["ornek-hic-biri"],
    steps: [{ id: "other", worker: OTHER }],
  } as unknown as Team,
];

const email = `${unique("founder")}@example.com`;
let h: ReturnType<typeof harness>;
let me = "";
const pool = nodePool(ACCESS_URL, () => {});
const data: Data = createData(pool);
const clock = new TestClock();

beforeAll(async () => {
  h = harness(devSettings(email), { teams: TEAMS });
  me = (await addPerson(h.data, { email, name: "Örnek Kurucu" })).id;
  for (const worker of [FIRST, NEXT, OTHER]) {
    await asOwner(
      "insert into worker_card (worker, n, card, status) values ($1, 1, $2::jsonb, 'current')",
      [
        worker,
        JSON.stringify({
          worker,
          budget: { usd: "0", seconds: 10 },
          writes: ["gap"],
          starts_on: ["hand"],
          keep_messages: false,
          instructions: "Örnek.",
        }),
      ],
    );
  }
});
afterAll(async () => {
  await h.end();
  await pool.end();
});

async function newBrain() {
  const r = await asOwner<{ id: string; slug: string }>(
    `insert into brain (kind, slug, name) values ('company', $1, 'Örnek Şirket') returning id::text, slug`,
    [unique("ornek-pause")],
  );
  return r[0] as { id: string; slug: string };
}

async function newTask(worker: string, brainId: string, parent: string | null = null) {
  const r = await asOwner<{ id: string }>(
    `insert into task (brain_id, worker, kind, trigger, state, asked_by, parent_id)
     values ($1, $2, 'research', 'hand', 'queued', $3, $4) returning id::text`,
    [brainId, worker, me, parent],
  );
  return r[0]?.id as string;
}

const stateOf = async (id: string) =>
  (await asOwner<{ state: string }>("select state from task where id = $1", [id]))[0]?.state;

const step: Handler = async (_task, _card, tools) => {
  await tools.step({ verb: "checked", target: "ornek:pause" });
  return { handover: "Örnek: done." };
};

const deps = (handlers: Record<string, Handler>): LoopDeps => ({
  data,
  provider: new FakeModel(clock),
  clock,
  log: () => {},
  handlers,
  settleMs: 2_000,
});

const post = (slug: string, team: string, move: "pause" | "resume", body?: unknown) =>
  h.call(`/api/brains/${slug}/teams/${team}/${move}`, {
    method: "POST",
    ...(body === undefined ? {} : { body }),
  });

describe("a paused team in Brain A takes no step there, and still takes them in Brain B (A1.3)", () => {
  it("its first steps and the next steps of its jobs wait in A; the same team runs in B; resumed, A runs", async () => {
    const a = await newBrain();
    const b = await newBrain();
    const rootA = await newTask(FIRST, a.id);
    const nextA = await newTask(NEXT, a.id, rootA);
    const rootB = await newTask(FIRST, b.id);
    const r = await post(a.slug, TEAM, "pause", { reason: "Örnek: veriler gözden geçiriliyor" });
    expect(r.status, JSON.stringify(r.json)).toBe(200);

    const handlers = { [FIRST]: step, [NEXT]: step };
    expect(await tick(deps(handlers), rootA, { rounds: false })).toMatchObject({ kind: "idle" });
    expect(await tick(deps(handlers), nextA, { rounds: false })).toMatchObject({ kind: "idle" });
    expect(await stateOf(rootA)).toBe("queued");
    expect(await stateOf(nextA)).toBe("queued");
    expect(await tick(deps(handlers), rootB, { rounds: false })).toMatchObject({
      kind: "ran",
      state: "done",
    });

    // The house check does not count a held step as due and stuck; the loop's note says it is paused.
    const notes = await data.duePausedTasks();
    expect(notes.filter((n) => n.brainId === a.id).map((n) => n.id)).toContain(rootA);
    expect(notes.some((n) => n.brainId === b.id)).toBe(false);

    expect((await post(a.slug, TEAM, "resume")).status).toBe(200);
    expect(await tick(deps(handlers), rootA, { rounds: false })).toMatchObject({ state: "done" });
    expect(await tick(deps(handlers), nextA, { rounds: false })).toMatchObject({ state: "done" });
  });

  it("a step running when its team is paused ends cleanly; the job's next step then waits", async () => {
    const a = await newBrain();
    const root = await newTask(FIRST, a.id);
    const next = await newTask(NEXT, a.id, root);
    const pausing: Handler = async (task, card, tools) => {
      const done = await step(task, card, tools);
      const r = await post(a.slug, TEAM, "pause", { reason: "Örnek: bekle" });
      expect(r.status).toBe(200);
      return done;
    };
    expect(
      await tick(deps({ [FIRST]: pausing, [NEXT]: step }), root, { rounds: false }),
    ).toMatchObject({ kind: "ran", state: "done" });
    expect(await stateOf(root)).toBe("done");
    const steps = await asOwner<{ verb: string }>(
      "select verb from run_step where task_id = $1 order by n",
      [root],
    );
    expect(steps.map((s) => s.verb)).toContain("checked");
    expect(await tick(deps({ [NEXT]: step }), next, { rounds: false })).toMatchObject({
      kind: "idle",
    });
    expect(await stateOf(next)).toBe("queued");
    await post(a.slug, TEAM, "resume");
  });

  it("by the job's first step: any step of its job is held, a job that starts with a later step is not", async () => {
    const a = await newBrain();
    const root = await newTask(FIRST, a.id);
    await asOwner("update task set state = 'done' where id = $1", [root]);
    // A worker of another team, as a step of this team's job: held, as the job is the team's.
    const outside = await newTask(OTHER, a.id, root);
    // A job of its own that starts with the team's second step (as a grade or a check job does): not the team's.
    const own = await newTask(NEXT, a.id);
    expect((await post(a.slug, TEAM, "pause", { reason: "Örnek" })).status).toBe(200);
    const handlers = { [OTHER]: step, [NEXT]: step };
    expect(await tick(deps(handlers), outside, { rounds: false })).toMatchObject({ kind: "idle" });
    expect(await tick(deps(handlers), own, { rounds: false })).toMatchObject({ state: "done" });
    await post(a.slug, TEAM, "resume");
    expect(await tick(deps(handlers), outside, { rounds: false })).toMatchObject({ state: "done" });
  });

  it("the old one-agent switch still holds a worker everywhere, beside the team switch", async () => {
    const a = await newBrain();
    const root = await newTask(FIRST, a.id);
    await asOwner(
      "insert into worker_switch (worker, paused) values ($1, true) on conflict (worker) do update set paused = true",
      [FIRST],
    );
    expect(await tick(deps({ [FIRST]: step }), root, { rounds: false })).toMatchObject({
      kind: "idle",
    });
    await asOwner("update worker_switch set paused = false where worker = $1", [FIRST]);
    expect(await tick(deps({ [FIRST]: step }), root, { rounds: false })).toMatchObject({
      state: "done",
    });
  });
});

describe("the routes (A1.3)", () => {
  it("pausing asks one line of reason, writes one audit line, and the teams read says it is paused", async () => {
    const a = await newBrain();
    expect((await post(a.slug, TEAM, "pause")).status).toBe(400);
    expect((await post(a.slug, TEAM, "pause", { reason: "   " })).status).toBe(400);
    expect((await post(a.slug, TEAM, "pause", { reason: "x".repeat(201) })).status).toBe(400);
    const r = await post(a.slug, TEAM, "pause", { reason: "  Örnek: tek satır  " });
    expect(r.status).toBe(200);
    const reply = teamPauseReply.parse(r.json);
    expect(reply.paused).toMatchObject({
      reason: "Örnek: tek satır",
      by: { id: me, name: "Örnek Kurucu" },
    });
    const row = await asOwner<{ first: string; reason: string; by: string }>(
      `select team_pauses -> $2::text ->> 'first' as first, team_pauses -> $2::text ->> 'reason' as reason,
              team_pauses -> $2::text ->> 'by' as by
         from brain where id = $1`,
      [a.id, TEAM],
    );
    expect(row[0]).toEqual({ first: FIRST, reason: "Örnek: tek satır", by: me });
    const whole = await asOwner<Record<string, unknown>>("select * from brain where id = $1", [
      a.id,
    ]);
    expect(brain.safeParse(whole[0]).success).toBe(true);
    expect(brainTeamPause.safeParse(brain.parse(whole[0]).team_pauses[TEAM]).success).toBe(true);

    const teams = await h.call(`/api/brains/${a.slug}/teams`);
    expect(teams.status).toBe(200);
    const line = brainTeamsReply.parse(teams.json).teams.find((t) => t.key === TEAM);
    expect(line?.paused).toMatchObject({ reason: "Örnek: tek satır", by: { id: me } });

    expect((await post(a.slug, TEAM, "resume")).json).toEqual({ paused: null });
    const after = brainTeamsReply
      .parse((await h.call(`/api/brains/${a.slug}/teams`)).json)
      .teams.find((t) => t.key === TEAM);
    expect(after?.paused).toBeNull();
    const audit = await asOwner<{ action: string; detail: Record<string, unknown> }>(
      "select action, detail from audit where object = $1 order by id",
      [`brain:${a.id}`],
    );
    expect(audit).toEqual([
      { action: "team.pause", detail: { team: TEAM, reason: "Örnek: tek satır" } },
      { action: "team.resume", detail: { team: TEAM } },
    ]);
  });

  it("a team this Brain does not have, an unknown team or Brain: 404 on pause, and nothing is written", async () => {
    const a = await newBrain();
    const body = { reason: "Örnek" };
    expect((await post(a.slug, "ornek-yalniz", "pause", body)).status).toBe(404);
    expect((await post(a.slug, "ornek-yok", "pause", body)).status).toBe(404);
    expect((await post(a.slug, "Not_A_Key", "pause", body)).status).toBe(404);
    expect((await post("ornek-yok-boyle-bir-beyin", TEAM, "pause", body)).status).toBe(404);
    const rows = await asOwner<{ p: unknown }>("select team_pauses as p from brain where id = $1", [
      a.id,
    ]);
    expect(rows[0]?.p).toEqual({});
  });

  it("a team gone from the file can still be resumed, so its pause never sticks", async () => {
    const a = await newBrain();
    await asOwner(
      `update brain set team_pauses = jsonb_build_object('ornek-eski-ekip',
         jsonb_build_object('first', $2::text, 'reason', 'Örnek', 'by', $3::text, 'at', now()))
        where id = $1`,
      [a.id, FIRST, me],
    );
    expect((await post(a.slug, "ornek-eski-ekip", "resume")).status).toBe(200);
    const rows = await asOwner<{ p: unknown }>("select team_pauses as p from brain where id = $1", [
      a.id,
    ]);
    expect(rows[0]?.p).toEqual({});
    expect((await post("ornek-yok-boyle-bir-beyin", TEAM, "resume")).status).toBe(404);
  });
});
