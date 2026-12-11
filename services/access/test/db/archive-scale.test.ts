// T6 lane A at scale: archiving a Brain with 20,000 queued and 5,000 waiting tasks, among
// 200,000 tasks of 100 other Brains. Runs alone (vitest.config.ts, ALONE): it is a time budget.

import { archiveReply } from "@hq/contracts";
import pg from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createData } from "../../src/data/index.js";
import { nodePool } from "../../src/platform/node.js";
import type { DbClient, DbPool } from "../../src/platform/types.js";
import { devSettings } from "../support/platform.js";
import { ACCESS_URL, addPerson, harness, OWNER_URL, unique } from "./support.js";

const email = `${unique("founder")}@example.com`;
let h: ReturnType<typeof harness>;

beforeAll(async () => {
  h = harness(devSettings(email));
  await addPerson(h.data, { email, name: "Örnek Kurucu" });
});
afterAll(() => h.end());

/** Plants as the owner, in pages of 5,000 rows. */
async function plant(run: (c: pg.Client) => Promise<void>) {
  const c = new pg.Client({ connectionString: OWNER_URL });
  await c.connect();
  try {
    await c.query("begin");
    await c.query("set local hq.all_brains = 'on'");
    await run(c);
    await c.query("commit");
  } finally {
    await c.end();
  }
}
const PAGE = 5_000;
async function tasks(c: pg.Client, brainIds: string[], state: string, total: number) {
  for (let done = 0; done < total; done += PAGE) {
    await c.query(
      `insert into task (brain_id, worker, kind, trigger, state)
       select ($1::uuid[])[1 + (g % cardinality($1::uuid[]))], 'reader', 'research', 'hand', $2
         from generate_series($3::int, $4::int) g`,
      [brainIds, state, done, Math.min(done + PAGE, total) - 1],
    );
  }
}

it("archives a Brain of 25,000 waiting tasks in at most 7 statements, and fast", async () => {
  const slug = unique("ornek-zeytin");
  let target = "";
  const others: string[] = [];
  await plant(async (c) => {
    const t = await c.query<{ id: string }>(
      "insert into brain (kind, slug, name, state, phase) values ('company', $1, 'Örnek Zeytin A.Ş.', 'prospect', 'P1') returning id::text",
      [slug],
    );
    target = t.rows[0]?.id as string;
    const o = await c.query<{ id: string }>(
      `insert into brain (kind, slug, name, state)
       select 'company', $1 || '-' || g, 'Örnek Komşu ' || g, 'target' from generate_series(1, 100) g
       returning id::text`,
      [unique("ornek-komsu")],
    );
    others.push(...o.rows.map((r) => r.id));
  });
  await plant((c) => tasks(c, [target], "queued", 20_000));
  await plant((c) => tasks(c, [target], "waiting", 5_000));
  await plant((c) => tasks(c, others, "queued", 200_000));
  await plant(async (c) => {
    await c.query("analyze task");
  });

  // The archive's own statements, counted on a pool of its own (begin, the role and commit aside).
  let statements = 0;
  const base = nodePool(ACCESS_URL, () => {});
  const counting: DbPool = {
    connect: async () => {
      const client = await base.connect();
      const q = client.query.bind(client);
      return {
        query: ((sql: string, values?: unknown[]) => {
          if (!/^\s*(begin|commit|rollback|set local role)/i.test(sql)) statements += 1;
          return q(sql, values);
        }) as DbClient["query"],
        release: (d) => client.release(d),
      };
    },
  };
  const person = (
    await h.data.addPerson({ email: `${unique()}@example.com`, name: "Örnek Kişi", role: null })
  ).person;
  try {
    const t0 = performance.now();
    const done = await createData(counting).archive(slug, person.id);
    const ms = performance.now() - t0;
    console.log(`archive of 25,000 tasks: ${ms.toFixed(0)} ms, ${statements} statements`);
    expect(done).toMatchObject({ stopped: 25_000 });
    // 0057 added three: the Geçmiş line, written in the archived Brain (name it, add the line, name none again).
    expect(statements).toBeLessThanOrEqual(7);
    // What proves one set-based statement is the count above. The time is a net: 0.5 to 0.8 s on a quiet runner, and
    // 5.7 s once in CI (11 Dec, a runner that took 3 times as long for everything), over the old 2 s.
    expect(ms).toBeLessThan(15_000);
  } finally {
    await base.end();
  }

  // The whole call, after: it answers the same card at once.
  const t1 = performance.now();
  const r = await h.call(`/api/brains/${slug}/archive`, { method: "POST" });
  const call = performance.now() - t1;
  console.log(`archive call again: ${call.toFixed(0)} ms`);
  expect(r.status).toBe(200);
  expect(archiveReply.parse(r.json).brain.life).toBe("archived");
  expect(call).toBeLessThan(5_000); // 36 to 52 ms on a quiet runner: a net, not a measure

  // The other Brains' tasks are all still queued.
  const left = await new Promise<number>((resolve, reject) => {
    void plant(async (c) => {
      const n = await c.query<{ n: number }>(
        "select count(*)::int as n from task where brain_id = any($1::uuid[]) and state = 'queued'",
        [others],
      );
      resolve(n.rows[0]?.n ?? -1);
    }).catch(reject);
  });
  expect(left).toBe(200_000);
}, 180_000);
