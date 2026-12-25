// Our own door to a customer's hub (docs/contracts/data.md, "The hub"): in our role, with the one customer named. The seal
// of the rows is the same as for its cases (../../customer/tx.ts), and so is the writer: one of us, by id.

import type { HubOursRefusal } from "@hq/contracts";
import type { DbPool } from "../../../platform/types.js";
import { type CustomerTx, inCustomer } from "../../customer/tx.js";
import type { HubTx } from "../tx.js";

/** It was not done, and nothing was written. */
export class OursRefused extends Error {
  constructor(readonly word: HubOursRefusal) {
    super(`refused: ${word}`);
  }
}

export type OursTx = HubTx & CustomerTx & { readonly me: string };

/**
 * One piece of work in this customer's hub, by one of us. "reads": the database refuses every write. The days and hours of
 * every answer are the customer's, as they are for its own people.
 */
export const oursWork = <T>(
  pool: DbPool,
  customerId: string,
  me: string,
  does: "reads" | "writes",
  run: (tx: OursTx) => Promise<T>,
): Promise<T> =>
  inCustomer(pool, customerId, does === "writes" ? `ours:${me}` : null, async (tx) => {
    await tx.query(
      `select set_config('timezone', c.time_zone, true), set_config('jit', 'off', true),
              set_config('statement_timeout', '5s', true), set_config('lock_timeout', '3s', true)
         from customer c`,
    );
    return run({ ...tx, side: "ours", me });
  });
