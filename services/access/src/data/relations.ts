// T8-3: the link words of a Brain (relation_kind, migration 0055): the shared words (core, and the Brain's pack)
// and the Brain's own. The link step maps the plain words it hears to a key here, and keeps a word that fits none as
// the Brain's own (a Teach card waits for a person while approved_by is empty). SQL takes parameters only.

import { inBrain, type Tx } from "./tx.js";

export type RelationWord = {
  key: string;
  label: string;
  words: string[];
  code_only: boolean;
  /** True: the Brain's own word (taught), not a shared one. */
  own: boolean;
};

/** Every link word this Brain may use: core's, its pack's and its own. A shared key comes before a Brain's own. */
export async function relationWords(tx: Tx, brainId: string): Promise<RelationWord[]> {
  return inBrain(tx, brainId, () =>
    tx.query<RelationWord>(
      `select r.key, r.label, r.words, r.code_only, r.brain_id is not null as own
         from relation_kind r
        where r.brain_id = $1
           or (r.brain_id is null
               and (r.pack = 'core' or r.pack = (select b.pack from brain b where b.id = $1)))
        order by r.brain_id is not null, r.created_at, r.key`,
      [brainId],
    ),
  );
}

/**
 * A plain word that fits no key, kept as said as the Brain's own word, once: key, label and its one plain word are
 * the word itself, proposed by the worker, approved by nobody yet. Answers the key (an existing one when the Brain
 * owns the word already).
 */
export async function teachRelation(
  tx: Tx,
  brainId: string,
  input: { word: string; worker: string },
): Promise<string> {
  return inBrain(tx, brainId, async () => {
    await tx.query(
      `insert into relation_kind (brain_id, key, label, words, proposed_by)
       values ($1, $2, $2, array[$2], $3)
       on conflict (brain_id, key) where brain_id is not null do nothing`,
      [brainId, input.word, input.worker],
    );
    return input.word;
  });
}

/** One link the link step wrote for a source before: its two ends and its word (any state). */
export type LinkOfRecord = { about_id: string; relation: string; to_id: string };

/**
 * The links the link step wrote for this source before, in any state: a later run of the step on the same source
 * (the Reader drafted more facts of it) writes none of them again.
 */
export async function linksOfRecord(
  tx: Tx,
  brainId: string,
  recordId: string,
): Promise<LinkOfRecord[]> {
  return inBrain(tx, brainId, () =>
    tx.query<LinkOfRecord>(
      `select about_id::text, relation, to_id::text from claim
        where brain_id = $1 and record_id = $2 and kind = 'relation' and origin = 'worker'
          and worker = 'linker' and about_id is not null and to_id is not null`,
      [brainId, recordId],
    ),
  );
}
