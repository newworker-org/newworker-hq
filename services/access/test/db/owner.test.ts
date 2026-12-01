// O1: the finder's write and the lift, against a real database. Made-up "Örnek" data.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Fused } from "../../src/data/fuse.js";
import { recordsForOwner, writeOwners } from "../../src/data/owner.js";
import { ownerLifted } from "../../src/data/passages.js";
import { inBrain, work } from "../../src/data/tx.js";
import { nodePool } from "../../src/platform/node.js";
import { fillOwners } from "../../src/work/owner-fill.js";
import { ACCESS_URL, asOwner, unique } from "./support.js";

describe("whose paper it is (O1)", () => {
  let pool: ReturnType<typeof nodePool>;
  let brain = "";
  const passages: Record<string, string> = {};
  const records: Record<string, string> = {};

  const add = async (key: string, title: string, body: string) => {
    const rec = (
      await asOwner<{ id: string }>(
        `insert into record (brain_id, kind, origin, title, state, sensitivity, sha256, meta)
         values ($1, 'note', 'typed', $2, 'parsed', 1, $3, '{"author":"x"}') returning id::text`,
        [brain, title, unique("sha")],
        true,
      )
    )[0]?.id as string;
    records[key] = rec;
    passages[key] = (
      await asOwner<{ id: string }>(
        "insert into passage (record_id, brain_id, body, sensitivity) values ($1, $2, $3, 1) returning id::text",
        [rec, brain, body],
        true,
      )
    )[0]?.id as string;
  };

  beforeAll(async () => {
    pool = nodePool(ACCESS_URL, () => {});
    brain = (
      await asOwner<{ id: string }>(
        "insert into brain (kind, slug, name, state) values ('company', $1, 'Örnek Kavak Yazılım A.Ş.', 'customer') returning id::text",
        [unique("ornek-owner")],
      )
    )[0]?.id as string;
    await add("own", "Teklif", "Örnek Kavak Yazılım A.Ş.\nFiyat teklifi metni.");
    await add("other", "Teklif", "Örnek Çınar Lojistik A.Ş.\nFiyat teklifi metni.");
    await add("none", "Notlar", "Toplantı notları.");
  }, 60_000);
  afterAll(() => pool?.end());

  const finder = () =>
    fillOwners({
      data: {
        recordsForOwner: (b, o) => work(pool, (tx) => recordsForOwner(tx, b, o)),
        writeOwners: (b, rows) => work(pool, (tx) => writeOwners(tx, b, rows)),
      },
      brainId: brain,
      again: false,
      hideTitle: false,
      say: () => {},
    });
  const list = (): Fused[] =>
    ["other", "none", "own"].map((k, i) => ({
      id: passages[k] as string,
      via: "words" as const,
      score: 1 / (20 + i + 1),
    }));

  it("writes the owner, keeps the other meta keys, and does not redo a record it has done", async () => {
    expect((await finder()).records).toBe(3);
    const row = await asOwner<{
      meta: { author: string; owner: { names: string[]; build: string } };
    }>("select meta from record where id = $1", [records.own], true);
    // The owner sees a sealed table only with all_brains on: an empty read must fail here, not slide past "?.".
    expect(row).toHaveLength(1);
    expect(row[0]?.meta.author).toBe("x");
    expect(row[0]?.meta.owner.names).toEqual(["Örnek Kavak Yazılım A.Ş."]);
    expect(row[0]?.meta.owner.build).toBe("owner-1");
    expect((await finder()).records).toBe(0);
  });

  it("a changed file (another sha256) is found again", async () => {
    await asOwner(
      "update record set sha256 = $2 where id = $1",
      [records.none, unique("sha")],
      true,
    );
    expect((await finder()).records).toBe(1);
  });

  it("the lift puts our paper first for a question that names nobody; b 0 changes nothing", async () => {
    const lifted = await work(pool, (tx) =>
      inBrain(tx, brain, () =>
        ownerLifted(tx, brain, list(), { question: "iade kuralı nedir?", b: 0.1 }),
      ),
    );
    expect(lifted.map((f) => f.id)).toEqual([passages.own, passages.none, passages.other]);
    const off = await work(pool, (tx) =>
      inBrain(tx, brain, () =>
        ownerLifted(tx, brain, list(), { question: "iade kuralı nedir?", b: 0 }),
      ),
    );
    expect(off.map((f) => f.id)).toEqual(list().map((f) => f.id));
  });

  it("a question that names another firm lifts that firm's paper", async () => {
    const lifted = await work(pool, (tx) =>
      inBrain(tx, brain, () =>
        ownerLifted(tx, brain, list(), { question: "Örnek Çınar Lojistik iade kuralı", b: 0.1 }),
      ),
    );
    expect(lifted[0]?.id).toBe(passages.other);
  });

  it("a target Brain does not lean", async () => {
    await asOwner("update brain set state = 'target' where id = $1", [brain], true);
    const same = await work(pool, (tx) =>
      inBrain(tx, brain, () => ownerLifted(tx, brain, list(), { question: "iade kuralı", b: 0.1 })),
    );
    expect(same.map((f) => f.id)).toEqual(list().map((f) => f.id));
  });
});
