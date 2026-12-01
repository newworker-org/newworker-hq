// M11: the passage search reads the word table (migration 0011), and the database keeps that table with the text.
// The seal of the table is in db/probes/seal.sql (p170 to p184). Made-up "Örnek" text only.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createData, type Data } from "../../src/data/index.js";
import { createLoadTestData } from "../../src/data/load-test.js";
import { nodePool } from "../../src/platform/node.js";
import { ACCESS_URL, asOwner, unique } from "./support.js";

describe("the word table of the passages", () => {
  let data: Data;
  let pool: ReturnType<typeof nodePool>;
  let brain = "";
  let record = "";
  let passage = "";
  const asker = { level: 4, sections: ["B"] };
  const owner = async <R extends Record<string, unknown>>(sql: string, values: unknown[]) =>
    asOwner<R>(sql, values, true);
  const found = async (words: string[], cutTo?: number) => {
    const lists = await data.passageLists(brain, asker, { words, ...(cutTo ? { cutTo } : {}) });
    return (cutTo ? lists.cut : lists.words).map((p) => p.id);
  };
  const rowsOf = async (id: string) =>
    (
      await owner<{ n: number }>(
        "select count(*)::int as n from passage_word where passage_id = $1",
        [id],
      )
    )[0]?.n;

  beforeAll(async () => {
    pool = nodePool(ACCESS_URL, () => {});
    data = createData(pool);
    brain = (
      await owner<{ id: string }>(
        "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Kelime') returning id::text",
        [unique("ornek-words")],
      )
    )[0]?.id as string;
    record = (
      await owner<{ id: string }>(
        `insert into record (brain_id, kind, origin, title, state, sensitivity)
         values ($1,'note','typed','Örnek belge','parsed',1) returning id::text`,
        [brain],
      )
    )[0]?.id as string;
    await owner(
      `insert into claim (brain_id, kind, section_code, short, body, origin, record_id)
       values ($1,'fact','B','Örnek','Örnek bilgi.','hand',$2)`,
      [brain, record],
    );
  });
  afterAll(() => pool?.end());

  it("a new passage is found by its words at once, and by its new words after its text changes", async () => {
    passage = (
      await owner<{ id: string }>(
        `insert into passage (record_id, body, sensitivity) values ($1, 'Örnek çalışma raporu hazır.', 1)
         returning id::text`,
        [record],
      )
    )[0]?.id as string;
    expect(await found(["çalışma"])).toEqual([passage]);
    expect(await found(["calisma"])).toEqual([passage]); // the plain-letter list
    await owner("update passage set body = 'Örnek bambaşka bir metin.' where id = $1", [passage]);
    expect(await found(["çalışma"])).toEqual([]);
    expect(await found(["bambaşka"])).toEqual([passage]);
  });

  it("the search reads the table: a passage whose rows are gone is not found by its words", async () => {
    expect(await rowsOf(passage)).toBeGreaterThan(0);
    await owner("delete from passage_word where passage_id = $1", [passage]);
    expect(await found(["bambaşka"])).toEqual([]);
    // The cut words still read the stored lists of the passage, as before (the measure's retest).
    expect(await found(["bambaşka"], 5)).toEqual([passage]);
    // Writing the same text again does not bring the rows back; a new text does.
    await owner("update passage set body = body where id = $1", [passage]);
    expect(await rowsOf(passage)).toBe(0);
    await owner("update passage set body = 'Örnek bambaşka bir metin, yeniden.' where id = $1", [
      passage,
    ]);
    expect(await found(["bambaşka"])).toEqual([passage]);
  });

  it("a deleted passage takes its words with it", async () => {
    expect(await rowsOf(passage)).toBeGreaterThan(0);
    await owner("delete from passage where id = $1", [passage]);
    expect(await rowsOf(passage)).toBe(0);
  });

  it("the load test times the word table's statement as the word lists, not as the mix", async () => {
    const id = (
      await owner<{ id: string }>(
        `insert into passage (record_id, body, sensitivity) values ($1, 'Örnek zamanlama metni.', 1)
         returning id::text`,
        [record],
      )
    )[0]?.id as string;
    const got = await createLoadTestData(pool).findPParts(
      brain,
      asker,
      { words: ["zamanlama"] },
      30_000,
    );
    expect(got.over).toBe(false);
    expect(got.passages.map((p) => p.id)).toContain(id);
    expect(got.words).toBeGreaterThan(0);
  });
});
