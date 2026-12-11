// A Brain's package and its lifts (migration 0038; api.md, "A Brain's package"). Every function takes the Brain's
// id and works inside inBrain: both tables are sealed. Parameters only.

import { STORAGE_ALLOWANCE_BYTES } from "@hq/contracts";
import { brainMonthOf } from "../model/brain-month.js";
import { writeAudit } from "./audit.js";
import { liftCapWaits } from "./cap-waits.js";
import { brainMonthSpend } from "./money.js";
import { inBrain, type Tx } from "./tx.js";

export type PackageRow = {
  id: string;
  month_usd: number;
  per_team_usd: number | null;
  ask_reserve_usd: number;
  storage_bytes: number;
  seats: number | null;
  teams: number | null;
  rounds: number | null;
  starts_on: string;
  ends_on: string | null;
  paper: string | null;
  created_by: string | null;
  created_at: string;
};

export type LiftRow = {
  id: string;
  month: string;
  amount_usd: number;
  reason: string;
  created_by: string;
  created_at: string;
};

export type NewPackage = {
  month_usd: number;
  per_team_usd: number | null;
  ask_reserve_usd: number;
  storage_bytes: number;
  seats: number | null;
  teams: number | null;
  rounds: number | null;
  /** YYYY-MM-DD. */
  starts_on: string;
  paper: string | null;
};

const PACKAGE_COLUMNS = `id::text, month_usd::float8 as month_usd, per_team_usd::float8 as per_team_usd,
  ask_reserve_usd::float8 as ask_reserve_usd, storage_bytes::float8 as storage_bytes, seats, teams, rounds,
  starts_on::text as starts_on, ends_on::text as ends_on, paper, created_by::text as created_by,
  to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as created_at`;
const LIFT_COLUMNS = `id::text, month::text as month, amount_usd::float8 as amount_usd, reason,
  created_by::text as created_by, to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as created_at`;

/**
 * The first day of the Brain's calendar month of `now`, as YYYY-MM-DD, in the zone of
 * config/packages.yaml (month_time_zone; ruling P42). The money wrapper reads lifts by the same day.
 */
export const monthOf = (now: Date, zone = "UTC"): string => brainMonthOf(now, zone).firstDay;

/** The Brain's open package, or null. Call inside a transaction. */
async function openPackageIn(tx: Tx, brainId: string): Promise<PackageRow | null> {
  const rows = await tx.query<PackageRow>(
    `select ${PACKAGE_COLUMNS} from package where brain_id = $1 and ends_on is null`,
    [brainId],
  );
  return rows[0] ?? null;
}

/** The Brain's open package, or null. */
export const openPackage = (tx: Tx, brainId: string) =>
  inBrain(tx, brainId, () => openPackageIn(tx, brainId));

/** The storage in force: the open package's, or the default when the Brain has none. */
export const storageAllowance = async (tx: Tx, brainId: string): Promise<number> =>
  (await openPackage(tx, brainId))?.storage_bytes ?? STORAGE_ALLOWANCE_BYTES;

/** The lifts of one month (its first day), oldest first. */
export const monthLifts = (tx: Tx, brainId: string, month: string) =>
  inBrain(tx, brainId, () =>
    tx.query<LiftRow>(
      `select ${LIFT_COLUMNS} from package_lift where brain_id = $1 and month = $2::date order by created_at, id`,
      [brainId, month],
    ),
  );

/**
 * The package and this month's lifts, as GET package answers. Contract list 7, line 13: `spent_usd`, the Brain's
 * spend this month as the money wrapper counts it (brainMonthSpend), and `share`, that spend over the month's allowance
 * (the package in force plus this month's lifts), or null with an allowance of 0. Both are null with no package in
 * force: the Brain's month is counted against its package (brainMonthSpend), and a Brain without one has no such month.
 */
export async function packageNow(tx: Tx, brainId: string, now: Date, zone?: string) {
  const brainMonth = brainMonthOf(now, zone ?? "UTC");
  const month = brainMonth.firstDay;
  const open = await openPackage(tx, brainId);
  const spend = await inBrain(tx, brainId, () => brainMonthSpend(tx, brainId, brainMonth));
  const spent = spend === null ? null : Number(spend.spentUsd);
  const allowance = spend === null ? 0 : Number(spend.monthUsd) + Number(spend.liftUsd);
  return {
    package: open,
    storage_bytes: open?.storage_bytes ?? STORAGE_ALLOWANCE_BYTES,
    month,
    lifts: await monthLifts(tx, brainId, month),
    spent_usd: spent === null ? null : Math.round(spent * 1e6) / 1e6,
    share: spent !== null && allowance > 0 ? Math.round((spent / allowance) * 1e4) / 1e4 : null,
  };
}

/**
 * A new open package. The open one, if any, is closed on the new start in the same transaction. A new start on
 * or before the open one's start is refused (`too_early`): the database keeps an end after its start.
 * One audit line, `package.set`.
 */
export async function setPackage(
  tx: Tx,
  brainId: string,
  personId: string,
  next: NewPackage,
): Promise<{ id: string } | { refused: "too_early" }> {
  return inBrain(tx, brainId, async () => {
    // Two founders at the same moment: the second waits here and then sees the first one's package.
    await tx.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [`package:${brainId}`]);
    const open = await openPackageIn(tx, brainId);
    if (open !== null && next.starts_on <= open.starts_on) return { refused: "too_early" as const };
    if (open !== null) {
      await tx.query("update package set ends_on = $3::date where brain_id = $1 and id = $2", [
        brainId,
        open.id,
        next.starts_on,
      ]);
    }
    const rows = await tx.query<{ id: string }>(
      `insert into package (brain_id, month_usd, per_team_usd, ask_reserve_usd, storage_bytes, seats, teams, rounds,
                            starts_on, paper, created_by)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9::date, $10, $11) returning id::text`,
      [
        brainId,
        next.month_usd,
        next.per_team_usd,
        next.ask_reserve_usd,
        next.storage_bytes,
        next.seats,
        next.teams,
        next.rounds,
        next.starts_on,
        next.paper,
        personId,
      ],
    );
    const id = rows[0]?.id;
    if (id === undefined) throw new Error("the package was not written");
    await writeAudit(tx, personId, "package.set", `brain:${brainId}`, {
      package: id,
      closed: open?.id ?? null,
    });
    // S2.2: the steps that wait on the Brain's month or a team's month go on with the new package, once it is in
    // force (the route takes no later start; this keeps a later one from putting steps back for nothing).
    const inForce = await tx.query<{ now: boolean }>("select $1::date <= current_date as now", [
      next.starts_on,
    ]);
    if (inForce[0]?.now === true) await liftCapWaits(tx, { brainId, why: "package" });
    return { id };
  });
}

/** A lift for the Brain's month of `now` (monthOf). One audit line, `package.lift`. */
export async function addLift(
  tx: Tx,
  brainId: string,
  personId: string,
  lift: { amount_usd: number; reason: string },
  now: Date,
  zone?: string,
): Promise<LiftRow> {
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<LiftRow>(
      `insert into package_lift (brain_id, month, amount_usd, reason, created_by)
       values ($1, $2::date, $3, $4, $5) returning ${LIFT_COLUMNS}`,
      [brainId, monthOf(now, zone), lift.amount_usd, lift.reason, personId],
    );
    const row = rows[0];
    if (row === undefined) throw new Error("the lift was not written");
    await writeAudit(tx, personId, "package.lift", `brain:${brainId}`, {
      lift: row.id,
      month: row.month,
      amount_usd: row.amount_usd,
    });
    // S2.2: the steps that wait on the Brain's month go on. A team's month is not lifted by a lift (cap-waits.ts).
    await liftCapWaits(tx, { brainId, why: "lift" });
    return row;
  });
}
