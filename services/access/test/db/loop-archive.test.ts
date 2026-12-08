// Task T6, lane B: the loop takes no task of an archived Brain, and its round stops what lands there after the
// archive. Its own Brains and workers, made-up Örnek data; this database is shared with other test files.

import { afterAll, describe, expect, it } from "vitest";
import { createData, type Data } from "../../src/data/index.js";
import { work } from "../../src/data/tx.js";
import { nodePool } from "../../src/platform/node.js";
import { ARCHIVE_BATCH, ARCHIVE_EVERY_MS, archiveRound } from "../../src/work/loop.js";
import { TestClock } from "../support/platform.js";
import { ACCESS_URL, asOwner, unique } from "./support.js";

const pool = nodePool(ACCESS_URL, () => {});
const data: Data = createData(pool);
afterAll(() => pool.end());

async function brain(state = "target") {
  const r = await asOwner<{ id: string }>(
    "insert into brain (kind, slug, name, state) values ('company', $1, 'Örnek Zeytin A.Ş.', $2) returning id::text",
    [unique("ornek-zeytin"), state],
  );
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
function stopsIn(brains: string[], calls: { n: number }): Pick<Data, "stopArchivedTasks"> {
  return {
    stopArchivedTasks: async (limit: number) => {
      calls.n += 1;
      const ids = await work(pool, (tx) =>
        tx.query<{ id: string }>(
          `update task set state = 'stopped', handover = 'brain archived', lease_until = null
            where id in (select t.id from task t join brain b on b.id = t.brain_id
                          where b.state = 'archived' and t.state in ('queued', 'waiting')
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

  it("at scale: one round stops 500 of 10,000 under 200 ms; the take stays under 20 ms", async () => {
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
           select 'company', $1 || '-' || i, 'Örnek Şirket ' || i, $2 from generate_series(1, $3) i
           returning id::text`,
          [unique("ornek-olcek"), state, n],
        )
      ).map((r) => r.id);
    const gone = await newBrains(20, "archived");
    const live = await newBrains(1000, "target");
    await plant(gone, 10_000);
    for (let i = 0; i < 5; i++) await plant(live, 20_000);
    await asOwner("analyze task");
    await asOwner("analyze brain");

    // The take, with the new condition, over 100,000 due tasks of 1,000 Brains (and 10,000 in archived ones).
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
    console.log(`T6 scale: takeTask over 110,000 due tasks, median ${take.toFixed(1)} ms`);
    expect(take).toBeLessThan(20);

    const calls = { n: 0 };
    const t0 = performance.now();
    const stopped = await archiveRound({
      data: stopsIn(gone, calls),
      clock: new TestClock(),
      log: () => {},
    });
    const round = performance.now() - t0;
    // The data's own statement, over every archived Brain of the database.
    const t1 = performance.now();
    const own = (await data.stopArchivedTasks(ARCHIVE_BATCH)).length;
    const ownMs = performance.now() - t1;
    console.log(
      `T6 scale: archiveRound stopped ${stopped} in ${round.toFixed(1)} ms; the data's statement ${own} in ${ownMs.toFixed(1)} ms`,
    );
    expect(stopped).toBe(500);
    expect(own).toBe(500);
    expect(round).toBeLessThan(200);
    expect(ownMs).toBeLessThan(200);
  }, 120_000);
});
