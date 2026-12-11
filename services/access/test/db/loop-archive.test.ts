// Task T6, lane B: the loop takes no task of an archived Brain, and its round stops what lands there after the
// archive. Its own Brains and workers, made-up Örnek data; this database is shared with other test files.

import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { createData, type Data } from "../../src/data/index.js";
import { work } from "../../src/data/tx.js";
import { nodePool } from "../../src/platform/node.js";
import type { DbClient, DbPool } from "../../src/platform/types.js";
import { ARCHIVE_BATCH, ARCHIVE_EVERY_MS, archiveRound } from "../../src/work/loop.js";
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
  // 0037: archived is a life, not a state: such a Brain is made as a target, then archived.
  if (state === "archived")
    await asOwner("update brain set life = 'archived' where id = $1", [r[0]?.id]);
  return r[0]?.id as string;
}

/** A worker with a current card that calls no model. */
async function worker() {
  const w = unique("ornek-isci");
  await asOwner(
    "insert into worker_card (worker, n, card, status) values ($1, 1, $2::jsonb, 'current')",
    [
      w,
      JSON.stringify({
        worker: w,
        budget: { usd: 0, tool_calls: 0, seconds: 600 },
        writes: [],
        starts_on: ["hand"],
        keep_messages: false,
      }),
    ],
  );
  return w;
}

async function task(b: string, w: string, state = "queued") {
  const r = await asOwner<{ id: string }>(
    `insert into task (brain_id, worker, kind, trigger, budget_usd, state, lease_until)
     values ($1, $2, 'research', 'hand', 1, $3, case when $3 = 'running' then now() + interval '1 hour' end)
     returning id::text`,
    [b, w, state],
  );
  return r[0]?.id as string;
}

const row = async (id: string) =>
  (
    await asOwner<{ state: string; handover: string | null; attempts: number }>(
      "select state, handover, attempts from task where id = $1",
      [id],
    )
  )[0];

/** Only this file's tasks are stopped: other files' archived Brains are left alone. */
function stopsIn(
  brains: string[],
  calls: { n: number },
  on: DbPool = pool,
): Pick<Data, "stopArchivedTasks"> {
  return {
    stopArchivedTasks: async (limit: number) => {
      calls.n += 1;
      const ids = await work(on, (tx) =>
        tx.query<{ id: string }>(
          `update task set state = 'stopped', handover = 'brain archived', lease_until = null
            where id in (select t.id from task t join brain b on b.id = t.brain_id
                          where b.life in ('archived', 'to_be_deleted') and t.state in ('queued', 'waiting')
                            and b.id = any($2::uuid[])
                          limit $1 for update of t skip locked)
            returning id::text`,
          [limit, brains],
        ),
      );
      return ids.map((r) => r.id);
    },
  };
}

type Work = { statements: number; tables: { relname: string; read: number; written: number }[] };

/**
 * WORK, not time (task 3.3, as file-level.test.ts): a pool whose every transaction runs on a connection of its
 * own and records, just before its commit, the rows it read and wrote in each table (pg_stat_xact_user_tables,
 * triggers included), and the statements sent. A fresh connection, because a pooled backend's "xact" counts can
 * still hold the pending counts of its earlier transactions. Rows are work: the machine's speed does not move them.
 */
function countingPool(into: Work[]): DbPool {
  return {
    connect: async () => {
      const own = new pg.Client({ connectionString: ACCESS_URL });
      await own.connect();
      const seen: Work = { statements: 0, tables: [] };
      return {
        query: async (sql: string, v?: unknown[]) => {
          if (sql === "commit") {
            seen.tables = (
              await own.query<{ relname: string; read: number; written: number }>(
                `select relname::text, (coalesce(seq_tup_read, 0) + coalesce(idx_tup_fetch, 0))::int as read,
                        (n_tup_ins + n_tup_upd + n_tup_del)::int as written
                   from pg_stat_xact_user_tables where seq_tup_read + coalesce(idx_tup_fetch, 0) + n_tup_ins
                        + n_tup_upd + n_tup_del > 0 order by relname`,
              )
            ).rows;
            into.push(seen);
          }
          seen.statements += 1;
          return own.query(sql, v);
        },
        release: () => void own.end(),
      } as DbClient;
    },
  } as DbPool;
}

describe("an archived Brain in the loop (T6)", () => {
  it("a queued task of an archived Brain is not taken; one of another Brain is", async () => {
    const w = await worker();
    const gone = await brain("archived");
    const live = await brain();
    const a = await task(gone, w);
    const b = await task(live, w);
    expect(await data.takeTask({ workers: [w], leaseSeconds: 60, only: a })).toBeNull();
    expect(await row(a)).toMatchObject({ state: "queued", attempts: 0 });
    expect((await data.takeTask({ workers: [w], leaseSeconds: 60, only: b }))?.id).toBe(b);
    expect(await data.takeTask({ workers: [w], leaseSeconds: 60 })).toBeNull();
  });

  it("0037: a queued task of a paused Brain is not taken and stays queued; after the resume it is", async () => {
    const w = await worker();
    const held = await brain();
    await asOwner("update brain set life = 'paused' where id = $1", [held]);
    const a = await task(held, w);
    expect(await data.takeTask({ workers: [w], leaseSeconds: 60, only: a })).toBeNull();
    expect(await row(a)).toMatchObject({ state: "queued", attempts: 0 });
    await asOwner("update brain set life = 'active' where id = $1", [held]);
    expect((await data.takeTask({ workers: [w], leaseSeconds: 60, only: a }))?.id).toBe(a);
  });

  it("the round stops what landed after the archive, leaves a running one, and waits a minute", async () => {
    const w = await worker();
    const gone = await brain("archived");
    const live = await brain();
    const queued = await task(gone, w);
    const waiting = await task(gone, w, "waiting");
    const running = await task(gone, w, "running");
    const done = await task(gone, w, "done");
    const other = await task(live, w);
    const clock = new TestClock();
    const lines: string[] = [];
    const calls = { n: 0 };
    const deps = { data: stopsIn([gone, live], calls), clock, log: (l: string) => lines.push(l) };
    expect(await archiveRound(deps)).toBe(2);
    expect(await row(queued)).toMatchObject({ state: "stopped", handover: "brain archived" });
    expect(await row(waiting)).toMatchObject({ state: "stopped", handover: "brain archived" });
    expect(await row(running)).toMatchObject({ state: "running", handover: null });
    expect(await row(done)).toMatchObject({ state: "done", handover: null });
    expect(await row(other)).toMatchObject({ state: "queued", handover: null });
    expect(lines).toEqual(["archived Brains: 2 tasks stopped"]);
    // A second round within the minute reads nothing.
    const late = await task(gone, w);
    clock.move(ARCHIVE_EVERY_MS - 1);
    expect(await archiveRound(deps)).toBe(0);
    expect(calls.n).toBe(1);
    expect(await row(late)).toMatchObject({ state: "queued" });
    clock.move(1);
    expect(await archiveRound(deps)).toBe(1);
    expect(await row(late)).toMatchObject({ state: "stopped", handover: "brain archived" });
  });

  it("the data's own statement stops tasks of archived Brains only", async () => {
    const w = await worker();
    const gone = await brain("archived");
    const live = await brain();
    const a = await task(gone, w);
    const b = await task(live, w);
    const stopped = await data.stopArchivedTasks(ARCHIVE_BATCH);
    expect(stopped).toContain(a);
    expect(stopped).not.toContain(b);
    expect(await row(b)).toMatchObject({ state: "queued" });
  });

  it("a failure is logged and never thrown", async () => {
    const lines: string[] = [];
    const broken = {
      stopArchivedTasks: async () => {
        throw new Error("Örnek arıza");
      },
    };
    expect(
      await archiveRound({ data: broken, clock: new TestClock(), log: (l) => lines.push(l) }),
    ).toBe(0);
    expect(lines).toEqual(["archive round failed, the next one tries again: Örnek arıza"]);
  });

  let scaleBrains: string[] = [];
  it("at scale: one round stops 500 of 10,000 in one statement that reads only those rows; the take's statement stays under 20 ms", async () => {
    const w = await worker();
    const plant = (brains: string[], n: number) =>
      asOwner(
        `insert into task (brain_id, worker, kind, trigger, budget_usd, state, wake_at)
         select ($1::uuid[])[1 + i % array_length($1::uuid[], 1)], $2, 'research', 'hand', 1, 'queued',
                now() - interval '1 hour' + make_interval(secs => i % 3000)
           from generate_series(0, $3 - 1) i`,
        [brains, w, n],
      );
    const newBrains = async (n: number, state: string) =>
      (
        await asOwner<{ id: string }>(
          `insert into brain (kind, slug, name, state)
           select 'company', $1 || '-' || i, 'Örnek Şirket ' || i, (case when $2::text = 'archived' then 'target' else $2::text end) from generate_series(1, $3) i
           returning id::text`,
          [unique("ornek-olcek"), state, n],
        )
      ).map((r) => r.id);
    const newBrainsIn = async (n: number, state: string) => {
      const ids = await newBrains(n, state);
      if (state === "archived")
        await asOwner("update brain set life = 'archived' where id = any($1::uuid[])", [ids]);
      return ids;
    };
    let gone: string[] = [];
    let live: string[] = [];
    try {
      gone = await newBrainsIn(20, "archived");
      // 100 Brains, not 1,000: every list of Brains in this shared database reads them all while this file runs.
      live = await newBrains(100, "target");
      await plant(gone, 10_000);
      for (let i = 0; i < 5; i++) await plant(live, 20_000);
      await asOwner("analyze task");
      await asOwner("analyze brain");

      // The take, with the new condition, over 100,000 due tasks of 100 live Brains (and 10,000 in 20 archived ones).
      await data.takeTask({ workers: [w], leaseSeconds: 60 });
      const takes: number[] = [];
      for (let i = 0; i < 5; i++) {
        const t0 = performance.now();
        const t = await data.takeTask({ workers: [w], leaseSeconds: 60 });
        takes.push(performance.now() - t0);
        expect(gone).not.toContain(t?.brainId);
      }
      takes.sort((x, y) => x - y);
      const take = takes[2] ?? 0;
      // The take's own choice, as the database runs it, with and without the new condition (main had none). The
      // statement's time is the measure; the wall time of a take is mostly its transaction and is printed only.
      const choose = async (withArchive: boolean) => {
        const plan = await asOwner<{ "QUERY PLAN": string }>(
          `explain analyze select t.id from task t
            where t.worker = any($1::text[]) and t.state = 'queued' and t.wake_at <= now()
              and exists (select 1 from worker_card w where w.worker = t.worker and w.status = 'current')
              and not exists (select 1 from worker_switch s where s.worker = t.worker and s.paused)
              ${withArchive ? "and not exists (select 1 from brain b where b.id = t.brain_id and b.life <> 'active')" : ""}
            order by t.wake_at, t.created_at limit 1 for update of t skip locked`,
          [[w]],
        );
        const line = plan.map((p) => p["QUERY PLAN"]).find((l) => l.startsWith("Execution Time"));
        return Number(/([0-9.]+) ms/.exec(line ?? "")?.[1] ?? Number.NaN);
      };
      const before = await choose(false);
      const after = await choose(true);
      console.log(
        `T6 scale: takeTask over 110,000 due tasks of 120 Brains, wall median ${take.toFixed(1)} ms; its statement ${before.toFixed(2)} ms without the archive condition (main), ${after.toFixed(2)} ms with it`,
      );
      expect(after).toBeLessThan(20);
      // The wall time of a whole take is mostly its transaction (see above), and the statement's own time is held just
      // before. The wall median is 13 ms on a quiet runner and was 538 ms once in CI (11 Dec, the statement 0.47 ms on
      // that same run): so this is a net with a wide margin, 150 times the quiet value, against a take that goes wrong
      // by a whole order, not a measure.
      expect(take).toBeLessThan(2_000);

      const calls = { n: 0 };
      const counted: Work[] = [];
      const t0 = performance.now();
      const stopped = await archiveRound({
        data: stopsIn(gone, calls, countingPool(counted)),
        clock: new TestClock(),
        log: () => {},
      });
      const round = performance.now() - t0;
      // The data's own statement, over every archived Brain of the database.
      const t1 = performance.now();
      const own = (await createData(countingPool(counted)).stopArchivedTasks(ARCHIVE_BATCH)).length;
      const ownMs = performance.now() - t1;
      console.log(
        `T6 scale: archiveRound stopped ${stopped} in ${round.toFixed(1)} ms; the data's statement ${own} in ${ownMs.toFixed(1)} ms; work ${JSON.stringify(counted)}`,
      );
      expect(stopped).toBe(500);
      expect(own).toBe(500);
      // The round makes one call; each stop is one transaction that writes the 500 tasks it stops and nothing else.
      // The time is printed only: in CI the round once took 273 ms against 200 while its statement, run again right
      // after on the next 500, took 11 ms (the first visit to fresh rows). The rows read are the measure instead.
      expect(calls.n).toBe(1);
      expect(counted, JSON.stringify(counted)).toHaveLength(2);
      for (const c of counted) {
        const task = c.tables.find((t) => t.relname === "task") ?? { read: 0, written: 0 };
        expect(task.written, JSON.stringify(c)).toBe(500);
        // Begin, the role, the one update, commit.
        expect(c.statements, JSON.stringify(c)).toBe(4);
        // LIMIT on rows read, from the run that set it (Dec 2026): task 1,014 to 1,019 (the 500 found by the index,
        // each fetched again to be updated), brain 129 (every Brain of this file's database, once). A walk of the
        // 10,000 archived tasks, or of the 100,000 live ones, fails it; so does a lookup of every Brain per task.
        expect(task.read, JSON.stringify(c)).toBeLessThan(2_000);
        expect(
          c.tables.find((t) => t.relname === "brain")?.read ?? 0,
          JSON.stringify(c),
        ).toBeLessThan(1_000);
      }
    } finally {
      // Leave the shared database as other files expect it, also when an assertion failed.
      scaleBrains = [...gone, ...live];
      // In short batches: one long delete would hold back a concurrent index build in another file.
      const batch =
        "delete from task where id in (select id from task where brain_id = any($1::uuid[]) limit 2000) returning 1";
      while ((await asOwner(batch, [scaleBrains], true)).length > 0);
      await asOwner("delete from brain where id = any($1::uuid[])", [scaleBrains], true);
    }
  }, 120_000);

  it("the scale test leaves nothing behind: no task or Brain of its 120", async () => {
    expect(scaleBrains).toHaveLength(120);
    const left = await asOwner<{ n: number }>(
      `select (select count(*) from task where brain_id = any($1::uuid[]))
            + (select count(*) from brain where id = any($1::uuid[])) as n`,
      [scaleBrains],
    );
    expect(Number(left[0]?.n)).toBe(0);
  });
});
