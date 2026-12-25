// The workspace with a thousand cases: the demo's sixteen, copied whole with their findings, checks, pages, runs, steps
// and log. Every list answers within its budget and with the same few statements as before the copies. Örnek data only.

import type { WorkCaseRow } from "@hq/contracts";
import { afterAll, beforeAll, expect, it } from "vitest";
import { withClient } from "../../../../scripts/lib/db.js";
import type { DbPool } from "../../src/platform/types.js";
import { asOwner, OWNER_URL } from "./support.js";
import { agency, DERYA, TEAM } from "./work-support.js";

const COPIES = 62;
const BUDGET_MS = 300;

let h: Awaited<ReturnType<typeof agency>>;
let cookie = "";

/**
 * Every row of the sixteen cases again, under ids made from the old one and the copy's number. Of the log, whose lines are
 * mostly about single findings that no page shows, ten copies are enough to be read past.
 */
const plant = () =>
  withClient(OWNER_URL, async (client) => {
    await client.query("begin");
    await client.query("set local hq.all_brains = 'on'");
    await client.query(
      "create temp table copy on commit drop as select generate_series(1, $1::int) as k",
      [COPIES],
    );
    await client.query(
      `create function pg_temp.of(id uuid, n int) returns uuid language sql immutable as 'select md5(id::text || n)::uuid'`,
    );
    const off = (word: "disable" | "enable") =>
      word === "disable"
        ? client.query(`alter table customer_case disable trigger user; alter table case_state disable trigger user;
            alter table case_run disable trigger user; alter table case_step disable trigger user;
            alter table case_score disable trigger user; alter table case_score_answer disable trigger user;
            alter table case_claim disable trigger user; alter table case_claim_check disable trigger user;
            alter table case_page disable trigger user; alter table customer_log disable trigger user`)
        : client.query(`alter table customer_case enable trigger user; alter table case_state enable trigger user;
            alter table case_run enable trigger user; alter table case_step enable trigger user;
            alter table case_score enable trigger user; alter table case_score_answer enable trigger user;
            alter table case_claim enable trigger user; alter table case_claim_check enable trigger user;
            alter table case_page enable trigger user; alter table customer_log enable trigger user`);
    await off("disable");
    for (const text of [
      `insert into customer_case select (jsonb_populate_record(t, jsonb_build_object('id', pg_temp.of(t.id, k), 'no', t.no + 100 * k,
         'name', t.name || ' ' || k, 'address_key', t.address_key || k))).* from customer_case t, copy`,
      `insert into case_page select (jsonb_populate_record(t, jsonb_build_object('id', pg_temp.of(t.id, k), 'case_id', pg_temp.of(t.case_id, k),
         'run_id', pg_temp.of(t.run_id, k)))).* from case_page t, copy`,
      `insert into case_run select (jsonb_populate_record(t, jsonb_build_object('id', pg_temp.of(t.id, k), 'case_id', pg_temp.of(t.case_id, k),
         'no', t.no + 100 * k))).* from case_run t, copy`,
      `insert into case_step select (jsonb_populate_record(t, jsonb_build_object('run_id', pg_temp.of(t.run_id, k),
         'page_id', pg_temp.of(t.page_id, k)))).* from case_step t, copy`,
      `insert into case_claim select (jsonb_populate_record(t, jsonb_build_object('id', pg_temp.of(t.id, k), 'case_id', pg_temp.of(t.case_id, k),
         'run_id', pg_temp.of(t.run_id, k)))).* from case_claim t, copy`,
      `insert into case_claim_check select (jsonb_populate_record(t, jsonb_build_object('id', pg_temp.of(t.id, k), 'case_id', pg_temp.of(t.case_id, k),
         'claim_id', pg_temp.of(t.claim_id, k), 'run_id', pg_temp.of(t.run_id, k)))).* from case_claim_check t, copy`,
      `insert into case_score select (jsonb_populate_record(t, jsonb_build_object('id', pg_temp.of(t.id, k), 'case_id', pg_temp.of(t.case_id, k),
         'run_id', pg_temp.of(t.run_id, k)))).* from case_score t, copy`,
      `insert into case_score_answer select (jsonb_populate_record(t, jsonb_build_object('case_id', pg_temp.of(t.case_id, k),
         'score_id', pg_temp.of(t.score_id, k)))).* from case_score_answer t, copy`,
      `insert into case_state select (jsonb_populate_record(t, jsonb_build_object('id', pg_temp.of(t.id, k), 'case_id', pg_temp.of(t.case_id, k),
         'score_id', pg_temp.of(t.score_id, k), 'claim_id', pg_temp.of(t.claim_id, k)))).* from case_state t, copy`,
      `insert into customer_log overriding user value select (jsonb_populate_record(t, jsonb_build_object('id', pg_temp.of(t.id, k),
         'case_id', pg_temp.of(t.case_id, k), 'run_id', pg_temp.of(t.run_id, k), 'object_id', pg_temp.of(t.object_id, k)))).*
         from customer_log t, copy where t.case_id is not null and (k <= 10 or t.object in ('case', 'run', 'state', 'gate'))`,
    ])
      await client.query(text);
    await off("enable");
    await client.query("commit");
    await client.query("vacuum analyze");
  });

beforeAll(async () => {
  h = await agency();
  cookie = (await h.enter(DERYA)).cookie;
}, 90_000);
afterAll(() => h.end());

const PAGES = [
  ...["/frame", "/home", "/approvals", "/log", "/log?q=kahve&page=2", TEAM, `${TEAM}/outputs`],
  ...[`${TEAM}/cases`, `${TEAM}/cases?q=kahve&sort=score`, `${TEAM}/cases?outcome=passed&page=3`],
  ...[`${TEAM}/runs`, `${TEAM}/runs?state=done&page=3`],
];
/** The statements a page sends, counted on the connections of the service. */
async function statements(path: string): Promise<number> {
  const pool: DbPool = h.pool;
  const real = pool.connect.bind(pool);
  let n = 0;
  pool.connect = async () => {
    const client = await real();
    return new Proxy(client, {
      get(on, key) {
        if (key === "query") n += 1;
        const value = Reflect.get(on, key);
        return typeof value === "function" ? value.bind(on) : value;
      },
    });
  };
  try {
    expect((await h.get(path, cookie)).status, path).toBe(200);
  } finally {
    pool.connect = real;
  }
  return n;
}

it("answers every list of a thousand cases in time, with the same statements as for sixteen", async () => {
  const before = new Map<string, number>();
  for (const path of PAGES) before.set(path, await statements(path));
  // The list of cases has at most five of its own beside the door and the teams, which every page needs.
  const door = await statements(`${TEAM}/settings`);
  expect((before.get(`${TEAM}/cases`) ?? 0) - door).toBeLessThanOrEqual(5);
  await plant();
  const [{ n } = { n: 0 }] = await asOwner<{ n: number }>(
    "select count(*)::int as n from customer_case",
    [],
    true,
  );
  expect(n).toBeGreaterThan(1000);

  const list = (await h.get(`${TEAM}/cases`, cookie)).json as {
    total: number;
    rows: WorkCaseRow[];
  };
  expect(list.total).toBe(n);
  expect(list.rows).toHaveLength(50);
  const slow: string[] = [];
  for (const path of PAGES) {
    const took: number[] = [];
    for (let i = 0; i < 4; i++) {
      const from = performance.now();
      expect((await h.get(path, cookie)).status, path).toBe(200);
      took.push(Math.round(performance.now() - from));
    }
    // The first one warms the caches up. Of the rest the one in the middle counts.
    const middle = took.slice(1).toSorted((a, b) => a - b)[1] ?? 0;
    if (process.env.SHOW_TIMES)
      console.log(`${path}: ${took.join(", ")} ms, ${before.get(path)} statements`);
    if (middle >= BUDGET_MS) slow.push(`${path}: ${took.join(", ")} ms`);
    // A later page is empty with sixteen cases, so only a first one can be held against its own number.
    if (!path.includes("page=")) expect(await statements(path), path).toBe(before.get(path));
  }
  expect(slow).toEqual([]);
}, 240_000);
