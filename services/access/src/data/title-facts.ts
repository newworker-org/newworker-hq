// One true fact for each passages-only record (task B3b, the test Brain only).
//
// A record kept with --passages-only has passages and no fact, and the rule for who sees a passage
// (data/passages.ts, rule 2) hides a record with no fact. So the loader gives each such record ONE fact made by
// code, with no model call: its title line, quoted word for word from its first passage. The fact is written in
// the same tables and the same way as any other (a claim of the record's Brain; the database works out its level
// from its record, so a record at a hidden level gives a fact at that level and stays hidden from a lower asker).
// It is a draft: nothing checked it, and it is never shown as checked. SQL takes parameters only.

import { inBrain, type Tx } from "./tx.js";

export const TITLE_FACT_MARK = "passages_only";
/** The longest title line taken, in characters. The quote is cut here, so it is still a piece of the passage. */
export const TITLE_MAX = 160;

export type TitleFactSource = { recordId: string; passageId: string; body: string };

/**
 * The title line of a passage: its first line that holds a letter or a digit, without leading "#" marks, cut at
 * TITLE_MAX. A piece of the passage word for word (null when the passage has no such line).
 */
export function titleLine(body: string): string | null {
  for (const raw of body.split("\n")) {
    const line = raw.replace(/^\s*#{1,6}\s+/, "").trim();
    if (/[\p{L}\p{N}]/u.test(line)) {
      return cutAtLetter(line);
    }
  }
  return null;
}

/** The line cut to TITLE_MAX characters at a boundary of whole characters (an emoji or a letter with its marks is never split). */
function cutAtLetter(line: string): string {
  if (line.length <= TITLE_MAX) return line;
  let out = "";
  for (const { segment } of new Intl.Segmenter("tr", { granularity: "grapheme" }).segment(line)) {
    if (out.length + segment.length > TITLE_MAX) break;
    out += segment;
  }
  return out.trimEnd();
}

/** Up to "limit" passages-only records of the Brain with no fact yet, each with its first passage (id order). */
export async function recordsWithoutFact(
  tx: Tx,
  brainId: string,
  limit: number,
): Promise<TitleFactSource[]> {
  return inBrain(tx, brainId, () =>
    tx.query<TitleFactSource>(
      `select r.id::text as "recordId", p.id::text as "passageId", p.body
         from record r
         join lateral (select id, body from passage q where q.brain_id = $1 and q.record_id = r.id
                        order by q.page nulls first, q.start_char nulls first, q.id limit 1) p on true
        where r.brain_id = $1 and r.meta ->> $3 = 'yes'
          and not exists (select 1 from claim c where c.brain_id = $1 and c.record_id = r.id)
        order by r.id limit $2`,
      [brainId, limit, TITLE_FACT_MARK],
    ),
  );
}

/**
 * Writes the facts: a fact of kind "fact", origin "import", about the Brain's own subject, in one area. Each
 * insert checks for itself, in the one statement: the record is in the Brain and marked passages-only, the
 * passage is that record's own FIRST passage, the title is found in that passage word for word, and the record
 * has no fact yet (the record row is locked first, in its own statement, so two runs at once cannot both write). A fact that fails
 * any of these is not written. Answers how many were.
 */
export async function writeTitleFacts(
  tx: Tx,
  brainId: string,
  section: string,
  facts: { recordId: string; passageId: string; title: string }[],
): Promise<number> {
  return inBrain(tx, brainId, async () => {
    let written = 0;
    for (const f of facts) {
      // The record is locked in a statement of its own, so a second run at the same moment waits here and then
      // sees the first one's fact: the insert below takes its snapshot after the lock is won.
      await tx.query("select id from record where brain_id = $1 and id = $2 for update", [
        brainId,
        f.recordId,
      ]);
      const rows = await tx.query<{ id: string }>(
        `insert into claim (brain_id, kind, section_code, short, body, origin, record_id, passage_id, quote)
         select $1, 'fact', $2, left($3, 48), $3, 'import', r.id, p.id, $3
           from record r
           join passage p on p.record_id = r.id and p.brain_id = $1
          where r.brain_id = $1 and r.id = $4 and p.id = $5
            and r.meta ->> $6 = 'yes'
            and p.id = (select q.id from passage q where q.brain_id = $1 and q.record_id = r.id
                         order by q.page nulls first, q.start_char nulls first, q.id limit 1)
            and strpos(p.body, $3) > 0
            and not exists (select 1 from claim c where c.brain_id = $1 and c.record_id = r.id)
         returning id::text`,
        [brainId, section, f.title, f.recordId, f.passageId, TITLE_FACT_MARK],
      );
      written += rows.length;
    }
    return written;
  });
}
