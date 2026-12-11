// A1.1: the life of a job, one test per arrow of page 4's drawing (step 4b): a cap reached, raised, the job goes on; a
// cap not raised ("Bitir"); a step asks, a person answers, it goes on; an approval; a wait that runs out after its
// Brain's days. No step runs twice; no follow-up is lost. Against the real database, with the fake model and made-up
// workers that live in this file only. It changes the month's cap and the routes, so it runs in a database of its own
// (OWN_DATABASE in vitest.config.ts). Örnek data only.

import { queueLine } from "@hq/contracts";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createData, type Data } from "../../src/data/index.js";
import type { PersonAsk } from "../../src/data/jobs.js";
import { nodePool } from "../../src/platform/node.js";
import { type Handler, type LoopDeps, tick } from "../../src/work/run.js";
import { FakeModel } from "../support/model.js";
import { devSettings, TestClock } from "../support/platform.js";
import { ACCESS_URL, addPerson, asOwner, harness, unique } from "./support.js";

const LIFE_MODEL = "ornek-model-life";
const JOB = "score";
const email = `${unique("founder")}@example.com`;
const guestEmail = `${unique("guest")}@example.com`;

let h: ReturnType<typeof harness>;
let guest: ReturnType<typeof harness>;
let me = "";
const pool = nodePool(ACCESS_URL, () => {});
const data: Data = createData(pool);
const clock = new TestClock();
let fake: FakeModel;
let logs: string[] = [];

beforeAll(async () => {
  h = harness(devSettings(email));
  guest = harness(devSettings(guestEmail));
  me = (await addPerson(h.data, { email, name: "Örnek Kurucu" })).id;
  await addPerson(h.data, { email: guestEmail, name: "Örnek Misafir", role: "guest" });
  await asOwner(
    "insert into model_route (job, model) values ($1, $2) on conflict (job) do update set model = excluded.model",
    [JOB, LIFE_MODEL],
  );
  await asOwner(
    `insert into model_price (model, valid_from, source, usd_in, usd_out)
     values ($1, '2026-11-01', 'https://ornek.example.com/prices', 1, 1) on conflict do nothing`,
    [LIFE_MODEL],
  );
  await asOwner(
    "insert into budget (scope, usd) values ('month', '1000') on conflict (scope) do update set usd = excluded.usd",
  );
});
afterAll(async () => {
  await h.end();
  await guest.end();
  await pool.end();
});
beforeEach(() => {
  fake = new FakeModel(clock);
  logs = [];
});

async function newBrain(waitDays?: number) {
  const r = await asOwner<{ id: string; slug: string }>(
    `insert into brain (kind, slug, name, person_wait_days) values ('company', $1, 'Örnek Şirket', $2)
     returning id::text, slug`,
    [unique("ornek-life"), waitDays ?? 7],
  );
  return r[0] as { id: string; slug: string };
}

async function newWorker(card: Record<string, unknown> = {}) {
  const name = unique("ornek-life");
  await asOwner(
    "insert into worker_card (worker, n, card, status) values ($1, 1, $2::jsonb, 'current')",
    [
      name,
      JSON.stringify({
        worker: name,
        job: JOB,
        budget: { usd: "0.5", seconds: 10 },
        writes: ["gap"],
        starts_on: ["hand"],
        keep_messages: false,
        instructions: "Örnek: answer in one word.",
        ...card,
      }),
    ],
  );
  return name;
}

async function newTask(worker: string, brainId: string, budget = "1") {
  const r = await asOwner<{ id: string }>(
    `insert into task (brain_id, worker, kind, trigger, budget_usd, state, asked_by)
     values ($1, $2, 'research', 'hand', $3::numeric, 'queued', $4) returning id::text`,
    [brainId, worker, budget, me],
  );
  return r[0]?.id as string;
}

const deps = (handlers: Record<string, Handler>): LoopDeps => ({
  data,
  provider: fake,
  clock,
  log: (l) => logs.push(l),
  handlers,
  settleMs: 2_000,
  stepRetryMs: [0, 0],
});

const taskRow = async (id: string) =>
  (
    await asOwner<{
      state: string;
      wait_reason: string | null;
      wait_item: string | null;
      stop_reason: string | null;
      attempts: number;
      budget_usd: string;
      days: number | null;
      handover: string | null;
    }>(
      `select state, wait_reason, wait_item::text, stop_reason, attempts, budget_usd::text, handover,
              round(extract(epoch from wait_until - wait_since) / 86400)::int as days
         from task where id = $1`,
      [id],
    )
  )[0];

const stepsOf = (id: string) =>
  asOwner<{ kind: string; verb: string; state: string }>(
    "select kind, verb, state from run_step where task_id = $1 order by n",
    [id],
  );

const decide = (item: string, body: Record<string, unknown>, as = h) =>
  as.call(`/api/queue/${item}/decide`, { method: "POST", body });

/** One model call; the step by code only once, whatever runs come before (it reads its own steps first). */
const once: Handler = async (_task, card, tools) => {
  const answer = await tools.ask({
    target: "ornek:life",
    system: card.instructions,
    messages: [{ role: "user", content: "Örnek." }],
    maxTokens: 10,
  });
  if (!(await tools.stepsBefore()).some((s) => s.verb === "checked")) {
    await tools.step({ verb: "checked", target: "ornek:life" });
  }
  return { handover: answer.ok ? "Örnek: done." : `no answer: ${answer.why}` };
};

describe("a cap reached, raised, the job goes on (A1.1)", () => {
  it("the step's own cap: it waits on its spend card; Sınırı yükselt with a higher number puts it back; it runs once more and is done", async () => {
    const b = await newBrain();
    const w = await newWorker();
    const id = await newTask(w, b.id, "0.000001");
    let runs = 0;
    const counted: Handler = async (task, card, tools) => {
      runs += 1;
      return once(task, card, tools);
    };
    const first = await tick(deps({ [w]: counted }), id, { rounds: false });
    expect(first).toMatchObject({ kind: "ran", state: "person", task: id });
    const waiting = await taskRow(id);
    expect(waiting).toMatchObject({
      state: "person",
      wait_reason: "cap",
      stop_reason: null,
      attempts: 0,
    });
    expect(waiting?.days).toBe(7);
    expect(waiting?.handover).toMatch(/^Waiting for a person: /);
    const item = waiting?.wait_item as string;
    const card = await asOwner<{ kind: string; cap: string }>(
      "select kind, payload->>'cap' as cap from queue_item where id = $1",
      [item],
    );
    expect(card).toEqual([{ kind: "spend", cap: "run" }]);
    expect(fake.sent).toHaveLength(0);
    // The Bekleyen line says which cap, that a number lifts it, and how many steps wait.
    const list = await h.call(`/api/queue?brain=${b.slug}`);
    const line = queueLine
      .array()
      .parse((list.json as { items: unknown[] }).items)
      .find((l) => l.id === item);
    expect(line?.cap).toMatchObject({ cap: "run", raisable: true, waiting: 1 });
    // Contract list 7, line 5: a founder also sees the cap and the spend in dollars, as the wrapper wrote them.
    expect(typeof line?.cap?.cap_usd).toBe("number");
    expect(typeof line?.cap?.spent_usd).toBe("number");
    // Never taken while it waits.
    expect(await data.takeTask({ workers: [w], leaseSeconds: 60, only: id })).toBeNull();

    // Approve with no number, or a number not above the cap, or by a person who does not see money: refused.
    expect((await decide(item, { decision: "approve" })).status).toBe(400);
    expect((await decide(item, { decision: "approve", cap_usd: 0.0000005 })).status).toBe(400);
    expect((await decide(item, { decision: "approve", cap_usd: 1 }, guest)).status).toBe(403);
    expect((await taskRow(id))?.state).toBe("person");

    const raised = await decide(item, { decision: "approve", cap_usd: 0.4 });
    expect(raised.status, JSON.stringify(raised.json)).toBe(200);
    expect(await taskRow(id)).toMatchObject({
      state: "queued",
      wait_item: null,
      budget_usd: "0.4",
    });
    const audit = await asOwner<{ person: string; detail: Record<string, string> }>(
      "select person_id::text as person, detail from audit where action = 'job.cap_raised' and object = $1",
      [`task:${id}`],
    );
    expect(audit).toEqual([
      { person: me, detail: { item, cap: "run", from_usd: "0.000001", to_usd: "0.4" } },
    ]);

    const second = await tick(deps({ [w]: counted }), id, { rounds: false });
    expect(second).toMatchObject({ kind: "ran", state: "done", task: id });
    expect(runs).toBe(2);
    expect(fake.sent).toHaveLength(1);
    // One refused call, one call made, one step by code: nothing ran twice.
    expect(await stepsOf(id)).toEqual([
      { kind: "note", verb: "skipped", state: "skipped" },
      { kind: "model", verb: "asked", state: "ok" },
      { kind: "tool", verb: "checked", state: "ok" },
    ]);
  });

  it("Bitir: the step stops with the reason cap and keeps what it made; the card closes", async () => {
    const b = await newBrain();
    const w = await newWorker();
    const id = await newTask(w, b.id, "0.000001");
    expect(await tick(deps({ [w]: once }), id, { rounds: false })).toMatchObject({
      state: "person",
    });
    const item = (await taskRow(id))?.wait_item as string;
    const ended = await decide(item, { decision: "dismiss" });
    expect(ended.status, JSON.stringify(ended.json)).toBe(200);
    expect(await taskRow(id)).toMatchObject({
      state: "stopped",
      stop_reason: "cap",
      wait_item: null,
    });
    expect(await stepsOf(id)).toEqual([{ kind: "note", verb: "skipped", state: "skipped" }]);
  });

  it("a cap no number lifts here (the card's own): the step stops at once with the reason cap, no wait", async () => {
    const b = await newBrain();
    const w = await newWorker({ budget: { usd: "0.000001", seconds: 10 } });
    const id = await newTask(w, b.id, "1");
    expect(await tick(deps({ [w]: once }), id, { rounds: false })).toMatchObject({
      state: "stopped",
    });
    expect(await taskRow(id)).toMatchObject({
      state: "stopped",
      stop_reason: "cap",
      wait_reason: null,
    });
    const card = await asOwner<{ id: string; cap: string }>(
      "select id::text, payload->>'cap' as cap from queue_item where task_id = $1 and kind = 'spend'",
      [id],
    );
    expect(card.map((c) => c.cap)).toEqual(["worker"]);
    // Its card takes no number; approve only closes it, as before.
    expect((await decide(card[0]?.id as string, { decision: "approve", cap_usd: 1 })).status).toBe(
      400,
    );
    expect((await decide(card[0]?.id as string, { decision: "approve" })).status).toBe(200);
    expect((await taskRow(id))?.state).toBe("stopped");
  });

  it("a round's cap: the new number goes on the round's root, and every step waiting on the card goes on", async () => {
    const b = await newBrain();
    const root = (
      await asOwner<{ id: string }>(
        `insert into task (brain_id, worker, kind, trigger, budget_usd, state)
         values ($1, 'research-plan', 'research', 'hand', 2, 'queued') returning id::text`,
        [b.id],
      )
    )[0]?.id as string;
    const steps: string[] = [];
    for (let i = 0; i < 2; i += 1) {
      steps.push(
        (
          await asOwner<{ id: string }>(
            `insert into task (brain_id, worker, kind, trigger, parent_id, budget_usd, state, wait_reason, wait_since, wait_until)
             values ($1, 'reader', 'research', 'ask', $2, 0.5, 'person', 'cap', now(), now() + interval '7 days')
             returning id::text`,
            [b.id, root],
          )
        )[0]?.id as string,
      );
    }
    const item = (
      await asOwner<{ id: string }>(
        `insert into queue_item (brain_id, kind, title, payload, task_id, worker)
         values ($1, 'spend', 'Örnek: turun sınırı', $2::jsonb, $3, 'reader') returning id::text`,
        [b.id, JSON.stringify({ why: "cap", cap: "round", round: `research:${root}` }), steps[0]],
      )
    )[0]?.id as string;
    await asOwner("update task set wait_item = $1 where id = any($2::uuid[])", [item, steps]);
    expect((await decide(item, { decision: "approve", cap_usd: 1.5 })).status).toBe(400);
    const r = await decide(item, { decision: "approve", cap_usd: 5 });
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    expect((await taskRow(root))?.budget_usd).toBe("5");
    for (const s of steps)
      expect(await taskRow(s)).toMatchObject({ state: "queued", budget_usd: "0.5" });
  });
});

describe("caps that stop rather than wait (A1.1, review)", () => {
  it("a worker that holds other work for its result (a giveUp) stops at its own cap with the reason cap", async () => {
    const b = await newBrain();
    const w = await newWorker();
    const id = await newTask(w, b.id, "0.000001");
    let gaveUp = 0;
    const holds = Object.assign(once, {}) as Handler & { giveUp?: () => Promise<void> };
    const withGiveUp: Handler = Object.assign(((t, c, tools) => holds(t, c, tools)) as Handler, {
      giveUp: async () => {
        gaveUp += 1;
      },
    });
    expect(await tick(deps({ [w]: withGiveUp }), id, { rounds: false })).toMatchObject({
      state: "stopped",
    });
    expect(await taskRow(id)).toMatchObject({
      state: "stopped",
      stop_reason: "cap",
      wait_item: null,
    });
    expect(gaveUp).toBe(1);
  });

  it("the Answerer never waits at a cap: Ask and the exam wait for the answer now", async () => {
    const b = await newBrain();
    await asOwner(
      `insert into worker_card (worker, n, card, status) values ('answerer', 1, $1::jsonb, 'current')
       on conflict do nothing`,
      [
        JSON.stringify({
          worker: "answerer",
          job: JOB,
          budget: { usd: "0.5", seconds: 10 },
          writes: [],
          starts_on: ["hand"],
          keep_messages: false,
          instructions: "Örnek.",
        }),
      ],
    );
    const id = await newTask("answerer", b.id, "0.000001");
    expect(await tick(deps({ answerer: once }), id, { rounds: false })).toMatchObject({
      state: "stopped",
    });
    expect(await taskRow(id)).toMatchObject({ state: "stopped", stop_reason: "cap" });
  });

  it("a step's own cap is raised only up to its card's cap, and says so", async () => {
    const b = await newBrain();
    const w = await newWorker();
    const id = await newTask(w, b.id, "0.000001");
    await tick(deps({ [w]: once }), id, { rounds: false });
    const item = (await taskRow(id))?.wait_item as string;
    const over = await decide(item, { decision: "approve", cap_usd: 0.6 });
    expect(over.status).toBe(400);
    expect(JSON.stringify(over.json)).toContain("card caps one run at 0.5 dollars");
    expect((await decide(item, { decision: "approve", cap_usd: 0.5 })).status).toBe(200);
  });

  it("answered before its run ended: the old run writes nothing more, and the step runs once more", async () => {
    const b = await newBrain();
    const w = await newWorker();
    const id = await newTask(w, b.id, "0.000001");
    const quick: Data = {
      ...data,
      endCapRun: async (task, handover, stop) => {
        const item = (await taskRow(task.id))?.wait_item as string;
        expect((await decide(item, { decision: "approve", cap_usd: 0.5 })).status).toBe(200);
        return data.endCapRun(task, handover, stop);
      },
    };
    const first = await tick({ ...deps({ [w]: once }), data: quick }, id, { rounds: false });
    expect(first).toMatchObject({ state: "lost" });
    // Only the refusal's own line: no "stopped" line from the old run.
    expect(await stepsOf(id)).toEqual([{ kind: "note", verb: "skipped", state: "skipped" }]);
    expect((await taskRow(id))?.state).toBe("queued");
    expect(await tick(deps({ [w]: once }), id, { rounds: false })).toMatchObject({ state: "done" });
  });
});

describe("a round's cap not raised (A1.1)", () => {
  it("Bitir on a round's card: the waiting steps stop with the reason cap, and the round's tasks not begun stop too", async () => {
    const b = await newBrain();
    const root = (
      await asOwner<{ id: string }>(
        `insert into task (brain_id, worker, kind, trigger, budget_usd, state)
         values ($1, 'research-plan', 'research', 'hand', 2, 'person') returning id::text`,
        [b.id],
      ).catch(() => [])
    )[0]?.id;
    expect(root).toBeUndefined(); // a wait needs its reason and times: the database refuses a bare one
    const plan = (
      await asOwner<{ id: string }>(
        `insert into task (brain_id, worker, kind, trigger, budget_usd, state, wait_reason, wait_since, wait_until)
         values ($1, 'research-plan', 'research', 'hand', 2, 'person', 'cap', now(), now() + interval '7 days')
         returning id::text`,
        [b.id],
      )
    )[0]?.id as string;
    const queued = (
      await asOwner<{ id: string }>(
        `insert into task (brain_id, worker, kind, trigger, parent_id, budget_usd, state)
         values ($1, 'fetcher', 'intake', 'ask', $2, 0.5, 'queued') returning id::text`,
        [b.id, plan],
      )
    )[0]?.id as string;
    const item = (
      await asOwner<{ id: string }>(
        `insert into queue_item (brain_id, kind, title, payload, task_id, worker)
         values ($1, 'spend', 'Örnek: turun sınırı', $2::jsonb, $3, 'research-plan') returning id::text`,
        [b.id, JSON.stringify({ why: "cap", cap: "round", round: `research:${plan}` }), plan],
      )
    )[0]?.id as string;
    await asOwner("update task set wait_item = $1 where id = $2", [item, plan]);
    const r = await decide(item, { decision: "dismiss" });
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    expect(await taskRow(plan)).toMatchObject({
      state: "stopped",
      stop_reason: "cap",
      budget_usd: "2",
    });
    expect((await taskRow(queued))?.state).toBe("stopped");
  });
});

describe("a step asks, a person answers, it goes on (A1.1, R10)", () => {
  const question: PersonAsk = {
    reason: "question",
    question: {
      question: "Örnek: hangi yılın rakamları?",
      choices: [
        { key: "y2025", label: "Yalnız 2025" },
        { key: "all", label: "Hepsi" },
      ],
      pick: "y2025",
      why: "Örnek: en yeni rapor 2025.",
    },
  };

  it("asks with one shape, raises its events first, waits; the answer puts it back and the run reads it, once", async () => {
    const b = await newBrain();
    const w = await newWorker();
    const after = await newWorker({ starts_on: [`ornek.${w.replaceAll("-", "_")}`] });
    const event = `ornek.${w.replaceAll("-", "_")}`;
    const id = await newTask(w, b.id);
    const seen: { answers: number; chosen: string | null }[] = [];
    const asks: Handler = async (task, card, tools) => {
      const answers = await tools.answers();
      seen.push({ answers: answers.length, chosen: answers[0]?.chosen ?? null });
      if (answers.length === 0) {
        return { handover: "Örnek: asked.", raise: [{ event, input: {} }], wait: question };
      }
      return once(task, card, tools);
    };
    const first = await tick(deps({ [w]: asks }), id, { rounds: false });
    expect(first).toMatchObject({ kind: "ran", state: "person", task: id });
    // The follow-up was started before the wait: none is lost.
    expect(first.kind === "ran" && first.followUps.length).toBe(1);
    const followUp = await asOwner<{ worker: string; state: string }>(
      "select worker, state from task where parent_id = $1",
      [id],
    );
    expect(followUp).toEqual([{ worker: after, state: "queued" }]);
    const row = await taskRow(id);
    expect(row).toMatchObject({ state: "person", wait_reason: "question", attempts: 0 });
    const item = row?.wait_item as string;
    const list = await h.call(`/api/queue?brain=${b.slug}`);
    const line = queueLine
      .array()
      .parse((list.json as { items: unknown[] }).items)
      .find((l) => l.id === item);
    expect(line).toMatchObject({
      kind: "question",
      title: "Örnek: hangi yılın rakamları?",
      question: { pick: "y2025", why: "Örnek: en yeni rapor 2025.", chosen: null },
    });
    expect(await stepsOf(id)).toEqual([{ kind: "note", verb: "waits", state: "ok" }]);

    // A choice that is not one of its choices, or none: refused, and it still waits.
    expect((await decide(item, { decision: "choose", choice: "y2024" })).status).toBe(400);
    expect((await decide(item, { decision: "choose" })).status).toBe(400);
    expect((await taskRow(id))?.state).toBe("person");
    const chose = await decide(item, { decision: "choose", choice: "all" });
    expect(chose.status, JSON.stringify(chose.json)).toBe(200);
    expect(await taskRow(id)).toMatchObject({ state: "queued", wait_item: null });

    const second = await tick(deps({ [w]: asks }), id, { rounds: false });
    expect(second).toMatchObject({ state: "done" });
    expect(seen).toEqual([
      { answers: 0, chosen: null },
      { answers: 1, chosen: "all" },
    ]);
    // The follow-up was not started again, and the asking step ran its model call once.
    expect(await asOwner("select 1 from task where parent_id = $1", [id])).toHaveLength(1);
    expect(fake.sent).toHaveLength(1);
  });

  it("an approval: dismiss is an answer too, and the step reads it", async () => {
    const b = await newBrain();
    const w = await newWorker();
    const id = await newTask(w, b.id);
    const told: string[] = [];
    const approves: Handler = async (_task, _card, tools) => {
      const answers = await tools.answers();
      if (answers.length === 0) {
        return {
          handover: "Örnek: made a draft.",
          wait: { reason: "approve", title: "Örnek taslak", what: "Örnek: iki sayfalık taslak." },
        };
      }
      told.push(`${answers[0]?.kind}:${answers[0]?.decision}`);
      return { handover: "Örnek: told." };
    };
    expect(await tick(deps({ [w]: approves }), id, { rounds: false })).toMatchObject({
      state: "person",
    });
    const item = (await taskRow(id))?.wait_item as string;
    expect((await taskRow(id))?.wait_reason).toBe("approve");
    expect((await decide(item, { decision: "dismiss" })).status).toBe(200);
    expect(await tick(deps({ [w]: approves }), id, { rounds: false })).toMatchObject({
      state: "done",
    });
    expect(told).toEqual(["approve:dismiss"]);
  });

  it("a question of the wrong shape fails the step with a plain reason; nothing waits", async () => {
    const b = await newBrain();
    const w = await newWorker();
    const id = await newTask(w, b.id);
    const bad: Handler = async () => ({
      handover: "Örnek.",
      wait: {
        reason: "question",
        question: {
          ...(question.reason === "question" ? question.question : ({} as never)),
          pick: "none",
        },
      },
    });
    expect(await tick(deps({ [w]: bad }), id, { rounds: false })).toMatchObject({
      state: "failed",
    });
    expect(await taskRow(id)).toMatchObject({ state: "failed", wait_item: null });
    expect(await asOwner("select 1 from queue_item where task_id = $1", [id])).toEqual([]);
  });
});

describe("a wait that runs out (A1.1)", () => {
  it("waits its Brain's days; after them it is Durdu with wait_expired, says so, and its item closes", async () => {
    const b = await newBrain(3);
    const w = await newWorker();
    const id = await newTask(w, b.id);
    const asks: Handler = async () => ({
      handover: "Örnek.",
      wait: {
        reason: "question",
        question: {
          question: "Örnek: devam edeyim mi?",
          choices: [
            { key: "yes", label: "Evet" },
            { key: "no", label: "Hayır" },
          ],
          pick: "yes",
          why: "Örnek.",
        },
      },
    });
    expect(await tick(deps({ [w]: asks }), id, { rounds: false })).toMatchObject({
      state: "person",
    });
    const row = await taskRow(id);
    expect(row?.days).toBe(3);
    const item = row?.wait_item as string;
    await asOwner(
      "update task set wait_since = wait_since - interval '3 days', wait_until = wait_until - interval '3 days' where id = $1",
      [id],
    );
    expect(await data.jobs.endExpiredWaits()).toBeGreaterThanOrEqual(1);
    expect(await taskRow(id)).toMatchObject({
      state: "stopped",
      stop_reason: "wait_expired",
      wait_item: null,
      handover: "Stopped: nobody answered in 3 days.",
    });
    expect((await stepsOf(id)).at(-1)).toEqual({
      kind: "note",
      verb: "wait_expired",
      state: "skipped",
    });
    const closed = await asOwner<{ state: string; decision: string }>(
      "select state, decision from queue_item where id = $1",
      [item],
    );
    expect(closed).toEqual([{ state: "dismissed", decision: "expired" }]);
    // Answering it now is refused: it is decided.
    expect((await decide(item, { decision: "choose", choice: "yes" })).status).toBe(409);
  });

  it("a Brain's days stay between 1 and 90", async () => {
    await expect(newBrain(0)).rejects.toThrow();
    await expect(newBrain(91)).rejects.toThrow();
  });
});

describe("a note reaches the next step (A1.2)", () => {
  /** The text blocks of the first message of each call the fake model was sent. */
  const firstTexts = () =>
    fake.sent.map((r) => {
      const first = r.messages[0];
      if (!first || typeof first.content === "string") return [String(first?.content ?? "")];
      return first.content.map((c) => ("text" in c ? String(c.text) : ""));
    });

  it("a note written on a job is on top of its next step's input, oldest first, and its own input follows", async () => {
    const b = await newBrain();
    const w = await newWorker();
    const root = await newTask(w, b.id);
    await asOwner("update task set state = 'done' where id = $1", [root]);
    const step = (
      await asOwner<{ id: string }>(
        `insert into task (brain_id, worker, kind, trigger, parent_id, state, budget_usd)
         values ($1, $2, 'research', 'event', $3, 'queued', 1) returning id::text`,
        [b.id, w, root],
      )
    )[0]?.id as string;
    for (const body of ["Örnek: yalnız 2025 rakamları", "Örnek: kısa yaz"]) {
      const r = await h.call(`/api/jobs/${root}/notes`, { method: "POST", body: { body } });
      expect(r.status).toBe(201);
    }
    let read: readonly string[] = [];
    const reads: Handler = async (task, card, tools) => {
      read = await tools.notes();
      return once(task, card, tools);
    };
    expect(await tick(deps({ [w]: reads }), step, { rounds: false })).toMatchObject({
      kind: "ran",
      state: "done",
    });
    expect(read).toEqual(["Örnek: yalnız 2025 rakamları", "Örnek: kısa yaz"]);
    const texts = firstTexts();
    expect(texts).toHaveLength(1);
    expect(texts[0]?.[0]).toMatch(/^Notes a person wrote on this job/);
    expect(texts[0]?.[0]).toContain("1. Örnek: yalnız 2025 rakamları");
    expect(texts[0]?.[0]).toContain("2. Örnek: kısa yaz");
    expect(texts[0]?.[1]).toBe("Örnek.");
  });

  it("at the batch door a step carries only the notes written before it was made, so its request stays the same", async () => {
    const b = await newBrain();
    const w = await newWorker();
    const root = await newTask(w, b.id);
    const before = await h.call(`/api/jobs/${root}/notes`, {
      method: "POST",
      body: { body: "Örnek: önce" },
    });
    expect(before.status).toBe(201);
    const step = (
      await asOwner<{ id: string }>(
        `insert into task (brain_id, worker, kind, trigger, parent_id, state, budget_usd)
         values ($1, $2, 'research', 'event', $3, 'queued', 1) returning id::text`,
        [b.id, w, root],
      )
    )[0]?.id as string;
    await h.call(`/api/jobs/${root}/notes`, { method: "POST", body: { body: "Örnek: sonra" } });
    expect(await data.jobs.notesOfStep(step)).toEqual(["Örnek: önce", "Örnek: sonra"]);
    expect(await data.jobs.notesOfStep(step, true)).toEqual(["Örnek: önce"]);
  });

  it("a job with no note: the call goes as the step made it", async () => {
    const b = await newBrain();
    const w = await newWorker();
    const id = await newTask(w, b.id);
    expect(await tick(deps({ [w]: once }), id, { rounds: false })).toMatchObject({
      state: "done",
    });
    expect(fake.sent[0]?.messages).toEqual([{ role: "user", content: "Örnek." }]);
  });
});

describe("why a job waits, and since when (A1.2)", () => {
  type Line = {
    id: string;
    state: string;
    why: { step_id: string; reason: string; since: string; until: string | null } | null;
  };
  const lineOf = async (id: string): Promise<Line | undefined> => {
    const r = await h.call("/api/jobs");
    expect(r.status).toBe(200);
    const body = r.json as { jobs: Line[] };
    return body.jobs.find((j) => j.id === id);
  };

  const waitNote = (id: string, worker: string, reason: "paused" | "no_room", at: Date) =>
    data.writeStep({
      taskId: id,
      worker,
      workerVersion: null,
      kind: "note",
      verb: "skipped",
      target: null,
      state: "skipped",
      model: null,
      tokensIn: null,
      tokensOut: null,
      tokensCacheRead: null,
      tokensCacheWrite: null,
      tokensCacheWrite1h: null,
      costUsd: "0",
      ms: null,
      error: null,
      message: null,
      at,
      reason,
    });

  it("queued and due: its turn, since it was made", async () => {
    const b = await newBrain();
    const id = await newTask(await newWorker(), b.id);
    const line = await lineOf(id);
    expect(line?.state).toBe("queued");
    expect(line?.why).toMatchObject({ step_id: id, reason: "turn", until: null });
    const made = await asOwner<{ at: string }>(
      "select to_json(created_at)#>>'{}' as at from task where id = $1",
      [id],
    );
    expect(Date.parse(line?.why?.since ?? "")).toBe(Date.parse(made[0]?.at ?? ""));
  });

  it("asked to come back later: later, until its wake", async () => {
    const b = await newBrain();
    const id = await newTask(await newWorker(), b.id);
    await asOwner("update task set wake_at = now() + interval '1 hour' where id = $1", [id]);
    const line = await lineOf(id);
    expect(line?.why?.reason).toBe("later");
    expect(Date.parse(line?.why?.until ?? "")).toBeGreaterThan(Date.now());
  });

  it("a wait note of the loop after its last work names the reason; a step that worked since does not", async () => {
    const b = await newBrain();
    const w = await newWorker();
    const id = await newTask(w, b.id);
    const step = (verb: string, state: "ok" | "skipped", reason: "paused" | null, at: Date) =>
      data.writeStep({
        taskId: id,
        worker: w,
        workerVersion: null,
        kind: "note",
        verb,
        target: null,
        state,
        model: null,
        tokensIn: null,
        tokensOut: null,
        tokensCacheRead: null,
        tokensCacheWrite: null,
        tokensCacheWrite1h: null,
        costUsd: "0",
        ms: null,
        error: null,
        message: null,
        at,
        ...(reason ? { reason } : {}),
      });
    const worked = new Date(Date.now() + 1_000);
    await step("checked", "ok", null, worked);
    await step("skipped", "skipped", "paused", new Date(Date.now() + 2_000));
    const paused = await lineOf(id);
    expect(paused?.why?.reason).toBe("paused");
    // Since its last work, not since the newest wait note: the wait began when it stopped doing things.
    expect(Date.parse(paused?.why?.since ?? "")).toBe(worked.getTime());
    await step("checked", "ok", null, new Date(Date.now() + 3_000));
    expect((await lineOf(id))?.why?.reason).toBe("turn");
  });

  it("a follow-up waiting for its money: money, never person; no_room when the loop said the month has none", async () => {
    const b = await newBrain();
    const w = await newWorker();
    const id = await newTask(w, b.id);
    await asOwner("update task set state = 'waiting' where id = $1", [id]);
    expect((await lineOf(id))?.why?.reason).toBe("money");
    await waitNote(id, w, "no_room", new Date(Date.now() + 1_000));
    expect((await lineOf(id))?.why?.reason).toBe("no_room");
  });

  it("a wait note older than twice the loop's spacing names nothing: the cause may have passed", async () => {
    const b = await newBrain();
    const w = await newWorker();
    const id = await newTask(w, b.id);
    await asOwner("update task set created_at = now() - interval '1 hour' where id = $1", [id]);
    await waitNote(id, w, "paused", new Date(Date.now() - 11 * 60_000));
    expect((await lineOf(id))?.why?.reason).toBe("turn");
  });

  it("waiting for a person: person, since its wait began, until its end; a running job has no why", async () => {
    const b = await newBrain();
    const w = await newWorker();
    const id = await newTask(w, b.id, "0.000001");
    expect(await tick(deps({ [w]: once }), id, { rounds: false })).toMatchObject({
      state: "person",
    });
    const line = await lineOf(id);
    expect(line?.state).toBe("person");
    const row = await asOwner<{ since: string; until: string }>(
      "select to_json(wait_since)#>>'{}' as since, to_json(wait_until)#>>'{}' as until from task where id = $1",
      [id],
    );
    expect(line?.why).toMatchObject({ step_id: id, reason: "person" });
    expect(Date.parse(line?.why?.since ?? "")).toBe(Date.parse(row[0]?.since ?? ""));
    expect(Date.parse(line?.why?.until ?? "")).toBe(Date.parse(row[0]?.until ?? ""));

    const running = await newTask(w, b.id);
    await asOwner(
      "update task set state = 'running', lease_until = now() + interval '5 minutes' where id = $1",
      [running],
    );
    const busy = await lineOf(running);
    expect(busy?.state).toBe("running");
    expect(busy?.why).toBeNull();
  });
});
