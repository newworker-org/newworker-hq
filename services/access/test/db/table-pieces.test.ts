// Task P10: the other pieces of a table, in the database. A piece comes back only when it is in the same Brain, the
// same record and the same context, holds table rows, is not one of the given ids, and the asker may see it
// (record_seen and the passage's own level). Made-up "Örnek" text only. Needs the database (pnpm with-db ...).

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createData } from "../../src/data/index.js";
import { nodePool } from "../../src/platform/node.js";
import { ACCESS_URL, asOwner, unique } from "./support.js";

const pool = nodePool(ACCESS_URL, () => {});
const data = createData(pool);
afterAll(() => pool.end());

const ROWS = (n: number) =>
  Array.from({ length: 3 }, (_, i) => `Örnek Firma ${n}-${i} | Açık | 2026-01-0${i + 1}`).join(
    "\n",
  );
const CONTEXT = "Örnek liste.xlsx > Sayfa 1 > Firma | Durum | Tarih";

let brain = "";
let otherBrain = "";
const rec: Record<string, string> = {};
const pas: Record<string, string> = {};

async function makeBrain(slug: string) {
  return (
    await asOwner<{ id: string }>(
      "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Şirket') returning id::text",
      [unique(slug)],
    )
  )[0]?.id as string;
}

async function makeRecord(brainId: string, key: string, level: number, area: string) {
  rec[key] = (
    await asOwner<{ id: string }>(
      `insert into record (brain_id, kind, origin, title, state, sha256, sensitivity, sorted_by) values ($1, 'file', 'upload', $2, 'read', $3, 1, 'rule') returning id::text`,
      [brainId, `Örnek ${key}`, unique("sha")],
      true,
    )
  )[0]?.id as string;
  await asOwner(
    `insert into claim (brain_id, kind, section_code, short, body, origin, record_id, state, sensitivity_stated)
     values ($1, 'fact', $2, 'Örnek olgu', 'Örnek olgu', 'hand', $3, 'live', $4)`,
    [brainId, area, rec[key], level > 1 ? level : null],
    true,
  );
}

async function addPassage(
  brainId: string,
  key: string,
  name: string,
  body: string,
  start: number,
  context: string | null = CONTEXT,
) {
  pas[name] = (
    await asOwner<{ id: string }>(
      `insert into passage (brain_id, record_id, body, start_char, end_char, sensitivity, context) values ($1, $2, $3, $4, $5, 1, $6) returning id::text`,
      [brainId, rec[key], body, start, start + body.length, context],
      true,
    )
  )[0]?.id as string;
}

beforeAll(async () => {
  brain = await makeBrain("p10");
  otherBrain = await makeBrain("p10b");
  await makeRecord(brain, "open", 1, "D");
  await makeRecord(brain, "secret", 4, "D");
  await makeRecord(brain, "otherArea", 1, "B");
  await makeRecord(brain, "noFact", 1, "D");
  await asOwner("delete from claim where record_id = $1", [rec.noFact], true);
  await makeRecord(otherBrain, "foreign", 1, "D");
  // The open record: three pieces of one table, one piece of another context, one plain passage.
  await addPassage(brain, "open", "a", ROWS(1), 0);
  await addPassage(brain, "open", "b", ROWS(2), 100);
  await addPassage(brain, "open", "c", ROWS(3), 200);
  await addPassage(brain, "open", "d", ROWS(4), 300);
  await addPassage(
    brain,
    "open",
    "otherContext",
    ROWS(5),
    400,
    "Örnek liste.xlsx > Sayfa 2 > Ad | Tutar",
  );
  await addPassage(brain, "open", "plain", "Düz metin, hiçbir hücre yok burada yazılı.", 500);
  await addPassage(brain, "open", "noContext", ROWS(6), 600, null);
  for (const key of ["secret", "otherArea", "noFact"]) {
    await addPassage(brain, key, `${key}1`, ROWS(7), 0);
    await addPassage(brain, key, `${key}2`, ROWS(8), 100);
  }
  await addPassage(otherBrain, "foreign", "f1", ROWS(9), 0);
  await addPassage(otherBrain, "foreign", "f2", ROWS(10), 100);
});

const view = { level: 2, sections: ["D"] };
const ids = (r: { id: string }[]) => r.map((x) => x.id);

describe("tablePieces", () => {
  it("returns the other pieces of the table, by place in the record, not the given ones", async () => {
    const r = await data.tablePieces(brain, view, [pas.a as string], 10);
    expect(ids(r)).toEqual([pas.b, pas.c, pas.d]);
  });
  it("follows the order of the given passages, then the place", async () => {
    const r = await data.tablePieces(brain, view, [pas.c as string, pas.a as string], 10);
    expect(ids(r)).toEqual([pas.b, pas.d]);
    const two = await data.tablePieces(brain, view, [pas.b as string], 10);
    expect(ids(two)).toEqual([pas.a, pas.c, pas.d]);
  });
  it("leaves out another context, a passage with no table rows and a passage with no context", async () => {
    const r = ids(await data.tablePieces(brain, view, [pas.a as string], 10));
    for (const x of ["otherContext", "plain", "noContext"]) expect(r).not.toContain(pas[x]);
  });
  it("respects the cap", async () => {
    expect(ids(await data.tablePieces(brain, view, [pas.a as string], 2))).toEqual([pas.b, pas.c]);
    expect(await data.tablePieces(brain, view, [pas.a as string], 0)).toEqual([]);
  });
  it("gives the anchors of the record, as a found passage does", async () => {
    const r = await data.tablePieces(brain, view, [pas.a as string], 1);
    expect(r[0]?.anchors).toHaveLength(1);
    expect(r[0]?.recordTitle).toBe("Örnek open");
  });
  it("gives nothing of a record above the asker's level, outside its areas, or with no fact", async () => {
    for (const key of ["secret", "otherArea", "noFact"]) {
      const r = await data.tablePieces(brain, view, [pas[`${key}1`] as string], 10);
      expect(r).toEqual([]);
    }
    // The level of the asker is what hides the secret record: at level 4 it comes back.
    const high = await data.tablePieces(
      brain,
      { level: 4, sections: ["D"] },
      [pas.secret1 as string],
      10,
    );
    expect(ids(high)).toEqual([pas.secret2]);
    const wide = await data.tablePieces(
      brain,
      { level: 2, sections: ["B"] },
      [pas.otherArea1 as string],
      10,
    );
    expect(ids(wide)).toEqual([pas.otherArea2]);
  });
  it("gives nothing from another Brain, whichever Brain the ids come from", async () => {
    expect(await data.tablePieces(brain, view, [pas.f1 as string], 10)).toEqual([]);
    expect(ids(await data.tablePieces(otherBrain, view, [pas.f1 as string], 10))).toEqual([pas.f2]);
  });
});
