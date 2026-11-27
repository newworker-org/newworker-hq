// One line in the audit trail: who did what to which row. Lines are only ever added.

import type { Tx } from "./tx.js";

/**
 * "action" is a fixed word like "brain.create". "object" names the row, like "brain:<id>".
 * "detail" holds ids and short fixed words only, never content.
 */
export async function writeAudit(
  tx: Tx,
  personId: string | null,
  action: string,
  object: string,
  detail: Record<string, string | number | boolean | null> = {},
): Promise<void> {
  await tx.query("insert into audit (person_id, action, object, detail) values ($1, $2, $3, $4)", [
    personId,
    action,
    object,
    JSON.stringify(detail),
  ]);
}
