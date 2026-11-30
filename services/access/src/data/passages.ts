// What the Answerer may read of the source text (task S1a). A passage has its record's level and
// no area, and the database lets the access role read every passage of the named Brain. So the
// rule for who sees a passage is here, in one statement that the search and the counts share
// (docs/contracts/data.md, "Levels"): a passage is seen only when
//   1. its level is at most the asker's, and
//   2. its record has at least one fact, and every fact of that record (any state, any trust) is
//      at the asker's level or below and in one of the asker's areas. A fact with no area (the database allows none) would be outside.
//   3. no fact of that record is about, or points to, a thing the asker may not see (a level above
//      theirs or an area outside theirs). The text of the passage may name that thing, and the
//      Answerer never lets a thing's name through when the asker cannot see the thing (E5, fix 1).
// Why 2: a record's level can be 2 while a fact read from it is 3 or 4 (a person, a secret). Such a
// fact shows the text holds more than the record's label says. A record with no fact has no known
// area, so it is hidden: a record the Reader dropped completely is never found (call).
// Scoring is R7, as for facts (data/answer.ts), on the passage text: each distinct question word
// the passage holds adds ln(1 + N / df), N the passages the asker may see, df how many of them hold
// the word; a word found only in plain letters counts half. A passage has no thing, so no name or
// link bonus. Ties: the record's own date (newer first, none last), then the id.
// SQL takes parameters only.

import { fold, LATIN_FROM, LATIN_TO, latinSql, unmark } from "../work/fold.js";
import { type AskerView, asVectors } from "./answer.js";
import { DEFAULT_MIX, fuse, MEANING_DEPTH, type Mix, type Via } from "./fuse.js";
import { inBrain, type Tx } from "./tx.js";
import { nearestSql, wordQueries } from "./word-query.js";

/** The most passages one fetch hands to the trim. Trimming to PASSAGES_SENT is the worker's. */
export const PASSAGE_FETCH_CAP = 100;
/** How many passages go to the Answerer, and the longest text of each (calls: coordinator, S1). */
export const PASSAGES_SENT = 6;
export const PASSAGE_WINDOW = 1000;

export type PacketPassage = {
  id: string;
  recordId: string;
  recordTitle: string;
  /** The record's own date, or null. */
  recordDate: string | null;
  /** The whole text of the passage. The worker cuts the window it sends. */
  body: string;
  /**
   * Every fact of the record (by id). Put in the packet as "seen" when the passage is shown, so the
   * answer's level, which the database works out from the facts of the packet, follows each of
   * them: a fact of the record that rises later hides the passage from a lower asker, and the
   * answer must rise with it. One fact would not do. A big record means many rows per answer.
   */
  anchors: string[];
  score: number;
  /** Set when search by meaning ran: found by its words, by its meaning, or both. A meaning-only passage has score 0. */
  via?: Via;
};

/** The rule above, as a condition on passage p. Takes $1 brain, $2 level, $3 areas. */
const SEEN = `p.brain_id = $1 and p.sensitivity <= $2
     and exists (select 1 from claim c where c.brain_id = $1 and c.record_id = p.record_id)
     and not exists (select 1 from claim c where c.brain_id = $1 and c.record_id = p.record_id
                        and not coalesce(c.sensitivity <= $2 and c.section_code = any($3::text[]), false))
     and not exists (select 1 from claim c join thing t on t.brain_id = c.brain_id and t.id in (c.about_id, c.to_id)
                      where c.brain_id = $1 and c.record_id = p.record_id
                        and not coalesce(t.sensitivity <= $2 and t.section_code = any($3::text[]), false))`;

const COLUMNS = `p.id, p.record_id, p.body, p.words, p.words_plain, r.title, r.doc_date,
         (select array_agg(c.id::text order by c.id) from claim c
           where c.brain_id = $1 and c.record_id = p.record_id) as anchors
    from passage p join record r on r.brain_id = p.brain_id and r.id = p.record_id`;

/** The passages the asker may see: the rule above. Takes $1 brain, $2 level, $3 areas. */
const VISIBLE = `select ${COLUMNS} where ${SEEN}`;

/** The statements share one list of parameters; this names $2 and $3 so the database knows their types. */
const ASKER_PARAMS = "$2::int is not null and $3::text[] is not null";

/**
 * The same passages, from their ids. A search sends several statements; the rule is worked out once, for the
 * ids ("visibleIds"), and each statement reads the passages of those ids, which are the visible ones and no
 * other. The ids are parameter number n (an array).
 */
const visibleOf = (n: number) =>
  `select ${COLUMNS} where p.brain_id = $1 and p.id = any($${n}::uuid[]) and ${ASKER_PARAMS}`;

/** The ids of the passages the asker may see (the rule above), worked out once for one search. */
async function visibleIds(tx: Tx, brainId: string, view: AskerView): Promise<string[]> {
  const rows = await tx.query<{ id: string }>(`select p.id::text from passage p where ${SEEN}`, [
    brainId,
    view.level,
    view.sections,
  ]);
  return rows.map((r) => r.id);
}

type PassageRow = {
  id: string;
  record_id: string;
  title: string;
  doc_date: string | null;
  body: string;
  anchors: string[];
  score: number;
};

const toPassage = (r: PassageRow): PacketPassage => ({
  id: r.id,
  recordId: r.record_id,
  recordTitle: r.title,
  recordDate: r.doc_date,
  body: r.body,
  anchors: r.anchors,
  score: r.score,
});

/** What a passage search takes. "meaning": the question's vector, or its vector then its rewrites' ("[0.1,...]"). */
export type PassageSearch = {
  words: string[];
  meaning?: string | string[] | null;
  /** The words of each rewrite of the question: one more word list each (task S2). */
  alsoWords?: string[][];
  /** The mix of the lists. Left out: equal weights, k 60. */
  mix?: Mix;
  /** Also rank by the words cut to this many letters, for the measure only; it is not mixed in here. */
  cutTo?: number;
};

/** The lists a passage search ranks, before they are mixed: the measure (task S2) mixes them its own ways. */
export type PassageLists = {
  /** The passages the words reach, best first, with their columns. */
  words: PacketPassage[];
  /** The same for each rewrite's words. */
  also: PacketPassage[][];
  /** The ids of the nearest passages for each vector, nearest first. */
  meanings: string[][];
  /** The passages the question's words cut to their first letters reach (only when asked: the grid's retest). */
  cut: PacketPassage[];
  /** The ids of every passage the asker may see: the rule, worked out once for this search. */
  visible: string[];
};

/** The passages one set of words reaches, best first, inside the asker's view (the rule above). */
async function wordRoad(
  tx: Tx,
  brainId: string,
  view: AskerView,
  ids: string[],
  terms: string[],
  cut: number | null = null,
): Promise<PacketPassage[]> {
  // Quote marks become spaces on both sides (see MARKS in work/fold.ts), as in findFacts.
  const words = [...new Set(terms.flatMap((w) => unmark(fold(w)).split(/\s+/)))].filter(
    (w) => w.length > 0,
  );
  if (words.length === 0) return [];
  const q = wordQueries("w.word", latinSql("w.word", 6, 7), cut === null ? null : 9);
  const rows = await tx.query<PassageRow>(
    // q: the question's words, each on its own. m: one pass over the passages in view, the
    // words each holds (exact, and in plain letters). wt: a word's weight from how many hold it.
    `with q as materialized (
         select w.i, ${q.ex} as ex, ${q.pl} as pl
           from unnest($4::text[]) with ordinality as w(word, i)),
       v as materialized (${visibleOf(8)}),
       n as (select count(*)::float8 as n from v),
       m as materialized (
         select * from (
           select v.id, v.doc_date, h.ex_hits, h.pl_hits
             from v
             cross join lateral (
               select coalesce(array_agg(q.i) filter (where v.words @@ q.ex), '{}'::bigint[]) as ex_hits,
                      coalesce(array_agg(q.i) filter (where v.words_plain @@ q.pl), '{}'::bigint[]) as pl_hits
                 from q) h) x
          where cardinality(ex_hits) > 0 or cardinality(pl_hits) > 0),
       df as (
         select u.i, count(*)::float8 as df
           from m cross join lateral (select distinct x as i from unnest(m.ex_hits || m.pl_hits) x) u
          group by u.i),
       wt as (select df.i, ln(1 + n.n / df.df) as w from df cross join n),
       top as (
         select m.id, m.doc_date,
                round(coalesce((select sum(wt.w * case when wt.i = any(m.ex_hits) then 1.0 else 0.5 end)
                                  from wt where wt.i = any(m.ex_hits || m.pl_hits)), 0)::numeric, 6)::float8 as score
           from m
          order by score desc, m.doc_date desc nulls last, m.id
          limit $5)
       select v.id::text, v.record_id::text, v.title, v.doc_date::text, v.body, v.anchors, top.score
         from top join v on v.id = top.id
        order by top.score desc, top.doc_date desc nulls last, top.id`,
    [
      brainId,
      view.level,
      view.sections,
      words,
      PASSAGE_FETCH_CAP,
      LATIN_FROM,
      LATIN_TO,
      ids,
      ...(cut === null ? [] : [cut]),
    ],
  );
  return rows.map(toPassage);
}

async function listsOf(
  tx: Tx,
  brainId: string,
  view: AskerView,
  search: PassageSearch,
): Promise<PassageLists> {
  // The planner prices the word match high and starts JIT: 0.6 s of compiling for a 0.3 s statement.
  // Off for this transaction only.
  await tx.query("select set_config('jit', 'off', true)");
  const ids = await visibleIds(tx, brainId, view);
  const words = await wordRoad(tx, brainId, view, ids, search.words);
  const also: PacketPassage[][] = [];
  for (const terms of search.alsoWords ?? [])
    also.push(await wordRoad(tx, brainId, view, ids, terms));
  // The nearest passages inside the same rule (exact order, no index), for each vector. A passage with no
  // meaning is in the word lists only.
  const vectors = asVectors(search.meaning);
  const meanings: string[][] = vectors.map(() => []);
  if (vectors.length > 0) {
    const nearest = await tx.query<{ i: number; id: string }>(
      nearestSql(
        `with v as materialized (select p.id from passage p where p.brain_id = $1 and p.id = any($6::uuid[]) and ${ASKER_PARAMS}),`,
        "(select p.id, p.meaning from v join passage p on p.brain_id = $1 and p.id = v.id)",
      ),
      [brainId, view.level, view.sections, vectors, MEANING_DEPTH, ids],
    );
    for (const r of nearest) meanings[r.i - 1]?.push(r.id);
  }
  const cut = search.cutTo
    ? await wordRoad(tx, brainId, view, ids, search.words, search.cutTo)
    : [];
  return { words, also, meanings, cut, visible: ids };
}

/** The lists of one search, in the asker's view. */
export async function passageLists(
  tx: Tx,
  brainId: string,
  view: AskerView,
  search: PassageSearch,
): Promise<PassageLists> {
  return inBrain(tx, brainId, () => listsOf(tx, brainId, view, search));
}

/**
 * The best passages for the question's words and meaning, inside the asker's view, best first: the word lists
 * (the question's, and each rewrite's) and the meaning lists, mixed by weighted rank (./fuse.ts).
 * With no usable word and no meaning, none.
 */
export async function findPassages(
  tx: Tx,
  brainId: string,
  view: AskerView,
  search: PassageSearch,
): Promise<{ passages: PacketPassage[] }> {
  const vectors = asVectors(search.meaning);
  if (vectors.length === 0 && search.words.length === 0) return { passages: [] };
  return inBrain(tx, brainId, async () => {
    const lists = await listsOf(tx, brainId, view, search);
    if (vectors.length === 0) return { passages: lists.words };
    const mixed = fuse(
      [lists.words.map((p) => p.id), ...lists.also.map((l) => l.map((p) => p.id))],
      lists.meanings,
      search.mix ?? DEFAULT_MIX,
    );
    const have = new Map([...lists.words, ...lists.also.flat()].map((p) => [p.id, p]));
    const missing = mixed.filter((m) => !have.has(m.id)).map((m) => m.id);
    if (missing.length > 0) {
      const more = await tx.query<PassageRow>(
        `with v as materialized (${visibleOf(5)})
         select v.id::text, v.record_id::text, v.title, v.doc_date::text, v.body, v.anchors, 0::float8 as score
           from v where v.id = any($4::uuid[])`,
        [brainId, view.level, view.sections, missing, lists.visible],
      );
      for (const r of more) have.set(r.id, toPassage(r));
    }
    return {
      passages: mixed.flatMap((m) => {
        const p = have.get(m.id);
        return p ? [{ ...p, via: m.via }] : [];
      }),
    };
  });
}

/** What the rule keeps from the Brain's passages for this asker, and what it hides and why. */
export type PassageCounts = { all: number; visible: number; hiddenNoFacts: number };

export async function countPassages(
  tx: Tx,
  brainId: string,
  view: AskerView,
): Promise<PassageCounts> {
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<{ all: number; visible: number; no_facts: number }>(
      `select (select count(*) from passage where brain_id = $1)::int as "all",
              (select count(*) from (${VISIBLE}) v)::int as visible,
              (select count(*) from passage p where p.brain_id = $1 and p.sensitivity <= $2
                  and not exists (select 1 from claim c where c.brain_id = $1 and c.record_id = p.record_id))::int
                as no_facts`,
      [brainId, view.level, view.sections],
    );
    const r = rows[0];
    return { all: r?.all ?? 0, visible: r?.visible ?? 0, hiddenNoFacts: r?.no_facts ?? 0 };
  });
}
