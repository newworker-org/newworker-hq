// The wake timer's question (src/data/house.ts, dueWork; task G7E) against a real database, signed in as hq_access:
// has the loop, or the file reader, a task it would take now, or one running? It reads every task, so it runs in a
// database of its own (vitest.config.ts, OWN_DATABASE). Made-up Örnek data.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CORE_SCHEMA, load } from "js-yaml";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createData } from "../../src/data/index.js";
import { nodePool } from "../../src/platform/node.js";
import { ACCESS_URL, asOwner, unique } from "./support.js";

const pool = nodePool(ACCESS_URL, () => {});
const data = createData(pool);
afterAll(() => pool.end());

const WORKERS = join(import.meta.dirname, "..", "..", "..", "..", "workers");

async function card(worker: string) {
  const have = await asOwner("select 1 from worker_card where worker = $1 and status = 'current'", [
    worker,
  ]);
  if (have.length > 0) return;
  const text = readFileSync(join(WORKERS, `${worker}.yaml`), "utf8");
  await asOwner(
    `insert into worker_card (worker, n, card, status)
     values ($1, (select coalesce(max(n), 0) + 1 from worker_card where worker = $1), $2::jsonb, 'current')`,
    [worker, JSON.stringify(load(text, { schema: CORE_SCHEMA }))],
  );
}

async function brain(life = "active") {
  const r = await asOwner<{ id: string }>(
    "insert into brain (kind, slug, name, state) values ('company', $1, 'Örnek Zeytin A.Ş.', 'target') returning id::text",
    [unique("ornek-zeytin")],
  );
  const id = r[0]?.id as string;
  if (life !== "active") await asOwner("update brain set life = $2 where id = $1", [id, life]);
  return id;
}

/** A task of one worker, due `secondsFromNow` from now (negative: due already). */
async function task(b: string, worker: string, secondsFromNow: number, state = "queued") {
  const kind = "research";
  const r = await asOwner<{ id: string }>(
    `insert into task (brain_id, worker, kind, trigger, budget_usd, state, wake_at, lease_until)
     values ($1, $2, $3, 'hand', 1, $4, now() + make_interval(secs => $5),
             case when $4 = 'running' then now() + interval '5 minutes' end) returning id::text`,
    [b, worker, kind, state, secondsFromNow],
  );
  return r[0]?.id as string;
}

const finish = (id: string) =>
  asOwner("update task set state = 'done', lease_until = null where id = $1", [id]);

let b: string;

beforeAll(async () => {
  b = await brain();
});

describe("the wake timer's question", () => {
  it("no work means no wake", async () => {
    await asOwner(
      "update task set state = 'done', lease_until = null where state in ('queued', 'running')",
    );
    expect(await data.dueWork()).toEqual({ loop: false, reader: false });
  });

  it("a due task of the loop, with its current card, wakes the loop; a later one does not", async () => {
    await card("research-plan");
    const later = await task(b, "research-plan", 600);
    expect(await data.dueWork()).toEqual({ loop: false, reader: false });
    const due = await task(b, "research-plan", -5);
    expect(await data.dueWork()).toEqual({ loop: true, reader: false });
    await finish(due);
    await finish(later);
  });

  it("a running task keeps its side awake: a long reading keeps the file reader up", async () => {
    const reading = await task(b, "parser", -60, "running");
    expect(await data.dueWork()).toEqual({ loop: false, reader: true });
    await finish(reading);
    const fetch = await task(b, "fetcher", -1);
    expect(await data.dueWork()).toEqual({ loop: false, reader: true });
    await finish(fetch);
  });

  it("no wake for work the loop would not take: no card, a paused worker, a Brain not active", async () => {
    const noCard = await task(b, "sorter", -5);
    expect((await data.dueWork()).loop).toBe(false);
    await finish(noCard);

    await card("research-plan");
    await asOwner(
      `insert into worker_switch (worker, paused) values ('research-plan', true)
       on conflict (worker) do update set paused = true`,
    );
    const paused = await task(b, "research-plan", -5);
    expect((await data.dueWork()).loop).toBe(false);
    await asOwner("update worker_switch set paused = false where worker = 'research-plan'");
    expect((await data.dueWork()).loop).toBe(true);
    await finish(paused);

    const archived = await brain("archived");
    const kept = await task(archived, "research-plan", -5);
    expect((await data.dueWork()).loop).toBe(false);
    await finish(kept);
  });

  it("no wake for a Brain that holds level 3 back (the loop takes nothing there), nor for a running task with no lease", async () => {
    await card("research-plan");
    const held = await brain();
    await asOwner("update brain set hold_level3 = true where id = $1", [held]);
    const waiting = await task(held, "research-plan", -5);
    // research-plan's card has job: plan, so the hold keeps it back (only job: meaning goes on).
    expect((await data.dueWork()).loop).toBe(false);
    await finish(waiting);

    // pnpm model:try writes its task running with no lease; a crash leaves it so, and the loop never takes it.
    const left = await asOwner<{ id: string }>(
      `insert into task (brain_id, worker, kind, trigger, budget_usd, state)
       values ($1, 'research-plan', 'research', 'hand', 1, 'running') returning id::text`,
      [b],
    );
    expect((await data.dueWork()).loop).toBe(false);
    await finish(left[0]?.id as string);
  });
});
