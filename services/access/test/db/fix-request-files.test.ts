// Review SW6, 8: a Düzeltici request (the note a change set was made from) is not one of a Brain's files. The
// only reader that lists a batch's files on screen (data/records.ts batchFiles) leaves it out. The other record
// readers the review named (data/knowledge.ts, data/search.ts, data/file-actions.ts) read one record by its id or
// web records by address, and list no files.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createData, type Data } from "../../src/data/index.js";
import { nodePool } from "../../src/platform/node.js";
import { ACCESS_URL, asOwner, unique } from "./support.js";

describe("a fix request among a batch's files", () => {
  let pool: ReturnType<typeof nodePool>;
  let data: Data;
  beforeAll(() => {
    pool = nodePool(ACCESS_URL, () => {});
    data = createData(pool);
  });
  afterAll(() => pool.end());

  it("is not listed; the batch's real file is", async () => {
    const brain = (
      await asOwner<{ id: string }>(
        "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Şirket') returning id::text",
        [unique("ornek-fixfiles")],
      )
    )[0]?.id as string;
    const batch = (
      await asOwner<{ id: string }>(
        "insert into batch (id, brain_id) values (gen_random_uuid(), $1) returning id::text",
        [brain],
        true,
      )
    )[0]?.id as string;
    const record = async (title: string) =>
      (
        await asOwner<{ id: string }>(
          `insert into record (brain_id, kind, origin, title, sensitivity, batch_id)
           values ($1, 'note', 'typed', $2, 1, $3) returning id::text`,
          [brain, title, batch],
          true,
        )
      )[0]?.id as string;
    const file = await record("Örnek fatura");
    const note = await record("Örnek düzeltme isteği");
    const me = (
      await asOwner<{ id: string }>(
        "insert into person (email, name, role) values ($1, 'Örnek Kişi', 'founder') returning id::text",
        [`${unique("ornek")}@example.com`],
      )
    )[0]?.id as string;
    await asOwner(
      `insert into change_set (brain_id, kind, state, instruction_record_id, lines, made_by)
       values ($1, 'fix', 'proposed', $2, 0, $3)`,
      [brain, note, me],
      true,
    );
    const listed = await data.batchFiles(brain, batch);
    expect(listed.map((f) => f.id)).toEqual([file]);
  });
});
