// Job B6B at scale (brief B6, Part B, "At scale"): a company Brain of 100,000 live facts in 8 areas about 2,000 things
// of 20 types, planted in pages of 5,000. Each sample is one statement under 2 s; newSince in its worst case (19 new
// facts, so its limit never stops it early) under 500 ms; a write linking 1,800 facts takes as many statements as one
// linking 18; reportRound over 200 scopes takes 1 + 200 statements for the Brain when it queues nothing. The times are
// printed. Made-up "Örnek" data only. Runs alone (vitest.config.ts, ALONE): its budgets are wall-clock.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createData, type Data } from "../../src/data/index.js";
import { nodePool } from "../../src/platform/node.js";
import { reportRound } from "../../src/work/loop.js";
import { readReportConfig } from "../../src/work/report-config.js";
import { TestClock } from "../support/platform.js";
import { ACCESS_URL, addPerson, asOwner, unique } from "./support.js";

const owner = <R extends Record<string, unknown> = Record<string, unknown>>(
  sql: string,
  values: unknown[] = [],
) => asOwner<R>(sql, values, true);
const config = readReportConfig();
let pool: ReturnType<typeof nodePool>;
let data: Data;
let b = "";
let typeKey = "";
let thing = "";
let since = new Date();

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

beforeAll(async () => {
  pool = nodePool(ACCESS_URL, () => {});
  data = createData(pool);
  b =
    (
      await owner<{ id: string }>(
        `insert into brain (kind, slug, name) values ('company', $1, 'Örnek Büyük Şirket') returning id::text`,
        [unique("ornek-olcek")],
      )
    )[0]?.id ?? "";
  const areas = (
    await owner<{ code: string }>(
      "select code from section where brain_kind = 'company' order by pos, code limit 8",
    )
  ).map((r) => r.code);
  expect(areas).toHaveLength(8);
  const person = await addPerson(data, { name: "Örnek Kurucu" });
  await owner(
    `insert into brain_type (brain_id, key, label, plural, area, base, state, approved_by)
     select $1, 'ornek_t' || g, 'Örnek tür ' || g, 'Örnek türler ' || g, 'B', 'org', 'approved', $2
       from generate_series(1, 20) g`,
    [b, person.id],
  );
  // 2,000 things, 100 of each of the 20 types.
  await owner(
    `insert into thing (brain_id, name, section_code, kind, type_key)
     select $1, 'Örnek konu ' || g, 'B', 'other', 'ornek_t' || (1 + (g - 1) / 100) from generate_series(1, 2000) g`,
    [b],
  );
  await owner(
    `insert into record (brain_id, kind, origin, title, sensitivity, state)
     select $1, 'note', 'typed', 'Örnek dosya ' || g, 2, 'read' from generate_series(1, 200) g`,
    [b],
  );
  // 100,000 live facts, 50 a thing, in pages of 5,000 (100 things a page), all older than `since`.
  for (let page = 0; page < 20; page++) {
    await owner(
      `with t as (select id, row_number() over (order by id) as g from thing where brain_id = $1
                   order by id offset $3 limit 100),
            r as (select id, row_number() over (order by id) as g from record where brain_id = $1)
       insert into claim (brain_id, kind, about_id, section_code, short, body, origin, record_id, state,
                          sensitivity, sensitivity_stated, created_at)
       select $1, 'fact', t.id, ($2::text[])[1 + (k % 8)], 'Örnek', 'Örnek bilgi ' || t.g || '-' || k, 'hand', r.id,
              'live', 2, 2, now() - interval '3 days' + make_interval(secs => k)
         from t cross join generate_series(1, 50) k join r on r.g = 1 + ((t.g * 50 + k) % 200)`,
      [b, areas, page * 100],
    );
  }
  await owner("analyze claim");
  await owner("analyze thing");
  await owner("analyze record");
  typeKey = "ornek_t7";
  thing =
    (
      await owner<{ id: string }>(
        "select id::text from thing where brain_id = $1 and type_key = $2 order by id limit 1",
        [b, typeKey],
      )
    )[0]?.id ?? "";
  since = new Date(Date.now() - 86_400_000);
  // The worst case of newSince: 19 new facts, one under its limit, so the limit never ends the walk early.
  await owner(
    `insert into claim (brain_id, kind, about_id, section_code, short, body, origin, state, sensitivity, sensitivity_stated)
     select $1, 'fact', $2, $3, 'Örnek', 'Örnek yeni bilgi ' || g, 'hand', 'live', 2, 2 from generate_series(1, $4::int) g`,
    [b, thing, areas[0], config.rewriteAfter - 1],
  );
}, 300_000);
afterAll(async () => {
  await pool.end();
});

describe("at scale", () => {
  it("each sample of a Brain of 100,000 live facts is one statement of at most 1,800 rows, under 2 s", async () => {
    const live = await owner<{ n: string }>(
      "select count(*)::text as n from claim where brain_id = $1 and state = 'live'",
      [b],
    );
    expect(Number(live[0]?.n)).toBeGreaterThanOrEqual(100_000);
    for (const [label, at] of [
      ["brain", { scope: "brain" as const, key: "" }],
      ["group", { scope: "group" as const, key: typeKey }],
      ["thing", { scope: "thing" as const, key: thing }],
    ] as const) {
      const t0 = performance.now();
      const { out: rows, statements } = await counted(() =>
        data.reports.sample(b, at, { perGroup: config.factsPerGroup, groups: config.groups }),
      );
      const ms = performance.now() - t0;
      console.log(`B6B scale: ${label} sample ${rows.length} rows in ${ms.toFixed(0)} ms`);
      expect(statements).toBe(1);
      expect(rows.length).toBeLessThanOrEqual(config.factsPerGroup * config.groups);
      expect(rows.length).toBeGreaterThan(0);
      expect(ms).toBeLessThan(2000);
    }
  }, 60_000);

  it("newSince with 19 new facts walks the whole scope and still answers under 500 ms", async () => {
    for (const at of [
      { scope: "brain" as const, key: "" },
      { scope: "group" as const, key: typeKey },
      { scope: "thing" as const, key: thing },
    ]) {
      const t0 = performance.now();
      const fresh = await data.reports.newSince(b, at, since, config.rewriteAfter);
      const ms = performance.now() - t0;
      console.log(`B6B scale: ${at.scope} newSince ${fresh} in ${ms.toFixed(0)} ms`);
      expect(fresh).toBe(config.rewriteAfter - 1);
      expect(ms).toBeLessThan(500);
    }
  }, 30_000);

  it("a write linking 1,800 facts takes as many statements as one linking 18", async () => {
    const ids = (
      await owner<{ id: string }>(
        "select id::text from claim where brain_id = $1 and state = 'live' order by id limit 1818",
        [b],
      )
    ).map((r) => r.id);
    const write = async (edition: number, links: string[]) => {
      const task =
        (
          await owner<{ id: string }>(
            `insert into task (brain_id, worker, kind, trigger, input, budget_usd, state)
             values ($1, 'reporter', 'summary', 'ask', $2::jsonb, 1.5, 'running') returning id::text`,
            [b, JSON.stringify({ scope: "brain", key: "", edition })],
          )
        )[0]?.id ?? "";
      const body = {
        lead: { text: "Örnek özet.", claims: [links[0]] },
        notable: [],
        people: [],
        changed: [],
        gaps: [],
        next: [],
      };
      const t0 = performance.now();
      const { out, statements } = await counted(() =>
        data.reports.write(b, {
          at: { scope: "brain", key: "" },
          edition,
          taskId: task,
          body,
          links: links.map((id, i) => ({ id, used: i === 0 })),
          rebuild: () => null,
        }),
      );
      console.log(
        `B6B scale: write of ${links.length} links, ${statements} statements, ${(performance.now() - t0).toFixed(0)} ms`,
      );
      expect(out.kind).toBe("written");
      return statements;
    };
    const small = await write(1, ids.slice(0, 18));
    const large = await write(2, ids.slice(18, 1818));
    expect(large).toBe(small);
  }, 60_000);

  it("reportRound over 200 scopes takes 1 + 200 statements for the Brain when nothing is due", async () => {
    // 200 thing scopes with an edition, each written two days ago: past the rest, and none has 20 new facts.
    await owner(
      `insert into report (brain_id, scope, scope_key, edition, room, body, sensitivity, written_by, written_at)
       select $1, 'thing', t.id::text, 1, false,
              '{"lead":{"text":"Örnek","claims":[]},"notable":[],"people":[],"changed":[],"gaps":[],"next":[]}'::jsonb,
              1, 'reporter', now() - interval '2 days'
         from (select id from thing where brain_id = $1 order by id limit 200) t`,
      [b],
    );
    const clock = new TestClock(Date.now());
    const lines: string[] = [];
    const only = { ...data, brainsForDrift: async () => [{ id: b }] } as unknown as Data;
    const t0 = performance.now();
    const { out: queued, statements } = await counted(() =>
      reportRound({ data: only, clock, log: (l) => lines.push(l), config }),
    );
    console.log(
      `B6B scale: round over 200 scopes, ${statements} statements, ${(performance.now() - t0).toFixed(0)} ms`,
    );
    expect(lines).toEqual([]);
    expect(queued).toBe(0);
    expect(statements).toBeLessThanOrEqual(1 + 200 + queued);
  }, 60_000);
});
