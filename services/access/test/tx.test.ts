// One piece of work, with a fake connection: what it says to the database, and what happens to
// the connection when something goes wrong. The real database is in test/db/seal.test.ts.

import { describe, expect, it } from "vitest";
import { work } from "../src/data/tx.js";
import type { DbClient, DbPool } from "../src/platform/types.js";

function fakePool(fail: { on?: string; rollbackThrows?: boolean; commitTag?: string } = {}) {
  const said: string[] = [];
  const released: (boolean | undefined)[] = [];
  const client: DbClient = {
    async query<R>(sql: string) {
      said.push(sql);
      if (sql === "rollback" && fail.rollbackThrows) throw new Error("connection lost");
      if (fail.on && sql === fail.on) throw new Error(`failed: ${sql}`);
      const command = sql === "commit" ? (fail.commitTag ?? "COMMIT") : "SELECT";
      return { rows: [] as R[], rowCount: 0, command };
    },
    release(destroy?: boolean) {
      released.push(destroy);
    },
  };
  const pool: DbPool = { connect: async () => client };
  return { pool, said, released };
}

describe("work()", () => {
  it("begins at read committed, steps into hq_app, commits, gives the connection back", async () => {
    const f = fakePool();
    expect(await work(f.pool, async (tx) => (await tx.query("select 1")).length)).toBe(0);
    expect(f.said).toEqual([
      "begin isolation level read committed",
      "set local role hq_app",
      "select 1",
      "commit",
    ]);
    expect(f.released).toEqual([false]);
  });

  it("a failure rolls back, and the connection goes back to the pool", async () => {
    const f = fakePool({ on: "select 1" });
    await expect(work(f.pool, (tx) => tx.query("select 1"))).rejects.toThrow("failed: select 1");
    expect(f.said.at(-1)).toBe("rollback");
    expect(f.released).toEqual([false]);
  });

  it("when the rollback itself fails, the connection is closed, never reused", async () => {
    const f = fakePool({ on: "select 1", rollbackThrows: true });
    await expect(work(f.pool, (tx) => tx.query("select 1"))).rejects.toThrow("failed: select 1");
    expect(f.released).toEqual([true]);
  });

  it("a COMMIT that comes back as ROLLBACK is an error", async () => {
    const f = fakePool({ commitTag: "ROLLBACK" });
    await expect(work(f.pool, (tx) => tx.query("select 1"))).rejects.toThrow(
      /not committed: the database answered ROLLBACK/,
    );
  });
});
