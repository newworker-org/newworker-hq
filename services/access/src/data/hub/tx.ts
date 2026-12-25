// The door of the hub: the only SQL a customer's request in the hub runs (docs/contracts/data.md, "The hub").
//
//   - It signs in as hq_customer (HUB_DATABASE_URL), a pool of its own, never as hq_access.
//   - A piece of work is one transaction that steps into hq_hub for this transaction only and names ONE thing: the
//     sign-in session. Which company that is, the database reads from the person's open access. No function in this
//     folder takes a customer's id, so no route can hand one in.
//   - Our own side reads with the same functions through a door of its own (ours/tx.ts). `side` says whose door it is: a
//     function asks for it only where the two read something else. What the customer may not see (a removed row, a note
//     that is not shared) is left out in the words of each query too, because the rules of the rows hide it from hq_hub
//     and not from us.
//   - What is ours (a draft, a cost, a case, the log) stays out of reach: hq_hub has no right on it.

import type { DbPool } from "../../platform/types.js";
import type { Tx } from "../tx.js";

/** A piece of work inside one customer's hub, through the customer's door or through ours. */
export type HubTx = Tx & { readonly side: "theirs" | "ours" };

/** This sign-in has no right to the hub (any more). Nothing was read or written. */
export class NotOpen extends Error {
  readonly code = "not_open";
  constructor() {
    super("The hub is not open to this sign-in.");
  }
}

/** Runs "run" in one transaction for the customer's person of this session. Commits when it returns, else rolls back. */
export async function hubWork<T>(
  pool: DbPool,
  sessionId: string,
  run: (tx: HubTx) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  let broken = false;
  try {
    await client.query("begin isolation level read committed");
    await client.query("set local role hq_hub");
    // No JIT: compiling a query that runs for milliseconds costs seconds. And no statement of a customer's request
    // holds the database for long, nor waits long for a row another one holds.
    await client.query(
      `select set_config('hq.session', $1, true), set_config('jit', 'off', true),
              set_config('statement_timeout', '5s', true), set_config('lock_timeout', '3s', true)`,
      [sessionId],
    );
    const tx: HubTx = {
      side: "theirs",
      query: async <R>(sql: string, values?: unknown[]) =>
        (await client.query<R>(sql, values)).rows,
    };
    // The row rules show this one row, and only to a sign-in with the right to the hub. From here on "today" and the
    // hours of every answer are the customer's.
    const open = await tx.query("select set_config('timezone', c.time_zone, true) from customer c");
    if (open.length === 0) throw new NotOpen();
    const result = await run(tx);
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

/** The product of a row "p" as a part of an answer. */
export const PRODUCT = `case when p.id is not null then json_build_object('id', p.id, 'product', p.product, 'line', p.line) end as product`;

/**
 * The rows of a query as JSON: days as "2026-12-25", moments with the customer's own hours ("2026-12-25T09:00:00+03:00"),
 * numbers as numbers. `sql` is a text of this folder's own; values go as parameters.
 */
export async function rowsOf<R>(tx: Tx, sql: string, values: unknown[] = []): Promise<R[]> {
  const found = await tx.query<{ rows: R[] }>(
    `select coalesce(json_agg(x), '[]') as rows from (${sql}) x`,
    values,
  );
  return found[0]?.rows ?? [];
}
