// The meaning column of facts and passages (migration 0009): which rows have none yet, and writing one.
// Every statement names the Brain, so a row of another Brain is never read or changed. SQL takes parameters
// only: a vector goes in as one text parameter, "[0.1,0.2,...]", cast in the statement.

import { inBrain, type Tx } from "./tx.js";

export type MeaningKind = "facts" | "passages";

/** The text that is given a meaning: a fact's statement and quote (what its word list reads), or a passage's body. */
const TEXT = {
  facts: { table: "claim", text: "c.body || ' ' || coalesce(c.quote, '')" },
  passages: { table: "passage", text: "c.body" },
} as const;

/** The longest text sent to the model, in characters. The model cuts at 512 tokens itself; this keeps a request small. */
export const MEANING_TEXT_CHARS = 4000;

/**
 * Up to "limit" rows of the Brain after id "after" (id order, so a run can page), with no meaning yet, or all of
 * them when "again" is true. Facts of every state and trust: a draft that is checked later is ready then.
 */
export async function rowsWithoutMeaning(
  tx: Tx,
  brainId: string,
  kind: MeaningKind,
  options: { after: string | null; limit: number; again: boolean },
): Promise<{ id: string; text: string }[]> {
  const t = TEXT[kind];
  return inBrain(tx, brainId, () =>
    tx.query<{ id: string; text: string }>(
      `select c.id::text as id, left(${t.text}, $5) as text
         from ${t.table} c
        where c.brain_id = $1 and ($2::uuid is null or c.id > $2::uuid)
          and ($3::boolean or c.meaning is null)
        order by c.id limit $4`,
      [brainId, options.after, options.again, options.limit, MEANING_TEXT_CHARS],
    ),
  );
}

/** A passage with the parts of its line of context (task S3): see load/line.ts. */
export type LinePassage = {
  id: string;
  body: string;
  title: string;
  context: string | null;
  firstBody: string | null;
  docDate: string | null;
  dateBasis: string | null;
};

/**
 * Passages of the Brain after id "after" (id order), every one whatever its meaning, each with what its line is
 * made from. "recordIds" (when not null) keeps only passages of those records. Read only.
 */
export async function passagesForLine(
  tx: Tx,
  brainId: string,
  options: {
    after: string | null;
    limit: number;
    recordIds: string[] | null;
    /** Only these passages (the import's check of a line share). */
    ids?: string[] | null;
  },
): Promise<LinePassage[]> {
  return inBrain(tx, brainId, () =>
    tx.query<LinePassage>(
      `select c.id::text as id, left(c.body, $4) as body, r.title, c.context,
              f.body as "firstBody", to_char(r.doc_date at time zone 'UTC', 'YYYY-MM-DD') as "docDate",
              r.doc_date_basis as "dateBasis"
         from passage c
         join record r on r.brain_id = c.brain_id and r.id = c.record_id
         left join lateral (select left(q.body, 600) as body from passage q
                             where q.brain_id = c.brain_id and q.record_id = c.record_id
                             order by q.page nulls first, q.start_char nulls first, q.id limit 1) f on true
        where c.brain_id = $1 and ($2::uuid is null or c.id > $2::uuid)
          and ($5::uuid[] is null or c.record_id = any($5::uuid[]))
          and ($6::uuid[] is null or c.id = any($6::uuid[]))
        order by c.id limit $3`,
      [
        brainId,
        options.after,
        options.limit,
        MEANING_TEXT_CHARS,
        options.recordIds,
        options.ids ?? null,
      ],
    ),
  );
}

/** The text the model is given for each of these passages of the Brain (a passage of another Brain is not answered). */
export async function passageTexts(
  tx: Tx,
  brainId: string,
  ids: string[],
): Promise<{ id: string; text: string }[]> {
  return inBrain(tx, brainId, () =>
    tx.query<{ id: string; text: string }>(
      `select c.id::text as id, left(c.body, $3) as text
         from passage c where c.brain_id = $1 and c.id = any($2::uuid[])`,
      [brainId, ids, MEANING_TEXT_CHARS],
    ),
  );
}

/**
 * Gives each row its meaning. A row of another Brain is not touched. Answers how many rows changed.
 * "line" is the build of the line of context that made the vectors (passages only, migration 0014); null, the
 * default, says they were made without it. A fact has no such column.
 */
export async function writeMeanings(
  tx: Tx,
  brainId: string,
  kind: MeaningKind,
  rows: { id: string; vector: string }[],
  line: string | null = null,
): Promise<number> {
  const table = TEXT[kind].table;
  const set =
    kind === "passages" ? "meaning = $3::vector, meaning_line = $4::text" : "meaning = $3::vector";
  return inBrain(tx, brainId, async () => {
    let changed = 0;
    for (const r of rows) {
      const done = await tx.query<{ id: string }>(
        `update ${table} set ${set} where brain_id = $1 and id = $2 returning id::text`,
        kind === "passages" ? [brainId, r.id, r.vector, line] : [brainId, r.id, r.vector],
      );
      changed += done.length;
    }
    return changed;
  });
}

export type MeaningCounts = {
  facts: { all: number; done: number };
  passages: { all: number; done: number };
};

/** How many facts and passages of the Brain have a meaning. */
export async function meaningCounts(tx: Tx, brainId: string): Promise<MeaningCounts> {
  return inBrain(tx, brainId, async () => {
    const f = await tx.query<{ all: number; done: number }>(
      "select count(*)::int as all, count(meaning)::int as done from claim where brain_id = $1",
      [brainId],
    );
    const p = await tx.query<{ all: number; done: number }>(
      "select count(*)::int as all, count(meaning)::int as done from passage where brain_id = $1",
      [brainId],
    );
    return {
      facts: f[0] ?? { all: 0, done: 0 },
      passages: p[0] ?? { all: 0, done: 0 },
    };
  });
}
