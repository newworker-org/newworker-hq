// The queue at scale (C7): 10,000 open items paged by key, and a clash group of 3,000 decided in one call, against a
// real database, through the real app with a signed-in founder. Made-up "Örnek" data only. It prints its times.
//
// Its budgets are wall-clock times (a page in 100 ms, a group of 3,000 in 3 s), so it runs alone: in the project
// "alone" of vitest.config.ts, after every other database file has finished, one file at a time, in a database of its
// own. Beside the other files the decide waited for no lock, it waited for the processor: 1.6 to 1.9 s alone, 3.0 to
// 4.1 s with the whole suite running beside it on four cores (Dec 2026). In a database of its own the Brains below and
// the seed's one are every Brain there is, so the list of every Brain pages over them, not over what other files left.

import { clashDecideReply, queueReply } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { devSettings } from "../support/platform.js";
import { brain, groupOf, noDrift, record, row } from "./queue-plant.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

const email = `${unique("founder")}@example.com`;
let h: ReturnType<typeof harness>;

beforeAll(async () => {
  h = harness(devSettings(email));
  await addPerson(h.data, { email, name: "Örnek Kurucu" });
});
afterAll(() => h.end());

describe("at scale", () => {
  it("10,000 open items over 3 Brains page by key; a group of 3,000 is decided in one call", async () => {
    const bs = [await brain(), await brain(), await brain()];
    for (const [k, b] of bs.entries()) {
      const count = k === 0 ? 4000 : 3000;
      await asOwner(
        `insert into queue_item (brain_id, kind, title, created_at)
         select $1, (array['promise','spend','answer'])[1 + g % 3], 'Örnek',
                '2033-01-01T00:00:00Z'::timestamptz + g * interval '1 second' + $3::int * interval '1 millisecond'
           from generate_series(1, $2::int) g`,
        [b.id, count, k],
        true,
      );
    }
    await asOwner("analyze queue_item", [], true);
    // Each page's time is the fastest of five reads of it: this file runs alone, but the machine may not be idle,
    // and other work only ever adds to a single reading. The pages are read-only, so a read again costs what the
    // first did.
    const fastest = async (path: string) => {
      const times: number[] = [];
      let reply = queueReply.parse((await h.call(path)).json);
      for (let i = 0; i < 5; i++) {
        const at = performance.now();
        reply = queueReply.parse((await h.call(path)).json);
        times.push(Math.round(performance.now() - at));
      }
      return { reply, ms: Math.min(...times), times };
    };
    const firstPath = `/api/queue?brain=${bs[0]?.slug}&limit=50`;
    const p1 = queueReply.parse((await h.call(firstPath)).json);
    let next = p1;
    let pages = 1;
    let lastPath = firstPath;
    while (next.next !== null && pages < 100) {
      lastPath = `/api/queue?brain=${bs[0]?.slug}&limit=50&before=${encodeURIComponent(next.next)}&before_id=${next.next_id}`;
      next = queueReply.parse((await h.call(lastPath)).json);
      pages += 1;
    }
    expect(pages).toBe(80);
    const t1 = await fastest(firstPath);
    const t80 = await fastest(lastPath);
    // Across Brains too: the 100th page of the global list.
    let g = queueReply.parse((await h.call("/api/queue?limit=50")).json);
    let globalPath = "/api/queue?limit=50";
    for (let p = 1; p < 100 && g.next !== null; p++) {
      globalPath = `/api/queue?limit=50&before=${encodeURIComponent(g.next)}&before_id=${g.next_id}`;
      g = queueReply.parse((await h.call(globalPath)).json);
    }
    const gt = await fastest(globalPath);
    console.log(
      `queue pages, fastest of five (all five): first ${t1.ms} ms (${t1.times}), 80th of one Brain ${t80.ms} ms (${t80.times}), 100th of all ${gt.ms} ms (${gt.times})`,
    );
    expect(t1.ms).toBeLessThan(100);
    expect(t80.ms).toBeLessThan(100);
    expect(gt.ms).toBeLessThan(100);

    const plan = (
      await asOwner<{ "QUERY PLAN": string }>(
        `explain select id from queue_item where state = 'open' and brain_id = $1 order by created_at desc, id desc limit 51`,
        [bs[0]?.id],
        true,
      )
    )
      .map((r) => r["QUERY PLAN"])
      .join("\n");
    expect(plan).toContain("queue_open_brain");
    const plan2 = (
      await asOwner<{ "QUERY PLAN": string }>(
        `explain select id from queue_item where state = 'open' order by created_at desc, id desc limit 51`,
        [],
        true,
      )
    )
      .map((r) => r["QUERY PLAN"])
      .join("\n");
    expect(plan2).toMatch(/queue_open/);

    // A group of 3,000, decided in one call. A write cannot be timed twice, so three Brains, each
    // with 3,000 open items, get a group of their own and the fastest decide is held to the 3 s: other work on the
    // machine only ever adds to a single reading.
    const decideGroup = async (b: { id: string; slug: string }) => {
      const a = await record(b.id, "Örnek A");
      const c = await record(b.id, "Örnek C");
      const grp = await groupOf(b.id, a.rec, c.rec);
      await asOwner(
        `with olds as (
           insert into claim (brain_id, kind, section_code, short, body, origin, record_id, passage_id, quote, state, trust, worker, worker_version, sensitivity,
                              check_verdict, checked_by_worker, checked_by_version, checked_at)
           select $1, 'fact', 'B', 'Örnek', 'Örnek.', 'worker', $2, $3, 'Örnek', 'live', 'checked', 'ornek-reader', 1, 2,
                  'holds', 'ornek-checker', 1, now() from generate_series(1, 3000) returning id),
         news as (
           insert into claim (brain_id, kind, section_code, short, body, origin, record_id, passage_id, quote, state, trust, worker, worker_version, sensitivity)
           select $1, 'fact', 'B', 'Örnek', 'Örnek.', 'worker', $4, $5, 'Örnek', 'proposed', 'draft', 'ornek-reader', 1, 2 from generate_series(1, 3000) returning id),
         o as (select id, row_number() over (order by id) n from olds), nw as (select id, row_number() over (order by id) n from news)
         insert into queue_item (brain_id, kind, title, claim_id, group_id, payload)
         select $1, 'clash', 'Örnek', nw.id, $6, jsonb_build_object('other_claim_ids', jsonb_build_array(o.id))
           from nw join o using (n)`,
        [b.id, c.rec, c.passage, a.rec, a.passage, grp],
        true,
      );
      // Count the statements the decide sends.
      let statements = 0;
      const wrapped = new WeakSet<object>();
      const real = h.pool.connect.bind(h.pool);
      (h.pool as { connect: unknown }).connect = async () => {
        const client = await real();
        if (wrapped.has(client)) return client;
        wrapped.add(client);
        const q = client.query.bind(client) as (...a: unknown[]) => unknown;
        (client as { query: unknown }).query = (...a: unknown[]) => {
          statements += 1;
          const t0 = Date.now();
          const res = q(...a) as Promise<unknown>;
          if (process.env.QUEUE_TIMES) {
            void res.then(
              () => {
                const ms = Date.now() - t0;
                if (ms > 300)
                  console.log(
                    ms,
                    "ms",
                    String(typeof a[0] === "string" ? a[0] : "")
                      .replace(/\s+/g, " ")
                      .slice(0, 110),
                  );
              },
              () => {},
            );
          }
          return res;
        };
        return client;
      };
      const at = Date.now();
      const r = await h.call(`/api/brains/${b.slug}/clash-groups/${grp}/decide`, {
        method: "POST",
        body: { decision: "take_new" },
      });
      const took = Date.now() - at;
      (h.pool as { connect: unknown }).connect = real;
      expect(r.status, JSON.stringify(r.json)).toBe(200);
      expect(clashDecideReply.parse(r.json).closed).toBe(3000);
      expect(statements).toBeLessThan(25);
      expect(
        (
          await row<{ n: number }>(
            "select count(*)::int as n from claim where brain_id = $1 and state = 'superseded'",
            [b.id],
          )
        ).n,
      ).toBe(3000);
      await noDrift(b.id);
      return { took, statements };
    };
    const decided: { took: number; statements: number }[] = [];
    // The third Brain carries the same 3,000 open items as the two planted ones, so all three
    // decides run under the same conditions.
    const third = await brain();
    await asOwner(
      `insert into queue_item (brain_id, kind, title, created_at)
       select $1, (array['promise','spend','answer'])[1 + g % 3], 'Örnek',
              '2033-01-01T00:00:00Z'::timestamptz + g * interval '1 second' + 3 * interval '1 millisecond'
         from generate_series(1, 3000) g`,
      [third.id],
      true,
    );
    await asOwner("analyze queue_item", [], true);
    for (const b of [bs[1], bs[2], third])
      decided.push(await decideGroup(b as { id: string; slug: string }));
    console.log(
      `groups of 3000 decided in ${decided.map((d) => `${d.took} ms with ${d.statements} statements`).join("; ")}`,
    );
    expect(Math.min(...decided.map((d) => d.took))).toBeLessThan(3000);
  }, 120_000);
});
