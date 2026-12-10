// One piece of work is one transaction (docs/contracts/data.md, "For the developer").
// It begins at "read committed", steps into hq_app for this transaction only, and names a Brain
// for this transaction only when it reads or writes knowledge. Nothing here lasts longer than
// the transaction: the connection goes back to a pool and the next request may get it.

import type { DbPool } from "../platform/types.js";

/** A query inside one piece of work. Values go as parameters, never into the text. */
export interface Tx {
  query<R = Record<string, unknown>>(sql: string, values?: unknown[]): Promise<R[]>;
}

/**
 * The longest that work which has sent nothing yet waits for a free connection from the pool.
 * Past it the work is not done (PoolWaitEnded). Without it, a pool whose connections all hang
 * would make every call wait for good.
 */
export const POOL_WAIT_MS = 10_000;

/** A wait for a free connection from the pool that ran out. Nothing of the work was done. */
export class PoolWaitEnded extends Error {
  constructor(readonly waitMs: number) {
    super(`no connection to the database was free for more than ${waitMs / 1000} seconds`);
  }
}

/**
 * A connection from the pool. With "waitMs", the wait for it ends there (PoolWaitEnded), and
 * a connection that comes later goes straight back to the pool, unused.
 */
async function connect(pool: DbPool, waitMs?: number) {
  if (waitMs === undefined) return pool.connect();
  const coming = pool.connect();
  let late = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      coming,
      new Promise<never>((_, fail) => {
        timer = setTimeout(() => {
          late = true;
          fail(new PoolWaitEnded(waitMs));
        }, waitMs);
      }),
    ]);
  } catch (cause) {
    if (late)
      coming.then(
        (c) => c.release(),
        () => {},
      );
    throw cause;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Runs "work" in one transaction as hq_app. Commits when it returns, rolls back when it throws.
 * The isolation level is said out loud, so a default changed on the server cannot raise it.
 * Never a higher level: data.md says why, and test/sql-forms.test.ts checks it.
 *
 * "waitMs" ends the wait for a free connection, for work that may give up before it starts
 * (PoolWaitEnded). Without it the work waits as long as it takes.
 */
export async function work<T>(
  pool: DbPool,
  run: (tx: Tx) => Promise<T>,
  waitMs?: number,
): Promise<T> {
  const client = await connect(pool, waitMs);
  let broken = false;
  try {
    await client.query("begin isolation level read committed");
    await client.query("set local role hq_app");
    const tx: Tx = {
      query: async <R>(sql: string, values?: unknown[]) =>
        (await client.query<R>(sql, values)).rows,
    };
    const result = await run(tx);
    // A transaction in which a statement failed cannot commit: PostgreSQL answers "commit" with
    // ROLLBACK and no error. That happens when a failure was caught and not passed on.
    const done = await client.query("commit");
    if (done.command !== "COMMIT") {
      throw new Error(`The transaction was not committed: the database answered ${done.command}.`);
    }
    return result;
  } catch (cause) {
    try {
      await client.query("rollback");
    } catch {
      broken = true; // the connection is in an unknown state: close it rather than reuse it
    }
    throw cause;
  } finally {
    client.release(broken);
  }
}

/**
 * The same piece of work, run again from its first statement when the database ended it for a deadlock (40P01) or a
 * serialization failure (40001): data.md, "Levels". Never the last statement alone. Other errors pass on. After
 * "tries" runs the last error passes on.
 */
export async function workAgain<T>(
  pool: DbPool,
  run: (tx: Tx) => Promise<T>,
  tries = 3,
): Promise<T> {
  for (let n = 1; ; n++) {
    try {
      return await work(pool, run);
    } catch (cause) {
      const code = (cause as { code?: string } | null)?.code;
      if ((code === "40P01" || code === "40001") && n < tries) continue;
      throw cause;
    }
  }
}

/**
 * Reads the server's catalog about the login itself, in a read-only transaction that steps into
 * no role: the question is what the login could do, before it picks hq_app. It touches no table
 * of ours. Only checkLogin and connectionRoom use it.
 */
export async function asLogin<T>(pool: DbPool, run: (tx: Tx) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  let broken = false;
  try {
    await client.query("begin isolation level read committed read only");
    return await run({
      query: async <R>(sql: string, values?: unknown[]) =>
        (await client.query<R>(sql, values)).rows,
    });
  } finally {
    try {
      await client.query("rollback");
    } catch {
      broken = true;
    }
    client.release(broken);
  }
}

/**
 * Names the Brain for the rest of this transaction. The seal in the database lets hq_app see
 * only this Brain's knowledge rows. Naming another Brain later in the same transaction replaces
 * it: the rules ask for the Brain again in every statement.
 */
export async function nameBrain(tx: Tx, brainId: string): Promise<void> {
  // Another Brain named inside an inBrain: the inner inBrain calls must name their own again.
  if (named.has(tx) && named.get(tx) !== brainId) named.delete(tx);
  await tx.query("select set_config('hq.brain', $1, true)", [brainId]);
}

/**
 * Runs "read" with this Brain named, then names no Brain again. So a later statement in the same
 * transaction that forgets its Brain reads nothing, not the last Brain's rows.
 * Every knowledge read in this module goes through here.
 */
export async function inBrain<T>(tx: Tx, brainId: string, read: () => Promise<T>): Promise<T> {
  // Ingest speed (thread M): inside an inBrain of the same Brain in the same transaction, the Brain is named already
  // and the outer one names none again when it ends. Two statements a call saved; nothing else changes.
  if (named.get(tx) === brainId) return read();
  await nameBrain(tx, brainId);
  named.set(tx, brainId);
  try {
    const result = await read();
    await tx.query("select set_config('hq.brain', '', true)");
    return result;
  } finally {
    named.delete(tx);
  }
}

/** The Brain an inBrain of this transaction has named and not yet let go, if any (ingest speed, thread M). */
const named = new WeakMap<Tx, string>();
