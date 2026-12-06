// The counts the database keeps (migration 0021), at scale and with two writers at once.
// Counts are insert-only deltas (tally_delta) summed with the compacted rows (view tally_sum); tally_compact folds them.
// One Brain, one batch of 50 records, 10,000 facts in pages of 500 across 6 areas and 40 typed things. After every step
// the table equals a recount from the rows. The time of the 10,000 inserts, with the triggers on, is printed.
// Needs a migrated database in DATABASE_URL, like the drift test. The rows are committed (two writers cannot meet in one
// transaction) and removed at the end. Made-up "Örnek" text only.

import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { TALLY_KEY, TALLY_ROWS_MAX } from "../../src/index.js";

const url = process.env.DATABASE_URL;
if (!url) {
  throw new Error("This test needs DATABASE_URL. Run it through: pnpm check");
}

const AREAS = ["B", "P", "D", "I", "H", "F"];
const TYPES = ["kisi", "proje", "karar", "ders", "teklif", "urun", "kurum", "sistem"];
const batch = randomUUID();
const slug = `ornek-tally-${batch.slice(0, 8)}`;
let brain = "";
let person = "";
const records: string[] = [];
const things: string[] = [];
let spot = "";

const pool = new pg.Pool({ connectionString: url, max: 4 });

/** One statement as the owner with every Brain on, in its own transaction. No retry: a deadlock fails the test. */
async function owner(sql: string, values: unknown[] = []) {
  const c = await pool.connect();
  try {
    await c.query("begin");
    await c.query("set local hq.all_brains = 'on'");
    const r = await c.query(sql, values);
    await c.query("commit");
    return r;
  } catch (e) {
    await c.query("rollback").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

/** Several statements as the owner in ONE transaction, with no retry. A deadlock (40P01) or any error fails the test. */
async function piece(steps: { sql: string; values?: unknown[]; pauseMs?: number }[]) {
  const c = await pool.connect();
  try {
    await c.query("begin");
    await c.query("set local hq.all_brains = 'on'");
    for (const s of steps) {
      await c.query(s.sql, s.values ?? []);
      if (s.pauseMs) await new Promise((r) => setTimeout(r, s.pauseMs));
    }
    await c.query("commit");
  } catch (e) {
    await c.query("rollback").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

/** The rows that differ between the table and a recount, for this Brain. Zero rows count as no row. */
async function drift() {
  const r = await owner(
    `select count(*)::int as n from (
       (select brain_id, batch_id, key, n from tally_sum where brain_id = $1
          except select brain_id, batch_id, key, n from tally_counts($1))
       union all
       (select brain_id, batch_id, key, n from tally_counts($1)
          except select brain_id, batch_id, key, n from tally_sum where brain_id = $1)) z`,
    [brain],
  );
  return r.rows[0].n as number;
}

async function n(key: string, inBatch = false) {
  const r = await owner(
    "select n::int as n from tally_sum where brain_id = $1 and batch_id is not distinct from $2 and key = $3",
    [brain, inBatch ? batch : null, key],
  );
  return (r.rows[0]?.n ?? 0) as number;
}

beforeAll(async () => {
  brain = (
    await owner(
      "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Sayım') returning id::text",
      [slug],
    )
  ).rows[0].id;
  person = (
    await owner("insert into person (email, name) values ($1, 'Örnek Kişi') returning id::text", [
      `${slug}@ornek.invalid`,
    ])
  ).rows[0].id;
  for (const r of (
    await owner(
      `insert into record (brain_id, kind, origin, title, sensitivity, batch_id, state, bytes, pages)
       select $1, 'note', 'typed', 'Örnek dosya ' || g, 1, $2, case when g % 10 = 0 then 'failed' else 'read' end, 1000 + g, 1 + g % 7
         from generate_series(1, 50) g returning id::text`,
      [brain, batch],
    )
  ).rows)
    records.push(r.id);
  for (const r of (
    await owner(
      `insert into thing (brain_id, kind, name, section_code, type_key)
       select $1, 'org', 'Örnek şey ' || g, 'B', (array['kisi','proje','karar','ders','teklif','urun','kurum','sistem'])[1 + g % 8]
         from generate_series(1, 40) g returning id::text`,
      [brain],
    )
  ).rows)
    things.push(r.id);
}, 60000);

afterAll(async () => {
  if (brain) {
    for (const t of ["queue_item", "claim", "thing", "record", "tally_delta", "tally"]) {
      await owner(`delete from ${t} where brain_id = $1`, [brain]);
    }
    await owner("delete from brain where id = $1", [brain]);
    await owner("delete from person where id = $1", [person]);
  }
  await pool.end();
}, 120000);

describe("tally: counts kept by the database, at scale", () => {
  it("counts the files and the things as they were written", async () => {
    expect(await n("files", true)).toBe(50);
    expect(await n("file:failed", true)).toBe(5);
    expect(await n("file:read", true)).toBe(45);
    expect(await n("pages", true)).toBe(
      (await owner("select sum(pages)::int as s from record where batch_id = $1", [batch])).rows[0]
        .s,
    );
    const typed = (
      await owner(
        "select count(*)::int as c from thing where brain_id = $1 and type_key = 'kisi'",
        [brain],
      )
    ).rows[0].c;
    expect(await n("group:kisi:things")).toBe(typed);
    expect(await drift()).toBe(0);
  });

  it("10,000 facts in pages of 500, six areas and 40 things: the counts equal a recount", async () => {
    const started = performance.now();
    for (let page = 0; page < 20; page++) {
      await owner(
        `insert into claim (brain_id, kind, section_code, short, body, origin, record_id, about_id, state)
         select $1, 'fact', ($2::text[])[1 + g % 6], 'Örnek', 'Örnek bilgi.', 'hand',
                ($3::uuid[])[1 + g % 50], ($4::uuid[])[1 + g % 40], 'live'
           from generate_series($5::int, $6::int) g`,
        [brain, AREAS, records, things, page * 500, page * 500 + 499],
      );
    }
    const ms = performance.now() - started;
    console.log(
      `tally: 10,000 facts inserted in pages of 500 with the count triggers on: ${(ms / 1000).toFixed(2)} s`,
    );
    expect(await n("facts:live")).toBe(10000);
    expect(await n("facts", true)).toBe(10000);
    expect(await n("facts:live", true)).toBe(10000);
    const areas = (
      await owner("select count(distinct section_code)::int as c from claim where brain_id = $1", [
        brain,
      ])
    ).rows[0].c;
    expect(areas).toBe(6);
    expect(await drift()).toBe(0);
  }, 120000);

  it("one statement moves 2,000 to waiting, one confirms 1,000, one gives all a kind of change", async () => {
    await owner(
      `update claim set state = 'proposed' where id in (select id from claim where brain_id = $1 order by id limit 2000)`,
      [brain],
    );
    expect(await n("facts:proposed")).toBe(2000);
    expect(await n("facts:live")).toBe(8000);
    expect(await n("facts:proposed", true)).toBe(2000);
    expect(await drift()).toBe(0);

    await owner(
      `update claim set trust = 'confirmed', confirmed_by = $2, confirmed_at = now()
        where id in (select id from claim where brain_id = $1 and state = 'live' order by id limit 1000)`,
      [brain, person],
    );
    expect(await n("facts:confirmed")).toBe(1000);
    expect(await drift()).toBe(0);

    await owner(
      `update claim set change_kind = (array['new_fact','updated','confirms'])[1 + abs(hashtext(id::text)) % 3] where brain_id = $1`,
      [brain],
    );
    const kinds =
      (await n("change:new_fact", true)) +
      (await n("change:updated", true)) +
      (await n("change:confirms", true));
    expect(kinds).toBe(10000);
    expect(await drift()).toBe(0);
  }, 120000);

  it("ten spot checks are written and decided", async () => {
    const claimIds = (
      await owner(
        "select id::text from claim where brain_id = $1 and state = 'live' order by id limit 10",
        [brain],
      )
    ).rows.map((r) => r.id);
    for (const [i, id] of claimIds.entries()) {
      const q = await owner(
        `insert into queue_item (brain_id, kind, title, payload) values ($1, 'score', 'Kontrol örneği',
           jsonb_build_object('claim_id', $2::text, 'batch_id', $3::text, 'area', 'B')) returning id::text`,
        [brain, id, batch],
      );
      if (i === 0) spot = q.rows[0].id;
    }
    expect(await n("spot", true)).toBe(10);
    expect(await n("queue:open")).toBe(10);
    expect(await n("queue:open:score")).toBe(10);
    await owner(
      `update queue_item set state = 'done', decision = case when id::text < $2 then 'right' else 'wrong' end
        where brain_id = $1 and kind = 'score'`,
      [brain, spot],
    );
    expect((await n("spot:right", true)) + (await n("spot:wrong", true))).toBe(10);
    expect(await n("queue:open")).toBe(0);
    expect(await drift()).toBe(0);
  });

  it("three things are retyped and their facts go with them", async () => {
    const before = await n("group:kisi:facts");
    await owner(`update thing set type_key = 'karar' where id = any($1::uuid[])`, [
      things.slice(0, 3),
    ]);
    expect(await drift()).toBe(0);
    expect(await n("group:kisi:facts")).toBeLessThanOrEqual(before);
    // a merged thing no longer counts as a thing of its type
    await owner("update thing set merged_into = $2 where id = $1", [things[5], things[6]]);
    expect(await drift()).toBe(0);
  });

  it("reads the batch's summary in one statement, at most TALLY_ROWS_MAX rows", async () => {
    const r = await owner(
      "select key, n::int as n from tally_sum where brain_id = $1 and batch_id = $2",
      [brain, batch],
    );
    expect(r.rows.length).toBeGreaterThan(10);
    expect(r.rows.length).toBeLessThanOrEqual(TALLY_ROWS_MAX);
    for (const row of r.rows) expect(TALLY_KEY.test(row.key)).toBe(true);
  });

  it("counts the bytes of a stored copy in the Brain (storage:bytes), and nothing for a file with no copy (contract PR 3)", async () => {
    const before = await n("storage:bytes");
    // The fixture's 50 files have a size and no stored copy: they add nothing.
    expect(before).toBe(0);
    const made = await owner(
      `insert into record (brain_id, kind, origin, title, sensitivity, state, bytes, storage_key)
       values ($1, 'note', 'typed', 'Örnek saklı dosya', 1, 'read', 1000, $2),
              ($1, 'note', 'typed', 'Örnek kopyasız dosya', 1, 'read', 5000, null)
       returning id::text, storage_key`,
      [brain, `brains/${brain}/raw/ornek`],
    );
    const stored = made.rows.find((x) => x.storage_key !== null).id as string;
    expect(await n("storage:bytes")).toBe(1000);
    expect(await drift()).toBe(0);
    // The file grows (a part joined): the count follows.
    await owner("update record set bytes = 1500 where id = $1", [stored]);
    expect(await n("storage:bytes")).toBe(1500);
    // The batch counts are not touched: the file has no batch.
    expect(await n("bytes", true)).toBe(
      (
        await owner("select coalesce(sum(bytes), 0)::int as s from record where batch_id = $1", [
          batch,
        ])
      ).rows[0].s,
    );
    // A delete of the files (as the owner here; p474 of the seal probes runs it as the erase role) takes the bytes back.
    await owner(
      "delete from record where brain_id = $1 and title like 'Örnek %dosya' and batch_id is null",
      [brain],
    );
    expect(await n("storage:bytes")).toBe(0);
    expect(await drift()).toBe(0);
  });
});

describe("tally: two writers, many statements each, in opposite orders", () => {
  const facts = (who: number) => ({
    sql: `insert into claim (brain_id, kind, section_code, short, body, origin, record_id, about_id, state)
          select $1, 'fact', ($2::text[])[1 + g % 6], 'Örnek iki', 'Örnek bilgi.', 'hand',
                 ($3::uuid[])[1 + g % 50], ($4::uuid[])[1 + g % 40], case when g % 3 = 0 then 'proposed' else 'live' end
            from generate_series(1, 40 + $5::int) g`,
    values: [brain, AREAS, records, things, who],
  });
  const move = () => ({
    sql: `update claim set state = 'proposed' where id in (select id from claim where brain_id = $1 and state = 'live' and short = 'Örnek iki' order by id limit 15)`,
    values: [brain],
  });
  const queue = (who: number) => ({
    sql: `insert into queue_item (brain_id, kind, title, payload) values ($1, 'approve', 'Örnek ' || $2::text, '{}')`,
    values: [brain, String(who)],
  });
  const closeQueue = () => ({
    sql: `update queue_item set state = 'done', decision = 'approve' where id in (select id from queue_item where brain_id = $1 and state = 'open' and title like 'Örnek %' order by id limit 5)`,
    values: [brain],
  });

  it("facts first then queue items, against queue items first then facts: no deadlock, exact counts", async () => {
    const factsBefore = await n("facts:live");
    const claimsBefore = (
      await owner("select count(*)::int as c from claim where brain_id = $1", [brain])
    ).rows[0].c as number;
    // Each piece holds its first statement's changes while the other runs its first: with shared count rows this deadlocks.
    const rounds = 6;
    const run = async () => {
      for (let i = 0; i < rounds; i++) {
        await Promise.all([
          // A: facts, then queue items
          piece([{ ...facts(1), pauseMs: 40 }, move(), queue(1), queue(2)]),
          // B: queue items, then facts
          piece([{ ...queue(3), pauseMs: 40 }, closeQueue(), facts(2), queue(4)]),
        ]);
      }
    };
    await expect(run()).resolves.toBeUndefined();
    const claimsAfter = (
      await owner("select count(*)::int as c from claim where brain_id = $1", [brain])
    ).rows[0].c as number;
    expect(claimsAfter - claimsBefore).toBe(rounds * (41 + 42));
    expect(await n("facts", true)).toBe(claimsAfter);
    expect(await n("facts:live")).toBe(
      (
        await owner("select count(*)::int as c from claim where brain_id = $1 and state = 'live'", [
          brain,
        ])
      ).rows[0].c,
    );
    expect(await n("queue:open")).toBe(
      (
        await owner(
          "select count(*)::int as c from queue_item where brain_id = $1 and state = 'open'",
          [brain],
        )
      ).rows[0].c,
    );
    expect(await n("facts:live")).not.toBe(factsBefore);
    expect(await drift()).toBe(0);
  }, 120000);

  it("a compaction runs while a writer holds its piece open, and neither waits for the other", async () => {
    const c = await pool.connect();
    try {
      await c.query("begin");
      await c.query("set local hq.all_brains = 'on'");
      await c.query(facts(3).sql, facts(3).values);
      // another session compacts while this transaction is open: it returns at once, the open piece's deltas are not seen
      const started = performance.now();
      const folded = await owner("select tally_compact($1) as n", [brain]);
      expect(performance.now() - started).toBeLessThan(5000);
      expect(Number(folded.rows[0].n)).toBeGreaterThan(0);
      await c.query("commit");
    } catch (e) {
      await c.query("rollback").catch(() => {});
      throw e;
    } finally {
      c.release();
    }
    expect(await drift()).toBe(0);
    await owner("select tally_compact($1)", [brain]);
    const leftover = (
      await owner("select count(*)::int as c from tally_delta where brain_id = $1", [brain])
    ).rows[0].c;
    expect(leftover).toBe(0);
    expect(await drift()).toBe(0);
  }, 60000);

  it("tally_rebuild leaves the same counts", async () => {
    const before = await n("facts:live");
    await owner("select tally_rebuild($1)", [brain]);
    expect(await n("facts:live")).toBe(before);
    expect(await drift()).toBe(0);
  });
});
