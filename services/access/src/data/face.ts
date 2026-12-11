// Task C1.2: what a customer's answers leave out. The reads the customer's face (auth/face.ts) needs from the
// database: which Brain a customer's person belongs to, and which areas, facts and things of a Brain are ours only.

import type { MemberRole } from "@hq/contracts";
import type { Tx } from "./tx.js";

/** The Brain and the role of a customer's person: their open membership (0052), or null when they have none. */
export async function memberPlace(
  tx: Tx,
  personId: string,
): Promise<{ slug: string; role: MemberRole } | null> {
  const rows = await tx.query<{ slug: string; role: MemberRole }>(
    `select b.slug, m.role from member m join brain b on b.id = m.brain_id
      where m.person_id = $1 and m.removed_at is null`,
    [personId],
  );
  return rows[0] ?? null;
}

/** What of one Brain only we see: the codes of its areas marked `us_only` (H and F), and the facts and things in them. */
export type Hidden = { codes: ReadonlySet<string>; ids: ReadonlySet<string> };

/** Inside the Brain, already named (inBrain). */
export async function hiddenOf(tx: Tx, brainId: string): Promise<Hidden> {
  const codes = await tx.query<{ code: string }>(
    `select s.code from section s join brain b on b.kind = s.brain_kind
      where b.id = $1 and s.us_only`,
    [brainId],
  );
  const list = codes.map((r) => r.code);
  if (list.length === 0) return { codes: new Set(), ids: new Set() };
  const ids = await tx.query<{ id: string }>(
    `select id::text from claim where brain_id = $1 and section_code = any($2::text[])
     union all
     select id::text from thing where brain_id = $1 and section_code = any($2::text[])`,
    [brainId, list],
  );
  return { codes: new Set(list), ids: new Set(ids.map((r) => r.id)) };
}
