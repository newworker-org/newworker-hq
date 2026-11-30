// B3: a changed or deleted file updates only its own passages and their meanings; the share import writes
// through the data module. Made-up "Örnek" text only. The removal runs as the erase right (hq_maint) the way
// the named erase job will: no service signs in with it.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { removeRecordPassages } from "../../src/data/file-sync.js";
import { createData, type Data } from "../../src/data/index.js";
import {
  importVectors,
  type ShareLine,
  textHash,
  workShare,
  writeShares,
} from "../../src/load/shares.js";
import { fakeMeaning, vectorText } from "../../src/model/meaning.js";
import { nodePool } from "../../src/platform/node.js";
import { asOwner, OWNER_URL, unique } from "./support.js";

describe("a changed or deleted file touches only its own passages (B3)", () => {
  let pool: ReturnType<typeof nodePool>;
  let data: Data;
  let brain = "";
  const rec: Record<string, string> = {};
  const pas: Record<string, string[]> = {};

  async function file(name: string, sha: string, at: string, texts: string[]) {
    const id = (
      await asOwner<{ id: string }>(
        `insert into record (brain_id, kind, origin, title, sha256, state, sensitivity, fetched_at)
         values ($1, 'file', 'upload', $2, $3, 'parsed', 3, $4::timestamptz) returning id::text`,
        [brain, name, sha, at],
        true,
      )
    )[0]?.id as string;
    const ids: string[] = [];
    for (const t of texts) {
      ids.push(
        (
          await asOwner<{ id: string }>(
            "insert into passage (record_id, brain_id, body, sensitivity) values ($1, $2, $3, 3) returning id::text",
            [id, brain, t],
            true,
          )
        )[0]?.id as string,
      );
    }
    return { id, ids };
  }
  const meaningOf = async (ids: string[]) =>
    asOwner<{ id: string; meaning: string | null }>(
      "select id::text, meaning::text from passage where id = any($1::uuid[]) order by id",
      [ids],
      true,
    );
  const passagesOf = async (recordId: string) =>
    (
      await asOwner<{ id: string }>(
        "select id::text from passage where record_id = $1 order by id",
        [recordId],
        true,
      )
    ).map((r) => r.id);

  async function asMaint<T>(work: (tx: pg.Client) => Promise<T>): Promise<T> {
    const client = new pg.Client({ connectionString: OWNER_URL });
    await client.connect();
    try {
      await client.query("begin");
      await client.query("set local role hq_maint");
      const out = await work(client);
      await client.query("commit");
      return out;
    } finally {
      await client.end();
    }
  }
  const remove = (recordId: string) =>
    asMaint((c) =>
      removeRecordPassages(
        { query: async (sql, values) => (await c.query(sql, values)).rows },
        brain,
        recordId,
      ),
    );

  beforeAll(async () => {
    pool = nodePool(process.env.ACCESS_DATABASE_URL ?? "", () => {});
    data = createData(pool);
    brain = (
      await asOwner<{ id: string }>(
        "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Şirket') returning id::text",
        [unique("ornek-sync")],
      )
    )[0]?.id as string;
    for (const [i, name] of ["a.txt", "b.txt", "c.txt"].entries()) {
      const made = await file(name, `sha-${name}-${brain}`, "2026-12-01T09:00:00Z", [
        `Örnek ${name} bir`,
        `Örnek ${name} iki`,
        `Örnek ${name} üç`,
      ]);
      rec[name] = made.id;
      pas[name] = made.ids;
      expect(i).toBeLessThan(3);
    }
    // Every passage gets its meaning, as a finished Brain has.
    for (const ids of Object.values(pas)) {
      const texts = (await data.passageTexts(brain, ids)).sort((a, b) => (a.id < b.id ? -1 : 1));
      const got = await fakeMeaning().embed(texts.map((t) => t.text));
      await data.writeMeanings(
        brain,
        "passages",
        texts.map((t, n) => ({ id: t.id, vector: vectorText(got.vectors[n] ?? []) })),
      );
    }
  });
  afterAll(() => pool?.end());

  it("changing one file of three: only its passages are new, the others keep their ids and meanings", async () => {
    const before = {
      a: await meaningOf(pas["a.txt"] as string[]),
      c: await meaningOf(pas["c.txt"] as string[]),
    };
    expect(before.a.every((r) => r.meaning !== null)).toBe(true);
    // b.txt is kept again with other content: a new record, later than the old one.
    const b2 = await file("b.txt", `sha-b2-${brain}`, "2026-12-02T09:00:00Z", [
      "Örnek b yeni bir",
      "Örnek b yeni iki",
    ]);
    expect(await data.staleFileRecords(brain)).toEqual([rec["b.txt"]]);
    // The passages with no meaning are exactly the new file's.
    const waiting = await data.rowsWithoutMeaning(brain, "passages", {
      after: null,
      limit: 100,
      again: false,
    });
    expect(waiting.map((w) => w.id).sort()).toEqual([...b2.ids].sort());
    // Nothing of a and c moved.
    expect(await meaningOf(pas["a.txt"] as string[])).toEqual(before.a);
    expect(await meaningOf(pas["c.txt"] as string[])).toEqual(before.c);
    // The old b is removed by name; the new b and the others stay.
    expect(await remove(rec["b.txt"] as string)).toEqual({ removed: 3, blockedByFacts: 0 });
    expect(await passagesOf(rec["b.txt"] as string)).toEqual([]);
    expect(await passagesOf(b2.id)).toEqual([...b2.ids].sort());
    expect(await meaningOf(pas["a.txt"] as string[])).toEqual(before.a);
    expect(await data.staleFileRecords(brain)).toEqual([rec["b.txt"]]);
  });

  it("deleting one file removes only its passages", async () => {
    const aBefore = await meaningOf(pas["a.txt"] as string[]);
    expect(await remove(rec["c.txt"] as string)).toEqual({ removed: 3, blockedByFacts: 0 });
    expect(await passagesOf(rec["c.txt"] as string)).toEqual([]);
    expect(await meaningOf(pas["a.txt"] as string[])).toEqual(aBefore);
  });

  it("leaves a record that has a fact whole", async () => {
    const made = await file("d.txt", `sha-d-${brain}`, "2026-12-01T09:00:00Z", ["Örnek d bir"]);
    await asOwner(
      `insert into claim (brain_id, kind, section_code, short, body, origin, record_id, passage_id)
       values ($1, 'need', 'B', 'k', 'Örnek bilgi', 'hand', $2, $3)`,
      [brain, made.id, made.ids[0]],
      true,
    );
    expect(await remove(made.id)).toEqual({ removed: 0, blockedByFacts: 1 });
    expect(await passagesOf(made.id)).toEqual(made.ids);
  });

  it("a changed passage text loses its meaning, and the import refuses a vector made for the old text", async () => {
    const made = await file("e.txt", `sha-e-${brain}`, "2026-12-01T09:00:00Z", [
      "Örnek e bir",
      "Örnek e iki",
    ]);
    const dir = mkdtempSync(join(tmpdir(), "hq-import-"));
    const texts = await data.passageTexts(brain, made.ids);
    const rows: ShareLine[] = texts.map((t) => ({
      id: t.id,
      hash: textHash(t.text),
      text: t.text,
    }));
    const meta = { model: "bge-m3", build: "ornek-build" };
    writeShares(dir, rows, 1, meta);
    await workShare({
      shareFile: join(dir, "shares", "share-001.jsonl"),
      outDir: join(dir, "vectors"),
      embed: fakeMeaning(),
      serverBuild: meta.build,
      maxMs: 1e9,
      say: () => {},
    });
    // One passage's text changes after the export.
    await asOwner("update passage set body = 'Örnek e değişti' where id = $1", [made.ids[0]], true);
    const done = await importVectors({
      dir,
      ...meta,
      texts: (ids) => data.passageTexts(brain, ids),
      write: (r) => data.writeMeanings(brain, "passages", r),
      say: () => {},
    });
    expect(done.written).toBe(1);
    expect(done.refused).toEqual({ model: 0, hash: 1, gone: 0, size: 0 });
    const state = await meaningOf(made.ids);
    expect(state.filter((s) => s.meaning !== null)).toHaveLength(1);
  });
});
