// Task C1.3 (migration 0056): our looks into a customer's Brain. A read of ours inside a Brain whose state is customer
// writes one line before it is sent (who, when, what); their owner reads the list.

import { LOOKS_MAX } from "@hq/contracts";
import type { Tx } from "./tx.js";

/**
 * Inside the Brain, already named. One line per person, place and hour: a second read in the same hour counts up.
 * Nothing for a Brain that is not a customer's. True when a line was written or counted up.
 */
export async function noteLook(
  tx: Tx,
  brainId: string,
  look: { personId: string; name: string; what: string; now: Date },
): Promise<boolean> {
  const rows = await tx.query<{ id: string }>(
    `insert into look (brain_id, by_person, by_name, what, at, last_at)
     select b.id, $2, $3, $4, date_trunc('hour', $5::timestamptz), $5::timestamptz
       from brain b where b.id = $1 and b.state = 'customer'
     on conflict (brain_id, by_person, what, at)
       do update set n = look.n + 1, last_at = greatest(look.last_at, excluded.last_at)
     returning id::text`,
    [brainId, look.personId, look.name, look.what, look.now],
  );
  return rows.length > 0;
}

/** Inside the Brain, already named: its newest lines first. */
export async function looksOf(tx: Tx, brainId: string) {
  const rows = await tx.query<{
    at: Date;
    last_at: Date;
    by_name: string;
    what: string;
    n: number;
  }>(
    `select at, last_at, by_name, what, n from look where brain_id = $1
      order by last_at desc, id limit $2`,
    [brainId, LOOKS_MAX],
  );
  return rows.map((r) => ({
    at: r.at.toISOString(),
    last_at: r.last_at.toISOString(),
    by: r.by_name,
    what: r.what,
    n: r.n,
  }));
}
