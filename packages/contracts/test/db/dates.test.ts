// Real rows through the real driver: every date column is written, read back and parsed.
// The seed leaves all of them empty, so nothing else would notice a schema that refuses
// what the driver returns. Needs a migrated database in DATABASE_URL, like the drift test.
// Everything happens in one transaction that is rolled back.
// Rows of a Brain are written the way the access service writes them: as the role hq_app,
// with the Brain named in the setting hq.brain. The table owner alone sees no Brain at all.

import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { brain, claim, modelPrice, queueItem, record } from "../../src/index.js";

const url = process.env.DATABASE_URL;
if (!url) {
  throw new Error("This test needs DATABASE_URL. Run it through: pnpm check");
}

const DAY = "2026-12-01";
const client = new pg.Client({ connectionString: url });
let brainId = "";

beforeAll(async () => {
  await client.connect();
  await client.query("begin");
  const made = await client.query<{ id: string }>(
    `insert into brain (kind, slug, name, next_meeting)
     values ('company', 'ornek-tarih', 'Örnek Tarih', $1) returning id`,
    [DAY],
  );
  brainId = made.rows[0]?.id ?? "";
});

/** Runs one statement as the access service inside the test's Brain, then steps back. */
async function inBrain(sql: string, values: unknown[]) {
  await client.query("set local role hq_app");
  await client.query("select set_config('hq.brain', $1, true)", [brainId]);
  try {
    return await client.query(sql, values);
  } finally {
    await client.query("reset role");
  }
}

afterAll(async () => {
  await client.query("rollback");
  await client.end();
});

describe("date columns, as the driver returns them", () => {
  it("returns a Date for a date column, which is why the schema must take one", async () => {
    const raw = await client.query("select next_meeting from brain where id = $1", [brainId]);
    expect(raw.rows[0]?.next_meeting).toBeInstanceOf(Date);
  });

  it("brain.next_meeting", async () => {
    const rows = await client.query("select * from brain where id = $1", [brainId]);
    expect(brain.parse(rows.rows[0]).next_meeting).toBe(DAY);
  });

  it("claim.due, claim.true_from and claim.true_to", async () => {
    const rows = await inBrain(
      `insert into claim (brain_id, kind, section_code, short, body, origin, due,
                          true_from, true_to, date_basis)
       values ($1, 'promise', 'B', 'Örnek söz', 'Örnek: we send the offer.', 'hand', $2,
               $2, $2, 'stated')
       returning *`,
      [brainId, DAY],
    );
    const row = claim.parse(rows.rows[0]);
    expect([row.due, row.true_from, row.true_to]).toEqual([DAY, DAY, DAY]);
  });

  it("record.doc_date", async () => {
    const rows = await inBrain(
      `insert into record (brain_id, kind, origin, title, sensitivity, doc_date, doc_date_basis)
       values ($1, 'note', 'typed', 'Örnek not', 2, $2, 'stated') returning *`,
      [brainId, DAY],
    );
    expect(record.parse(rows.rows[0]).doc_date).toBe(DAY);
  });

  it("queue_item.due", async () => {
    const rows = await client.query(
      `insert into queue_item (brain_id, kind, title, due)
       values ($1, 'promise', 'Örnek söz', $2) returning *`,
      [brainId, DAY],
    );
    expect(queueItem.parse(rows.rows[0]).due).toBe(DAY);
  });

  it("model_price.valid_from", async () => {
    const rows = await client.query(
      `insert into model_price (model, valid_from, usd_in, usd_out)
       values ('ornek-model', $1, 1.5, 7.5) returning *`,
      [DAY],
    );
    expect(modelPrice.parse(rows.rows[0]).valid_from).toBe(DAY);
  });
});
