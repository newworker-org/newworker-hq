// M12: who may see a record's passages, stored once (record_seen, migration 0012) and kept by the database's
// triggers alone. One test for each way the rule's inputs change. After each change the stored row is the rule
// worked out again (pnpm db:seen-drift's check, 0 and 0), and the passage shows or hides as the rule says.
// Each trigger was removed once and the tests of its path failed (reports/m12.md). Made-up "Örnek" text only.

import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createData, type Data } from "../../src/data/index.js";
import { countPassages } from "../../src/data/passages.js";
import { inBrain, work } from "../../src/data/tx.js";
import { nodePool } from "../../src/platform/node.js";
import { ACCESS_URL, asOwner, OWNER_URL, unique } from "./support.js";

const ALL = ["I", "B", "P", "D", "H", "F"];
/** Every area of a company Brain, and the early row (0045) of a record at level 1: all of them. */
const EVERY = ["B", "D", "F", "H", "I", "N", "P", "Y"];
const EARLY = (level: number) => `${level} ${EVERY.join(",")}`;

describe("record_seen: the rule for who sees a passage, stored and kept by the database", () => {
  let data: Data;
  let pool: ReturnType<typeof nodePool>;
  let brain = "";
  let seq = 0;

  async function newBrain() {
    brain =
      (
        await asOwner<{ id: string }>(
          "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Görünür') returning id::text",
          [unique("ornek-seen")],
        )
      )[0]?.id ?? "";
    return brain;
  }
  /** A record at this level with one passage. */
  async function source(level = 1) {
    const record = (
      await asOwner<{ id: string }>(
        `insert into record (brain_id, kind, origin, title, state, sensitivity)
         values ($1, 'note', 'typed', $2, 'parsed', $3) returning id::text`,
        [brain, `Örnek kayıt ${seq++}`, level],
        true,
      )
    )[0]?.id as string;
    const passage = (
      await asOwner<{ id: string }>(
        `insert into passage (record_id, brain_id, body, sensitivity) values ($1, $2, 'Örnek metin.', 1) returning id::text`,
        [record, brain],
        true,
      )
    )[0]?.id as string;
    return { record, passage };
  }
  async function thing(section: string, kind = "org") {
    return (
      await asOwner<{ id: string }>(
        "insert into thing (brain_id, kind, name, section_code) values ($1, $2, $3, $4) returning id::text",
        [brain, kind, `Örnek şey ${seq++}`, section],
        true,
      )
    )[0]?.id as string;
  }
  /** A fact of the record, written by hand (no passage needed). */
  async function fact(
    record: string,
    o: { section?: string; stated?: number; about?: string } = {},
  ) {
    return (
      await asOwner<{ id: string }>(
        `insert into claim (brain_id, kind, section_code, short, body, origin, record_id, sensitivity_stated, about_id)
         values ($1, 'fact', $2, 'Örnek', 'Örnek bilgi.', 'hand', $3, $4, $5) returning id::text`,
        [brain, o.section ?? "B", record, o.stated ?? null, o.about ?? null],
        true,
      )
    )[0]?.id as string;
  }
  /** One statement as the owner in this Brain (all Brains on), for changes the services make elsewhere. */
  const owner = (sql: string, values: unknown[] = []) => asOwner(sql, values, true);
  /** One statement as the erase rights. */
  async function asMaint(sql: string, values: unknown[]) {
    const c = new pg.Client({ connectionString: OWNER_URL });
    await c.connect();
    try {
      await c.query("begin");
      await c.query("set local role hq_maint");
      await c.query(sql, values);
      await c.query("commit");
    } finally {
      await c.end();
    }
  }
  /** The stored row of a record as "level areas", or "none". Read as the access service. */
  async function row(record: string): Promise<string> {
    const rows = await work(pool, (tx) =>
      inBrain(tx, brain, () =>
        tx.query<{ level: number; areas: string[] }>(
          "select level, areas from record_seen where brain_id = $1 and record_id = $2",
          [brain, record],
        ),
      ),
    );
    const r = rows[0];
    return r ? `${r.level} ${r.areas.join(",")}` : "none";
  }
  /** How many passages this asker sees in the Brain. */
  const seen = async (level: number, sections: string[]) =>
    (await data.countPassages(brain, { level, sections })).visible;
  /** The drift check of the Brain: both counts 0. */
  async function noDrift() {
    const d = await data.seenDrift(brain);
    expect({ rows: d.rowsDiffer, passages: d.passagesDiffer }).toEqual({ rows: 0, passages: 0 });
  }

  beforeAll(() => {
    pool = nodePool(ACCESS_URL, () => {});
    data = createData(pool);
  });
  afterAll(() => pool?.end());

  it("0045: a record with no fact, read into text, is seen at its own level by an asker of every area; its first fact replaces that row", async () => {
    await newBrain();
    const s = await source(2);
    expect(await row(s.record)).toBe(EARLY(2));
    expect(await seen(2, EVERY)).toBe(1);
    expect(await seen(1, EVERY)).toBe(0);
    // An asker held to some areas does not see it: the record's area is not known yet.
    expect(await seen(4, ALL)).toBe(0);
    await noDrift();
    await fact(s.record, { section: "B" });
    expect(await row(s.record)).toBe("2 B");
    expect(await seen(2, ["B"])).toBe(1);
    await noDrift();
  });

  it("0045: a record not yet read into text, or failed, has no row; reading it makes the row and failing takes it away", async () => {
    await newBrain();
    const s = await source(1);
    for (const state of ["received", "failed", "skipped", "needs_ocr"]) {
      await owner("update record set state = $2 where id = $1", [s.record, state]);
      expect(await row(s.record)).toBe("none");
      expect(await seen(4, EVERY)).toBe(0);
    }
    for (const state of ["parsed", "sorted", "read", "needs_you"]) {
      await owner("update record set state = $2 where id = $1", [s.record, state]);
      expect(await row(s.record)).toBe(EARLY(1));
    }
    await noDrift();
  });

  it("0045: one statement that moves many records (read, or failed) works out all their early rows at once", async () => {
    await newBrain();
    const a = await source(1);
    const b = await source(2);
    const c = await source(1);
    await fact(c.record, { section: "D" });
    await owner("update record set state = 'read' where id = any($1::uuid[])", [
      [a.record, b.record, c.record],
    ]);
    expect([await row(a.record), await row(b.record), await row(c.record)]).toEqual([
      EARLY(1),
      EARLY(2),
      "1 D",
    ]);
    await owner("update record set state = 'failed' where id = any($1::uuid[])", [
      [a.record, b.record],
    ]);
    expect([await row(a.record), await row(b.record)]).toEqual(["none", "none"]);
    await noDrift();
  });

  it("0045: a record with no fact that is sorted up moves its early row in the same statement", async () => {
    await newBrain();
    const s = await source(1);
    await owner("update record set sensitivity = 3 where id = $1", [s.record]);
    expect(await row(s.record)).toBe(EARLY(3));
    expect(await seen(2, EVERY)).toBe(0);
    await noDrift();
  });

  it("0045: many first facts in one statement replace the early rows", async () => {
    await newBrain();
    const a = await source(1);
    const b = await source(1);
    await owner(
      `insert into claim (brain_id, kind, section_code, short, body, origin, record_id)
       select $1, 'fact', x.area, 'Örnek', 'Örnek bilgi.', 'hand', x.rec
         from (values ($2::uuid, 'B'), ($2::uuid, 'D'), ($3::uuid, 'H')) x(rec, area)`,
      [brain, a.record, b.record],
    );
    expect(await row(a.record)).toBe("1 B,D");
    expect(await row(b.record)).toBe("1 H");
    expect(await seen(4, EVERY)).toBe(2);
    await noDrift();
  });

  it("insert: a fact at a higher level, or in another area, raises the row and hides the passage", async () => {
    await newBrain();
    const s = await source(1);
    await fact(s.record);
    await fact(s.record, { stated: 3 });
    expect(await row(s.record)).toBe("3 B");
    expect(await seen(2, ["B"])).toBe(0);
    await fact(s.record, { section: "D" });
    expect(await row(s.record)).toBe("3 B,D");
    expect(await seen(4, ["B"])).toBe(0);
    expect(await seen(3, ["B", "D"])).toBe(1);
    await noDrift();
  });

  it("insert: many facts of two records in one statement", async () => {
    await newBrain();
    const a = await source(1);
    const b = await source(2);
    await owner(
      `insert into claim (brain_id, kind, section_code, short, body, origin, record_id, sensitivity_stated)
       select $1, 'fact', x.s, 'Örnek', 'Örnek bilgi.', 'hand', x.r, x.l
         from (values ($2::uuid, 'B', null::smallint), ($2::uuid, 'I', 3::smallint), ($3::uuid, 'B', null), ($3::uuid, 'B', null)) x(r, s, l)`,
      [brain, a.record, b.record],
    );
    expect(await row(a.record)).toBe("3 B,I");
    expect(await row(b.record)).toBe("2 B");
    await noDrift();
  });

  it("update, as the access service: raising a fact's level hides the passage in the same transaction, and clearing it shows it again", async () => {
    await newBrain();
    const s = await source(1);
    const f = await fact(s.record);
    const view = { level: 2, sections: ["B"] };
    const [before, after, cleared] = await work(pool, async (tx) => {
      const one = await countPassages(tx, brain, view);
      await inBrain(tx, brain, () =>
        tx.query("update claim set sensitivity_stated = 3 where brain_id = $1 and id = $2", [
          brain,
          f,
        ]),
      );
      const two = await countPassages(tx, brain, view);
      await inBrain(tx, brain, () =>
        tx.query("update claim set sensitivity_stated = null where brain_id = $1 and id = $2", [
          brain,
          f,
        ]),
      );
      const three = await countPassages(tx, brain, view);
      return [one.visible, two.visible, three.visible];
    });
    expect([before, after, cleared]).toEqual([1, 0, 1]);
    expect(await row(s.record)).toBe("1 B");
    await noDrift();
  });

  it("update: a fact moved to another area, to another record, or to another thing", async () => {
    await newBrain();
    const a = await source(1);
    const b = await source(1);
    const f = await fact(a.record);
    await fact(b.record);
    await owner("update claim set section_code = 'H' where id = $1", [f]);
    expect(await row(a.record)).toBe("1 H");
    await owner("update claim set record_id = $2 where id = $1", [f, b.record]);
    // a has no fact again: its early row is back (0045).
    expect(await row(a.record)).toBe(EARLY(1));
    expect(await row(b.record)).toBe("1 B,H");
    const hidden = await thing("I");
    await owner("update claim set about_id = $2 where id = $1", [f, hidden]);
    expect(await row(b.record)).toBe("1 B,H,I");
    expect(await seen(4, ["B", "H"])).toBe(0);
    await noDrift();
  });

  it("update: a fact whose id changes, in the same statement as its level and area, still moves the row", async () => {
    await newBrain();
    const s = await source(1);
    const f = await fact(s.record);
    await work(pool, (tx) =>
      inBrain(tx, brain, () =>
        tx.query(
          "update claim set id = gen_random_uuid(), sensitivity_stated = 4, section_code = 'D' where brain_id = $1 and id = $2",
          [brain, f],
        ),
      ),
    );
    expect(await row(s.record)).toBe("4 D");
    expect(await seen(3, ALL)).toBe(0);
    await noDrift();
  });

  it("delete: a whole record erased (its facts, its passage, then the record) leaves no row", async () => {
    await newBrain();
    const s = await source(1);
    await fact(s.record);
    await fact(s.record, { section: "D" });
    await asMaint("delete from claim where record_id = $1", [s.record]);
    await asMaint("delete from passage where record_id = $1", [s.record]);
    await asMaint("delete from record where id = $1", [s.record]);
    expect(await row(s.record)).toBe("none");
    await noDrift();
  });

  it("delete: erasing a record's high fact lowers its row; erasing its last fact brings the early row back", async () => {
    await newBrain();
    const s = await source(1);
    const low = await fact(s.record);
    const high = await fact(s.record, { stated: 4, section: "D" });
    expect(await row(s.record)).toBe("4 B,D");
    await asMaint("delete from claim where id = $1", [high]);
    expect(await row(s.record)).toBe("1 B");
    expect(await seen(1, ["B"])).toBe(1);
    await asMaint("delete from claim where id = $1", [low]);
    // No fact again: the early row is back (0045), for an asker of every area only.
    expect(await row(s.record)).toBe(EARLY(1));
    expect(await seen(4, ALL)).toBe(0);
    expect(await seen(1, EVERY)).toBe(1);
    await noDrift();
  });

  it("thing: a thing's stated level raised, its area moved, a merge into a person and its undo", async () => {
    await newBrain();
    const s = await source(1);
    const t = await thing("B");
    await fact(s.record, { about: t });
    expect(await row(s.record)).toBe("1 B");
    await owner("update thing set sensitivity_stated = 2 where id = $1", [t]);
    expect(await row(s.record)).toBe("2 B");
    await owner("update thing set sensitivity_stated = null where id = $1", [t]);
    expect(await row(s.record)).toBe("1 B");
    // Only the thing's area moves: no fact's level changes, so only the thing's own trigger sees it.
    await owner("update thing set section_code = 'D' where id = $1", [t]);
    expect(await row(s.record)).toBe("1 B,D");
    expect(await seen(1, ["B"])).toBe(0);
    const person = await thing("D", "role");
    await owner("update thing set merged_into = $2 where id = $1", [t, person]);
    // A thing's level is never below the things merged into it; the merged thing itself keeps its own level.
    expect(await row(s.record)).toBe("1 B,D");
    await owner("update thing set merged_into = null where id = $1", [t]);
    const other = await source(1);
    await fact(other.record, { about: person });
    expect(await row(other.record)).toBe("3 B,D");
    await owner("update thing set merged_into = $2 where id = $1", [person, t]);
    expect(await row(s.record)).toBe("3 B,D");
    await owner("update thing set merged_into = null where id = $1", [person]);
    expect(await row(s.record)).toBe("1 B,D");
    await noDrift();
  });

  it("thing: the far end of a line (to_id) that moves area moves the row", async () => {
    await newBrain();
    const s = await source(1);
    const from = await thing("B");
    const to = await thing("B");
    await owner(
      `insert into claim (brain_id, kind, section_code, short, body, origin, record_id, about_id, to_id, relation)
       values ($1, 'relation', 'B', 'Örnek', 'Örnek bağ.', 'hand', $2, $3, $4, 'partner_of')`,
      [brain, s.record, from, to],
    );
    expect(await row(s.record)).toBe("1 B");
    await owner("update thing set section_code = 'I' where id = $1", [to]);
    expect(await row(s.record)).toBe("1 B,I");
    expect(await seen(4, ["B"])).toBe(0);
    await noDrift();
  });

  it("a record sorted up and down moves its facts, and so its row", async () => {
    await newBrain();
    const s = await source(1);
    await fact(s.record);
    await owner("update record set sensitivity = 3 where id = $1", [s.record]);
    expect(await row(s.record)).toBe("3 B");
    expect(await seen(2, ["B"])).toBe(0);
    await owner("update record set sensitivity = 1 where id = $1", [s.record]);
    expect(await row(s.record)).toBe("1 B");
    expect(await seen(1, ["B"])).toBe(1);
    await noDrift();
  });

  it("a section's floor raised moves the row, inside the same transaction (undone)", async () => {
    await newBrain();
    const s = await source(1);
    await fact(s.record, { section: "H" });
    const c = new pg.Client({ connectionString: OWNER_URL });
    await c.connect();
    try {
      await c.query("begin");
      await c.query("set local hq.all_brains = 'on'");
      await c.query(
        "update section set sensitivity_floor = 2 where brain_kind = 'company' and code = 'H'",
      );
      const r = await c.query<{ level: number }>(
        "select level from record_seen where brain_id = $1 and record_id = $2",
        [brain, s.record],
      );
      expect(r.rows[0]?.level).toBe(2);
    } finally {
      await c.query("rollback");
      await c.end();
    }
    expect(await row(s.record)).toBe("1 H");
  }, 10_000);

  it("two writers at once: facts in two areas added to one record by two transactions are both kept", async () => {
    await newBrain();
    const s = await source(1);
    await fact(s.record);
    const one = new pg.Client({ connectionString: ACCESS_URL });
    const two = new pg.Client({ connectionString: ACCESS_URL });
    await one.connect();
    await two.connect();
    const add = (c: pg.Client, section: string) =>
      c.query(
        `insert into claim (brain_id, kind, section_code, short, body, origin, record_id)
         values ($1, 'fact', $2, 'Örnek', 'Örnek bilgi.', 'hand', $3)`,
        [brain, section, s.record],
      );
    try {
      for (const c of [one, two]) {
        await c.query("begin isolation level read committed");
        await c.query("set local role hq_app");
        await c.query("select set_config('hq.brain', $1, true)", [brain]);
      }
      await add(one, "D");
      const waiting = add(two, "I"); // waits for the record's lock, held by the first until it ends
      await new Promise((r) => setTimeout(r, 200));
      await one.query("commit");
      await waiting;
      await two.query("commit");
    } finally {
      await one.end();
      await two.end();
    }
    expect(await row(s.record)).toBe("1 B,D,I");
    await noDrift();
  });

  it("two writers at once: a fact moved away while another fact of the record changes area keeps both changes", async () => {
    // Both changes work the record's row out again. Without the record's lock the second would use facts read
    // before the first ended, and keep the area of the fact that moved away.
    await newBrain();
    const s = await source(1);
    const other = await source(1);
    await fact(other.record);
    const moving = await fact(s.record, { section: "D" });
    const staying = await fact(s.record);
    const one = new pg.Client({ connectionString: ACCESS_URL });
    const two = new pg.Client({ connectionString: ACCESS_URL });
    await one.connect();
    await two.connect();
    try {
      for (const c of [one, two]) {
        await c.query("begin isolation level read committed");
        await c.query("set local role hq_app");
        await c.query("select set_config('hq.brain', $1, true)", [brain]);
      }
      await one.query("update claim set record_id = $2 where id = $1", [moving, other.record]);
      const waiting = two.query("update claim set section_code = 'H' where id = $1", [staying]);
      await new Promise((r) => setTimeout(r, 200));
      await one.query("commit");
      await waiting;
      await two.query("commit");
    } finally {
      await one.end();
      await two.end();
    }
    expect(await row(s.record)).toBe("1 H");
    expect(await row(other.record)).toBe("1 B,D");
    await noDrift();
  });

  it("no service role can write a row, and another Brain's rows are never read", async () => {
    await newBrain();
    const s = await source(1);
    await fact(s.record);
    const mine = brain;
    await newBrain();
    const t = await source(1);
    await fact(t.record);
    const theirs = brain;
    brain = mine;
    const rows = await work(pool, (tx) =>
      inBrain(tx, mine, () =>
        tx.query<{ n: number }>("select count(*)::int as n from record_seen"),
      ),
    );
    expect(rows[0]?.n).toBe(1);
    await expect(
      work(pool, (tx) =>
        inBrain(tx, theirs, () =>
          tx.query("update record_seen set level = 1 where record_id = $1", [t.record]),
        ),
      ),
    ).rejects.toThrow(/permission denied/);
  });
});
