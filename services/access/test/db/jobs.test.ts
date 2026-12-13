// Jobs (api.md "Jobs"; migration 0040; contract yes of 10 Dec, lines 22 and 23): read a job and its steps, a note,
// "İşi bitir", a step that waits for a person and goes on after the answer, a wait that runs out. Against the real
// database; only the Brains this file makes are touched. Örnek data only.

import {
  apiError,
  jobEndReply,
  jobNoteReply,
  jobReply,
  jobRetryReply,
  jobsReply,
  queuesReply,
} from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MAX_TAKES } from "../../src/data/loop.js";
import { devSettings } from "../support/platform.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

const email = `${unique("founder")}@example.com`;
let h: ReturnType<typeof harness>;

beforeAll(async () => {
  h = harness(devSettings(email), { stuckMinutes: 10 });
  await addPerson(h.data, { email, name: "Örnek Kurucu" });
});
afterAll(() => h.end());

/** A Brain with a research round: the first task, a fetcher below it and a reader below that (one running). */
async function jobOf(
  state: {
    root?: string;
    fetcher?: string;
    reader?: string;
    /** A Brain an earlier jobOf made, for a second job in it. */
    in?: { brain: string; slug: string };
  } = {},
) {
  const slug = state.in?.slug ?? unique("ornek-zeytin");
  const brain =
    state.in?.brain ??
    ((
      await asOwner<{ id: string }>(
        "insert into brain (kind, slug, name, state, phase) values ('company', $1, 'Örnek Zeytin A.Ş.', 'prospect', 'P1') returning id::text",
        [slug],
        true,
      )
    )[0]?.id as string);
  const person = (
    await asOwner<{ id: string }>("select id::text from person where email = $1", [email])
  )[0]?.id as string;
  const task = async (worker: string, kind: string, parent: string | null, s: string) =>
    (
      await asOwner<{ id: string }>(
        `insert into task (brain_id, worker, kind, trigger, parent_id, asked_by, state, lease_until)
         values ($1, $2, $3, 'ask', $4, $5, $6, case when $6 = 'running' then now() + interval '5 minutes' end)
         returning id::text`,
        [brain, worker, kind, parent, parent === null ? person : null, s],
      )
    )[0]?.id as string;
  const root = await task("research-plan", "research", null, state.root ?? "queued");
  const fetcher = await task("fetcher", "intake", root, state.fetcher ?? "done");
  const reader = await task("reader", "research", fetcher, state.reader ?? "running");
  await asOwner(
    `insert into run_step (task_id, n, brain_id, worker, kind, verb, cost_usd) values
       ($1, 1, $3, 'fetcher', 'tool', 'fetched', 0), ($2, 1, $3, 'reader', 'model', 'read', 0.25)`,
    [fetcher, reader, brain],
  );
  return { brain, slug, person, root, fetcher, reader };
}

const read = async (id: string) => {
  const r = await h.call(`/api/jobs/${id}`);
  expect(r.status, JSON.stringify(r.json)).toBe(200);
  return jobReply.parse(r.json).job;
};
const states = (taskIds: string[]) =>
  asOwner<{
    id: string;
    state: string;
    stop_reason: string | null;
    ended: boolean;
    lease: boolean;
  }>(
    `select id::text, state, stop_reason, ended_by is not null as ended, lease_until is not null as lease
       from task where id = any($1::uuid[])`,
    [taskIds],
  );

describe("a job", () => {
  it("reads as its first task with every step below it, who started it, its state and its cost", async () => {
    const j = await jobOf();
    const job = await read(j.root);
    expect(job.id).toBe(j.root);
    expect(job.brain?.slug).toBe(j.slug);
    expect(job.started_by?.name).toBe("Örnek Kurucu");
    expect(job.state).toBe("running");
    expect(job.steps.map((s) => s.worker)).toEqual(["research-plan", "fetcher", "reader"]);
    expect(job.steps[2]?.last?.verb).toBe("read");
    expect(job.steps[1]?.ended_at).not.toBeNull();
    expect(job.cost_usd).toBe(0.25);
    expect(job.more).toBe(false);
    expect(job.wait).toBeNull();
    expect(job.ended_at).toBeNull();
  });

  it("is found only by its first task: a step's id, a word and an unknown id are 404", async () => {
    const j = await jobOf();
    for (const id of [j.reader, "ornek", "00000000-0000-0000-0000-00000000dead"]) {
      const r = await h.call(`/api/jobs/${id}`);
      expect(r.status).toBe(404);
      expect(apiError.parse(r.json).error).toBe("not_found");
    }
  });

  it("takes a note while it runs, in its Brain, and shows it; an empty or too long note is 400", async () => {
    const j = await jobOf();
    const r = await h.call(`/api/jobs/${j.root}/notes`, {
      method: "POST",
      body: { body: "Örnek: yalnız 2025" },
    });
    expect(r.status, JSON.stringify(r.json)).toBe(201);
    expect(jobNoteReply.parse(r.json).note.by.name).toBe("Örnek Kurucu");
    expect((await read(j.root)).notes.map((n) => n.body)).toEqual(["Örnek: yalnız 2025"]);
    expect(await h.data.jobs.notes(j.root, j.brain)).toEqual(["Örnek: yalnız 2025"]);
    for (const body of [{ body: "  " }, { body: "a".repeat(2001) }, {}]) {
      expect((await h.call(`/api/jobs/${j.root}/notes`, { method: "POST", body })).status).toBe(
        400,
      );
    }
    const audit = await asOwner<{ n: number }>(
      "select count(*)::int as n from audit where action = 'job.note' and object = $1",
      [`task:${j.root}`],
    );
    expect(audit[0]?.n).toBe(1);
  });

  it("İşi bitir stops every open step with the reason and who; a running step keeps its lease to finish its step", async () => {
    const j = await jobOf();
    const r = await h.call(`/api/jobs/${j.root}/end`, { method: "POST" });
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    expect(jobEndReply.parse(r.json).job.stopped).toBe(2);
    const rows = await states([j.root, j.fetcher, j.reader]);
    const by = Object.fromEntries(rows.map((x) => [x.id, x]));
    expect(by[j.root]).toMatchObject({
      state: "stopped",
      stop_reason: "ended",
      ended: true,
      lease: false,
    });
    expect(by[j.fetcher]).toMatchObject({ state: "done", stop_reason: null, ended: false });
    expect(by[j.reader]).toMatchObject({
      state: "stopped",
      stop_reason: "ended",
      ended: true,
      lease: true,
    });
    const job = await read(j.root);
    expect(job.state).toBe("stopped");
    expect(job.stop_reason).toBe("ended");
    expect(job.ended_by?.name).toBe("Örnek Kurucu");
    // Once ended: a second end and a note are refused.
    const again = await h.call(`/api/jobs/${j.root}/end`, { method: "POST" });
    expect(again.status).toBe(409);
    expect(apiError.parse(again.json).error).toBe("job_ended");
    const note = await h.call(`/api/jobs/${j.root}/notes`, {
      method: "POST",
      body: { body: "Örnek" },
    });
    expect(note.status).toBe(409);
    // The step that was running finishes, and starts no follow-up: the ended job stays ended. A card that starts on
    // an event of this test only, with no job (no money), would be started for a job that is still open.
    const event = unique("ornek.olay");
    const watcher = unique("ornek-izleyen");
    await asOwner(
      "insert into worker_card (worker, n, card, status) values ($1, 1, $2::jsonb, 'current')",
      [watcher, JSON.stringify({ starts_on: [event] })],
    );
    const round = await h.data.startFollowUps({
      parent: { id: j.reader, brainId: j.brain, worker: "reader", kind: "research" },
      event,
      taskInput: {},
      month: { from: new Date(Date.now() - 86_400_000), to: new Date(Date.now() + 86_400_000) },
      lockWaitMs: 2000,
    });
    await asOwner("delete from worker_card where worker = $1", [watcher]);
    expect(round).toEqual({ started: [], notStarted: [] });
    expect((await read(j.root)).state).toBe("stopped");
  });

  it("a step waits for a person, costs nothing, is never taken, and goes on from where it stood after the answer", async () => {
    const j = await jobOf({ root: "running", reader: "queued" });
    // The loop holds the first task (attempt 1) and makes it wait on a Bekleyen item.
    await asOwner(
      "update task set attempts = 1, lease_until = now() + interval '1 minute' where id = $1",
      [j.root],
    );
    const item = (
      await asOwner<{ id: string }>(
        "insert into queue_item (brain_id, kind, title, task_id) values ($1, 'spend', 'Örnek: sınır', $2) returning id::text",
        [j.brain, j.root],
      )
    )[0]?.id as string;
    expect(
      await h.data.jobs.waitForPerson({ taskId: j.root, attempts: 2, reason: "cap", itemId: item }),
    ).toBe(false);
    expect(
      await h.data.jobs.waitForPerson({ taskId: j.root, attempts: 1, reason: "cap", itemId: item }),
    ).toBe(true);
    const waiting = await read(j.root);
    expect(waiting.state).toBe("person");
    expect(waiting.wait).toMatchObject({ step_id: j.root, reason: "cap", item_id: item });
    expect(Date.parse(waiting.wait?.until ?? "") - Date.parse(waiting.wait?.since ?? "")).toBe(
      7 * 86_400_000,
    );
    // Never taken while it waits.
    expect(
      await h.data.takeTask({ workers: ["research-plan"], leaseSeconds: 60, only: j.root }),
    ).toBeNull();
    // The answer: the item is decided, the step is queued again, due now, its take given back.
    const d = await h.call(`/api/queue/${item}/decide`, {
      method: "POST",
      body: { decision: "approve" },
    });
    expect(d.status, JSON.stringify(d.json)).toBe(200);
    const after = await asOwner<{
      state: string;
      wait_reason: string | null;
      attempts: number;
      due: boolean;
    }>("select state, wait_reason, attempts, wake_at <= now() as due from task where id = $1", [
      j.root,
    ]);
    expect(after[0]).toEqual({ state: "queued", wait_reason: null, attempts: 0, due: true });
  });

  it("a wait nobody answered by its end stops the step with wait_expired, and only that one", async () => {
    const j = await jobOf({ root: "running" });
    const other = await jobOf({ root: "running" });
    for (const [id, until] of [
      [j.root, "-1 second"],
      [other.root, "1 day"],
    ] as const) {
      await asOwner(
        `update task set state = 'person', lease_until = null, wait_reason = 'question',
                         wait_since = now() - interval '8 days', wait_until = now() + $2::interval where id = $1`,
        [id, until],
      );
    }
    expect(await h.data.jobs.endExpiredWaits()).toBeGreaterThanOrEqual(1);
    const rows = await states([j.root, other.root]);
    expect(rows.find((r) => r.id === j.root)).toMatchObject({
      state: "stopped",
      stop_reason: "wait_expired",
    });
    expect(rows.find((r) => r.id === other.root)).toMatchObject({
      state: "person",
      stop_reason: null,
    });
  });

  it("says where it stands: its newest open step, done of total for that worker, and since it last moved", async () => {
    const j = await jobOf();
    await asOwner("update run_step set at = now() - interval '1 hour' where task_id in ($1, $2)", [
      j.fetcher,
      j.reader,
    ]);
    await asOwner(
      "update task set created_at = now() - case when id = $1 then interval '3 hours' else interval '2 hours' end where root_id = $1",
      [j.root],
    );
    const job = await read(j.root);
    expect(job.at).toMatchObject({
      step_id: j.reader,
      worker: "reader",
      state: "running",
      done: 0,
      total: 1,
    });
    const age = Date.now() - Date.parse(job.at?.since ?? "");
    expect(age).toBeGreaterThan(59 * 60_000);
    expect(age).toBeLessThan(61 * 60_000);
  });
});

describe("the open jobs and the queues", () => {
  it("lists the person's open jobs and every job that waits for a person, newest first; not an ended one", async () => {
    const mine = await jobOf();
    const ended = await jobOf();
    await h.call(`/api/jobs/${ended.root}/end`, { method: "POST" });
    const theirs = await jobOf({ root: "running" });
    await asOwner("update task set asked_by = null where id = $1", [theirs.root]);
    const r = await h.call("/api/jobs");
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    let ids = jobsReply.parse(r.json).jobs.map((x) => x.id);
    expect(ids).toContain(mine.root);
    expect(ids).not.toContain(ended.root);
    expect(ids).not.toContain(theirs.root);
    await asOwner(
      `update task set state = 'person', lease_until = null, wait_reason = 'approve', wait_since = now(),
                       wait_until = now() + interval '7 days' where id = $1`,
      [theirs.root],
    );
    ids = jobsReply.parse((await h.call("/api/jobs")).json).jobs.map((x) => x.id);
    expect(ids.indexOf(theirs.root)).toBeLessThan(ids.indexOf(mine.root));
  });

  it("counts per worker what waits and since when: due, waiting for money, waiting for a person", async () => {
    const worker = unique("ornek-kuyruk");
    const j = await jobOf();
    await asOwner(
      `insert into task (brain_id, worker, kind, trigger, state, wake_at, parent_id) values
         ($1, $2, 'research', 'ask', 'queued', now() - interval '50 minutes', $3),
         ($1, $2, 'research', 'ask', 'queued', now() - interval '5 minutes', $3),
         ($1, $2, 'research', 'ask', 'queued', now() + interval '5 minutes', $3)`,
      [j.brain, worker, j.root],
    );
    const r = await h.call("/api/queues");
    expect(r.status).toBe(200);
    const q = queuesReply.parse(r.json).queues.find((x) => x.worker === worker);
    expect(q).toMatchObject({ queued: 2, money: 0, person: 0, money_since: null });
    const age = Date.now() - Date.parse(q?.queued_since ?? "");
    expect(age).toBeGreaterThan(49 * 60_000);
  });
});

/** The job last moved an hour ago and more: its tasks were made 3, 2.5 and 2 hours ago, its log lines an hour ago. */
async function age(root: string) {
  await asOwner(
    `update task set created_at = now() - case when id = $1 then interval '3 hours'
                                               when parent_id = $1 then interval '150 minutes'
                                               else interval '2 hours' end
      where root_id = $1`,
    [root],
  );
  await asOwner(
    "update run_step set at = now() - interval '1 hour' where task_id in (select id from task where root_id = $1)",
    [root],
  );
}
const retry = (id: string) => h.call(`/api/jobs/${id}/retry`, { method: "POST" });
const refusal = async (id: string) => {
  const r = await retry(id);
  return { status: r.status, error: apiError.parse(r.json).error };
};

describe("the queues of one Brain and the stuck count (CA2)", () => {
  it("narrows to the Brain's tasks; an unknown Brain is 404, a bad value 400", async () => {
    const worker = unique("ornek-kuyruk");
    const a = await jobOf();
    const b = await jobOf();
    await asOwner(
      `insert into task (brain_id, worker, kind, trigger, state, wake_at, parent_id) values
         ($1, $3, 'research', 'ask', 'queued', now() - interval '5 minutes', $2),
         ($4, $3, 'research', 'ask', 'queued', now() - interval '5 minutes', $5),
         ($4, $3, 'research', 'ask', 'queued', now() - interval '5 minutes', $5)`,
      [a.brain, a.root, worker, b.brain, b.root],
    );
    const of = async (path: string) => {
      const r = await h.call(path);
      expect(r.status, JSON.stringify(r.json)).toBe(200);
      return queuesReply.parse(r.json);
    };
    expect((await of("/api/queues")).queues.find((x) => x.worker === worker)?.queued).toBe(3);
    const narrowed = await of(`/api/queues?brain=${a.slug}`);
    expect(narrowed.queues.find((x) => x.worker === worker)?.queued).toBe(1);
    // Only Brain A's tasks: its root (research-plan, queued and due) and the one above.
    expect(narrowed.queues.map((x) => x.worker).sort()).toEqual(["research-plan", worker].sort());
    expect((await h.call("/api/queues?brain=ornek-yok-boyle-beyin")).status).toBe(404);
    for (const q of ["brain=Örnek", "brain=", `brain=${a.slug}&brain=${b.slug}`]) {
      const r = await h.call(`/api/queues?${q}`);
      expect(r.status).toBe(400);
      expect(apiError.parse(r.json).error).toBe("bad_request");
    }
  });

  it("counts the stuck jobs by the rule Tekrar dene uses: held by a runner and still; not queued, not fresh, not another Brain's", async () => {
    // Brain A: one stuck job (its reader runs with a live lease, nothing moved for an hour and more), one fresh job,
    // and one queued for an hour (waiting its turn, not stuck).
    const stuck = await jobOf();
    await age(stuck.root);
    const at = { in: { brain: stuck.brain, slug: stuck.slug } };
    await jobOf(at);
    const queued = await jobOf({ ...at, reader: "queued" });
    await age(queued.root);
    // Brain B: two stuck jobs.
    const other = await jobOf();
    await age(other.root);
    await age((await jobOf({ in: { brain: other.brain, slug: other.slug } })).root);
    const count = async (path: string) => queuesReply.parse((await h.call(path)).json).stuck;
    expect(await count(`/api/queues?brain=${stuck.slug}`)).toBe(1);
    expect(await count(`/api/queues?brain=${other.slug}`)).toBe(2);
    expect(await count("/api/queues")).toEqual(expect.any(Number));
    // Tekrar dene puts it back: it is queued now, so no longer stuck.
    expect((await retry(stuck.root)).status).toBe(200);
    expect(await count(`/api/queues?brain=${stuck.slug}`)).toBe(0);
    expect(await count(`/api/queues?brain=${other.slug}`)).toBe(2);
  });
});

describe("the strip's jobs count (S1.6)", () => {
  it("counts jobs, not tasks: running ones once, waiting ones only when none of their steps runs, in one Brain or all", async () => {
    // Job 1: its root is queued and due and its reader runs, so it is running, not also waiting.
    const one = await jobOf();
    const at = { in: { brain: one.brain, slug: one.slug } };
    // Job 2: root and reader both queued and due: two tasks, one waiting job.
    await jobOf({ ...at, reader: "queued" });
    // Job 3: every step done: in neither count.
    await jobOf({ ...at, root: "done", reader: "done" });
    const r = await h.call(`/api/queues?brain=${one.slug}`);
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    const reply = queuesReply.parse(r.json);
    expect(reply.jobs.running).toBe(1);
    expect(reply.jobs.waiting).toBe(1);
    expect(reply.jobs.waiting_since).not.toBeNull();
    // The same Brain's tasks waiting their turn: three queued and due, so the per-worker list still counts tasks.
    const tasks = reply.queues.reduce((n, q) => n + q.queued, 0);
    expect(tasks).toBe(3);
    // Every Brain: at least these.
    const all = queuesReply.parse((await h.call("/api/queues")).json).jobs;
    expect(all.running).toBeGreaterThanOrEqual(1);
    expect(all.waiting).toBeGreaterThanOrEqual(1);
  });

  it("is zero with no waiting time in a Brain with nothing open", async () => {
    const done = await jobOf({ root: "done", reader: "done" });
    const reply = queuesReply.parse((await h.call(`/api/queues?brain=${done.slug}`)).json);
    expect(reply.jobs).toEqual({ running: 0, waiting: 0, waiting_since: null });
  });
});

describe("Tekrar dene (CA3)", () => {
  it("puts back a stuck job's running step with a live lease; its old runner then writes nothing; one log and one audit line", async () => {
    const j = await jobOf();
    const other = await jobOf();
    await age(j.root);
    await age(other.root);
    await asOwner("update task set attempts = 1 where id = any($1::uuid[])", [
      [j.reader, other.reader],
    ]);
    // The first task sleeps (queued, due in an hour): it is not woken.
    await asOwner("update task set wake_at = now() + interval '1 hour' where id = $1", [j.root]);
    const sleeps = async () =>
      (
        await asOwner<{ wake: string }>("select wake_at::text as wake from task where id = $1", [
          j.root,
        ])
      )[0]?.wake;
    const sleeping = await sleeps();
    const snapshot = () =>
      asOwner<{ id: string; state: string; wake: string; lease: string | null }>(
        "select id::text, state, wake_at::text as wake, lease_until::text as lease from task where root_id = $1 order by id",
        [other.root],
      );
    const before = await snapshot();
    const r = await retry(j.root);
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    expect(jobRetryReply.parse(r.json).job).toEqual({ id: j.root, put_back: 1 });
    const reader = await asOwner<{ state: string; due: boolean; lease: boolean; attempts: number }>(
      `select state, wake_at <= now() as due, lease_until is not null as lease, attempts from task where id = $1`,
      [j.reader],
    );
    expect(reader[0]).toEqual({ state: "queued", due: true, lease: false, attempts: 1 });
    expect(await sleeps()).toBe(sleeping);
    // The old runner's writes all name attempt 1 and find nothing.
    expect(await h.data.keepLease({ id: j.reader, attempts: 1 }, 60)).toBe(false);
    expect(await h.data.endRun({ id: j.reader, attempts: 1 }, "done", "Örnek")).toBe(false);
    const lines = await asOwner<{ task_id: string; kind: string; verb: string }>(
      "select task_id::text, kind, verb from run_step where verb = 'retried' and task_id in (select id from task where root_id = $1)",
      [j.root],
    );
    expect(lines).toEqual([{ task_id: j.reader, kind: "action", verb: "retried" }]);
    expect(Date.now() - Date.parse((await read(j.root)).at?.since ?? "")).toBeLessThan(60_000);
    const audit = await asOwner<{ person: string; detail: { put_back: number } }>(
      "select person_id::text as person, detail from audit where action = 'job.retry' and object = $1",
      [`task:${j.root}`],
    );
    expect(audit).toEqual([{ person: j.person, detail: { put_back: 1 } }]);
    // A second press: nothing runs any more, so it is not stuck.
    expect(await refusal(j.root)).toEqual({ status: 409, error: "not_stuck" });
    // Another Brain's job is never touched.
    expect(await snapshot()).toEqual(before);
  });

  it("two presses at once: one puts the job back, the other is refused", async () => {
    const j = await jobOf();
    await age(j.root);
    const both = await Promise.all([retry(j.root), retry(j.root)]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    const audit = await asOwner<{ n: number }>(
      "select count(*)::int as n from audit where action = 'job.retry' and object = $1",
      [`task:${j.root}`],
    );
    expect(audit[0]?.n).toBe(1);
  });

  it("refuses a job that is not stuck: moved recently, queued for an hour, a lease that ran out, a running step with no lease, one waiting for a person", async () => {
    const fresh = await jobOf();
    expect(await refusal(fresh.root)).toEqual({ status: 409, error: "not_stuck" });

    const queued = await jobOf({ reader: "queued" });
    await age(queued.root);
    expect(await refusal(queued.root)).toEqual({ status: 409, error: "not_stuck" });

    const lapsed = await jobOf();
    await age(lapsed.root);
    await asOwner("update task set lease_until = now() - interval '1 minute' where id = $1", [
      lapsed.reader,
    ]);
    expect(await refusal(lapsed.root)).toEqual({ status: 409, error: "not_stuck" });

    // startTask and the CLI hold a running step with no lease: it is never put back.
    const held = await jobOf();
    await age(held.root);
    await asOwner("update task set lease_until = null where id = $1", [held.reader]);
    expect(await refusal(held.root)).toEqual({ status: 409, error: "not_stuck" });
    const still = await asOwner<{ state: string }>("select state from task where id = $1", [
      held.reader,
    ]);
    expect(still[0]?.state).toBe("running");

    const person = await jobOf();
    await age(person.root);
    await asOwner(
      `update task set state = 'person', wait_reason = 'question', wait_since = now() - interval '1 hour',
                       wait_until = now() + interval '7 days' where id = $1`,
      [person.root],
    );
    expect(await refusal(person.root)).toEqual({ status: 409, error: "not_stuck" });
  });

  it("refuses an ended job, and holds a step at its take limit", async () => {
    const ended = await jobOf();
    await age(ended.root);
    expect((await h.call(`/api/jobs/${ended.root}/end`, { method: "POST" })).status).toBe(200);
    expect(await refusal(ended.root)).toEqual({ status: 409, error: "job_ended" });

    const limit = await jobOf();
    await age(limit.root);
    await asOwner("update task set attempts = $2 where id = $1", [limit.reader, MAX_TAKES]);
    expect(await refusal(limit.root)).toEqual({ status: 409, error: "held" });
    const row = await asOwner<{ state: string; lease: boolean }>(
      "select state, lease_until > now() as lease from task where id = $1",
      [limit.reader],
    );
    expect(row[0]).toEqual({ state: "running", lease: true });
  });

  it("is 404 for a step's id, a word and an unknown id", async () => {
    const j = await jobOf();
    for (const id of [j.reader, "ornek", "00000000-0000-0000-0000-00000000dead"]) {
      expect(await refusal(id)).toEqual({ status: 404, error: "not_found" });
    }
  });
});
