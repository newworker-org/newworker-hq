// Task T6, lane B: while a paused worker has work due, the loop writes one "paused" note on its oldest due task,
// at most once in WAIT_NOTE_MS for each worker. The task is not taken or changed. Made-up Örnek data; the
// database is shared, so the notes are kept to this file's own workers.

import { afterAll, describe, expect, it } from "vitest";
import { createData, type Data } from "../../src/data/index.js";
import { nodePool } from "../../src/platform/node.js";
import { PAUSED_EVERY_MS, pausedNotes, WAIT_NOTE_MS } from "../../src/work/loop.js";
import { TestClock } from "../support/platform.js";
import { ACCESS_URL, asOwner, unique } from "./support.js";

const pool = nodePool(ACCESS_URL, () => {});
const data: Data = createData(pool);
afterAll(() => pool.end());

async function brain(state = "target") {
  const r = await asOwner<{ id: string }>(
    "insert into brain (kind, slug, name, state) values ('company', $1, 'Örnek Zeytin A.Ş.', (case when $2::text = 'archived' then 'target' else $2::text end)) returning id::text",
    [unique("ornek-zeytin"), state],
  );
  // 0033: archived is a life, not a state: such a Brain is made as a target, then archived.
  if (state === "archived")
    await asOwner("update brain set life = 'archived' where id = $1", [r[0]?.id]);
  return r[0]?.id as string;
}

async function task(b: string, w: string, ago: number, state = "queued") {
  const r = await asOwner<{ id: string }>(
    `insert into task (brain_id, worker, kind, trigger, budget_usd, state, wake_at)
     values ($1, $2, 'research', 'hand', 1, $3, now() - make_interval(secs => $4)) returning id::text`,
    [b, w, state, ago],
  );
  return r[0]?.id as string;
}

const pause = (w: string, paused = true) =>
  asOwner(
    `insert into worker_switch (worker, paused) values ($1, $2)
     on conflict (worker) do update set paused = excluded.paused`,
    [w, paused],
  );

const notesOf = (task: string) =>
  asOwner<{
    worker: string;
    kind: string;
    verb: string;
    state: string;
    reason: string;
    error: string;
  }>(
    "select worker, kind, verb, state, reason, error from run_step where task_id = $1 order by n",
    [task],
  );

const row = async (id: string) =>
  (
    await asOwner<{ state: string; attempts: number; lease_until: Date | null }>(
      "select state, attempts, lease_until from task where id = $1",
      [id],
    )
  )[0];

/** The data of this file: its own paused workers only, and a copy of its own for the throttle. */
function mine(workers: string[]): Data {
  return {
    ...data,
    duePausedTasks: async () =>
      (await data.duePausedTasks()).filter((t) => workers.includes(t.worker)),
  } as Data;
}

const NOTE = {
  kind: "note",
  verb: "skipped",
  state: "skipped",
  reason: "paused",
  error: "waiting: this worker is paused",
};

describe("a paused worker with work due (T6)", () => {
  it("one note on its oldest due task, again only after five minutes; the task is unchanged", async () => {
    const w = unique("ornek-okuyucu");
    const a = await brain();
    const b = await brain();
    const newer = await task(a, w, 60);
    const oldest = await task(b, w, 600);
    const later = await task(a, w, -3600);
    await pause(w);
    const before = await row(oldest);
    const clock = new TestClock();
    const deps = { data: mine([w]), clock, log: () => {} };
    expect(await pausedNotes(deps)).toBe(1);
    expect(await notesOf(oldest)).toEqual([{ worker: w, ...NOTE }]);
    expect(await notesOf(newer)).toEqual([]);
    expect(await notesOf(later)).toEqual([]);
    expect(await row(oldest)).toEqual(before);
    clock.move(WAIT_NOTE_MS - 1);
    expect(await pausedNotes(deps)).toBe(0);
    expect(await notesOf(oldest)).toHaveLength(1);
    // The read ran just now (at five minutes less 1 ms), so the next one is a minute later.
    clock.move(1);
    expect(await pausedNotes(deps)).toBe(0);
    clock.move(PAUSED_EVERY_MS - 1);
    expect(await pausedNotes(deps)).toBe(1);
    expect(await notesOf(oldest)).toEqual([
      { worker: w, ...NOTE },
      { worker: w, ...NOTE },
    ]);
    expect(await row(oldest)).toEqual(before);
    // Resumed: no note.
    await pause(w, false);
    clock.move(WAIT_NOTE_MS);
    expect(await pausedNotes(deps)).toBe(0);
    expect(await notesOf(oldest)).toHaveLength(2);
  });

  it("paused with no due task (only later, running or done ones): no note", async () => {
    const w = unique("ornek-denetci");
    const a = await brain();
    const ids = [
      await task(a, w, -3600),
      await task(a, w, 60, "running"),
      await task(a, w, 60, "done"),
    ];
    await pause(w);
    expect(await pausedNotes({ data: mine([w]), clock: new TestClock(), log: () => {} })).toBe(0);
    for (const id of ids) expect(await notesOf(id)).toEqual([]);
  });

  it("each paused worker gets its own note; a failure is logged and never thrown", async () => {
    const one = unique("ornek-okuyucu");
    const two = unique("ornek-yazici");
    const a = await brain();
    const t1 = await task(a, one, 60);
    const t2 = await task(a, two, 60);
    await pause(one);
    await pause(two);
    expect(
      await pausedNotes({ data: mine([one, two]), clock: new TestClock(), log: () => {} }),
    ).toBe(2);
    expect(await notesOf(t1)).toHaveLength(1);
    expect(await notesOf(t2)).toHaveLength(1);
    const lines: string[] = [];
    const broken = {
      duePausedTasks: async () => {
        throw new Error("Örnek arıza");
      },
      writeStep: data.writeStep,
    };
    expect(
      await pausedNotes({ data: broken, clock: new TestClock(), log: (l) => lines.push(l) }),
    ).toBe(0);
    expect(lines).toEqual(["paused note failed, the next tick tries again: Örnek arıza"]);
  });

  it("no note in an archived Brain: the oldest due task of a live Brain gets it", async () => {
    const w = unique("ornek-arsiv");
    const gone = await brain("archived");
    const live = await brain();
    const old = await task(gone, w, 3600);
    const kept = await task(live, w, 60);
    await pause(w);
    expect(await pausedNotes({ data: mine([w]), clock: new TestClock(), log: () => {} })).toBe(1);
    expect(await notesOf(old)).toEqual([]);
    expect(await notesOf(kept)).toEqual([{ worker: w, ...NOTE }]);
  });

  it("the read runs at most once a minute: a second call within the minute does not read", async () => {
    let reads = 0;
    const fake = {
      duePausedTasks: async () => {
        reads += 1;
        return [];
      },
      writeStep: data.writeStep,
    };
    const clock = new TestClock();
    const deps = { data: fake, clock, log: () => {} };
    expect(await pausedNotes(deps)).toBe(0);
    expect(reads).toBe(1);
    clock.move(PAUSED_EVERY_MS - 1);
    expect(await pausedNotes(deps)).toBe(0);
    expect(reads).toBe(1);
    clock.move(1);
    expect(await pausedNotes(deps)).toBe(0);
    expect(reads).toBe(2);
  });

  let planted: string[] = [];
  it("at scale: 50 paused workers with 2,000 due tasks each, the read under 500 ms", async () => {
    const workers = Array.from({ length: 50 }, () => unique("ornek-olcek"));
    const a = await brain();
    planted = workers;
    try {
      await asOwner(`insert into worker_switch (worker, paused) select unnest($1::text[]), true`, [
        workers,
      ]);
      await asOwner(
        `insert into task (brain_id, worker, kind, trigger, budget_usd, state, wake_at)
         select $1, ($2::text[])[1 + i % 50], 'research', 'hand', 1, 'queued', now() - make_interval(secs => i)
           from generate_series(0, 99999) i`,
        [a, workers],
      );
      await asOwner("analyze task");
      const t0 = performance.now();
      const due = await data.duePausedTasks();
      const read = performance.now() - t0;
      const t1 = performance.now();
      const wrote = await pausedNotes({
        data: mine(workers),
        clock: new TestClock(),
        log: () => {},
      });
      const round = performance.now() - t1;
      console.log(
        `T6 scale: duePausedTasks over 100,000 due tasks of 50 paused workers ${read.toFixed(1)} ms; a round of ${wrote} notes ${round.toFixed(1)} ms`,
      );
      expect(due.length).toBeLessThanOrEqual(50);
      expect(wrote).toBeGreaterThan(0);
      expect(read).toBeLessThan(500);
      expect(round).toBeLessThan(3000);
    } finally {
      // Leave the shared database as it was found: its 100,000 tasks, their notes and the 50 paused workers.
      const sql =
        "delete from run_step where task_id in (select id from task where worker = any($1::text[]))";
      await asOwner(sql, [workers], true);
      // In short batches: one long delete would hold back a concurrent index build in another file.
      const batch =
        "delete from task where id in (select id from task where worker = any($1::text[]) limit 2000) returning 1";
      while ((await asOwner(batch, [workers], true)).length > 0);
      await asOwner("delete from worker_switch where worker = any($1::text[])", [workers], true);
      await asOwner("delete from brain where id = $1", [a], true);
    }
  }, 120_000);

  it("the scale test leaves nothing behind: no task, note or switch of its 50 workers", async () => {
    expect(planted).toHaveLength(50);
    const left = await asOwner<{ n: number }>(
      `select (select count(*) from task where worker = any($1::text[]))
            + (select count(*) from run_step where worker = any($1::text[]))
            + (select count(*) from worker_switch where worker = any($1::text[])) as n`,
      [planted],
    );
    expect(Number(left[0]?.n)).toBe(0);
  });
});
