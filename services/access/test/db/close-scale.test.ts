// The close of a round at scale (brief W6, parts A and B, "At scale"): a company Brain of 100,000 live facts in 8
// areas about 2,000 things, planted by the owner in pages of 5,000; a round of 1,000 tasks under its root; 1,000
// whole-Brain editions. closeSample is one statement of at most 300 rows under 2 s; closeState (with roundOpenTasks)
// under 100 ms; writeCloseCard takes as many statements on a card of 4 fields as on one of 400; the reads of the
// close's edition (the newest one, and whether a try is open) are each one statement through report_latest, under
// 20 ms. The times are printed. Made-up "Örnek" data only. Runs alone (vitest.config.ts, ALONE): its budgets are
// wall-clock.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CORE_SCHEMA, load } from "js-yaml";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeEdition, NEWEST_EDITION_SQL, newestEdition } from "../../src/data/close.js";
import { createData, type Data } from "../../src/data/index.js";
import type { NewStep } from "../../src/data/money.js";
import { work } from "../../src/data/tx.js";
import { nodePool } from "../../src/platform/node.js";
import { readCloseConfig } from "../../src/work/close-config.js";
import { mergeFound } from "../../src/work/close-rules.js";
import { ACCESS_URL, asOwner, unique } from "./support.js";

const owner = <R extends Record<string, unknown> = Record<string, unknown>>(
  sql: string,
  values: unknown[] = [],
) => asOwner<R>(sql, values, true);
const config = readCloseConfig();
let pool: ReturnType<typeof nodePool>;
let data: Data;
let b = "";
let root = "";

/** Counts the statements sent while `run` runs, leaving out the transaction's own (begin, commit, naming the Brain). */
async function counted<T>(run: () => Promise<T>): Promise<{ out: T; statements: number }> {
  let statements = 0;
  const real = pool.connect.bind(pool);
  const wrapped = new WeakSet<object>();
  (pool as { connect: unknown }).connect = async () => {
    const client = await real();
    if (wrapped.has(client)) return client;
    wrapped.add(client);
    const q = client.query.bind(client) as (...a: unknown[]) => unknown;
    (client as { query: unknown }).query = (...a: unknown[]) => {
      const sql = typeof a[0] === "string" ? a[0] : "";
      if (!/^\s*(begin|commit|rollback|set local|select set_config)\b/i.test(sql)) statements += 1;
      return q(...a);
    };
    return client;
  };
  try {
    const out = await run();
    return { out, statements };
  } finally {
    (pool as { connect: unknown }).connect = real;
  }
}

const timed = async <T>(label: string, run: () => Promise<T>) => {
  const t0 = performance.now();
  const r = await counted(run);
  const ms = performance.now() - t0;
  console.log(`W6 scale: ${label} in ${ms.toFixed(1)} ms, ${r.statements} statements`);
  return { ...r, ms };
};

const step = (taskId: string): NewStep => ({
  taskId,
  worker: "research-close",
  workerVersion: 1,
  kind: "action",
  verb: "wrote",
  target: "close card",
  state: "ok",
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
  at: new Date(),
});

beforeAll(async () => {
  pool = nodePool(ACCESS_URL, () => {});
  data = createData(pool);
  const card = load(
    readFileSync(
      join(import.meta.dirname, "..", "..", "..", "..", "workers", "research-close.yaml"),
      "utf8",
    ),
    { schema: CORE_SCHEMA },
  );
  await owner(
    `insert into worker_card (worker, n, card, status)
     select 'research-close', (select coalesce(max(n), 0) + 1 from worker_card where worker = 'research-close'),
            $1::jsonb, 'current'
      where not exists (select 1 from worker_card where worker = 'research-close' and status = 'current')`,
    [JSON.stringify(card)],
  );
  b =
    (
      await owner<{ id: string }>(
        `insert into brain (kind, slug, name) values ('company', $1, 'Örnek Büyük Şirket') returning id::text`,
        [unique("ornek-kapanis")],
      )
    )[0]?.id ?? "";
  const areas = (
    await owner<{ code: string }>(
      "select code from section where brain_kind = 'company' order by pos, code limit 8",
    )
  ).map((r) => r.code);
  expect(areas).toHaveLength(8);
  await owner(
    `insert into thing (brain_id, name, section_code, kind)
     select $1, 'Örnek konu ' || g, 'B', 'other' from generate_series(1, 2000) g`,
    [b],
  );
  await owner(
    `insert into record (brain_id, kind, origin, title, sensitivity, state)
     select $1, 'note', 'typed', 'Örnek dosya ' || g, 2, 'read' from generate_series(1, 200) g`,
    [b],
  );
  // 100,000 live facts, 50 a thing, in pages of 5,000 (100 things a page).
  for (let page = 0; page < 20; page++) {
    await owner(
      `with t as (select id, row_number() over (order by id) as g from thing where brain_id = $1
                   order by id offset $3 limit 100),
            r as (select id, row_number() over (order by id) as g from record where brain_id = $1)
       insert into claim (brain_id, kind, about_id, section_code, short, body, origin, record_id, state,
                          sensitivity, sensitivity_stated)
       select $1, 'fact', t.id, ($2::text[])[1 + (k % 8)], 'Örnek', 'Örnek bilgi ' || t.g || '-' || k, 'hand', r.id,
              'live', 2, 2
         from t cross join generate_series(1, 50) k join r on r.g = 1 + ((t.g * 50 + k) % 200)`,
      [b, areas, page * 100],
    );
  }
  // A round of 1,000 tasks under its root, most of them ended, 10 still open.
  root =
    (
      await owner<{ id: string }>(
        `insert into task (brain_id, worker, kind, trigger, input, budget_usd, state)
         values ($1, 'research-plan', 'research', 'hand', '{"depth":"light"}'::jsonb, 8, 'done') returning id::text`,
        [b],
      )
    )[0]?.id ?? "";
  await owner(
    `insert into task (brain_id, worker, kind, trigger, parent_id, input, budget_usd, state)
     select $1, 'reader', 'research', 'hand', $2, '{}'::jsonb, 0.1, case when g <= 10 then 'queued' else 'done' end
       from generate_series(1, 1000) g`,
    [b, root],
  );
  // 1,000 whole-Brain editions, each linking one fact.
  await owner(
    `with r as (insert into report (brain_id, scope, scope_key, edition, body, sensitivity, written_by)
                select $1, 'brain', '', g, '{}'::jsonb, 2, 'reporter' from generate_series(1, 1000) g returning id)
     insert into report_claim (report_id, brain_id, claim_id, used)
     select r.id, $1, (select id from claim where brain_id = $1 order by id limit 1), true from r`,
    [b],
  );
  await owner("analyze claim");
  await owner("analyze thing");
  await owner("analyze task");
  await owner("analyze report");
}, 300_000);
afterAll(async () => {
  await pool.end();
});

describe("the close at scale", () => {
  it("closeSample is one statement of at most 300 rows, under 2 s", async () => {
    const live = await owner<{ n: string }>(
      "select count(*)::text as n from claim where brain_id = $1 and state = 'live'",
      [b],
    );
    expect(Number(live[0]?.n)).toBeGreaterThanOrEqual(100_000);
    const r = await timed("closeSample", () =>
      data.close.sample(b, { perArea: config.factsPerArea, areas: config.areas }),
    );
    console.log(`W6 scale: closeSample gave ${r.out.length} rows`);
    expect(r.statements).toBe(1);
    expect(r.out.length).toBeGreaterThan(0);
    expect(r.out.length).toBeLessThanOrEqual(config.factsPerArea * config.areas);
    expect(r.out.length).toBeLessThanOrEqual(300);
    expect(r.ms).toBeLessThan(2_000);
  });

  it("closeState with roundOpenTasks over a round of 1,000 tasks, under 100 ms", async () => {
    const close = await data.close.queue(b, root);
    expect(close).not.toBeNull();
    await data.close.state(b, root, close ?? "");
    const r = await timed("closeState", () => data.close.state(b, root, close ?? ""));
    expect(r.out.root).toBe("done");
    expect(r.out.open).toBe(10);
    expect(r.ms).toBeLessThan(100);
  });

  it("writeCloseCard takes as many statements on a card of 4 fields as on one of 400", async () => {
    const counts: number[] = [];
    for (const size of [4, 400]) {
      const brain =
        (
          await owner<{ id: string }>(
            `insert into brain (kind, slug, name) values ('company', $1, 'Örnek Şirket') returning id::text`,
            [unique("ornek-kart")],
          )
        )[0]?.id ?? "";
      const task =
        (
          await owner<{ id: string }>(
            `insert into task (brain_id, worker, kind, trigger, input, budget_usd, state, attempts)
             values ($1, 'research-close', 'research', 'hand', '{}'::jsonb, 1, 'running', 1) returning id::text`,
            [brain],
          )
        )[0]?.id ?? "";
      const fields = Array.from({ length: size }, (_, i) => ({
        group: "what" as const,
        label: `Örnek etiket ${i}`,
        value: `Örnek değer ${i}`,
      }));
      const kept = { title: null, tags: [], fields, voice: null, pack: null, dropped: 0 };
      const r = await timed(`writeCloseCard of ${size} fields`, () =>
        data.close.writeCard(
          brain,
          { taskId: task, attempts: 1 },
          kept,
          (stored) => mergeFound(stored, kept, config.tagsMax),
          step(task),
        ),
      );
      expect(r.out).toMatchObject({ kind: "written", fields: size });
      counts.push(r.statements);
    }
    expect(counts[0]).toBe(counts[1]);
  });

  it("the close's edition reads over 1,000 editions: each one statement through report_latest, under 20 ms", async () => {
    const plan = await owner<{ "QUERY PLAN": string }>(`explain ${NEWEST_EDITION_SQL}`, [b]);
    expect(plan.map((p) => p["QUERY PLAN"]).join("\n")).toContain("report_latest");
    await work(pool, (tx) => newestEdition(tx, b));
    const newest = await timed("the newest edition", () =>
      work(pool, (tx) => newestEdition(tx, b)),
    );
    expect(newest.out?.edition).toBe(1000);
    expect(newest.statements).toBe(1);
    expect(newest.ms).toBeLessThan(20);
    const read = await timed("the close's edition (written)", () => data.close.edition(b, 1000, 2));
    expect(read.out).toMatchObject({ kind: "written", edition: 1000 });
    expect(read.statements).toBe(1);
    expect(read.ms).toBeLessThan(20);
    const open = await timed("the close's edition (not yet written)", () =>
      work(pool, (tx) => closeEdition(tx, b, 1001, 2)),
    );
    expect(open.out).toEqual({ kind: "none" });
    expect(open.statements).toBe(1);
    expect(open.ms).toBeLessThan(20);
  });
});
