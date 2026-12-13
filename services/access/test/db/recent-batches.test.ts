// Contract line F5.2: GET /api/batches, the newest drops across every Brain, signed in to the database as hq_access.
// Other files make drops at the same time in the same database, so these drops are dated in 2091, after any of
// theirs, at minutes of this run's own (a database kept between runs holds an earlier run's 2091 drops too), and the
// read is checked on its first rows. Names start with "Örnek".

import { apiError, recentBatchesReply } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { VIEW_HEADER } from "../../src/auth/face.js";
import { devSettings } from "../support/platform.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

const email = `${unique("founder")}@example.com`;
let h: ReturnType<typeof harness>;
const brains: { id: string; slug: string; name: string }[] = [];
const drops: Record<string, string> = {};
// This run's minutes since 2026: later than any earlier run's in a kept database.
const BASE = Math.floor((Date.now() - Date.UTC(2026, 0, 1)) / 60000);

async function brain(name: string) {
  const slug = unique("ornek-yukleme");
  const rows = await asOwner<{ id: string }>(
    "insert into brain (kind, slug, name) values ('company', $1, $2) returning id::text",
    [slug, name],
  );
  const b = { id: rows[0]?.id as string, slug, name };
  brains.push(b);
  return b;
}

/** A drop of a Brain, made `minute` minutes after this run's base in 2091. */
async function drop(name: string, brainId: string, minute: number, files: number) {
  const rows = await asOwner<{ id: string }>(
    `insert into batch (id, brain_id, files, made_at)
     values (gen_random_uuid(), $1, $2, '2091-01-01T00:00:00Z'::timestamptz + ($3::int + $4::int) * interval '1 minute')
     returning id::text`,
    [brainId, files, BASE, minute],
    true,
  );
  drops[name] = rows[0]?.id as string;
}

beforeAll(async () => {
  h = harness(devSettings(email));
  await addPerson(h.data, { email, name: "Örnek Kurucu" });
  const a = await brain("Örnek Gıda A.Ş.");
  const b = await brain("Örnek Lojistik A.Ş.");
  const c = await brain("Örnek Market A.Ş.");
  await drop("a1", a.id, 1, 3);
  await drop("b1", b.id, 2, 5);
  await drop("a2", a.id, 3, 7);
  await drop("c1", c.id, 4, 2);
  await drop("a3", a.id, 5, 1);
  await drop("a4", a.id, 6, 4);
  // An archived Brain's drop is the newest of all, and is left out.
  const old = await brain("Örnek Arşiv A.Ş.");
  await drop("old", old.id, 9, 1);
  await asOwner("update brain set life = 'archived' where id = $1", [old.id]);
  // a4 holds a file the Reader could not read and one read with a live fact: its counts are in its row.
  await asOwner(
    `with f as (
       insert into record (brain_id, kind, origin, title, sensitivity, batch_id, state) values
         ($1, 'file', 'upload', 'Örnek okunamayan', 3, $2, 'failed'),
         ($1, 'file', 'upload', 'Örnek sözleşme', 3, $2, 'read')
       returning id, state)
     insert into claim (brain_id, kind, section_code, short, body, origin, record_id, state, sensitivity)
     select $1, 'fact', 'B', 'Örnek bilgi', 'x', 'hand', f.id, 'live', 3 from f where f.state = 'read'`,
    [a.id, drops.a4],
    true,
  );
});
afterAll(() => h.end());

describe("GET /api/batches (F5.2)", () => {
  it("gives the newest drops of every Brain together, newest first, each with its Brain; three by default", async () => {
    const r = await h.call("/api/batches");
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    const { batches } = recentBatchesReply.parse(r.json);
    expect(batches.map((x) => x.id)).toEqual([drops.a4, drops.a3, drops.c1]);
    expect(batches[0]?.brain).toEqual({ slug: brains[0]?.slug, name: "Örnek Gıda A.Ş." });
    expect(batches[2]?.brain).toEqual({ slug: brains[2]?.slug, name: "Örnek Market A.Ş." });
    expect(batches[0]?.files).toBe(4);
    expect(batches[0]?.made_at).toMatch(/^209\d-/);
    expect(batches.map((x) => x.brain.name)).not.toContain("Örnek Arşiv A.Ş.");
    expect([batches[0]?.facts_added, batches[0]?.unreadable]).toEqual([1, 1]);
    expect([batches[1]?.facts_added, batches[1]?.unreadable]).toEqual([0, 0]);
  });

  it("puts two drops of one moment in two Brains in the order of their ids", async () => {
    const d = await brain("Örnek İnşaat A.Ş.");
    const e = await brain("Örnek Tekstil A.Ş.");
    await drop("d1", d.id, 20, 1);
    await drop("e1", e.id, 20, 1);
    const { batches } = recentBatchesReply.parse((await h.call("/api/batches?limit=2")).json);
    const two = [drops.d1 as string, drops.e1 as string].sort().reverse();
    expect(batches.map((x) => x.id)).toEqual(two);
    await asOwner("delete from batch where id = any($1::uuid[])", [two], true);
  });

  it("takes a limit up to 10, and a Brain with many drops does not hide another's", async () => {
    const r = await h.call("/api/batches?limit=6");
    const { batches } = recentBatchesReply.parse(r.json);
    expect(batches.map((x) => x.id)).toEqual([
      drops.a4,
      drops.a3,
      drops.c1,
      drops.a2,
      drops.b1,
      drops.a1,
    ]);
    expect(batches[4]?.brain.name).toBe("Örnek Lojistik A.Ş.");
  });

  it("refuses a limit that is not 1 to 10 with 400 bad_request", async () => {
    for (const limit of ["0", "11", "x"]) {
      const r = await h.call(`/api/batches?limit=${limit}`);
      expect(r.status, limit).toBe(400);
      expect(apiError.parse(r.json).error).toBe("bad_request");
    }
  });

  it("refuses a customer's view with 403 not_allowed", async () => {
    for (const role of ["owner", "member"]) {
      const r = await h.call("/api/batches", { headers: { [VIEW_HEADER]: role } });
      expect(r.status, role).toBe(403);
      expect(apiError.parse(r.json).error).toBe("not_allowed");
    }
  });
});
