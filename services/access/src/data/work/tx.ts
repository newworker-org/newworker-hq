// The door of the customer's workspace (docs/contracts/data.md, "The workspace").
//
// Two steps. The sign-in session is named alone, and work_door() answers the company, the person and the role: that is
// all a request ever says about whose it is. Then the work runs as every other work on a customer (customer/tx.ts), inside
// that one company, with "theirs:<person>" as the one who writes, and with nobody named for a read: then the database
// refuses every write. No function in this folder takes a customer's id, so no route can hand one in.

import type { WorkRefusal, WorkRole } from "@hq/contracts";
import type { DbPool } from "../../platform/types.js";
import { type CustomerTx, inCustomer } from "../customer/tx.js";
import { type Tx, work } from "../tx.js";
import { loadTeams, type Team } from "./teams.js";

export type Me = { person: string; role: WorkRole };
/** A piece of work inside one workspace: who asks, the company's own words, and its teams. */
export type WorkTx = CustomerTx & {
  readonly me: Me;
  readonly company: { name: string; timeZone: string; today: string; monthStart: string };
  readonly teams: readonly Team[];
  /** The most one run may ever cost, from config/case-run.yaml. Null: no run starts or goes on here. */
  readonly mostUsd: number | null;
  /** So many days the words of a run are kept (config/pages.yaml). After them it can't go on. */
  readonly wordsDays: number | null;
};
/** What this program knows from its configuration, for every call. */
export type Offered = {
  limitUsdMost: number;
  wordsDays?: number | undefined;
  /** What the program that works on runs still lacks, such as a key. While it does, a run would only wait. */
  missing?: string | null | undefined;
};

/** What a call is refused with. "line" is a sentence for the person, where there is something they can do. */
export class WorkRefused extends Error {
  constructor(
    readonly word: WorkRefusal,
    readonly line?: string,
  ) {
    super(line ?? word);
  }
}

const RIGHTS: Record<WorkRole, number> = { viewer: 0, decider: 1, manager: 2 };
export const mayDo = (role: WorkRole, needs: WorkRole) => RIGHTS[role] >= RIGHTS[needs];

/**
 * One transaction with the sign-in session named and nothing else. No row of a customer can be read or written in it: only
 * the functions that ask the door themselves answer (work_door, work_invite, work_role_change).
 */
export const atDoor = <T>(
  pool: DbPool,
  sessionId: string,
  run: (tx: Tx) => Promise<T>,
): Promise<T> =>
  work(pool, async (tx) => {
    await tx.query("select set_config('hq.session', $1, true)", [sessionId]);
    return run(tx);
  });

/** Whose sign-in this is. Null: it may not open the workspace (any more). */
async function door(pool: DbPool, sessionId: string): Promise<(Me & { customer: string }) | null> {
  const rows = await atDoor(pool, sessionId, (tx) =>
    tx.query<Me & { customer: string }>(
      "select customer_id::text as customer, their_person::text as person, work_role as role from work_door()",
    ),
  );
  return rows[0] ?? null;
}

/**
 * One piece of work in the workspace of this sign-in. "needs" is the role it takes, and "writes" says that it may change
 * something. Who may not come in hears that before anything else.
 */
export async function inWorkspace<T>(
  pool: DbPool,
  sessionId: string,
  how: { needs?: WorkRole; writes?: boolean; offer?: Offered | null | undefined },
  run: (tx: WorkTx) => Promise<T>,
): Promise<T> {
  const found = await door(pool, sessionId);
  if (found === null) throw new WorkRefused("not_open");
  const { customer, ...me } = found;
  if (!mayDo(me.role, how.needs ?? "viewer")) throw new WorkRefused("not_yours");
  return inCustomer(pool, customer, how.writes ? `theirs:${me.person}` : null, async (tx) => {
    // From here on "today" and the hours of every answer are the customer's. No JIT: compiling a query that runs for
    // milliseconds costs seconds. And no customer's request holds the database for long.
    const [company] = await tx.query<WorkTx["company"]>(
      `select c.name, c.time_zone as "timeZone", (now() at time zone c.time_zone)::date::text as today,
              date_trunc('month', now() at time zone c.time_zone)::date::text as "monthStart",
              set_config('timezone', c.time_zone, true), set_config('jit', 'off', true),
              set_config('statement_timeout', '8s', true), set_config('lock_timeout', '3s', true)
         from customer c`,
    );
    if (!company) throw new WorkRefused("not_open");
    const { name, timeZone, today, monthStart } = company;
    const teams = await loadTeams(tx);
    return run({
      ...{ ...tx, me, company: { name, timeZone, today, monthStart }, teams },
      mostUsd: how.offer && !how.offer.missing ? how.offer.limitUsdMost : null,
      wordsDays: how.offer?.wordsDays ?? null,
    });
  });
}

/** The team of an address. One of another company answers like one that is not there. */
export function teamOf(tx: WorkTx, key: string): Team {
  const found = tx.teams.find((t) => t.key === key);
  if (!found) throw new WorkRefused("not_found");
  return found;
}

/**
 * The rows of a query as JSON: days as "2026-12-25", moments with the customer's own hours, numbers as numbers. `sql` is
 * a text of this folder's own; values go as parameters.
 */
export async function rowsOf<R>(
  tx: Pick<CustomerTx, "query">,
  sql: string,
  values: unknown[] = [],
): Promise<R[]> {
  const found = await tx.query<{ rows: R[] }>(
    `select coalesce(json_agg(x), '[]') as rows from (${sql}) x`,
    values,
  );
  return found[0]?.rows ?? [];
}
