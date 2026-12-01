// Whose paper it is (task O1): the finder's reads and writes, and the reads of the search. The answer is kept in
// record.meta.owner (no migration: meta is a JSON object, hq_app may update record under the seal). The record
// service keeps the keys it does not own, so a re-read leaves this key; "from" (the file's sha256 at the time)
// says when it is stale. SQL takes parameters only; each function is one piece of work inside one Brain.

import {
  brainKeys,
  leanAllowed,
  type OwnerMeta,
  ownerTag,
  type Tier,
  tierOf,
} from "../load/owner.js";
import { inBrain, type Tx } from "./tx.js";

export type OwnerSourceRow = {
  id: string;
  title: string;
  sha256: string | null;
  first: string | null;
  last: string | null;
};

/** Records whose owner was never found, or was found for another file (sha256 differs); all of them with "again". */
export async function recordsForOwner(
  tx: Tx,
  brainId: string,
  o: { after: string | null; limit: number; again: boolean; head: number; tail: number },
): Promise<OwnerSourceRow[]> {
  return inBrain(tx, brainId, () =>
    tx.query<OwnerSourceRow>(
      `select r.id::text as id, r.title, r.sha256, f.body as first, l.body as last
         from record r
         left join lateral (select left(q.body, $4) as body from passage q where q.brain_id = r.brain_id and q.record_id = r.id
                             order by q.page nulls first, q.start_char nulls first, q.id limit 1) f on true
         left join lateral (select right(q.body, $5) as body from passage q where q.brain_id = r.brain_id and q.record_id = r.id
                             order by q.page desc nulls last, q.start_char desc nulls last, q.id desc limit 1) l on true
        where r.brain_id = $1 and ($2::uuid is null or r.id > $2::uuid)
          and exists (select 1 from passage x where x.brain_id = r.brain_id and x.record_id = r.id)
          and ($6::boolean or r.meta->'owner'->>'build' is distinct from 'owner-1'
               or r.meta->'owner'->>'from' is distinct from r.sha256)
        order by r.id limit $3`,
      [brainId, o.after, o.limit, o.head, o.tail, o.again],
    ),
  );
}

/** Writes the finder's answers: one statement for the batch, the JSON as text parameters. Nothing else in meta changes. */
export async function writeOwners(
  tx: Tx,
  brainId: string,
  rows: { id: string; owner: OwnerMeta }[],
): Promise<number> {
  if (rows.length === 0) return 0;
  return inBrain(tx, brainId, async () => {
    const done = await tx.query<{ id: string }>(
      `update record r set meta = r.meta || jsonb_build_object('owner', v.o::jsonb)
         from unnest($2::uuid[], $3::text[]) as v(id, o)
        where r.brain_id = $1 and r.id = v.id returning r.id::text as id`,
      [brainId, rows.map((r) => r.id), rows.map((r) => JSON.stringify(r.owner))],
    );
    return done.length;
  });
}

/** The Brain's kind and state, its own names, and what each of these passages' records say about its owner. */
export type OwnerRead = {
  kind: string;
  state: string;
  own: Set<string>;
  metas: Map<string, OwnerMeta | null>;
};

export async function ownerRead(tx: Tx, brainId: string, passageIds: string[]): Promise<OwnerRead> {
  const [b] = await tx.query<{ name: string; kind: string; state: string }>(
    "select name, kind, state from brain where id = $1",
    [brainId],
  );
  // Only a thing of this same Brain; never the thing that opens another Brain (opens_brain).
  const things = await tx.query<{ name: string; aliases: string[] }>(
    `select name, aliases from thing where brain_id = $1 and kind in ('company', 'org') and merged_into is null`,
    [brainId],
  );
  const rows =
    passageIds.length === 0
      ? []
      : await tx.query<{ id: string; owner: OwnerMeta | null }>(
          `select p.id::text as id, r.meta->'owner' as owner from passage p
             join record r on r.brain_id = p.brain_id and r.id = p.record_id
            where p.brain_id = $1 and p.id = any($2::uuid[])`,
          [brainId, passageIds],
        );
  return {
    kind: b?.kind ?? "sector",
    state: b?.state ?? "archived",
    own: brainKeys(b?.name ?? "", things),
    metas: new Map(rows.map((r) => [r.id, r.owner])),
  };
}

/** The title tag of each of these passages (null: none). Only where the lean is on (the Brain's own, a customer's). */
export async function ownerTags(
  tx: Tx,
  brainId: string,
  ids: string[],
): Promise<Map<string, string | null>> {
  return inBrain(tx, brainId, async () => {
    const read = await ownerRead(tx, brainId, ids);
    if (!leanAllowed(read.kind, read.state)) return new Map();
    return new Map([...tiersOf(read)].map(([id, t]) => [id, ownerTag(t.tier, t.owner)]));
  });
}

export const tiersOf = (read: OwnerRead): Map<string, { tier: Tier; owner: OwnerMeta | null }> =>
  new Map([...read.metas].map(([id, owner]) => [id, { tier: tierOf(owner, read.own), owner }]));
