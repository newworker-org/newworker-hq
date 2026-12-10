// Jobs (api.md "Jobs"; migration 0040; contract yes of 10 Dec, lines 22 and 23): read a job and its steps, a note,
// "İşi bitir", a step that waits for a person and goes on after the answer, a wait that runs out. Against the real
// database; only the Brains this file makes are touched. Örnek data only.

import {
  apiError,
  jobEndReply,
  jobNoteReply,
  jobReply,
  jobsReply,
  queuesReply,
} from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { devSettings } from "../support/platform.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

const email = `${unique("founder")}@example.com`;
let h: ReturnType<typeof harness>;

beforeAll(async () => {
  h = harness(devSettings(email));
  await addPerson(h.data, { email, name: "Örnek Kurucu" });
});
afterAll(() => h.end());

/** A Brain with a research round: the first task, a fetcher below it and a reader below that (one running). */
async function jobOf(state: { root?: string; fetcher?: string; reader?: string } = {}) {
  const slug = unique("ornek-zeytin");
  const brain = (
    await asOwner<{ id: string }>(
      "insert into brain (kind, slug, name, state, phase) values ('company', $1, 'Örnek Zeytin A.Ş.', 'prospect', 'P1') returning id::text",
      [slug],
      true,
    )
  )[0]?.id as string;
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
