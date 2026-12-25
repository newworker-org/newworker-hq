// What the panel opens for a customer's person: the one place that knows it.
//
// The right to the panel (customer_access.panel, 0108) says that they may. This says what they find there: today a
// Brain, by their membership. When a customer's teams get pages of their own there, they are asked for here too, and
// neither the sign-in nor the hub changes.

import type { MemberRole } from "@hq/contracts";
import type { Tx } from "./tx.js";

export type Panel = { brainId: string; slug: string; name: string; role: MemberRole };

/** Null: nothing yet, so the panel is not shown to them. Asked from our side, with no session named. */
export async function panelOf(tx: Tx, personId: string): Promise<Panel | null> {
  const rows = await tx.query<Panel>(
    `select m.brain_id::text as "brainId", b.slug, b.name, m.role
       from member m join brain b on b.id = m.brain_id
      where m.person_id = $1 and m.removed_at is null and b.life in ('active', 'paused')`,
    [personId],
  );
  return rows[0] ?? null;
}
