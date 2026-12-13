// Task P9: old against new. The links are `relation` claims (relation 'replaced_by', about = the old paper's thing,
// to = the new paper's thing, passage = the proof in the newer paper). A paper's thing is named in
// `record.meta.paper_thing`. SQL takes parameters only. Nothing here deletes.

import { CHAIN_MAX, type PaperLink } from "../links/sentence.js";
import type { AskerView } from "./answer.js";
import { ownerRead } from "./owner.js";
import { guestPassages } from "./passages.js";
import { inBrain, type Tx } from "./tx.js";

export const RELATION = "replaced_by";

type LinkRow = {
  old_record: string;
  new_record: string;
  old_title: string;
  new_title: string;
  date: string | null;
  passage_id: string | null;
  checked: boolean;
  old_meta: unknown;
  new_meta: unknown;
};

const toLink = (r: LinkRow): PaperLink => ({
  oldRecordId: r.old_record,
  newRecordId: r.new_record,
  oldTitle: r.old_title,
  newTitle: r.new_title,
  date: r.date,
  proofPassageId: r.passage_id,
  checked: r.checked,
  oldMeta: r.old_meta,
  newMeta: r.new_meta,
});

/**
 * The links the asker may see that touch these records, and those that touch the papers they lead to (up to CHAIN_MAX
 * rounds). A link is read only when BOTH records have a record_seen row inside the asker's view, so a hidden record
 * and its title never reach a sentence. The two records are found from the claim's own record (the newer paper) and
 * the thing's record (`record.meta.paper_thing`).
 */
export async function linksSeenBy(
  tx: Tx,
  brainId: string,
  view: AskerView,
  recordIds: string[],
): Promise<PaperLink[]> {
  // Contract line F5.7: a share link's guest gets no paper links. A link names two papers' titles and leads to
  // passages a guest's page never shows.
  if (recordIds.length === 0 || view.link) return [];
  return inBrain(tx, brainId, async () => {
    const found = new Map<string, PaperLink>();
    const ownKeys = [...(await ownerRead(tx, brainId, [])).own];
    let frontier = [...new Set(recordIds)];
    const done = new Set<string>();
    for (let round = 0; round < CHAIN_MAX && frontier.length > 0; round++) {
      for (const id of frontier) done.add(id);
      const rows = await tx.query<LinkRow>(
        `select ro.id::text as old_record, rn.id::text as new_record, ro.title as old_title, rn.title as new_title,
                c.true_from::text as date, c.passage_id::text as passage_id,
                (c.trust in ('checked', 'confirmed')) as checked, ro.meta as old_meta, rn.meta as new_meta
           from claim c
           join record rn on rn.brain_id = c.brain_id and rn.id = c.record_id
           join record ro on ro.brain_id = c.brain_id and ro.meta->>'paper_thing' = c.about_id::text
           join record_seen so on so.brain_id = ro.brain_id and so.record_id = ro.id
           join record_seen sn on sn.brain_id = rn.brain_id and sn.record_id = rn.id
          where c.brain_id = $1 and c.kind = 'relation' and c.relation = $2 and c.state = 'live'
            and rn.meta->>'paper_thing' = c.to_id::text
            and (ro.id = any($3::uuid[]) or rn.id = any($3::uuid[]))
            and so.level <= $4 and so.areas <@ $5::text[] and sn.level <= $4 and sn.areas <@ $5::text[]
            and ro.sensitivity <= $4 and rn.sensitivity <= $4
            and ro.removed_at is null and rn.removed_at is null`,
        [brainId, RELATION, frontier, view.level, view.sections],
      );
      const next: string[] = [];
      for (const r of rows) {
        const key = `${r.old_record}>${r.new_record}`;
        if (found.has(key)) continue;
        found.set(key, toLink(r));
        for (const id of [r.old_record, r.new_record]) if (!done.has(id)) next.push(id);
      }
      frontier = [...new Set(next)];
    }
    return [...found.values()].map((l) => ({ ...l, ownKeys }));
  });
}

export type ExtraPassage = {
  id: string;
  recordId: string;
  title: string;
  docDate: string | null;
  body: string;
  anchors: string[];
};

/**
 * Passages of these records (or these ids) that the asker may see, inside the same rule as the search
 * (record_seen and the passage's own level). Used for the proof passage and the newer paper's best passage.
 */
export async function extraPassages(
  tx: Tx,
  brainId: string,
  view: AskerView,
  by: { ids?: string[]; recordIds?: string[]; limitPerRecord?: number },
): Promise<ExtraPassage[]> {
  const ids = by.ids ?? [];
  const records = by.recordIds ?? [];
  if (ids.length === 0 && records.length === 0) return [];
  return inBrain(tx, brainId, () =>
    tx.query<ExtraPassage>(
      `select p.id::text as id, p.record_id::text as "recordId", r.title, to_char(r.doc_date, 'YYYY-MM-DD') as "docDate", p.body,
              coalesce((select array_agg(c.id::text order by c.id) from claim c
                         where c.brain_id = $1 and c.record_id = p.record_id), '{}') as anchors
         from (select p.*, row_number() over (partition by p.record_id order by p.page nulls first, p.start_char nulls first, p.id) as rn
                 from passage p where p.brain_id = $1 and (p.id = any($4::uuid[]) or p.record_id = any($5::uuid[]))) p
         join record r on r.brain_id = p.brain_id and r.id = p.record_id
         join record_seen s on s.brain_id = p.brain_id and s.record_id = p.record_id
        where p.sensitivity <= $2 and s.level <= $2 and s.areas <@ $3::text[] and r.removed_at is null
          and (p.id = any($4::uuid[]) or p.rn <= $6) and ${guestPassages("p", 1, 7)}`,
      [
        brainId,
        view.level,
        view.sections,
        ids,
        records,
        by.limitPerRecord ?? 40,
        view.link ?? null,
      ],
    ),
  );
}
