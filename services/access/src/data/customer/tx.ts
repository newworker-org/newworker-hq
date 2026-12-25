// The one place that names a customer to the database (docs/contracts/data.md, "A customer and its cases").
//
// A customer's rows are sealed like a Brain's: the transaction names one customer, and hq_app sees and writes that
// customer's rows only. The transaction also says who writes. The database puts that on every row with its own clock,
// and refuses a row when nobody was named. Both are set for one transaction only (see ../tx.ts).

import type { DbPool } from "../../platform/types.js";
import { type Tx, work, workAgain } from "../tx.js";

/** A piece of work inside one customer. */
export interface CustomerTx extends Tx {
  readonly customerId: string;
  /** From here on, this one writes: a rule, after the agent or person whose work it follows. */
  as(who: string): Promise<void>;
}

/** Something a person or an agent asked for that is not done, in words for them. Nothing was saved. */
export class Refused extends Error {
  constructor(readonly lines: string[]) {
    super(lines.join("\n"));
  }
}
export const refuse = (...lines: string[]): never => {
  throw new Refused(lines);
};

/**
 * Runs "run" in one transaction with this customer named, and "who" as the one who writes ("ours:<id>", "theirs:<id>",
 * "agent:<key>", "rule:<key>"). For a read "who" is null: then the database refuses every write. "waitMs" ends the wait
 * for a free connection, as in work().
 */
export function inCustomer<T>(
  pool: DbPool,
  customerId: string,
  who: string | null,
  run: (tx: CustomerTx) => Promise<T>,
  waitMs?: number,
): Promise<T> {
  const inside = async (tx: Tx) => {
    const as = async (name: string) => {
      await tx.query("select set_config('hq.customer_who', $1, true)", [name]);
    };
    await tx.query("select set_config('hq.customer', $1, true)", [customerId]);
    await as(who ?? "");
    return run({ query: (sql, values) => tx.query(sql, values), customerId, as });
  };
  return workAgain(pool, inside, 3, waitMs);
}

/** Runs "run" in one transaction with "who" as the one who writes, for a row that belongs to no customer. */
export function asWriter<T>(pool: DbPool, who: string, run: (tx: Tx) => Promise<T>): Promise<T> {
  return workAgain(pool, async (tx) => {
    await tx.query("select set_config('hq.customer_who', $1, true)", [who]);
    return run(tx);
  });
}

/**
 * The same inside a piece of work that is already running: names the customer and the writer for "run" and lets both go
 * after it. For a sign-in, which learns only on its way which customer it is about.
 */
export async function insideCustomer<T>(
  tx: Tx,
  customerId: string,
  who: string,
  run: () => Promise<T>,
): Promise<T> {
  const name = (customer: string, writer: string) =>
    tx.query(
      "select set_config('hq.customer', $1, true), set_config('hq.customer_who', $2, true)",
      [customer, writer],
    );
  await name(customerId, who);
  const result = await run();
  await name("", "");
  return result;
}

/** The customer of a short name, also of one it no longer uses. Short names are readable before a customer is named. */
export async function idOfShort(pool: DbPool, short: string): Promise<string | null> {
  const rows = await work(pool, (tx) =>
    tx.query<{ id: string }>(
      "select customer_id::text as id from customer_short_name where short = $1",
      [short],
    ),
  );
  return rows[0]?.id ?? null;
}

/** Every customer's id, the oldest first. */
export const everyCustomer = (pool: DbPool): Promise<string[]> => work(pool, customerIds);

/** The same inside a piece of work that is already running. */
export async function customerIds(tx: Tx): Promise<string[]> {
  const rows = await tx.query<{ id: string }>(
    "select customer_id::text as id from customer_short_name where until is null order by since",
  );
  return rows.map((r) => r.id);
}

const HOLDS = {
  product: "select 1 from customer_product where id = $1",
  case: "select 1 from customer_case where id = $1",
  run: "select 1 from case_run where id = $1",
};

/**
 * The customer that has this product, case or run. The seal lets nobody look across customers, so this asks each one in turn,
 * each in a transaction of its own.
 */
export async function customerWith(
  pool: DbPool,
  what: keyof typeof HOLDS,
  id: string,
): Promise<string> {
  for (const customer of await everyCustomer(pool)) {
    const rows = await inCustomer(pool, customer, null, (tx) => tx.query(HOLDS[what], [id]));
    if (rows.length > 0) return customer;
  }
  return refuse(`There is no such ${what}: ${id}`);
}
