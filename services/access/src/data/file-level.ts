// A dropped file's level (task SL1a; docs/contracts/data.md, "Levels", the Record row; intake.md, "Sorting").
// The Sorter decides it at the start of its run (src/work/file-level.ts). This file reads what the rules and the
// one call need, and writes the level. Every statement names the Brain (inBrain), so the seal decides row by row.
// SQL takes parameters only.
//
// Only an upload nobody has sorted is ever read or written here: origin 'upload', sorted_by null, not removed, and
// read to the end (state parsed, read or sorted). A file still being read (received, a long file mid-parts) holds
// only some of its passages, so it is not asked and not written, whatever starts a task on it.
// A level a person set (sorted_by 'hand') is never touched. The write sets sensitivity and sorted_by in one
// statement (check record_unsorted_is_personal), and writes no passage or claim level: the triggers
// record_level_changed, passage_inherit and claim_level move them, and a passage with personal data stays at 3.
//
// Bounded: the share of passages with personal data is one count over the record's passages (index passage_record);
// the first page reads at most FIRST_PASSAGES passages in passage_record_order, each cut in the database. Whether
// that was the whole file is told by the count and the lengths (whole).

import { lockSorterWrites } from "./sorting.js";
import { inBrain, type Tx } from "./tx.js";

/** At most this many passages make the first page; the text is then cut to first_chars in code. */
export const FIRST_PASSAGES = 40;

export type FileForLevel = {
  title: string;
  path: string | null;
  docKind: string | null;
  /**
   * The file came in before cutAfter (record.fetched_at), so its passages may have been cut, and their personal
   * data marked, before the finders were fixed (7 Dec 2026). Its marks are not trusted: it stays 3 and unsorted.
   * A passage is never cut before its record was made, so a file made after cutAfter was cut by the new finders.
   */
  cutBefore: boolean;
  /** The Brain holds level 3 text back (brain.hold_level3): no call is made. */
  held: boolean;
  passages: number;
  /** Passages with at least one personal data span (passage.pii, a non-empty array). */
  piiPassages: number;
  /** The first passages in passage_record_order, joined, at most firstChars characters. */
  firstText: string;
  /**
   * True only when firstText is the whole text of the file: the reader left no page and no text out (record.meta
   * ocr_pages and cut), every passage was read, none was cut, and the joined text fits in firstChars. A file longer than what the model is sent stays 3 (work/file-level.ts, rule "long").
   */
  whole: boolean;
};

/** The file, or null when it is not an upload waiting for its level in this Brain. */
export async function readForLevel(
  tx: Tx,
  brainId: string,
  recordId: string,
  firstChars: number,
  cutAfter: string,
): Promise<FileForLevel | null> {
  return inBrain(tx, brainId, async () => {
    const rec = await tx.query<{
      title: string;
      path: string | null;
      doc_kind: string | null;
      held: boolean;
      cut_before: boolean;
      unread: boolean;
    }>(
      // unread: the reader left pages for text recognition (meta.ocr_pages) or left text out (meta.cut). Anything
      // there but an empty list counts, so a value of an odd shape errs to "long".
      `select r.title, r.path, r.doc_kind, b.hold_level3 as held, r.fetched_at < $3::timestamptz as cut_before,
              coalesce((r.meta ? 'ocr_pages' and r.meta -> 'ocr_pages' <> '[]'::jsonb)
                    or (r.meta ? 'cut' and r.meta -> 'cut' <> '[]'::jsonb), false) as unread
         from record r join brain b on b.id = r.brain_id
        where r.brain_id = $1 and r.id = $2 and r.origin = 'upload'
          and r.state in ('parsed', 'read', 'sorted')
          and r.sorted_by is null and r.removed_at is null`,
      [brainId, recordId, cutAfter],
    );
    const row = rec[0];
    if (!row) return null;
    const counts = await tx.query<{ n: number; pii: number }>(
      `select count(*)::int as n,
              count(*) filter (where jsonb_typeof(pii) = 'array' and jsonb_array_length(pii) > 0)::int as pii
         from passage where record_id = $2 and brain_id = $1`,
      [brainId, recordId],
    );
    const first = await tx.query<{ body: string; len: number }>(
      `select left(body, $3) as body, length(body) as len from passage
        where record_id = $2 and brain_id = $1
        order by page, start_char, id
        limit $4`,
      [brainId, recordId, firstChars, FIRST_PASSAGES],
    );
    const passages = counts[0]?.n ?? 0;
    const joined = first.map((p) => p.body).join("\n\n");
    const whole =
      !row.unread &&
      passages > 0 &&
      passages <= first.length &&
      first.every((p) => p.len <= firstChars) &&
      joined.length <= firstChars;
    return {
      title: row.title,
      path: row.path,
      docKind: row.doc_kind,
      held: row.held,
      cutBefore: row.cut_before,
      passages,
      piiPassages: counts[0]?.pii ?? 0,
      firstText: joined.slice(0, firstChars),
      whole,
    };
  });
}

/**
 * Writes the level under the record's lock, only while the file is still an unsorted upload. True when a row
 * changed; false when someone sorted it first (a second run writes nothing).
 */
export async function writeLevel(
  tx: Tx,
  brainId: string,
  recordId: string,
  level: 2 | 3,
  by: "rule" | "model",
  conf: number | null,
): Promise<boolean> {
  // Thread M: one Sorter write of a Brain at a time (lockSorterWrites): this one moves every fact of the file too.
  await lockSorterWrites(tx, brainId);
  return inBrain(tx, brainId, async () => {
    // The record's lock, and more working memory for this transaction only (set_config(..., true) ends with it).
    // The update below moves every passage and fact of the file, and the counting trigger on claim
    // (tally_claims_changed, 0028) joins the old and new rows of each of its two claim updates. Past the default
    // 4 MB those rows go to disk, and the join then grew far faster than the file: on 10 Dec a file of 5,000 facts
    // spent 950 ms in each of the two counts against under 30 ms for 1,300 facts, and the whole write 8 to 12 times
    // a quarter's (file-level.test.ts). With 64 MB the counts take 90 ms and the write grows with its rows.
    await tx.query(
      "select set_config('work_mem', '64MB', true), id from record where brain_id = $1 and id = $2 for update",
      [brainId, recordId],
    );
    const rows = await tx.query<{ id: string }>(
      `update record set sensitivity = $3, sorted_by = $4, sort_conf = $5
        where brain_id = $1 and id = $2 and origin = 'upload' and sorted_by is null and removed_at is null
          and state in ('parsed', 'read', 'sorted')
       returning id::text`,
      [brainId, recordId, level, by, conf],
    );
    return rows.length > 0;
  });
}
