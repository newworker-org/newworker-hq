// Plan 3, task U2.1 (migration 0064): a Brain's copy, against the real database, into the folder stand-in of the copy
// store. Only the Brains this file makes are touched. Örnek data only.

import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { apiError, copiesReply, copyMadeReply } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  COPY_TABLES,
  CopyFailed,
  type Cover,
  DERIVED_TABLES,
  KEPT_FILE_KEYS,
  NOT_COPIED,
  NOT_FILE_KEYS,
  packLines,
  sha256Hex,
  unpackLines,
} from "../../src/data/copies.js";
import { folderStore } from "../../src/platform/node.js";
import type { FileStore } from "../../src/platform/types.js";
import { devSettings } from "../support/platform.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

const email = `${unique("founder")}@example.com`;
const engineerEmail = `${unique("engineer")}@example.com`;
const guestEmail = `${unique("guest")}@example.com`;
const customerEmail = `${unique("customer")}@example.com`;
const root = mkdtempSync(join(tmpdir(), "hq-copies-db-"));
const store = folderStore(root);
let h: ReturnType<typeof harness>;
let eng: ReturnType<typeof harness>;
let guest: ReturnType<typeof harness>;
let customer: ReturnType<typeof harness>;
let noStore: ReturnType<typeof harness>;
let founderId: string;

beforeAll(async () => {
  h = harness(devSettings(email), { copies: store });
  founderId = (await addPerson(h.data, { email, name: "Örnek Kurucu" })).id;
  noStore = harness(devSettings(email));
  eng = harness(devSettings(engineerEmail), { copies: store });
  await addPerson(eng.data, { email: engineerEmail, name: "Örnek Mühendis", role: "engineer" });
  guest = harness(devSettings(guestEmail), { copies: store });
  await addPerson(guest.data, { email: guestEmail, name: "Örnek Misafir", role: "guest" });
  customer = harness(devSettings(customerEmail), { copies: store });
  await customer.data.addPerson({ email: customerEmail, name: "Örnek Müşteri", role: "customer" });
});
afterAll(async () => {
  await Promise.all([h.end(), noStore.end(), eng.end(), guest.end(), customer.end()]);
});

/** A company Brain with two kept files, a passage, a thing and three facts. */
async function fixtureBrain() {
  const slug = unique("ornek-kopya");
  const id = (
    await asOwner<{ id: string }>(
      "insert into brain (kind, slug, name, state) values ('company', $1, 'Örnek Kopya A.Ş.', 'prospect') returning id::text",
      [slug],
      true,
    )
  )[0]?.id as string;
  await asOwner(
    `with r as (
       insert into record (brain_id, kind, origin, title, sensitivity, storage_key, sha256, bytes)
       select $1::uuid, 'file', 'upload', 'Örnek dosya ' || n, 3,
              'brains/' || $1::text || '/raw/' || repeat(n::text, 64), repeat(n::text, 64), 100 * n
         from generate_series(1, 2) as n
       returning id
     ),
     p as (insert into passage (record_id, body) select id, 'Örnek cümle.' from r returning id, record_id),
     t as (insert into thing (brain_id, kind, name, section_code) values ($1::uuid, 'org', 'Örnek birim', 'B') returning id)
     insert into claim (brain_id, kind, section_code, short, body, origin, record_id, passage_id, about_id, seen_by, quote)
     select $1::uuid, 'fact', 'B', 'Örnek bilgi ' || n, 'x', 'worker', p.record_id, p.id, t.id, 'room', 'x'
       from (select * from p limit 1) p, t, generate_series(1, 3) as n`,
    [id],
    true,
  );
  return { id, slug };
}

const countOf = async (table: string, brainId: string) =>
  Number(
    (
      await asOwner<{ n: string }>(
        `select count(*)::text as n from public.${table} where brain_id = $1`,
        [brainId],
        true,
      )
    )[0]?.n,
  );

describe("which tables a copy holds", () => {
  it("every table with a Brain is copied, left out as built from others, or about copies", async () => {
    const rows = await asOwner<{ t: string }>(
      `select c.relname as t from pg_class c join pg_attribute a on a.attrelid = c.oid
        where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and a.attname = 'brain_id'
          and not a.attisdropped order by 1`,
    );
    // The exam's tables are left out: nothing in the Data object reads them (test/exam.test.ts).
    const exam = ["exam_mark", "exam_question", "exam_run"];
    expect(rows.map((r) => r.t)).toEqual(
      [...COPY_TABLES, ...DERIVED_TABLES, ...NOT_COPIED, ...exam].sort(),
    );
  });
});

describe("which kept files a cover lists", () => {
  it("every '_key' column of a copied table is a kept file the cover lists, or names no file", async () => {
    const rows = await asOwner<{ k: string }>(
      `select c.table_name || '.' || c.column_name as k from information_schema.columns c
        where c.table_schema = 'public' and c.column_name like '%\\_key' and c.table_name = any($1::text[])
        order by 1`,
      [[...COPY_TABLES]],
    );
    expect(rows.map((r) => r.k)).toEqual([...KEPT_FILE_KEYS, ...NOT_FILE_KEYS].sort());
  });
});

describe("a copy of a fixture Brain", () => {
  it("holds the Brain's rows, and its cover sheet says the counts, the files and the kept files", async () => {
    const b = await fixtureBrain();
    const made = await h.data.copies.make(store, {
      brainId: b.id,
      why: "hand",
      personId: founderId,
    });
    const folder = join(root, made.key);
    const names = readdirSync(folder).sort();
    expect(names).toEqual(
      ["brain", ...COPY_TABLES]
        .map((t) => `${t}.jsonl.gz`)
        .concat("cover.json")
        .sort(),
    );
    const cover = JSON.parse(readFileSync(join(folder, "cover.json"), "utf8")) as Cover;
    expect(cover).toMatchObject({ kind: "newworker-brain-copy", brain_id: b.id, copy_id: made.id });
    expect(cover.why).toBe("hand");
    // The shape is the newest migration the database holds, whichever that is when this runs.
    const newest = readdirSync(
      join(import.meta.dirname, "..", "..", "..", "..", "db", "migrations"),
    )
      .filter((f) => /^\d{4}_.*\.sql$/.test(f))
      .sort()
      .at(-1)
      ?.slice(0, 5);
    expect(cover.shape.startsWith(newest ?? "none")).toBe(true);
    expect(cover.left_out).toEqual({ derived: [...DERIVED_TABLES], exam: true });
    expect(cover.counts).toMatchObject({ brain: 1, record: 2, passage: 2, thing: 1, claim: 3 });
    // The copy's own line in the log of danger acts and in Geçmiş comes after the reading.
    const after: Record<string, number> = { danger_act: 1, history_line: 1 };
    for (const table of COPY_TABLES) {
      expect(cover.counts[table], table).toBe((await countOf(table, b.id)) - (after[table] ?? 0));
    }
    for (const f of cover.files) {
      const body = new Uint8Array(readFileSync(join(folder, f.name)));
      expect(f.bytes).toBe(body.byteLength);
      expect(f.sha256).toBe(await sha256Hex(body));
      expect((await unpackLines(body)).length).toBe(f.rows);
    }
    const claims = (await unpackLines(new Uint8Array(readFileSync(join(folder, "claim.jsonl.gz")))))
      .map((l) => JSON.parse(l) as { brain_id: string; short: string })
      .map((c) => [c.brain_id, c.short]);
    expect(claims.sort()).toEqual([1, 2, 3].map((n) => [b.id, `Örnek bilgi ${n}`]));
    expect(cover.kept_files.map((k) => k.bytes)).toEqual([100, 200]);
    // the row: why, who, the size of every file together, kept 35 days
    const row = (
      await asOwner<{ why: string; made_by: string; bytes: string; days: number; key: string }>(
        `select why, made_by::text, bytes::text, kept_until - (made_at at time zone 'UTC')::date as days, key
           from brain_copy where id = $1`,
        [made.id],
        true,
      )
    )[0];
    const total = readdirSync(folder).reduce(
      (n, f) => n + readFileSync(join(folder, f)).byteLength,
      0,
    );
    expect(row).toEqual({
      why: "hand",
      made_by: founderId,
      bytes: String(total),
      days: 35,
      key: made.key,
    });
    // one line in the log of danger acts, with numbers only, and so one Geçmiş line
    const acts = await asOwner<{ action: string; counts: Record<string, number> }>(
      "select action, counts from danger_act where brain_id = $1",
      [b.id],
      true,
    );
    expect(acts).toEqual([{ action: "copy", counts: { tables: names.length - 1, bytes: total } }]);
    const lines = await asOwner<{ kind: string; act: string }>(
      "select kind, act from history_line where brain_id = $1 and source = 'danger_act'",
      [b.id],
      true,
    );
    expect(lines).toEqual([{ kind: "danger", act: "copy" }]);
  });

  it("goes into parts, leaves out built columns, and reads a table before what it points at", async () => {
    const b = await fixtureBrain();
    const made = await h.data.copies.make(store, {
      brainId: b.id,
      why: "hand",
      personId: founderId,
      partBytes: 1,
    });
    const folder = join(root, made.key);
    const cover = JSON.parse(readFileSync(join(folder, "cover.json"), "utf8")) as Cover;
    // a part closes after every batch here: the three facts come in one batch, so one part; every row is there
    const claimParts = cover.files.filter((f) => /^claim(\.\d+)?\.jsonl\.gz$/.test(f.name));
    expect(claimParts.reduce((n, f) => n + f.rows, 0)).toBe(3);
    expect(cover.counts.claim).toBe(3);
    // no file of rows was written twice, and every one on the cover is in the folder
    expect(new Set(cover.files.map((f) => f.name)).size).toBe(cover.files.length);
    expect(readdirSync(folder).sort()).toEqual(
      cover.files
        .map((f) => f.name)
        .concat("cover.json")
        .sort(),
    );
    // the columns the database builds itself are left out
    const passage = JSON.parse(
      (await unpackLines(new Uint8Array(readFileSync(join(folder, "passage.jsonl.gz")))))[0] ??
        "{}",
    ) as Record<string, unknown>;
    expect(passage).toHaveProperty("body");
    expect(passage).not.toHaveProperty("words");
    expect(passage).not.toHaveProperty("words_plain");
    // children first: a passage before its record and its record part
    const order = cover.files.map((f) => f.name.replace(/(\.\d+)?\.jsonl\.gz$/, ""));
    expect(order.indexOf("passage")).toBeLessThan(order.indexOf("record_part"));
    expect(order.indexOf("passage")).toBeLessThan(order.indexOf("record"));
  });

  it("reads a table bigger than one batch through the cursor into several parts, every row once", async () => {
    const b = await fixtureBrain();
    await asOwner(
      `insert into thing (brain_id, kind, name, section_code)
       select $1::uuid, 'topic', 'Örnek konu ' || n, 'B' from generate_series(1, 1200) as n`,
      [b.id],
      true,
    );
    const made = await h.data.copies.make(store, {
      brainId: b.id,
      why: "hand",
      personId: founderId,
      partBytes: 64 * 1024,
    });
    const folder = join(root, made.key);
    const cover = JSON.parse(readFileSync(join(folder, "cover.json"), "utf8")) as Cover;
    const parts = cover.files.filter((f) => /^thing(\.\d+)?\.jsonl\.gz$/.test(f.name));
    expect(parts.length).toBeGreaterThan(1);
    const ids: string[] = [];
    for (const f of parts) {
      const lines = await unpackLines(new Uint8Array(readFileSync(join(folder, f.name))));
      expect(lines.length).toBe(f.rows);
      ids.push(...lines.map((l) => (JSON.parse(l) as { id: string }).id));
    }
    expect(ids).toHaveLength(1201);
    expect(new Set(ids).size).toBe(1201);
    expect(cover.counts.thing).toBe(1201);
  });

  it("puts a table bigger than a part into several files, every row once", async () => {
    const pieces: string[][] = [["a", "b"], ["c"], ["d", "e"]];
    let i = 0;
    const next = async () => pieces[i++] ?? null;
    const parts: string[][] = [];
    for (;;) {
      const packed = await packLines(next, 2);
      parts.push(await unpackLines(packed.body));
      if (!packed.more) break;
    }
    expect(parts.flat()).toEqual(["a", "b", "c", "d", "e"]);
    expect(parts.length).toBeGreaterThan(1);
  });

  it("is one moment: a row written while it reads is not in it, though its table is read later", async () => {
    const b = await fixtureBrain();
    let added = false;
    const meanwhile: FileStore = {
      ...store,
      async put(key, body, bytes) {
        await store.put(key, body, bytes);
        // The facts are read before the things they are about (children first): add a thing now.
        if (key.endsWith("/claim.jsonl.gz") && !added) {
          added = true;
          await asOwner(
            "insert into thing (brain_id, kind, name, section_code) values ($1::uuid, 'topic', 'Örnek sonradan', 'B')",
            [b.id],
            true,
          );
        }
      },
    };
    const made = await h.data.copies.make(meanwhile, {
      brainId: b.id,
      why: "hand",
      personId: founderId,
    });
    expect(added).toBe(true);
    expect(await countOf("thing", b.id)).toBe(2);
    const cover = JSON.parse(readFileSync(join(root, made.key, "cover.json"), "utf8")) as Cover;
    expect(cover.counts.thing).toBe(1);
  });

  it("holds none of another Brain's rows", async () => {
    const a = await fixtureBrain();
    const other = await fixtureBrain();
    const made = await h.data.copies.make(store, {
      brainId: a.id,
      why: "flush",
      personId: founderId,
    });
    const body = new Uint8Array(readFileSync(join(root, made.key, "claim.jsonl.gz")));
    const ids = (await unpackLines(body)).map(
      (l) => (JSON.parse(l) as { brain_id: string }).brain_id,
    );
    expect(ids).toHaveLength(3);
    expect(ids.every((id) => id === a.id)).toBe(true);
    expect(ids).not.toContain(other.id);
  });

  it("that fails keeps nothing: no row, no file, no line", async () => {
    const b = await fixtureBrain();
    const failing: FileStore = {
      ...store,
      async put(key, body, bytes) {
        if (key.endsWith("/claim.jsonl.gz")) throw new Error("Örnek: the bucket is down");
        return store.put(key, body, bytes);
      },
    };
    await expect(
      h.data.copies.make(failing, { brainId: b.id, why: "flush", personId: founderId }),
    ).rejects.toBeInstanceOf(CopyFailed);
    expect(await countOf("brain_copy", b.id)).toBe(0);
    expect(await countOf("danger_act", b.id)).toBe(0);
    const folder = join(root, "brains", b.id);
    const left = (() => {
      try {
        return readdirSync(folder, { recursive: true }).filter((f) => String(f).endsWith(".gz"));
      } catch {
        return [];
      }
    })();
    expect(left).toEqual([]);
  });
});

describe("GET and POST /api/brains/:slug/copies", () => {
  it("a founder makes a copy now and sees it in the list: when, why, who, size, rows, until when", async () => {
    const b = await fixtureBrain();
    const empty = await h.call(`/api/brains/${b.slug}/copies`);
    expect(empty.status).toBe(200);
    expect(copiesReply.parse(empty.json)).toEqual({ copies: [], store: true });
    const made = await h.call(`/api/brains/${b.slug}/copies`, { method: "POST" });
    expect(made.status).toBe(200);
    const { copy } = copyMadeReply.parse(made.json);
    expect(copy).toMatchObject({ why: "hand", made_by: { id: founderId, name: "Örnek Kurucu" } });
    expect(copy.rows).toBeGreaterThanOrEqual(1 + 2 + 2 + 1 + 3);
    const list = copiesReply.parse((await h.call(`/api/brains/${b.slug}/copies`)).json);
    expect(list.copies).toEqual([copy]);
  });

  it("answers copy_failed and keeps nothing when there is no copy store", async () => {
    const b = await fixtureBrain();
    const made = await noStore.call(`/api/brains/${b.slug}/copies`, { method: "POST" });
    expect(made.status).toBe(503);
    expect(apiError.parse(made.json).error).toBe("copy_failed");
    expect(await countOf("brain_copy", b.id)).toBe(0);
    const list = copiesReply.parse((await noStore.call(`/api/brains/${b.slug}/copies`)).json);
    expect(list.store).toBe(false);
  });

  it("refuses an engineer, a guest, a customer's person and Onlar, and makes nothing", async () => {
    const b = await fixtureBrain();
    for (const [who, refusal] of [
      [eng, "not_allowed"],
      [guest, "not_on_the_list"],
      [customer, "not_on_the_list"],
    ] as const) {
      for (const method of ["GET", "POST"] as const) {
        const got = await who.call(`/api/brains/${b.slug}/copies`, { method });
        expect(got.status).toBe(403);
        expect(apiError.parse(got.json).error).toBe(refusal);
      }
    }
    for (const view of ["owner", "member"]) {
      for (const method of ["GET", "POST"] as const) {
        const got = await h.call(`/api/brains/${b.slug}/copies`, {
          method,
          headers: { "x-hq-view": view },
        });
        expect(got.status).toBe(403);
      }
    }
    expect(await countOf("brain_copy", b.id)).toBe(0);
  });

  it("answers 404 for a Brain that is not there", async () => {
    expect((await h.call("/api/brains/ornek-yok-boyle/copies")).status).toBe(404);
  });
});
