// A3.1: a team with `runner: true` goes on by its file. Through the real loop and database: the steps start in the
// file's order, a gate stops the work with one approval in Bekleyen, the answer moves it on without running the step
// again, a "no" ends the job at the gate, and the floor of gates stops a file that has none. Every move is a Geçmiş
// line. Made-up workers that call no model (no money), live in this file only. Örnek data only.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createData, type Data } from "../../src/data/index.js";
import { nodePool } from "../../src/platform/node.js";
import { teamsFromText } from "../../src/teams.js";
import { type Handler, type HandlerResult, type LoopDeps, tick } from "../../src/work/run.js";
import { devSettings, TestClock } from "../support/platform.js";
import { ACCESS_URL, addPerson, asOwner, harness, unique } from "./support.js";

const email = `${unique("founder")}@example.com`;
let h: ReturnType<typeof harness>;
let me = "";
const pool = nodePool(ACCESS_URL, () => {});
const data: Data = createData(pool);
const clock = new TestClock();

beforeAll(async () => {
  h = harness(devSettings(email));
  me = (await addPerson(h.data, { email, name: "Örnek Kurucu" })).id;
});
afterAll(async () => {
  await h.end();
  await pool.end();
});

async function newBrain() {
  const r = await asOwner<{ id: string; slug: string }>(
    "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Şirket') returning id::text, slug",
    [unique("ornek-runner")],
  );
  return r[0] as { id: string; slug: string };
}

/** A worker that calls no model: it is started with budget 0, outside the month's room. */
async function newWorker(startsOn: string[] = ["hand"]) {
  const name = unique("ornek-run");
  await asOwner(
    "insert into worker_card (worker, n, card, status) values ($1, 1, $2::jsonb, 'current')",
    [
      name,
      JSON.stringify({
        worker: name,
        budget: { usd: 0, tool_calls: 0, seconds: 60 },
        writes: [],
        starts_on: startsOn,
        keep_messages: false,
      }),
    ],
  );
  return name;
}

/** A runner team of three made-up workers, its steps in the order given; `gate` names the step that has a gate. */
function fileOf(workers: { id: string; worker: string; more?: string }[], gate: string | null) {
  const steps = workers
    .map((w) =>
      w.id === gate
        ? `      - {id: ${w.id}, worker: ${w.worker}, gate: {item: approve, label: Örnek onay}}`
        : `      - {id: ${w.id}, worker: ${w.worker}${w.more ? `, ${w.more}` : ""}}`,
    )
    .join("\n");
  return teamsFromText(`
teams:
  - key: ornek
    mark: OR
    name: Örnek ekip
    starts_on: [hand]
    runner: true
    steps:
${steps}
`);
}

async function rootTask(worker: string, brainId: string) {
  const r = await asOwner<{ id: string }>(
    `insert into task (brain_id, worker, kind, trigger, budget_usd, state, asked_by)
     values ($1, $2, 'research', 'hand', 0, 'queued', $3) returning id::text`,
    [brainId, worker, me],
  );
  return r[0]?.id as string;
}

const ran: string[] = [];
/** Each handler says its worker's name when it runs; `extra` is added to its result. */
const handlers = (workers: string[], extra: Record<string, Partial<HandlerResult>> = {}) =>
  Object.fromEntries(
    workers.map((w): [string, Handler] => [
      w,
      async () => {
        ran.push(w);
        return {
          handover: `Örnek: ${w} done.`,
          // Events of a runner step start nothing: the file decides.
          raise: [{ event: "ornek.never", input: {} }],
          ...extra[w],
        };
      },
    ]),
  );

const deps = (teams: ReturnType<typeof fileOf>, hs: Record<string, Handler>): LoopDeps => ({
  data,
  provider: {
    send: async () => {
      throw new Error("no model here");
    },
  } as unknown as LoopDeps["provider"],
  clock,
  log: () => {},
  handlers: hs,
  teams,
  settleMs: 2_000,
  stepRetryMs: [0, 0],
});

const run = (d: LoopDeps, id: string) => tick(d, id, { rounds: false });

const row = async (id: string) =>
  (
    await asOwner<{
      state: string;
      wait_item: string | null;
      worker: string;
      parent_id: string | null;
    }>("select state, wait_item::text, worker, parent_id::text from task where id = $1", [id])
  )[0];

const verbs = async (id: string) =>
  (
    await asOwner<{ verb: string; target: string | null }>(
      "select verb, target from run_step where task_id = $1 order by n",
      [id],
    )
  ).map((s) => `${s.verb}${s.target ? ` ${s.target}` : ""}`);

const decide = (item: string, decision: string) =>
  h.call(`/api/queue/${item}/decide`, {
    method: "POST",
    // A3.2: a "no" at a team's gate is Reddet, with a reason.
    body: decision === "reject" ? { decision, reason: "not_needed" } : { decision },
  });

describe("a team runs from its file (A3.1)", () => {
  it("two steps swapped and a gate added: the new order, a stop at the gate, on after Onayla, each move in Geçmiş", async () => {
    const b = await newBrain();
    const [draft, check, grade] = [await newWorker(), await newWorker(), await newWorker()];
    // The file's order: draft, grade (with a gate), check. No code knows this order.
    const teams = fileOf(
      [
        { id: "draft", worker: draft },
        { id: "grade", worker: grade },
        { id: "check", worker: check },
      ],
      "grade",
    );
    const d = deps(teams, handlers([draft, check, grade]));
    ran.length = 0;

    const root = await rootTask(draft, b.id);
    const first = await run(d, root);
    expect(first).toMatchObject({ kind: "ran", state: "done" });
    const second = first.kind === "ran" ? first.followUps : [];
    expect(second).toHaveLength(1);
    expect(await row(second[0] as string)).toMatchObject({
      worker: grade,
      parent_id: root,
      state: "queued",
    });
    expect(await verbs(root)).toEqual(["next step:grade"]);

    // The gate: the step waits for a person with one approval in Bekleyen.
    const gated = await run(d, second[0] as string);
    expect(gated).toMatchObject({ kind: "ran", state: "person" });
    const waiting = await row(second[0] as string);
    expect(waiting?.state).toBe("person");
    const item = waiting?.wait_item as string;
    const items = await asOwner<{ kind: string; title: string; payload: { what: string } }>(
      "select kind, title, payload from queue_item where id = $1",
      [item],
    );
    expect(items[0]).toMatchObject({ kind: "approve", title: "Örnek ekip: onayınız gerekiyor" });
    expect(items[0]?.payload.what).toContain("Örnek onay");
    // Nothing after the gate started yet.
    expect(await asOwner("select 1 from task where parent_id = $1", [second[0]])).toHaveLength(0);

    expect((await decide(item, "approve")).status).toBe(200);
    expect((await row(second[0] as string))?.state).toBe("queued");
    const after = await run(d, second[0] as string);
    expect(after).toMatchObject({ kind: "ran", state: "done" });
    const third = after.kind === "ran" ? after.followUps : [];
    expect(await row(third[0] as string)).toMatchObject({ worker: check });
    expect(await verbs(second[0] as string)).toEqual([
      `gate queue_item:${item}`,
      `gate_passed queue_item:${item}`,
      "next step:check",
    ]);

    const last = await run(d, third[0] as string);
    expect(last).toMatchObject({ kind: "ran", state: "done", followUps: [] });
    expect(await verbs(third[0] as string)).toEqual(["team_done team:ornek"]);
    // Each step's work ran once, in the file's order; the events raised started nothing.
    expect(ran).toEqual([draft, grade, check]);
    expect(await asOwner("select 1 from task where root_id = $1", [root])).toHaveLength(3);

    // Geçmiş: every move of the runner, and the person's answer, is a line of the job.
    const lines = await asOwner<{ kind: string; act: string }>(
      "select kind, act from history_line where brain_id = $1 order by at, id",
      [b.id],
      true,
    );
    const acts = lines.map((l) => `${l.kind}:${l.act}`);
    for (const want of [
      "step:next",
      "step:gate",
      "decision:approve",
      "step:gate_passed",
      "step:team_done",
    ]) {
      expect(acts).toContain(want);
    }
  });

  it("a no at the gate ends the job there: nothing after it starts", async () => {
    const b = await newBrain();
    const [draft, grade] = [await newWorker(), await newWorker()];
    const teams = fileOf(
      [
        { id: "draft", worker: draft },
        { id: "grade", worker: grade },
      ],
      "draft",
    );
    const d = deps(teams, handlers([draft, grade]));
    ran.length = 0;
    const root = await rootTask(draft, b.id);
    expect(await run(d, root)).toMatchObject({ state: "person" });
    const item = (await row(root))?.wait_item as string;
    expect((await decide(item, "reject")).status).toBe(200);
    expect(await run(d, root)).toMatchObject({ state: "done", followUps: [] });
    expect(await asOwner("select 1 from task where parent_id = $1", [root])).toHaveLength(0);
    expect(await verbs(root)).toContain(`gate_refused queue_item:${item}`);
    expect(ran).toEqual([draft]);
  });

  it("the floor of gates: a file with no gate still stops where the work holds a fact about a person", async () => {
    const b = await newBrain();
    const [draft, grade] = [await newWorker(), await newWorker()];
    const teams = fileOf(
      [
        { id: "draft", worker: draft },
        { id: "grade", worker: grade },
      ],
      null,
    );
    const d = deps(teams, handlers([draft, grade], { [draft]: { floor: ["person_fact"] } }));
    const root = await rootTask(draft, b.id);
    expect(await run(d, root)).toMatchObject({ state: "person" });
    const item = (await row(root))?.wait_item as string;
    const what = await asOwner<{ what: string }>(
      "select payload->>'what' as what from queue_item where id = $1",
      [item],
    );
    expect(what[0]?.what).toContain("Bir kişi hakkında bilgi var.");
    expect(await asOwner("select 1 from task where parent_id = $1", [root])).toHaveLength(0);
  });

  it("a team without runner: true goes on by its events, as before", async () => {
    const b = await newBrain();
    const [draft, grade] = [await newWorker(), await newWorker()];
    const teams = teamsFromText(`
teams:
  - key: ornek
    mark: OR
    name: Örnek ekip
    starts_on: [hand]
    steps:
      - {id: draft, worker: ${draft}}
      - {id: grade, worker: ${grade}, gate: {item: approve, label: Örnek onay}}
`);
    const d = deps(teams, handlers([draft, grade]));
    const root = await rootTask(draft, b.id);
    expect(await run(d, root)).toMatchObject({ state: "done", followUps: [] });
    expect(await verbs(root)).toEqual([]);
  });

  it("a loop goes back through the real loop while gaps are left, at most its limit, then the job ends", async () => {
    const b = await newBrain();
    const [draft, check, grade] = [await newWorker(), await newWorker(), await newWorker()];
    const teams = fileOf(
      [
        { id: "draft", worker: draft },
        { id: "check", worker: check },
        { id: "grade", worker: grade, more: "loop: {to: check, when: gaps_left, limit: 1}" },
      ],
      null,
    );
    const d = deps(teams, handlers([draft, check, grade], { [grade]: { says: { gaps_left: 2 } } }));
    ran.length = 0;
    let next: string[] = [await rootTask(draft, b.id)];
    while (next.length > 0 && ran.length < 10) {
      const end = await run(d, next[0] as string);
      expect(end).toMatchObject({ kind: "ran", state: "done" });
      next = end.kind === "ran" ? end.followUps : [];
    }
    expect(ran).toEqual([draft, check, grade, check, grade]);
  });

  it("a run that died between its gate and the gate's line: after the answer it goes on once, its work not run again", async () => {
    const b = await newBrain();
    const [draft, grade] = [await newWorker(), await newWorker()];
    const teams = fileOf(
      [
        { id: "draft", worker: draft },
        { id: "grade", worker: grade },
      ],
      "draft",
    );
    const d = deps(teams, handlers([draft, grade]));
    ran.length = 0;
    const root = await rootTask(draft, b.id);
    // What the runner writes in one piece of work with the wait, and nothing after it: the run died there.
    await asOwner(
      "update task set state = 'running', attempts = 1, lease_until = now() + interval '1 minute' where id = $1",
      [root],
    );
    const item = await data.jobs.ask({
      taskId: root,
      attempts: 1,
      ask: {
        reason: "approve",
        title: "Örnek ekip: onayınız gerekiyor",
        what: "Örnek onay",
        gate: {
          team: "ornek",
          step: "draft",
          floor: [],
          onward: { to: "grade", branch: null, looped: false },
        },
      },
    });
    expect((await decide(item as string, "approve")).status).toBe(200);
    const end = await run(d, root);
    expect(end).toMatchObject({ kind: "ran", state: "done" });
    expect(await verbs(root)).toEqual([
      `gate queue_item:${item}`,
      `gate_passed queue_item:${item}`,
      "next step:grade",
    ]);
    expect(ran).toEqual([]);
    // Taken once more (a run that died before its end): no second next step, no work run.
    await asOwner("update task set state = 'queued', wake_at = now() where id = $1", [root]);
    expect(await run(d, root)).toMatchObject({ state: "done" });
    expect(await asOwner("select 1 from task where parent_id = $1", [root])).toHaveLength(1);
    expect(ran).toEqual([]);
  });

  it("a failed runner step starts nothing by its events", async () => {
    const b = await newBrain();
    const [draft, grade] = [await newWorker(), await newWorker()];
    const event = `ornek.${draft.replaceAll("-", "_")}`;
    await newWorker([event]);
    const teams = fileOf(
      [
        { id: "draft", worker: draft },
        { id: "grade", worker: grade },
      ],
      null,
    );
    const d = deps(
      teams,
      handlers([draft, grade], {
        [draft]: { failed: { reason: "bad_reply", why: "Örnek" }, raise: [{ event, input: {} }] },
      }),
    );
    const root = await rootTask(draft, b.id);
    expect(await run(d, root)).toMatchObject({ state: "failed", followUps: [] });
    expect(await asOwner("select 1 from task where parent_id = $1", [root])).toHaveLength(0);
  });

  it("a next step that cannot start (its worker is switched off) ends the step failed and says so; the job does not end quietly", async () => {
    const b = await newBrain();
    const [draft, grade] = [await newWorker(), await newWorker()];
    await asOwner("insert into worker_switch (worker, paused) values ($1, true)", [grade]);
    const teams = fileOf(
      [
        { id: "draft", worker: draft },
        { id: "grade", worker: grade },
      ],
      null,
    );
    const d = deps(teams, handlers([draft, grade]));
    const root = await rootTask(draft, b.id);
    expect(await run(d, root)).toMatchObject({ state: "failed" });
    const steps = await asOwner<{ verb: string; state: string; error: string | null }>(
      "select verb, state, error from run_step where task_id = $1 order by n",
      [root],
    );
    expect(steps).toEqual([
      {
        verb: "next",
        state: "skipped",
        error: "The team's next step grade did not start (no_card).",
      },
    ]);
  });
});
