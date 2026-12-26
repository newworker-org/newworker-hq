// The private calendar address (0114): whether a person has one, making a new one, and what the address answers to a
// calendar program, which comes with no sign-in. That last one asks one function of the database with the hash of the
// secret, and gets every meeting's title, time and link. No agenda and no note is there to be had.

import { HUB_CALENDARS_A_DAY, type HubCalendar } from "@hq/contracts";
import type { DbPool } from "../../platform/types.js";
import type { Tx } from "../tx.js";
import { HubRefused } from "./refused.js";
import { rowsOf } from "./tx.js";

export async function calendar(tx: Tx): Promise<HubCalendar> {
  const [mine] = await rowsOf<{ since: string }>(
    tx,
    `select at as since from hub_calendar where their_person = hub_person() and ended_at is null`,
  );
  return { since: mine?.since ?? null };
}

/** Ends the address there was and writes a new one by the hash of its secret. */
export async function newCalendar(tx: Tx, tokenSha256: string): Promise<void> {
  // Two presses of one person wait for each other: there is never more than one that opens.
  await tx.query(
    "select pg_advisory_xact_lock(hashtextextended('hub_calendar:' || hub_person(), 0))",
  );
  const [made] = await tx.query<{ n: string }>(
    `select count(*) as n from hub_calendar where their_person = hub_person() and at > now() - interval '1 day'`,
  );
  if (Number(made?.n) >= HUB_CALENDARS_A_DAY) throw new HubRefused("too_many");
  await tx.query(
    "update hub_calendar set ended_at = clock_timestamp() where their_person = hub_person() and ended_at is null",
  );
  await tx.query(
    "insert into hub_calendar (customer_id, their_person, token_sha256) values (hub_customer(), hub_person(), $1)",
    [tokenSha256],
  );
}

export type CalendarMeeting = {
  id: string;
  title: string;
  starts_at: string;
  minutes: number;
  link: string | null;
  cancelled: boolean;
};

/** The meetings of an address, or null: there is no such address, or it gives nothing now. */
export async function calendarMeetings(
  pool: DbPool,
  tokenSha256: string,
): Promise<CalendarMeeting[] | null> {
  const client = await pool.connect();
  let broken = false;
  try {
    await client.query("begin read only");
    await client.query("set local role hq_hub");
    await client.query(
      "select set_config('jit', 'off', true), set_config('statement_timeout', '5s', true)",
    );
    const found = await client.query<{ meetings: CalendarMeeting[] | null }>(
      "select hub_calendar_read($1) as meetings",
      [tokenSha256],
    );
    await client.query("commit");
    return found.rows[0]?.meetings ?? null;
  } catch (cause) {
    try {
      await client.query("rollback");
    } catch {
      broken = true;
    }
    throw cause;
  } finally {
    client.release(broken);
  }
}
