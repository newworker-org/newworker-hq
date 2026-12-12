// A Brain's own rules (migration 0058; plan 4, K.1): where it differs from Kurallar. Every query names its Brain and
// works inside inBrain: brain_rule is sealed. Parameters only. Each set and each take-back writes its one Geçmiş line
// (history_line, 0057: kind 'setting', source 'brain_rule') with the key and both values, in the same piece of work.

import type { OwnRule } from "../rules/house.js";
import { writeHistory } from "./history.js";
import { inBrain, type Tx } from "./tx.js";

type Row = { key: string; value: unknown; set_at: Date; by: string };

/** The Brain's own values, with who set each (their name) and when. */
export async function ownRules(tx: Tx, brainId: string): Promise<OwnRule[]> {
  const rows = await inBrain(tx, brainId, () =>
    tx.query<Row>(
      `select r.key, r.value, r.set_at, p.name as by
         from brain_rule r join person p on p.id = r.set_by
        where r.brain_id = $1
        order by r.key`,
      [brainId],
    ),
  );
  return rows.map((r) => ({ key: r.key, value: r.value, by: r.by, at: r.set_at.toISOString() }));
}

const detail = (v: unknown) => (v === undefined || v === null ? null : String(v));

/** Sets one own value (a new one or a change). One audit line, `brain_rule.set`, with the old and the new value. */
export async function setOwnRule(
  tx: Tx,
  brainId: string,
  personId: string,
  key: string,
  value: number | string,
): Promise<void> {
  await inBrain(tx, brainId, async () => {
    // Two first changes of one key at once: the second waits, so its audit line reads the first's value.
    await tx.query("select pg_advisory_xact_lock(hashtext($1), hashtext($2))", [brainId, key]);
    const before = await tx.query<{ value: unknown }>(
      "select value from brain_rule where brain_id = $1 and key = $2 for update",
      [brainId, key],
    );
    await tx.query(
      `insert into brain_rule (brain_id, key, value, set_by) values ($1, $2, $3::jsonb, $4)
       on conflict (brain_id, key) do update set value = excluded.value, set_by = excluded.set_by, set_at = now()`,
      [brainId, key, JSON.stringify(value), personId],
    );
    await writeHistory(tx, {
      brainId,
      kind: "setting",
      act: "rule_set",
      personId,
      target: key,
      source: "brain_rule",
      detail: { key, from: detail(before[0]?.value), to: String(value) },
    });
  });
}

/** Takes one own value back to the house's (deletes its row). False when the Brain had none. */
export async function resetOwnRule(
  tx: Tx,
  brainId: string,
  personId: string,
  key: string,
): Promise<boolean> {
  return inBrain(tx, brainId, async () => {
    const gone = await tx.query<{ value: unknown }>(
      "delete from brain_rule where brain_id = $1 and key = $2 returning value",
      [brainId, key],
    );
    if (gone.length === 0) return false;
    await writeHistory(tx, {
      brainId,
      kind: "setting",
      act: "rule_reset",
      personId,
      target: key,
      source: "brain_rule",
      detail: { key, from: detail(gone[0]?.value), to: null },
    });
    return true;
  });
}

// ---------- the subgroup line (S6.1; page 8 part 3) ----------

/** A Brain's own subgroup line, where it differs from config/things.yaml. Not a Kurallar line: Alanlar sets it. */
export const LINE_KEY = "things.subgroup_at";
/** The line as config/things.yaml bounds it. */
export const LINE_MIN = 1;
export const LINE_MAX = 50;

/**
 * The Brain's own line, or null when it keeps the house's. Inside inBrain: brain_rule is sealed. A value out of shape
 * (written by hand) is no line.
 */
export async function ownLine(tx: Tx, brainId: string): Promise<number | null> {
  const rows = await tx.query<{ value: unknown }>(
    "select value from brain_rule where brain_id = $1 and key = $2",
    [brainId, LINE_KEY],
  );
  const v = rows[0]?.value;
  return typeof v === "number" && Number.isInteger(v) && v >= LINE_MIN && v <= LINE_MAX ? v : null;
}
