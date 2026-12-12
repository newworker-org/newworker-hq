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

/**
 * What of one Brain only we see: the codes of its areas marked `us_only` (H and F), the facts and things in them and
 * the sources we made (OUR_ORIGINS) or that feed a fact of those areas (their text speaks of our matter);
 * and what a customer is answered from: every other area, at every level (the sheets' AskerView).
 */
export type Hidden = {
  codes: ReadonlySet<string>;
  ids: ReadonlySet<string>;
  /** C2.3: the people of the Brain (its open members): any other person a reply names is one of us. */
  people: ReadonlySet<string>;
  view: { level: number; sections: string[] };
};

/**
 * Sources we made, never theirs: pages our agents fetched or looked up, and notes we typed. Their own come as an
 * upload, an import or through a share link.
 */
export const OUR_ORIGINS: readonly string[] = ["crawl", "typed", "lookup"];

/** Inside the Brain, already named (inBrain). */
export async function hiddenOf(tx: Tx, brainId: string): Promise<Hidden> {
  const areas = await tx.query<{ code: string; us_only: boolean }>(
    `select s.code, s.us_only from section s join brain b on b.kind = s.brain_kind
      where b.id = $1 order by s.pos, s.code`,
    [brainId],
  );
  const list = areas.filter((a) => a.us_only).map((a) => a.code);
  const view = { level: 4, sections: areas.filter((a) => !a.us_only).map((a) => a.code) };
  const members = await tx.query<{ id: string }>(
    "select person_id::text as id from member where brain_id = $1 and removed_at is null",
    [brainId],
  );
  const people = new Set(members.map((m) => m.id));
  if (list.length === 0) return { codes: new Set(), ids: new Set(), people, view };
  const ids = await tx.query<{ id: string }>(
    `select id::text from claim where brain_id = $1 and section_code = any($2::text[])
     union all
     select id::text from thing where brain_id = $1 and section_code = any($2::text[])
     union all
     select id::text from record where brain_id = $1 and origin = any($3::text[])
     union
     select record_id::text from claim
      where brain_id = $1 and section_code = any($2::text[]) and record_id is not null`,
    [brainId, list, [...OUR_ORIGINS]],
  );
  return { codes: new Set(list), ids: new Set(ids.map((r) => r.id)), people, view };
}

/**
 * C2.4: which of these sources, and of these passages, are ours (OUR_ORIGINS): a customer's question never reads them
 * (work/run.ts fences the Answerer's reads with it). Inside the Brain, already named (inBrain). The ids are
 * parameters; any id that is not this Brain's is simply not found.
 */
export async function madeByUs(
  tx: Tx,
  brainId: string,
  by: { records?: readonly string[]; passages?: readonly string[] },
): Promise<Set<string>> {
  const records = [...new Set(by.records ?? [])];
  const passages = [...new Set(by.passages ?? [])];
  if (records.length === 0 && passages.length === 0) return new Set();
  const rows = await tx.query<{ id: string }>(
    `select r.id::text from record r
      where r.brain_id = $1 and r.id = any($2::uuid[]) and r.origin = any($4::text[])
     union all
     select p.id::text from passage p join record r on r.brain_id = p.brain_id and r.id = p.record_id
      where p.brain_id = $1 and p.id = any($3::uuid[]) and r.origin = any($4::text[])`,
    [brainId, records, passages, [...OUR_ORIGINS]],
  );
  return new Set(rows.map((r) => r.id));
}
