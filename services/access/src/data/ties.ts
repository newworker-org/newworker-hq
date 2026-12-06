// The ties a fix carries (B10, "Carrying the old fact's ties"). Used by the hand fix (data/sheets.ts, replaceClaim)
// and by the apply and undo pages of a change set (data/changes.ts). The caller names the Brain (inBrain).
//
// Set-based: one statement for a whole page of pairs. SQL takes parameters only.
//
// What a new fact takes from the old one:
// 1. Its `closes` and `rests_on` ties, so a gap the old fact closed stays closed. Never `clashes`, `settled`,
//    `scores_right` or `scores_wrong`: those judge the old words.
// 2. Its place in the open clash items that name it as the older side: the new id takes its place in
//    `payload.other_claim_ids`, and a `clashes` tie is added from the item's fact to the new one.
// Ties that point AT the old fact are not read: `claim_tie` has no index on `to_id` (contract request 9).
// A tie is only ever added (no delete grant), so undo leaves what was carried, and it does nothing once the fact is
// rejected.

import type { Tx } from "./tx.js";

export type TiePair = { old: string; new: string };

const split = (pairs: TiePair[]) => [pairs.map((p) => p.old), pairs.map((p) => p.new)] as const;

/**
 * Locks, in id order, the open queue items of these facts and the open clash items that name one of them as the
 * older side. One statement: the order of the data module is items first, then facts. Answers the locked rows.
 */
export async function lockOpenItems(
  tx: Tx,
  brainId: string,
  claimIds: string[],
  clashNames: string[] = claimIds,
): Promise<{ id: string; claim_id: string | null }[]> {
  if (claimIds.length === 0 && clashNames.length === 0) return [];
  return tx.query<{ id: string; claim_id: string | null }>(
    `select q.id::text, q.claim_id::text
       from queue_item q
      where q.brain_id = $1 and q.state = 'open'
        and (q.claim_id = any($2::uuid[])
             or (q.kind = 'clash' and q.payload->'other_claim_ids' ?| $3::text[]))
      order by q.id
        for update of q`,
    [brainId, claimIds, clashNames],
  );
}

/**
 * Copies the `closes` and `rests_on` ties of each old fact to its new fact, and puts the new fact in the open clash
 * items that named the old one. Run it with the items already locked (lockOpenItems). Answers how many ties and
 * items it wrote.
 */
export async function carryTies(
  tx: Tx,
  brainId: string,
  pairs: TiePair[],
): Promise<{ ties: number; items: number }> {
  if (pairs.length === 0) return { ties: 0, items: 0 };
  const [olds, news] = split(pairs);
  const copied = await tx.query<{ n: number }>(
    `with p as (select * from unnest($2::uuid[], $3::uuid[]) as p(old_id, new_id)),
          made as (
            insert into claim_tie (brain_id, from_id, to_id, tie)
            select $1, p.new_id, t.to_id, t.tie
              from p join claim_tie t on t.from_id = p.old_id
             where t.tie in ('closes', 'rests_on') and t.to_id <> p.new_id
            on conflict do nothing
            returning 1)
     select count(*)::int as n from made`,
    [brainId, olds, news],
  );
  const items = await repoint(tx, brainId, olds, news, true);
  return { ties: copied[0]?.n ?? 0, items };
}

/**
 * The reverse for the clash items: where an open clash item names the new fact, the old one takes its place again.
 * Ties are never taken away.
 */
export async function uncarryClash(tx: Tx, brainId: string, pairs: TiePair[]): Promise<number> {
  if (pairs.length === 0) return 0;
  const [olds, news] = split(pairs);
  return repoint(tx, brainId, news, olds, false);
}

/**
 * Replaces, in `payload.other_claim_ids` of the open clash items of the Brain that hold one of `from`, each id with
 * its partner in `to` (same position). With `tie`, a `clashes` tie is added from the item's fact to the new id.
 * The items are the open ones of the Brain (`queue_open_brain`), cut down by `?|` on the array.
 */
async function repoint(
  tx: Tx,
  brainId: string,
  from: string[],
  to: string[],
  tie: boolean,
): Promise<number> {
  const rows = await tx.query<{ claim_id: string | null; ids: string[] }>(
    `with m as (select * from unnest($2::uuid[], $3::uuid[]) as m(from_id, to_id)),
          moved as (
            update queue_item q
               set payload = jsonb_set(q.payload, '{other_claim_ids}', (
                     select coalesce(jsonb_agg(coalesce(to_jsonb(m.to_id::text), e.v) order by e.ord), '[]'::jsonb)
                       from jsonb_array_elements(q.payload->'other_claim_ids') with ordinality as e(v, ord)
                       left join m on to_jsonb(m.from_id::text) = e.v))
             where q.brain_id = $1 and q.state = 'open' and q.kind = 'clash'
               and q.payload->'other_claim_ids' ?| $4::text[]
            returning q.claim_id, q.payload)
     select u.claim_id::text, array(select m.to_id::text from m where u.payload->'other_claim_ids' ? m.to_id::text) as ids
       from moved u`,
    [brainId, from, to, from.map(String)],
  );
  if (tie && rows.length > 0) {
    const fromIds: string[] = [];
    const toIds: string[] = [];
    for (const r of rows) {
      if (r.claim_id === null) continue;
      for (const id of r.ids) {
        if (id === r.claim_id) continue;
        fromIds.push(r.claim_id);
        toIds.push(id);
      }
    }
    if (fromIds.length > 0) {
      await tx.query(
        `insert into claim_tie (brain_id, from_id, to_id, tie)
         select $1, f, t, 'clashes' from unnest($2::uuid[], $3::uuid[]) as x(f, t)
         on conflict do nothing`,
        [brainId, fromIds, toIds],
      );
    }
  }
  return rows.length;
}
