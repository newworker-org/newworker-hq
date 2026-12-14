// GET /api/live, as the HQ page asks it, signed in to the database as hq_access.
// Steps are written as the owner here, so the test decides exactly what is there. Other test
// files write steps at the same moment, so each check looks at this file's own steps.

import { liveReply } from "@hq/contracts";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LATEST, MOST, OVERLAP } from "../../src/data/live.js";
import { devSettings } from "../support/platform.js";
import { addPerson, asOwner, harness, OWNER_URL, unique } from "./support.js";

let h: ReturnType<typeof harness>;
let a: { id: string; slug: string; name: string };
let b: { id: string; slug: string; name: string };
let taskA: string;
let taskB: string;

async function brain(name: string) {
  const slug = unique("ornek-live");
  const rows = await asOwner<{ id: string }>(
    "insert into brain (kind, slug, name) values ('company', $1, $2) returning id",
    [slug, name],
  );
  return { id: rows[0]?.id ?? "", slug, name };
}

async function task(brainId: string | null) {
  const rows = await asOwner<{ id: string }>(
    "insert into task (brain_id, worker, trigger, state) values ($1, 'ornek-worker', 'hand', 'running') returning id",
    [brainId],
  );
  return rows[0]?.id ?? "";
}

let n = 0;
/** One step as the owner. Answers its seq. */
async function step(taskId: string, brainId: string | null, extra: { message?: unknown } = {}) {
  n += 1;
  const rows = await asOwner<{ seq: string }>(
    `insert into run_step (task_id, n, brain_id, worker, kind, verb, target, message)
     values ($1, $2, $3, 'ornek-worker', 'tool', 'fetched', 'https://ornek.example.com/', $4)
     returning seq::text`,
    [taskId, n, brainId, extra.message === undefined ? null : JSON.stringify(extra.message)],
  );
  return Number(rows[0]?.seq);
}

/** The step number at the top of a cursor. Only a test reads a cursor: the screen never does. */
const seqOf = (cursor: string) => Number(cursor.split(".")[0]);

async function live(after?: string) {
  const reply = await h.call(after === undefined ? "/api/live" : `/api/live?after=${after}`);
  return reply;
}

async function liveOk(after?: string) {
  const reply = await live(after);
  expect(reply.status).toBe(200);
  return liveReply.parse(reply.json);
}

beforeAll(async () => {
  const email = `${unique()}@example.com`;
  h = harness(devSettings(email));
  await addPerson(h.data, { email });
  a = await brain("Örnek Alfa");
  b = await brain("Örnek Beta");
  taskA = await task(a.id);
  taskB = await task(b.id);
});
afterAll(() => h.end());

describe("GET /api/live", () => {
  it("signed out: 401 not_signed_in, and nothing is read", async () => {
    const out = harness(devSettings("nobody-here@example.com"));
    try {
      const reply = await out.call("/api/live");
      // A dev address that is not a person: refused at the door.
      expect(reply.status).toBe(403);
    } finally {
      await out.end();
    }
    const none = harness({ env: "development", access: null, devSignInEmail: null, robot: null });
    try {
      const reply = await none.call("/api/live?after=0");
      expect(reply.status).toBe(401);
      expect(reply.json).toEqual({ error: "not_signed_in" });
    } finally {
      await none.end();
    }
  });

  it("with no cursor: the latest steps, in order, and the cursor is the highest sent", async () => {
    const mine = [await step(taskA, a.id), await step(taskB, b.id), await step(taskA, a.id)];
    const got = await liveOk();
    const seqs = got.steps.map((s) => s.seq);
    expect(seqs.length).toBeLessThanOrEqual(LATEST);
    expect([...seqs].sort((x, y) => x - y)).toEqual(seqs);
    expect(seqs).toEqual(expect.arrayContaining(mine));
    expect(seqOf(got.cursor)).toBe(seqs.at(-1));
    expect(got.reset).toBe(false);
  });

  it("with a cursor: the steps after it, and the ones just behind it again", async () => {
    const first = await step(taskA, a.id);
    const second = await step(taskB, b.id);
    const got = await liveOk(String(first));
    const seqs = got.steps.map((s) => s.seq);
    expect(seqs).toContain(first); // read again: it is just behind the cursor
    expect(seqs).toContain(second);
    expect(seqs.every((s) => s > first - OVERLAP)).toBe(true);
    expect(seqOf(got.cursor)).toBeGreaterThanOrEqual(second);
  });

  it("a step saved late, with a lower number, still comes back on the next call", async () => {
    // One writer takes a number and has not saved yet. Another takes a higher one and saves.
    const slow = new pg.Client({ connectionString: OWNER_URL });
    await slow.connect();
    try {
      await slow.query("begin");
      const late = await slow.query<{ seq: string }>(
        `insert into run_step (task_id, n, brain_id, worker, kind, verb)
         values ($1, 9000, $2, 'ornek-worker', 'note', 'stopped') returning seq::text`,
        [taskA, a.id],
      );
      const lateSeq = Number(late.rows[0]?.seq);
      const early = await step(taskB, b.id);
      expect(early).toBeGreaterThan(lateSeq);

      const before = await liveOk(String(lateSeq - 1));
      expect(before.steps.map((s) => s.seq)).toContain(early);
      expect(before.steps.map((s) => s.seq)).not.toContain(lateSeq);

      await slow.query("commit");
      const after = await liveOk(before.cursor);
      expect(after.steps.map((s) => s.seq)).toContain(lateSeq);
    } finally {
      await slow.end();
    }
  });

  it("never sends the kept request and reply", async () => {
    const seq = await step(taskA, a.id, { message: { request: "ornek-gizli-istek" } });
    const reply = await live(String(seq - 1));
    expect(reply.status).toBe(200);
    expect(JSON.stringify(reply.json)).not.toContain("ornek-gizli-istek");
    const got = liveReply.parse(reply.json);
    const mine = got.steps.find((s) => s.seq === seq);
    expect(mine).toBeDefined();
    expect(Object.keys(reply.json as object)).toEqual(["steps", "cursor", "reset"]);
    const raw = (reply.json as { steps: Record<string, unknown>[] }).steps;
    expect(raw.every((s) => !("message" in s))).toBe(true);
  });

  it("each step carries its own Brain's slug and name, never another Brain's", async () => {
    const forA = await step(taskA, a.id);
    const forB = await step(taskB, b.id);
    const noBrainTask = await task(null);
    const forNone = await step(noBrainTask, null);
    const got = await liveOk(String(forA - 1));
    const bySeq = new Map(got.steps.map((s) => [s.seq, s]));
    expect(bySeq.get(forA)).toMatchObject({
      brain_id: a.id,
      brain_slug: a.slug,
      brain_name: a.name,
    });
    expect(bySeq.get(forB)).toMatchObject({
      brain_id: b.id,
      brain_slug: b.slug,
      brain_name: b.name,
    });
    expect(bySeq.get(forNone)).toMatchObject({
      brain_id: null,
      brain_slug: null,
      brain_name: null,
    });
    // No step of A's task is ever shown under B, and the other way round.
    for (const s of got.steps) {
      if (s.task_id === taskA) expect(s.brain_slug).toBe(a.slug);
      if (s.task_id === taskB) expect(s.brain_slug).toBe(b.slug);
    }
  });

  it("one answer holds at most MOST steps, and the next answer goes on from its cursor", async () => {
    const bulk = await task(a.id);
    const rows = await asOwner<{ seq: string }>(
      `insert into run_step (task_id, n, brain_id, worker, kind, verb)
       select $1, g, $2, 'ornek-worker', 'note', 'queued' from generate_series(1, $3::int) g
       returning seq::text`,
      [bulk, a.id, MOST + 200],
    );
    const seqs = rows.map((r) => Number(r.seq)).sort((x, y) => x - y);
    const firstSeq = seqs[0] ?? 0;
    const one = await liveOk(String(firstSeq - 1));
    expect(one.steps.length).toBe(MOST);
    expect(seqOf(one.cursor)).toBe(one.steps.at(-1)?.seq);
    const two = await liveOk(one.cursor);
    const all = new Set([...one.steps, ...two.steps].map((s) => s.seq));
    // Each answer re-sends up to OVERLAP steps from behind its cursor, so how many answers it takes
    // depends on how many other steps (other test files write them at the same moment) sit in the
    // OVERLAP numbers before the first one. Go on from each cursor until every step has come.
    let cursor = two.cursor;
    for (let i = 0; i < 5 && !seqs.every((q) => all.has(q)); i++) {
      const more = await liveOk(cursor);
      expect(more.steps.length).toBeLessThanOrEqual(MOST);
      for (const x of more.steps) all.add(x.seq);
      cursor = more.cursor;
    }
    expect(seqs.every((q) => all.has(q))).toBe(true);
    // The second answer reached past what the first could send.
    expect(seqOf(two.cursor)).toBeGreaterThan(seqOf(one.cursor));
    // Steps more than OVERLAP numbers behind the cursor are not sent again.
    expect(two.steps.every((s) => s.seq > seqOf(one.cursor) - OVERLAP)).toBe(true);
  });

  it("a cursor above every step there is: answered like no cursor, with reset and the real cursor", async () => {
    const top = await step(taskA, a.id);
    const got = await liveOk(String(top + 1_000_000));
    expect(seqOf(got.cursor)).toBeGreaterThanOrEqual(top);
    expect(seqOf(got.cursor)).toBeLessThan(top + 1_000_000);
    expect(got.steps.length).toBeLessThanOrEqual(LATEST);
    expect(got.reset).toBe(true);
    const made = await liveOk(`${top + 1_000_000}.3.${taskA}.1`);
    expect(made.reset).toBe(true);
  });

  it("an empty poll sends no step and keeps the cursor, in a few dozen bytes", async () => {
    await step(taskA, a.id);
    const first = await liveOk();
    // Other test files write steps at the same moment: poll until one answer is empty.
    let cursor = first.cursor;
    let empty: { bytes: number; cursor: string } | null = null;
    for (let i = 0; i < 20 && empty === null; i++) {
      const reply = await live(cursor);
      const got = liveReply.parse(reply.json);
      expect(got.reset).toBe(false);
      if (got.steps.length === 0)
        empty = { bytes: JSON.stringify(reply.json).length, cursor: got.cursor };
      cursor = got.cursor;
    }
    expect(empty).not.toBeNull();
    expect(empty?.cursor).toBe(cursor);
    expect(empty?.bytes).toBeLessThan(200);
  });

  it("the cursor's step gone or another step (a database made again): the latest steps, with reset", async () => {
    const seq = await step(taskA, a.id);
    const got = await liveOk();
    const [, count] = got.cursor.split(".");
    // The same number, but another step at it.
    const other = await liveOk(`${seq}.${count}.${taskB}.1`);
    expect(other.reset).toBe(true);
    expect(other.steps.length).toBeLessThanOrEqual(LATEST);
    expect(other.steps.length).toBeGreaterThan(0);
  });

  it("with the same step and count, only newer steps come; a higher count sends the range again", async () => {
    const one = await step(taskA, a.id);
    const now = await liveOk(String(one - 1));
    const two = await step(taskA, a.id);
    const next = await liveOk(now.cursor);
    expect(next.steps.map((s) => s.seq)).toContain(two);
    expect(next.steps.every((s) => s.seq > seqOf(now.cursor))).toBe(true);
    // A cursor that counted fewer steps in its range than there are: the range comes again.
    const [top, , task, n] = next.cursor.split(".");
    const again = await liveOk(`${top}.0.${task}.${n}`);
    expect(again.reset).toBe(false);
    expect(again.steps.map((s) => s.seq)).toContain(one);
  });

  it.each([
    "abc",
    "-1",
    "1.5",
    "1e3",
    "",
    " 1",
    "0x10",
    "1234567890123456789", // 19 digits: past a bigint
    "%00",
    "12.3",
    "12.3.not-a-guid.1",
    "12.3.00000000-0000-4000-8000-000000000001",
    "12.3.00000000-0000-4000-8000-000000000001.x",
  ])("a bad cursor %j: 400 bad_request", async (cursor) => {
    const reply = await live(cursor);
    expect(reply.status).toBe(400);
    expect(reply.json).toEqual({ error: "bad_request" });
  });

  it("two cursors at once: 400 bad_request", async () => {
    const reply = await h.call("/api/live?after=1&after=2");
    expect(reply.status).toBe(400);
    expect(reply.json).toEqual({ error: "bad_request" });
  });

  it("long texts in a step are cut, so one step cannot make the answer large", async () => {
    n += 1;
    const rows = await asOwner<{ seq: string }>(
      `insert into run_step (task_id, n, brain_id, worker, kind, verb, target, error, state)
       values ($1, $2, $3, 'ornek-worker', 'tool', 'fetched', repeat('x', 100000), repeat('y', 100000), 'failed')
       returning seq::text`,
      [taskA, n, a.id],
    );
    const seq = Number(rows[0]?.seq);
    const got = await liveOk(String(seq - 1));
    const mine = got.steps.find((s) => s.seq === seq);
    expect(mine?.target?.length).toBe(500);
    expect(mine?.error?.length).toBe(500);
  });

  it("F3.7: a step carries its job: the root task's id, worker and kind; a job of two steps shares it", async () => {
    const root =
      (
        await asOwner<{ id: string }>(
          "insert into task (brain_id, worker, kind, trigger, state) values ($1, 'ornek-root', 'research', 'hand', 'running') returning id",
          [a.id],
        )
      )[0]?.id ?? "";
    const child =
      (
        await asOwner<{ id: string }>(
          "insert into task (brain_id, worker, trigger, state, parent_id) values ($1, 'ornek-child', 'hand', 'running', $2) returning id",
          [a.id, root],
        )
      )[0]?.id ?? "";
    const s1 = await step(root, a.id);
    const s2 = await step(child, a.id);
    const got = await liveOk();
    const one = got.steps.find((x) => x.seq === s1);
    const two = got.steps.find((x) => x.seq === s2);
    expect(one?.job).toEqual({ id: root, worker: "ornek-root", kind: "research" });
    expect(two?.job).toEqual({ id: root, worker: "ornek-root", kind: "research" });
    expect(two?.worker).toBe("ornek-worker");
  });

  it("F3.7: a first task is its own job; task.root_id is not null, so job is null only for a step with no task row", async () => {
    const loose = await task(a.id);
    const s = await step(loose, a.id);
    const got = await liveOk();
    expect(got.steps.find((x) => x.seq === s)?.job).toEqual({
      id: loose,
      worker: "ornek-worker",
      kind: "research",
    });
  });
});
