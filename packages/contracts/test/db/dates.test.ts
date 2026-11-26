// Real rows through the real driver: every date column is written, read back and parsed.
// The seed leaves all of them empty, so nothing else would notice a schema that refuses
// what the driver returns. Needs a migrated database in DATABASE_URL, like the drift test.
// Everything happens in one transaction that is rolled back.

import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { brain, claim, modelPrice, queueItem } from "../../src/index.js";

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

  it("claim.due", async () => {
    const rows = await client.query(
      `insert into claim (brain_id, kind, section_code, short, body, origin, due)
       values ($1, 'promise', 'B', 'Örnek söz', 'Örnek: we send the offer.', 'hand', $2)
       returning *`,
      [brainId, DAY],
    );
    expect(claim.parse(rows.rows[0]).due).toBe(DAY);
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
