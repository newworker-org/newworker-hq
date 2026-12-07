// Review L1, finding 1: two Readers of one Brain run at once now (src/work/pool.ts), and both may ask for the same
// new thing in the same moment. findOrMakeThing takes a lock on the Brain and the name, so the look and the insert
// are one step: the second waits for the first to commit, then finds its thing. One thing per name.
//
// The first maker keeps its transaction open after it made the thing, while the second starts. Without the lock the
// second sees no thing (the first is not committed) and writes its own: two ids.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { findOrMakeThing } from "../../src/data/reading.js";
import { work } from "../../src/data/tx.js";
import { nodePool } from "../../src/platform/node.js";
import { ACCESS_URL, asOwner, unique } from "./support.js";

describe("two makers of one new thing at once (review L1, finding 1)", () => {
  let pool: ReturnType<typeof nodePool>;
  let brain: string;

  beforeAll(async () => {
    pool = nodePool(ACCESS_URL, () => {}, { max: 4 });
    brain =
      (
        await asOwner<{ id: string }>(
          "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Şirket') returning id",
          [unique("ornek-thing-race")],
        )
      )[0]?.id ?? "";
  });
  afterAll(async () => {
    await pool.end();
  });

  it("gives one thing, and the second maker waits for the first", async () => {
    const name = `Örnek Ltd ${unique("x")}`;
    const input = { name, kind: "org", section: "B" };
    let made!: () => void;
    const firstMade = new Promise<void>((r) => {
      made = r;
    });
    let open!: () => void;
    const letGo = new Promise<void>((r) => {
      open = r;
    });
    const first = work(pool, async (tx) => {
      const id = await findOrMakeThing(tx, brain, input);
      made();
      await letGo; // still not committed
      return id;
    });
    await firstMade;
    let secondDone = false;
    const second = work(pool, (tx) => findOrMakeThing(tx, brain, { ...input })).then((id) => {
      secondDone = true;
      return id;
    });
    await new Promise((r) => setTimeout(r, 300));
    // The second is held at the lock while the first is open.
    expect(secondDone).toBe(false);
    open();
    const [a, b] = await Promise.all([first, second]);
    expect(b).toBe(a);
    const rows = await asOwner<{ n: number }>(
      "select count(*)::int as n from thing where brain_id = $1 and name = $2",
      [brain, name],
      true,
    );
    expect(rows[0]?.n).toBe(1);
  });

  it("does not hold a maker of another name, nor the same name in another Brain", async () => {
    const other =
      (
        await asOwner<{ id: string }>(
          "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Holding') returning id",
          [unique("ornek-thing-race")],
        )
      )[0]?.id ?? "";
    const name = `Örnek Ltd ${unique("y")}`;
    let open!: () => void;
    const letGo = new Promise<void>((r) => {
      open = r;
    });
    let made!: () => void;
    const firstMade = new Promise<void>((r) => {
      made = r;
    });
    const first = work(pool, async (tx) => {
      const id = await findOrMakeThing(tx, brain, { name, kind: "org", section: "B" });
      made();
      await letGo;
      return id;
    });
    await firstMade;
    // Neither waits for the open first one.
    const elsewhere = await work(pool, (tx) =>
      findOrMakeThing(tx, other, { name, kind: "org", section: "B" }),
    );
    const another = await work(pool, (tx) =>
      findOrMakeThing(tx, brain, { name: `${name} Başka`, kind: "org", section: "B" }),
    );
    open();
    const a = await first;
    expect(new Set([a, elsewhere, another]).size).toBe(3);
  });
});
