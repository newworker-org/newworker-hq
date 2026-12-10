// B2: the meaning pass of the passage search with and without a Brain's own index. Made-up "Örnek" data.
// Rules each test holds (each fails when the rule is taken out of src/data/passages.ts):
//  1. Below the size line the pass is exact and sends no index setting.
//  2. With an index and a Brain above the line, the same passages come back as exact, in the same order.
//  3. A list the index leaves short is made again exactly: never short because of the index.
//  4. A Brain with no index is exact, whatever its size.
//  5. A small Brain beside a Brain with an index is not starved by it.
//  6. The settings are set for the transaction only.
// The index needs pgvector 0.8 (iterative scans); on an older server the index tests say so and stop.

import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { findPassages, meaningIndexName } from "../../src/data/passages.js";
import { type Tx, work } from "../../src/data/tx.js";
import { vectorText } from "../../src/model/meaning.js";
import { nodePool } from "../../src/platform/node.js";
import { ACCESS_URL, asOwner, OWNER_URL, unique } from "./support.js";

const DIM = 1024;
/** A made-up point on a quarter turn: passage k sits at angle 0.02 k, so the order by distance is clear and never ties. */
const point = (k: number) =>
  vectorText(
    Array.from({ length: DIM }, (_, i) =>
      i === 0 ? Math.cos(0.02 * k) : i === 1 ? Math.sin(0.02 * k) : 0,
    ),
  );
const FULL = { level: 4, sections: ["B", "D"] };

async function brainWith(n: number, level = 1) {
  const brain = (
    await asOwner<{ id: string }>(
      "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Şirket') returning id::text",
      [unique("ornek-mi")],
    )
  )[0]?.id as string;
  const passages: string[] = [];
  for (let k = 0; k < n; k++) {
    const rec = (
      await asOwner<{ id: string }>(
        `insert into record (brain_id, kind, origin, title, state, sensitivity)
         values ($1, 'note', 'typed', $2, 'parsed', 1) returning id::text`,
        [brain, `Örnek belge ${k}`],
        true,
      )
    )[0]?.id as string;
    // Every record has one fact; the odd ones are in area D (a one-area asker sees half of them).
    await asOwner(
      `insert into claim (brain_id, kind, section_code, short, body, origin, record_id, sensitivity_stated,
                          trust, check_verdict, checked_by_worker, checked_by_version, checked_at)
       values ($1, 'need', $2, 'k', $3, 'hand', $4, $5, 'checked', 'holds', 'ornek-checker', 1, now())`,
      [brain, k % 2 ? "D" : "B", `Örnek gerçek ${k}.`, rec, level],
      true,
    );
    passages.push(
      (
        await asOwner<{ id: string }>(
          "insert into passage (record_id, brain_id, body, sensitivity, meaning) values ($1, $2, $3, 1, $4::vector) returning id::text",
          [rec, brain, `Örnek paragraf ${k}.`, point(k)],
          true,
        )
      )[0]?.id as string,
    );
  }
  return { brain, passages };
}

async function makeIndex(brain: string) {
  const c = new pg.Client({ connectionString: OWNER_URL });
  await c.connect();
  try {
    // Outside a transaction, as the real build must be; the Brain's id is a uuid made here, quoted by the driver.
    await c.query(
      `create index ${c.escapeIdentifier(meaningIndexName(brain))} on passage
         using hnsw ((meaning::halfvec(1024)) halfvec_cosine_ops) where brain_id = ${c.escapeLiteral(brain)}`,
    );
  } finally {
    await c.end();
  }
}

describe("meaning pass: exact and with a Brain's own index (B2)", () => {
  let pool: ReturnType<typeof nodePool>;
  let supported = false;
  let big: Awaited<ReturnType<typeof brainWith>>;
  let plain: Awaited<ReturnType<typeof brainWith>>;
  let tiny: Awaited<ReturnType<typeof brainWith>>;

  /** The search as an answer calls it, with a spy on the statements. */
  async function search(
    brain: string,
    view = FULL,
    scan: { exactUnder?: number; maxScanTuples?: number; efSearch?: number } = {},
    axis = 0,
  ) {
    // A table of 160 rows is read in order by the planner (the Brain's btree, then a sort), whatever the index.
    // Reading in order without a sort is only the index's way, so sort is off for this transaction and the
    // statement that uses the index is the one that runs (a test's setting, not the code's).
    const forceIndex = scan.exactUnder === 0;
    const sent: string[] = [];
    const found = await work(pool, async (tx) => {
      if (forceIndex) {
        await tx.query("set local enable_seqscan = off");
        await tx.query("set local enable_sort = off");
      }
      const spy: Tx = {
        query: async <R>(sql: string, values?: unknown[]) => {
          sent.push(sql);
          return tx.query<R>(sql, values);
        },
      };
      const got = await findPassages(spy, brain, view, {
        words: [],
        meaning: point(axis),
        scan,
      });
      // After the search, in the same transaction: is the setting still there? (it must be, for this transaction)
      const [s] = await tx.query<{ v: string | null }>(
        "select current_setting('hnsw.iterative_scan', true) as v",
      );
      return { got, setting: s?.v ?? null };
    });
    return { ...found, sent };
  }

  beforeAll(async () => {
    pool = nodePool(ACCESS_URL, () => {});
    const v = await asOwner<{ extversion: string }>(
      "select extversion from pg_extension where extname = 'vector'",
    );
    const [maj = 0, min = 0] = (v[0]?.extversion ?? "0.0").split(".").map(Number);
    supported = maj > 0 || min >= 8;
    big = await brainWith(160);
    plain = await brainWith(160);
    tiny = await brainWith(5);
    if (supported) {
      await makeIndex(big.brain);
      await makeIndex(tiny.brain);
    }
  }, 120_000);
  afterAll(() => pool?.end());

  it("1. below the size line it is exact and sends no index setting", async () => {
    const r = await search(big.brain);
    expect(r.got.meaningPath).toBe("exact");
    expect(r.sent.some((s) => s.includes("hnsw."))).toBe(false);
    expect(r.got.visible).toBe(160);
  });

  it("1b. below the line a Brain with an index gives the same meaning lists, in the same order, as one without", async () => {
    // Two Brains with the same passages (160 each), one with its index. Both are under the line, so both are exact.
    const withIndex = await search(big.brain);
    const without = await search(plain.brain);
    const bodies = (r: typeof withIndex) => r.got.passages.map((p) => p.body);
    expect(withIndex.got.meaningPath).toBe("exact");
    expect(bodies(withIndex)).toEqual(bodies(without));
    expect(bodies(withIndex)).toHaveLength(100);
    const area = { level: 4, sections: ["B"] };
    expect(bodies(await search(big.brain, area))).toEqual(bodies(await search(plain.brain, area)));
  });

  it("1c. a search with no word and no meaning says the visible count is not known, not 0", async () => {
    const none = await work(pool, (tx) =>
      findPassages(tx, big.brain, FULL, { words: [], meaning: null }),
    );
    expect(none.visible).toBeNull();
    expect(none.passages).toEqual([]);
  });

  it("2. with an index and a Brain above the line, the same passages come back in the same order as exact", async () => {
    if (!supported) return console.warn("pgvector below 0.8: index test skipped");
    const exact = await search(big.brain);
    const viaIndex = await search(big.brain, FULL, { exactUnder: 0 });
    expect(viaIndex.got.meaningPath).toBe("index");
    expect(viaIndex.sent.some((s) => s.includes("hnsw."))).toBe(true);
    expect(viaIndex.got.fallbacks).toBe(0);
    // The index holds half-size numbers, so passages whose distances are almost the same may swap places:
    // the same passages, and the passage at the question's own place among the first three.
    const ids = (r: typeof exact) => r.got.passages.map((p) => p.id);
    expect([...ids(viaIndex)].sort()).toEqual([...ids(exact)].sort());
    expect(ids(viaIndex).slice(0, 3)).toContain(big.passages[0]);
    expect(viaIndex.got.passages).toHaveLength(100);
    // The near passage of the question is first.
    expect(ids(exact)[0]).toBe(big.passages[0]);
  });

  it("2b. an asker who sees half of the Brain gets only what they may see, from the index", async () => {
    if (!supported) return;
    const area = { level: 4, sections: ["B"] };
    const exact = await search(big.brain, area);
    const viaIndex = await search(big.brain, area, { exactUnder: 0 });
    expect(exact.got.passages).toHaveLength(80);
    expect(viaIndex.got.meaningPath).toBe("index");
    expect(viaIndex.got.passages.map((p) => p.id).sort()).toEqual(
      exact.got.passages.map((p) => p.id).sort(),
    );
  });

  it("3. a list the index leaves short is made again exactly, and counted", async () => {
    if (!supported) return;
    const area = { level: 4, sections: ["B"] };
    const exact = await search(big.brain, area);
    // A reading limit of 1 stops the scan at once: the index list is short (the trap of the field check). ef_search 100 as
    // it was before task I1, so the first read (100 of the Brain's 160) holds fewer than the 80 the asker may see.
    const limited = await search(big.brain, area, {
      exactUnder: 0,
      maxScanTuples: 1,
      efSearch: 100,
    });
    expect(limited.got.fallbacks).toBeGreaterThan(0);
    // Made again exactly: the very list the exact pass gives.
    expect(limited.got.passages.map((p) => p.id)).toEqual(exact.got.passages.map((p) => p.id));
    expect(limited.got.passages).toHaveLength(80);
  });

  it("4. a Brain with no index is exact, whatever the line says", async () => {
    const r = await search(plain.brain, FULL, { exactUnder: 0 });
    expect(r.got.meaningPath).toBe("exact");
    expect(r.sent.some((s) => s.includes("hnsw."))).toBe(false);
    expect(r.got.passages).toHaveLength(100);
  });

  it("5. a small Brain beside a big one with indexes gets its full list", async () => {
    if (!supported) return;
    const r = await search(tiny.brain, FULL, { exactUnder: 0 });
    expect(r.got.meaningPath).toBe("index");
    expect(r.got.passages.map((p) => p.id).sort()).toEqual([...tiny.passages].sort());
    expect(r.got.fallbacks).toBe(0);
    // And none of the big Brain's passages came with it.
    expect(r.got.passages.every((p) => !big.passages.includes(p.id))).toBe(true);
  });

  it("6. the settings last for the transaction only", async () => {
    if (!supported) return;
    const r = await search(big.brain, FULL, { exactUnder: 0 });
    expect(r.setting).toBe("strict_order");
    // The next piece of work, on any connection of the pool, starts without it.
    for (let i = 0; i < 12; i++) {
      const s = await work(
        pool,
        async (tx) =>
          (
            await tx.query<{
              v: string | null;
              pid: number;
              source: string | null;
              reset: string | null;
            }>(
              `select current_setting('hnsw.iterative_scan', true) as v, pg_backend_pid() as pid,
                      (select source from pg_settings where name = 'hnsw.iterative_scan') as source,
                      (select reset_val from pg_settings where name = 'hnsw.iterative_scan') as reset`,
            )
          )[0] ?? null,
      );
      // When this fails, the message says what was left, on which connection, and where it came from.
      expect(
        s?.v === null || s?.v === "" || s?.v === "off",
        `piece ${i}: hnsw.iterative_scan = ${JSON.stringify(s?.v)} on backend ${s?.pid} (source ${s?.source}, reset value ${s?.reset})`,
      ).toBe(true);
    }
  });
});
