// Task S20 (m3): the passage just before and just after a passage, in the database. Same Brain, same record, by
// (start_char, id); a neighbour the asker may not see is dropped, never skipped over (a passage's level is its record's). Made-up "Örnek" text only.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createData } from "../../src/data/index.js";
import { nodePool } from "../../src/platform/node.js";
import { ACCESS_URL, asOwner, unique } from "./support.js";

const pool = nodePool(ACCESS_URL, () => {});
const data = createData(pool);
afterAll(() => pool.end());

let brain = "";
const rec: Record<string, string> = {};
const pas: Record<string, string> = {};

async function makeRecord(key: string, area: string, stated: number | null = null) {
  rec[key] = (
    await asOwner<{ id: string }>(
      `insert into record (brain_id, kind, origin, title, state, sha256, sensitivity, sorted_by) values ($1, 'file', 'upload', $2, 'read', $3, 1, 'rule') returning id::text`,
      [brain, `Örnek ${key}`, unique("sha")],
      true,
    )
  )[0]?.id as string;
  await asOwner(
    `insert into claim (brain_id, kind, section_code, short, body, origin, record_id, state, sensitivity_stated)
     values ($1, 'fact', $2, 'Örnek olgu', 'Örnek olgu', 'hand', $3, 'live', $4)`,
    [brain, area, rec[key], stated],
    true,
  );
}
async function add(key: string, name: string, start: number) {
  const body = `Örnek ${name} metni.`;
  pas[name] = (
    await asOwner<{ id: string }>(
      `insert into passage (brain_id, record_id, body, start_char, end_char, sensitivity) values ($1, $2, $3, $4, $5, $6) returning id::text`,
      [brain, rec[key], body, start, start + body.length, 1],
      true,
    )
  )[0]?.id as string;
}

beforeAll(async () => {
  brain = (
    await asOwner<{ id: string }>(
      "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Şirket') returning id::text",
      [unique("s20")],
    )
  )[0]?.id as string;
  await makeRecord("one", "D");
  await makeRecord("two", "D");
  await makeRecord("secret", "D", 4);
  await add("secret", "s1", 0);
  await add("secret", "s2", 100);
  // Inserted out of order on purpose: the place in the file decides, not the id or the time.
  await add("one", "c", 200);
  await add("one", "a", 0);
  await add("one", "b", 100);
  await add("one", "d", 400);
  await add("two", "x", 0);
  await add("two", "y", 100);
});

const view = { level: 2, sections: ["D"] };
const pair = (r: { of: string; side: string; passage: { id: string } }[]) =>
  r
    .map(
      (x) =>
        `${x.of === pas.a ? "a" : x.of === pas.b ? "b" : x.of === pas.c ? "c" : x.of === pas.x ? "x" : "?"}:${x.side}:${x.passage.id}`,
    )
    .sort();

describe("passageNeighbours", () => {
  it("gives the passage before and after, by place in the record", async () => {
    const r = await data.passageNeighbours(brain, view, [pas.b as string]);
    expect(pair(r)).toEqual([`b:after:${pas.c}`, `b:before:${pas.a}`].sort());
  });
  it("the first has none before it, and stays in its own record", async () => {
    const r = await data.passageNeighbours(brain, view, [pas.a as string, pas.x as string]);
    expect(pair(r)).toEqual([`a:after:${pas.b}`, `x:after:${pas.y}`].sort());
  });
  it("the last has none after it", async () => {
    const r = await data.passageNeighbours(brain, view, [pas.d as string]);
    expect(pair(r)).toEqual([`?:before:${pas.c}`]);
  });
  it("gives nothing of a record above the asker's level, and gives it at that level", async () => {
    expect(await data.passageNeighbours(brain, view, [pas.s1 as string])).toEqual([]);
    const high = await data.passageNeighbours(brain, { level: 4, sections: ["D"] }, [
      pas.s1 as string,
    ]);
    expect(high.map((x) => x.passage.id)).toEqual([pas.s2]);
  });
  it("gives the text and anchors of the neighbour, and nothing for no ids", async () => {
    const r = await data.passageNeighbours(brain, view, [pas.a as string]);
    expect(r[0]?.passage.body).toContain("Örnek b");
    expect(r[0]?.passage.anchors).toHaveLength(1);
    expect(await data.passageNeighbours(brain, view, [])).toEqual([]);
  });
});
