// Task P9, Step A reads. Records that already have a record_seen row made from facts (a record with no fact is never
// linked: its early row of 0043 does not count), their
// first text, and the passages that hold replace words (found with one query on passage_word, then confirmed in
// code). Read only. For one changed record, `recordIds` limits it to that record's family.

import { inBrain, type Tx } from "./tx.js";

export type ScanRecord = {
  id: string;
  title: string;
  docKind: string | null;
  docDate: string | null;
  dateBasis: string | null;
  meta: unknown;
  sha256: string | null;
  level: number;
  areas: string[];
  firstPassageId: string | null;
  firstBody: string;
};

/** Every record with a seen row made from facts, in the Brain, with the first 1500 characters of its first passage. */
export async function scanRecords(tx: Tx, brainId: string): Promise<ScanRecord[]> {
  return inBrain(tx, brainId, () =>
    tx.query<ScanRecord>(
      `select r.id::text as id, r.title, r.doc_kind as "docKind", to_char(r.doc_date, 'YYYY-MM-DD') as "docDate",
              r.doc_date_basis as "dateBasis", r.meta, r.sha256, s.level::int as level, s.areas,
              f.id::text as "firstPassageId", coalesce(f.body, '') as "firstBody"
         from record r
         join record_seen s on s.brain_id = r.brain_id and s.record_id = r.id and not s.early
         left join lateral (select q.id, left(q.body, 1500) as body from passage q
                             where q.brain_id = r.brain_id and q.record_id = r.id
                             order by q.page nulls first, q.start_char nulls first, q.id limit 1) f on true
        where r.brain_id = $1 and r.state in ('parsed', 'sorted', 'read')
        order by r.id`,
      [brainId],
    ),
  );
}

/**
 * The rarest word of each replace phrase, as written. The stored word list is stemmed by the `turkish` text search
 * ("yerine geçer" is stored as yer + geçer), so these are turned into stored form IN SQL with the same function,
 * and cannot drift from it. "yerine" is not used (its stem "yer" is everywhere); "geçer" and "geçmek" are.
 * The phrase itself is checked in code afterwards.
 */
export const REPLACE_WORDS = [
  "yürürlükten",
  "kaldırılmıştır",
  "geçer",
  "geçmek",
  "değişik",
  "supersedes",
  "replaces",
  "iptal",
];

export type ReplacePassage = { id: string; recordId: string; body: string };

/** Passages of the Brain with a word that may open a replace phrase: one pass on passage_word, bodies read only for those. */
export async function replaceWordPassages(
  tx: Tx,
  brainId: string,
  recordIds: string[] | null,
): Promise<ReplacePassage[]> {
  return inBrain(tx, brainId, () =>
    tx.query<ReplacePassage>(
      `select p.id::text as id, p.record_id::text as "recordId", p.body
         from passage p
        where p.brain_id = $1 and ($3::uuid[] is null or p.record_id = any($3::uuid[]))
          and p.id in (select w.passage_id from passage_word w where w.brain_id = $1 and w.word = any(tsvector_to_array(to_tsvector('turkish', array_to_string($2::text[], ' ')))))`,
      [brainId, REPLACE_WORDS, recordIds],
    ),
  );
}

/** A "no" kept by the two SHA-256s: the pairs Step B already judged (stored in claim? no: kept by the caller's file). */
