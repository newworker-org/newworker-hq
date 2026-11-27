// The Brain seal, seen from the service's side: its own login, its own data module.
// A data function that runs without its Brain named reads nothing, and a Brain named for one
// piece of work is gone in the next one, also on the same connection.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { claimCounts, sectionCounts } from "../../src/data/brains.js";
import { inBrain, nameBrain, work } from "../../src/data/tx.js";
import { nodePool } from "../../src/platform/node.js";
import { ACCESS_URL, asOwner, unique, writeClaims } from "./support.js";

// One connection only, so every piece of work below reuses the same one.
const pool = nodePool(ACCESS_URL, () => {});
pool.options.max = 1;
let a: string;
let b: string;

async function newBrain(): Promise<string> {
  const slug = unique("ornek-seal");
  const rows = await asOwner<{ id: string }>(
    "insert into brain (kind, slug, name) values ('company', $1, $1) returning id",
    [slug],
  );
  return rows[0]?.id ?? "";
}

beforeAll(async () => {
  a = await newBrain();
  b = await newBrain();
  await writeClaims(a, [{ section: "B" }, { section: "B" }, { kind: "gap", section: "D" }]);
  await writeClaims(b, [{ section: "B" }, { section: "I" }]);
});
afterAll(() => pool.end());

describe("the seal, from the service's side", () => {
  it("the owner, past the seal, sees the claims this test wrote", async () => {
    const rows = await asOwner<{ brain_id: string; n: number }>(
      "select brain_id, count(*)::int as n from claim where brain_id = any($1) group by brain_id",
      [[a, b]],
      true,
    );
    expect(Object.fromEntries(rows.map((r) => [r.brain_id, r.n]))).toEqual({ [a]: 3, [b]: 2 });
  });

  it("a data function called without a Brain reads nothing", async () => {
    const got = await work(pool, async (tx) => ({
      counts: await claimCounts(tx, a),
      sections: await sectionCounts(tx, a, "company"),
      all: await tx.query<{ n: number }>("select count(*)::int as n from claim"),
    }));
    expect(got.counts).toEqual({ claims: 0, gaps: 0, newest: null });
    expect(got.sections.every((s) => s.claims === 0)).toBe(true);
    expect(got.sections.length).toBeGreaterThan(0);
    expect(got.all[0]?.n).toBe(0);
  });

  it("with Brain A named, a data function asking for Brain B reads nothing", async () => {
    const got = await work(pool, (tx) => inBrain(tx, a, () => claimCounts(tx, b)));
    expect(got).toEqual({ claims: 0, gaps: 0, newest: null });
  });

  it("with Brain A named, it reads A's claims and only those", async () => {
    const got = await work(pool, (tx) =>
      inBrain(tx, a, async () => ({
        counts: await claimCounts(tx, a),
        brains: await tx.query<{ brain_id: string }>("select distinct brain_id from claim"),
      })),
    );
    expect(got.counts).toMatchObject({ claims: 3, gaps: 1 });
    expect(got.brains).toEqual([{ brain_id: a }]);
  });

  it("after inBrain, the rest of the same transaction names no Brain", async () => {
    const after = await work(pool, async (tx) => {
      await inBrain(tx, a, () => claimCounts(tx, a));
      return tx.query<{ n: number }>("select count(*)::int as n from claim");
    });
    expect(after[0]?.n).toBe(0);
  });

  it("a Brain named in one piece of work is gone in the next, on the same connection", async () => {
    await work(pool, (tx) => nameBrain(tx, a));
    const next = await work(pool, async (tx) => ({
      brain: await tx.query<{ brain: string | null }>(
        "select current_setting('hq.brain', true) as brain",
      ),
      n: await tx.query<{ n: number }>("select count(*)::int as n from claim"),
    }));
    expect(next.brain[0]?.brain ?? "").toBe("");
    expect(next.n[0]?.n).toBe(0);
  });

  it("the role lasts one transaction too: outside one, the login itself may read nothing", async () => {
    await work(pool, (tx) => nameBrain(tx, a));
    const client = await pool.connect();
    try {
      const who = await client.query<{ who: string; login: string }>(
        "select current_user::text as who, session_user::text as login",
      );
      expect(who.rows[0]).toEqual({ who: "hq_access", login: "hq_access" });
      await expect(client.query("select count(*) from claim")).rejects.toMatchObject({
        code: "42501",
      });
      await expect(client.query("select count(*) from brain")).rejects.toMatchObject({
        code: "42501",
      });
    } finally {
      client.release();
    }
  });

  it("a claim cannot be written into Brain B while Brain A is named", async () => {
    await expect(
      work(pool, (tx) =>
        inBrain(tx, a, () =>
          tx.query(
            `insert into claim (brain_id, kind, section_code, short, body, origin)
             values ($1, 'fact', 'B', 'Örnek', 'Örnek cümle.', 'hand')`,
            [b],
          ),
        ),
      ),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("a failure caught inside a piece of work still fails it: COMMIT came back as ROLLBACK", async () => {
    const mark = unique("ornek-audit");
    await expect(
      work(pool, async (tx) => {
        await tx.query("insert into audit (action, object) values ('ornek.test', $1)", [mark]);
        await tx.query("select no_such_function()").catch(() => undefined);
        return "looks fine";
      }),
    ).rejects.toThrow(/not committed: the database answered ROLLBACK/);
    expect(await asOwner("select 1 from audit where object = $1", [mark])).toHaveLength(0);
    const n = await work(pool, (tx) => tx.query<{ n: number }>("select 1 as n"));
    expect(n).toEqual([{ n: 1 }]);
  });

  it("a piece of work that fails is rolled back, and the connection is fine after", async () => {
    await expect(
      work(pool, async (tx) => {
        await nameBrain(tx, a);
        await tx.query("select no_such_function()");
      }),
    ).rejects.toThrow();
    const n = await work(pool, (tx) =>
      tx.query<{ n: number }>("select count(*)::int as n from claim"),
    );
    expect(n[0]?.n).toBe(0);
  });
});
