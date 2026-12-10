// The house beat and the alarm log (0036, src/data/house.ts) against a real database, signed in as hq_access.
// house_beat and alarm are one table for the whole database, and other test files run at the same moment: checks here
// look at what this file wrote. Only the health check in production writes alarms, and no test runs in production.

import { describe, expect, it } from "vitest";
import { houseFacts, keepAlarmLog, writeLoopBeat } from "../../src/data/house.js";
import { createData } from "../../src/data/index.js";
import { nodePool } from "../../src/platform/node.js";
import { ACCESS_URL, asOwner } from "./support.js";

const pool = nodePool(ACCESS_URL, () => {});
const data = createData(pool);

/** One piece of work as hq_app, the way the data module does it. */
async function asApp<T>(
  fn: (tx: { query: <R>(sql: string, values?: unknown[]) => Promise<R[]> }) => Promise<T>,
  keep = true,
) {
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query("set local role hq_app");
    const out = await fn({
      query: async <R>(sql: string, values?: unknown[]) =>
        (await client.query<R>(sql, values)).rows,
    });
    await client.query(keep ? "commit" : "rollback");
    return out;
  } catch (e) {
    await client.query("rollback");
    throw e;
  } finally {
    client.release();
  }
}

const openRows = (code: string) =>
  asOwner<{ seen: number }>("select seen from alarm where code = $1 and closed_at is null", [code]);

describe("the house beat", () => {
  it("every tick writes the loop's beat; a tick that took a task also its took time, and an idle one keeps it", async () => {
    await data.writeLoopBeat(true);
    const first = await asOwner<{ took: Date }>(
      "select took_at as took from house_beat where part = 'loop'",
    );
    await data.writeLoopBeat(false);
    const after = await asOwner<{ took: Date; fresh: boolean }>(
      "select took_at as took, at > now() - interval '5 seconds' as fresh from house_beat where part = 'loop'",
    );
    expect(after[0]?.fresh).toBe(true);
    expect(after[0]?.took?.getTime()).toBeGreaterThanOrEqual(
      first[0]?.took?.getTime() ?? Number.NaN,
    );
  });

  it("the facts read the beats' ages by the database's clock", async () => {
    await asApp((tx) => writeLoopBeat(tx, false));
    const f = await asApp((tx) => houseFacts(tx));
    expect(f.loopBeatSeconds).not.toBeNull();
    expect(f.loopBeatSeconds).toBeLessThan(5);
    expect(f.due.loop).toBeGreaterThanOrEqual(f.due.loopNoCard);
  });
});

describe("the alarm log", () => {
  it("opens an alarm once, sees it again while it holds, closes it when it is gone, and opens a new row next time", async () => {
    // One transaction, rolled back: a health check of another test file waits for it and cannot change what it sees.
    await asApp(async (tx) => {
      const open = async (code: string) =>
        (
          await tx.query<{ seen: number }>(
            "select seen from alarm where code = $1 and closed_at is null",
            [code],
          )
        ).map((r) => r.seen);
      await keepAlarmLog(tx, []);
      await keepAlarmLog(tx, ["work_untaken"]);
      expect(await open("work_untaken")).toEqual([1]);
      await keepAlarmLog(tx, ["work_untaken", "loop_silent"]);
      expect(await open("work_untaken")).toEqual([2]);
      expect(await open("loop_silent")).toEqual([1]);
      await keepAlarmLog(tx, []);
      expect(await open("work_untaken")).toEqual([]);
      expect(await open("loop_silent")).toEqual([]);
      await keepAlarmLog(tx, ["work_untaken"]);
      // Rows this transaction opened carry its own now(): another writer's rows never do.
      const mine = await tx.query<{ n: number }>(
        "select count(*)::int as n from alarm where code = 'work_untaken' and opened_at = now()",
      );
      expect(mine[0]?.n).toBe(2);
    }, false);
  });

  it("two checks at once open one row", async () => {
    try {
      await Promise.all([1, 2, 3].map(() => asApp((tx) => keepAlarmLog(tx, ["reader_silent"]))));
      expect((await openRows("reader_silent")).length).toBe(1);
    } finally {
      await asOwner(
        "update alarm set closed_at = greatest(now(), last_seen_at) where code = 'reader_silent' and closed_at is null",
      );
    }
  });

  it("the health check outside production reads the database and judges nothing", async () => {
    expect(await data.houseCheck(false)).toEqual({ ok: true, alarms: [] });
  });
});
