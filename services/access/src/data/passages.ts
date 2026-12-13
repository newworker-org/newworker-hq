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

import { leanAllowed, leanOf, liftList } from "../load/owner.js";
import {
  liftByWindow,
  type ResolvedWindow,
  readWindow,
  resolveWindow,
} from "../load/time-window.js";
import { fold, LATIN_FROM, LATIN_TO, latinSql, unmark } from "../work/fold.js";
import { type AskerView, asVectors } from "./answer.js";
import { DEFAULT_MIX, type Fused, fuse, MEANING_DEPTH, type Mix, type Via } from "./fuse.js";
import { ownerRead, tiersOf } from "./owner.js";
import { inBrain, type Tx } from "./tx.js";
import { nearestSql, wordQueries } from "./word-query.js";

/**
 * Below this many visible passages the meaning pass is exact (every visible passage's distance, nothing missed). Above it,
 * a Brain that has its own index (meaningIndexName) uses it. Exact at 20,000 passages is about 0.15 s (call; task B2).
 */
export const MEANING_EXACT_UNDER = 20_000;
/** What the index holds the vector as (smaller than 32-bit numbers). The index is made with this same cast. */
export const MEANING_INDEX_CAST = "halfvec(1024)";
/** Settings of one index search (set for this transaction only): the list it keeps, and how far it may keep reading (calls; task B2). */
/** 1000 is the most pgvector takes. At 5,000 files (142,562 passages) the list shares 0.97 of its first 100 with the exact list, against 0.71 at 100 (task I1, reports/i1.md). */
export const INDEX_EF_SEARCH = 1000;
/** The most the index setting "hnsw.ef_search" takes (pgvector). */
export const INDEX_EF_SEARCH_MAX = 1000;
export const INDEX_MAX_SCAN_TUPLES = 100_000;

/** The name of a Brain's own meaning index on passages: a partial index "where brain_id = <this Brain>". */
export const meaningIndexName = (brainId: string) =>
  `passage_meaning_${brainId.toLowerCase().replaceAll("-", "")}`;

/** The most passages one fetch hands to the trim. Trimming to PASSAGES_ANSWERED (work/passages.ts) is the worker's. */
export const PASSAGE_FETCH_CAP = 100;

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

/**
 * The rule above, kept by the database (migration 0012): record_seen holds, for each record that has a fact, the
 * highest level among its facts and the things they name, and every area of those facts and things. Its triggers
 * keep it on every change of a fact or a thing, in the same statement; no code writes it. A record with no row is
 * hidden. So a record holds the rule when its row's level is at most the asker's and each of its areas is one of
 * the asker's; the passage's own level is still checked here. The same rule as the statement it replaces (kept in
 * test/db/passages-same-lists.test.ts and services/access/src/data/seen-drift.ts as the reference), without reading
 * every fact of the Brain for each search (0.89 s at 109,000 passages, task B2).
 * Takes $1 brain, $2 level, $3 areas. Yields "id" for each passage the asker may see. A removed file (record.removed_at)
 * is seen by nobody: its passages stay in the table and no search door reaches them (B10).
 */
const seenIds = (link: number) => `select p.id from passage p
      join record_seen s on s.brain_id = p.brain_id and s.record_id = p.record_id
     where p.brain_id = $1 and p.sensitivity <= $2 and s.level <= $2 and s.areas <@ $3::text[]
       and p.record_id not in (select r.id from record r where r.brain_id = $1 and r.removed_at is not null)
       and ${guestPassages("p", 1, link)}`;

/**
 * Contract line F5.7: a passage a share link's guest may be answered from. With the link in $<link> (null: any passage,
 * nothing narrows), only a passage that a fact the link's guest reads rests on (claim.passage_id of
 * share_claims_of(link), 0083): what passage_share (0002) lets that guest read. The rule above still holds beside it.
 */
export const guestPassages = (alias: string, brain: number, link: number) =>
  `($${link}::uuid is null or ${alias}.id in (select g.passage_id from claim g
      where g.brain_id = $${brain} and g.passage_id is not null
        and g.id in (select public.share_claims_of($${link}::uuid))))`;

/** The statements share one list of parameters; this names $2 and $3 so the database knows their types. */
const ASKER_PARAMS = "$2::int is not null and $3::text[] is not null";

/** The ids of the passages the asker may see (the rule above), worked out once for one search. */
async function visibleIds(tx: Tx, brainId: string, view: AskerView): Promise<string[]> {
  const rows = await tx.query<{ id: string }>(`select x.id::text from (${seenIds(4)}) x`, [
    brainId,
    view.level,
    view.sections,
    view.link ?? null,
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
  /** For tests and the measure: the size line and the index's reading limit, instead of the constants above. */
  scan?: { exactUnder?: number; maxScanTuples?: number; efSearch?: number };
  /**
   * How many passages each list keeps. Only the measure sets it (the ranks of the right passage, task D4). Left out:
   * PASSAGE_FETCH_CAP for the word lists and MEANING_DEPTH for the meaning lists, as the Answerer has always asked.
   */
  depth?: number;
  /** Task O1: the question's text and the lift strength. Left out, or b 0: the mix is as it was. */
  owner?: { question: string; b: number };
  /** Task R19b: the question's text and the date lift strength, for an over_time question. Left out, or b 0: as it was. */
  time?: { question: string; b: number };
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
  /** How the meaning lists were made: "exact", "index", or "none" (no vector). */
  meaningPath: "exact" | "index" | "none";
  /** Lists that came back from the index with fewer passages than asked and were made again exactly. */
  fallbacks: number;
};

/** The distinct, folded words of one list of terms (quote marks become spaces on both sides, see MARKS in work/fold.ts). */
const wordsOfTerms = (terms: string[]) =>
  [...new Set(terms.flatMap((w) => unmark(fold(w)).split(/\s+/)))].filter((w) => w.length > 0);

/**
 * The most distinct words one statement looks up in the word table: each passage's words are noted as bits of one
 * 64-bit number. A search with more (none today: the question's words and three rewrites of 12) takes the match.
 */
export const TABLE_WORDS_MAX = 64;

/**
 * The word statement on the word table (migration 0011). Same lists, same scores as the match below, without
 * reading the word list of every passage in view (reports/m11.md).
 * - d: each distinct question word ($4), with its stored words in each list: the exact one (weight 1) and the one
 *   in plain letters (weight 0.5). plainto_tsquery, which the match uses, joins every stored word of a question
 *   word with "and"; to_tsvector gives the same stored words. A question word with none (a stop word) reaches
 *   nothing, as in the match.
 * - hit: the passages that hold every stored word of a question word, in that list. Read from passage_word by its
 *   key (Brain, word): an equal sign on text may use the index under the row rules, a text match may not
 *   (reports/b2-design.md, section 3). One stored word (almost every word) needs no grouping.
 * - pm: each passage in view ($8: the ids joined by commas) that holds a word, with the words it holds as bits
 *   (bit j: word j): "ex" exactly, "pl" in plain letters.
 * - c: passages that hold the same words have the same score in every set, so they are counted together.
 * - wt: a word's weight, ln(1 + N / df): N the passages in view ($11: how many ids; they are distinct passages of
 *   this Brain, see visibleIds), df those that hold the word, exactly or in plain letters.
 * - sc: each set's score of each kind of passage ($9: the set of each word of a set, $10: its word in $4): the sum
 *   of the weights of the set's words it holds, a word held only in plain letters counts half. Rounded as before.
 * - near: per set, the kinds of passage that may reach the best $5: fewer than $5 passages score higher. Passages
 *   at the edge with equal scores all stay, so the date and the id decide among them as before.
 * - top: the best $5 of each set in the old order (score, the record's date, newer first, none last, then id).
 */
const TABLE_STATEMENT = `with s as materialized (
         select e.k, e.j from unnest($9::int[], $10::int[]) as e(k, j)),
       d as materialized (
         select (w.j - 1)::int as j, l.weight,
                tsvector_to_array(to_tsvector('turkish', case when l.weight = 1 then w.word else ${latinSql("w.word", 6, 7)} end)) as stored
           from unnest($4::text[]) with ordinality as w(word, j)
          cross join (values (1::real), (0.5::real)) as l(weight)),
       hit as materialized (
         select f.id, d.j, d.weight
           from d cross join lateral (
             select f.passage_id as id from passage_word f
              where cardinality(d.stored) = 1 and f.brain_id = $1 and f.weight = d.weight and f.word = d.stored[1]
             union all
             select f.passage_id from passage_word f
              where cardinality(d.stored) > 1 and f.brain_id = $1 and f.weight = d.weight and f.word = any(d.stored)
              group by f.passage_id having count(*) = cardinality(d.stored)) f),
       vis as materialized (select v.id from unnest((select string_to_array($8, ',')::uuid[])) as v(id)),
       pm as materialized (
         select x.* from (
           select hit.id,
                  coalesce(bit_or(1::bigint << hit.j) filter (where hit.weight = 1), 0) as ex,
                  coalesce(bit_or(1::bigint << hit.j) filter (where hit.weight = 0.5), 0) as pl
             from hit group by hit.id) x
          join vis on vis.id = x.id),
       n as materialized (select $11::float8 as n),
       c as materialized (select pm.ex, pm.pl, count(*) as how_many from pm group by pm.ex, pm.pl),
       wt as materialized (
         select g.j, ln(1 + n.n / sum(c.how_many)::float8) as w
           from c cross join n cross join generate_series(0, cardinality($4::text[]) - 1) as g(j)
          where (c.ex | c.pl) & (1::bigint << g.j) <> 0
          group by g.j, n.n),
       sc as materialized (
         select s.k, c.ex, c.pl, c.how_many,
                round(sum(wt.w * case when c.ex & (1::bigint << s.j) <> 0 then 1.0 else 0.5 end)::numeric, 6)::float8 as score
           from c join s on (c.ex | c.pl) & (1::bigint << s.j) <> 0
                  join wt on wt.j = s.j
          group by s.k, c.ex, c.pl, c.how_many),
       near as materialized (
         select x.k, x.ex, x.pl, x.score from (
           select sc.*, sum(sc.how_many) over (partition by sc.k order by sc.score desc) as upto,
                        sum(sc.how_many) over (partition by sc.k, sc.score) as same
             from sc) x
          where x.upto - x.same < $5),
       top as (
         select t.* from (
           select near.k, pm.id, near.score, r.doc_date,
                  row_number() over (partition by near.k order by near.score desc, r.doc_date desc nulls last, pm.id) as rn
             from near join pm on pm.ex = near.ex and pm.pl = near.pl
                       join passage p on p.brain_id = $1 and p.id = pm.id
                       join record r on r.brain_id = p.brain_id and r.id = p.record_id
            where ${ASKER_PARAMS}) t
          where t.rn <= $5)
       select top.k::int as k, p.id::text, p.record_id::text, r.title, r.doc_date::text, p.body,
              (select array_agg(c.id::text order by c.id) from claim c
                where c.brain_id = $1 and c.record_id = p.record_id) as anchors,
              top.score
         from top join passage p on p.brain_id = $1 and p.id = top.id
                  join record r on r.brain_id = p.brain_id and r.id = p.record_id
        order by top.k, top.score desc, top.doc_date desc nulls last, top.id`;

/**
 * The word statement that matches each question word against the word list of each passage in view (task P2): for
 * cut words (the measure's retest: a stored word that starts with the cut letters), and for a search with more than
 * TABLE_WORDS_MAX distinct words. $4: every word of every set ($9: its set), $10: the cut.
 */
const matchStatement = (ex: string, pl: string) =>
  // q: every word of every set, each on its own ("k" is its set, "i" its place). v: the passages in view, light.
  // n, df and wt are materialized: left open, the planner works them out again for every passage (13,600 passages: over 60 s).
  // m: for each passage and set, the words it holds (exact, and in plain letters). wt: a word's weight from how
  // many passages hold it. top: each set's best passages. The last select reads those whole.
  `with q as materialized (
         select w.k, w.i, ${ex} as ex, ${pl} as pl
           from unnest($9::int[], $4::text[]) with ordinality as w(k, word, i)),
       v as materialized (
         select p.id, p.words, p.words_plain, r.doc_date
           from passage p join record r on r.brain_id = p.brain_id and r.id = p.record_id
          where p.brain_id = $1 and p.id = any($8::uuid[]) and ${ASKER_PARAMS}),
       n as materialized (select count(*)::float8 as n from v),
       m as materialized (
         select * from (
           select v.id, v.doc_date, h.k, h.ex_hits, h.pl_hits
             from v
             cross join lateral (
               select q.k,
                      coalesce(array_agg(q.i) filter (where v.words @@ q.ex), '{}'::bigint[]) as ex_hits,
                      coalesce(array_agg(q.i) filter (where v.words_plain @@ q.pl), '{}'::bigint[]) as pl_hits
                 from q group by q.k) h) x
          where cardinality(ex_hits) > 0 or cardinality(pl_hits) > 0),
       df as materialized (
         select u.i, count(*)::float8 as df
           from m cross join lateral (select distinct x as i from unnest(m.ex_hits || m.pl_hits) x) u
          group by u.i),
       wt as materialized (select df.i, ln(1 + n.n / df.df) as w from df cross join n),
       scored as (
         select m.k, m.id, m.doc_date,
                round(coalesce((select sum(wt.w * case when wt.i = any(m.ex_hits) then 1.0 else 0.5 end)
                                  from wt where wt.i = any(m.ex_hits || m.pl_hits)), 0)::numeric, 6)::float8 as score
           from m),
       top as (
         select s.* from (
           select scored.*, row_number() over (partition by scored.k
                                               order by scored.score desc, scored.doc_date desc nulls last, scored.id) as rn
             from scored) s
          where s.rn <= $5)
       select top.k::int as k, p.id::text, p.record_id::text, r.title, r.doc_date::text, p.body,
              (select array_agg(c.id::text order by c.id) from claim c
                where c.brain_id = $1 and c.record_id = p.record_id) as anchors,
              top.score
         from top join passage p on p.brain_id = $1 and p.id = top.id
                  join record r on r.brain_id = p.brain_id and r.id = p.record_id
        order by top.k, top.score desc, top.doc_date desc nulls last, top.id`;

/**
 * The passages each set of words reaches, best first, inside the asker's view (the rule above): one statement for all
 * the sets (task P2). The best PASSAGE_FETCH_CAP of each set are taken, and only those are read whole. Same score and
 * same order as one statement for each set (test/db/passages-same-lists.test.ts keeps the old statement and
 * compares). A set with no word gives []. "ids" are the visible ids of this search (visibleIds).
 */
async function wordRoads(
  tx: Tx,
  brainId: string,
  view: AskerView,
  ids: string[],
  sets: string[][],
  cut: number | null = null,
  cap: number = PASSAGE_FETCH_CAP,
): Promise<PacketPassage[][]> {
  const lists = sets.map(wordsOfTerms);
  const out: PacketPassage[][] = lists.map(() => []);
  const setOf: number[] = [];
  const words: string[] = [];
  lists.forEach((l, k) => {
    for (const w of l) {
      setOf.push(k);
      words.push(w);
    }
  });
  if (words.length === 0) return out;
  const distinct = [...new Set(words)];
  const table = cut === null && distinct.length <= TABLE_WORDS_MAX;
  const fixed = [brainId, view.level, view.sections];
  let rows: (PassageRow & { k: number })[];
  if (table) {
    const place = new Map(distinct.map((w, j) => [w, j]));
    // A plan made for these values would carry the 109,000 ids into the plan: about 50 ms of planning. A plan for
    // any values does not, and its shape is the same. For this statement only.
    await tx.query("select set_config('plan_cache_mode', 'force_generic_plan', true)");
    rows = await tx.query(TABLE_STATEMENT, [
      ...fixed,
      distinct,
      cap,
      LATIN_FROM,
      LATIN_TO,
      // One text, not a list: the driver takes about 0.1 s to write 109,000 ids as a list (reports/m11.md).
      ids.join(","),
      setOf,
      words.map((w) => place.get(w) ?? -1),
      ids.length,
    ]);
    await tx.query("select set_config('plan_cache_mode', 'auto', true)");
  } else {
    const q = wordQueries("w.word", latinSql("w.word", 6, 7), cut === null ? null : 10);
    rows = await tx.query(matchStatement(q.ex, q.pl), [
      ...fixed,
      words,
      cap,
      LATIN_FROM,
      LATIN_TO,
      ids,
      setOf,
      ...(cut === null ? [] : [cut]),
    ]);
  }
  for (const r of rows) out[r.k]?.push(toPassage(r));
  return out;
}

/** The exact pass: every visible passage's distance to each vector, nearest first (no index). */
async function exactMeaning(
  tx: Tx,
  brainId: string,
  view: AskerView,
  ids: string[],
  vectors: string[],
  depth: number = MEANING_DEPTH,
): Promise<string[][]> {
  const lists: string[][] = vectors.map(() => []);
  const nearest = await tx.query<{ i: number; id: string }>(
    nearestSql(
      `with v as materialized (select p.id from passage p where p.brain_id = $1 and p.id = any($6::uuid[]) and ${ASKER_PARAMS}),`,
      "(select p.id, p.meaning from v join passage p on p.brain_id = $1 and p.id = v.id)",
    ),
    [brainId, view.level, view.sections, vectors, depth, ids],
  );
  for (const r of nearest) lists[r.i - 1]?.push(r.id);
  return lists;
}

/** Whether the Brain has a finished meaning index of its own on passages (read from the catalog; no table of its own). */
async function hasMeaningIndex(tx: Tx, brainId: string): Promise<boolean> {
  const rows = await tx.query<{ ok: boolean }>(
    `select (i.indisvalid and i.indisready) as ok
       from pg_class c join pg_index i on i.indexrelid = c.oid
      where c.relname = $1 and c.relkind = 'i'`,
    [meaningIndexName(brainId)],
  );
  return rows[0]?.ok === true;
}

/**
 * The index pass: the Brain's own index gives the nearest passages in order, and the asker's view is applied while
 * it reads ("iterative scan", strict order: it keeps reading until it has MEANING_DEPTH passages the asker may see,
 * or reaches the reading limit). One lateral read for each vector, the same ids and parameters as the exact pass.
 * The test of the ids is written as coalesce(...) so the planner cannot take the primary key's index for it: the only
 * ordered read left is the Brain's own index.
 */
async function indexMeaning(
  tx: Tx,
  brainId: string,
  view: AskerView,
  ids: string[],
  vectors: string[],
  maxScanTuples: number,
  depth: number = MEANING_DEPTH,
  efSearch: number = INDEX_EF_SEARCH,
): Promise<string[][]> {
  // For this transaction only (like the Brain). Strict order: the mix reads ranks.
  await tx.query(
    `select set_config('hnsw.iterative_scan', 'strict_order', true),
            set_config('hnsw.ef_search', $1, true), set_config('hnsw.max_scan_tuples', $2, true)`,
    [String(Math.min(INDEX_EF_SEARCH_MAX, Math.max(efSearch, depth))), String(maxScanTuples)],
  );
  const lists: string[][] = vectors.map(() => []);
  const rows = await tx.query<{ i: number; id: string }>(
    `with vs as materialized (select t.i, t.vec::${MEANING_INDEX_CAST} as vec from unnest($4::text[]) with ordinality as t(vec, i))
     select vs.i::int as i, x.id::text as id
       from vs cross join lateral (
         select p.id from passage p
          where p.brain_id = $1 and coalesce(p.id = any($6::uuid[]), false) and p.meaning is not null and ${ASKER_PARAMS}
          order by p.meaning::${MEANING_INDEX_CAST} <=> vs.vec limit $5) x
      order by vs.i`,
    [brainId, view.level, view.sections, vectors, depth, ids],
  );
  for (const r of rows) lists[r.i - 1]?.push(r.id);
  return lists;
}

/**
 * The meaning lists, one per vector. Exact when the asker sees fewer than the size line (or the Brain has no finished
 * index): never short, only slower. With an index: a list that comes back shorter than min(MEANING_DEPTH, the visible
 * passages that hold a meaning) is made again exactly, and counted in "fallbacks", so a search is never short
 * because of the index (the trap in product/field-check.md, point 1).
 */
async function meaningLists(
  tx: Tx,
  brainId: string,
  view: AskerView,
  ids: string[],
  vectors: string[],
  scan: PassageSearch["scan"],
  depth: number = MEANING_DEPTH,
): Promise<{ lists: string[][]; path: "exact" | "index" | "none"; fallbacks: number }> {
  if (vectors.length === 0) return { lists: [], path: "none", fallbacks: 0 };
  // JIT off for this transaction, again here: on the local server a vector statement that starts JIT ends the connection
  // (the extension's compiled helper file is from another compiler). Fact search sets it in listsOf (data/answer.ts).
  await tx.query("select set_config('jit', 'off', true)");
  const line = scan?.exactUnder ?? MEANING_EXACT_UNDER;
  if (ids.length < line || !(await hasMeaningIndex(tx, brainId))) {
    return {
      lists: await exactMeaning(tx, brainId, view, ids, vectors, depth),
      path: "exact",
      fallbacks: 0,
    };
  }
  const lists = await indexMeaning(
    tx,
    brainId,
    view,
    ids,
    vectors,
    scan?.maxScanTuples ?? INDEX_MAX_SCAN_TUPLES,
    depth,
    scan?.efSearch ?? INDEX_EF_SEARCH,
  );
  const short = lists.flatMap((l, k) => (l.length < depth ? [k] : []));
  if (short.length === 0) return { lists, path: "index", fallbacks: 0 };
  // Fewer than asked: is that the truth (few visible passages hold a meaning) or the index's reach?
  const held = await tx.query<{ n: number }>(
    `select count(*)::int as n from (select 1 from passage p
        where p.brain_id = $1 and p.id = any($4::uuid[]) and p.meaning is not null and ${ASKER_PARAMS} limit $5) x`,
    [brainId, view.level, view.sections, ids, depth],
  );
  const want = Math.min(depth, held[0]?.n ?? 0);
  const again = short.filter((k) => (lists[k]?.length ?? 0) < want);
  if (again.length === 0) return { lists, path: "index", fallbacks: 0 };
  const exact = await exactMeaning(
    tx,
    brainId,
    view,
    ids,
    again.map((k) => vectors[k] as string),
    depth,
  );
  again.forEach((k, j) => {
    lists[k] = exact[j] ?? [];
  });
  return { lists, path: "index", fallbacks: again.length };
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
  // The word statement groups every passage that holds a question word: 16 MB at 109,000 passages. With the
  // default 4 MB that spills to disk (reports/m11.md). For this transaction only.
  await tx.query("select set_config('work_mem', '32MB', true)");
  const ids = await visibleIds(tx, brainId, view);
  const depth = search.depth ?? null;
  const [words = [], ...also] = await wordRoads(
    tx,
    brainId,
    view,
    ids,
    [search.words, ...(search.alsoWords ?? [])],
    null,
    depth ?? PASSAGE_FETCH_CAP,
  );
  // The nearest passages inside the same rule, for each vector. A passage with no meaning is in the word lists only.
  const vectors = asVectors(search.meaning);
  const {
    lists: meanings,
    path: meaningPath,
    fallbacks,
  } = await meaningLists(tx, brainId, view, ids, vectors, search.scan, depth ?? MEANING_DEPTH);
  const cut = search.cutTo
    ? ((await wordRoads(tx, brainId, view, ids, [search.words], search.cutTo))[0] ?? [])
    : [];
  return { words, also, meanings, cut, visible: ids, meaningPath, fallbacks };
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

/** What a passage search gives back: the passages, and how the search went (for the notes of an answer). */
export type PassageFound = {
  passages: PacketPassage[];
  /** How many passages the asker may see in the Brain; null when no search ran (no word and no meaning). */
  visible: number | null;
  meaningPath: "exact" | "index" | "none";
  /** Meaning lists the index left short that were made again exactly. */
  fallbacks: number;
  /** Task R19b: set only when the date lift moved passages: the window, and how many were lifted. */
  timeLift?: { from: string; to: string; newest: boolean; lifted: number };
};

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
): Promise<PassageFound> {
  const vectors = asVectors(search.meaning);
  if (vectors.length === 0 && search.words.length === 0)
    return { passages: [], visible: null, meaningPath: "none", fallbacks: 0 };
  return inBrain(tx, brainId, async () => {
    const lists = await listsOf(tx, brainId, view, search);
    const info = {
      visible: lists.visible.length,
      meaningPath: lists.meaningPath,
      fallbacks: lists.fallbacks,
    };
    if (vectors.length === 0) return { passages: lists.words, ...info };
    const fused = fuse(
      [lists.words.map((p) => p.id), ...lists.also.map((l) => l.map((p) => p.id))],
      lists.meanings,
      search.mix ?? DEFAULT_MIX,
    );
    const owned = await ownerLifted(tx, brainId, fused, search.owner);
    const timed = await timeLifted(tx, brainId, owned, search.time);
    const mixed = timed.list;
    const have = new Map([...lists.words, ...lists.also.flat()].map((p) => [p.id, p]));
    const missing = mixed.filter((m) => !have.has(m.id)).map((m) => m.id);
    if (missing.length > 0) {
      const more = await tx.query<PassageRow>(
        // Only the passages the mix asks for, read whole; each is one of the visible ids (the rule above).
        `select p.id::text, p.record_id::text, r.title, r.doc_date::text, p.body,
                (select array_agg(c.id::text order by c.id) from claim c
                  where c.brain_id = $1 and c.record_id = p.record_id) as anchors, 0::float8 as score
           from passage p join record r on r.brain_id = p.brain_id and r.id = p.record_id
          where p.brain_id = $1 and p.id = any($4::uuid[]) and p.id = any($5::uuid[]) and ${ASKER_PARAMS}`,
        [brainId, view.level, view.sections, missing, lists.visible],
      );
      for (const r of more) have.set(r.id, toPassage(r));
    }
    return {
      passages: mixed.flatMap((m) => {
        const p = have.get(m.id);
        return p ? [{ ...p, via: m.via }] : [];
      }),
      ...info,
      ...(timed.applied ? { timeLift: timed.applied } : {}),
    };
  });
}

/**
 * Task P10: the other pieces of the tables that these passages are pieces of. A sibling is a passage of the same
 * record with the same context line (headings and header row), that holds table rows, and that the asker may see
 * (the rule above). In the order of the given passages, then by place in the record, not the given ones, at most `cap`.
 */
export async function tablePieces(
  tx: Tx,
  brainId: string,
  view: AskerView,
  ids: string[],
  cap: number,
): Promise<PacketPassage[]> {
  if (ids.length === 0 || cap <= 0) return [];
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<PassageRow>(
      `select x.id, x.record_id, x.title, x.doc_date, x.body, x.anchors, 0::float8 as score
         from (select distinct on (p.id) p.id::text as id, p.record_id::text as record_id, r.title,
                      r.doc_date::text as doc_date, p.body,
                      (select array_agg(c.id::text order by c.id) from claim c
                        where c.brain_id = $1 and c.record_id = p.record_id) as anchors,
                      array_position($4::uuid[], s.id) as rank, p.start_char
                 from passage s
                 join passage p on p.brain_id = s.brain_id and p.record_id = s.record_id
                              and p.context = s.context and p.id <> s.id
                 join record r on r.brain_id = p.brain_id and r.id = p.record_id
                where s.brain_id = $1 and s.id = any($4::uuid[]) and p.id <> all($4::uuid[])
                  and s.context is not null
                  and cardinality(string_to_array(s.body, ' | ')) > 2
                  and cardinality(string_to_array(p.body, ' | ')) > 2
                  and p.id in (select v.id from (${seenIds(6)}) v) and ${ASKER_PARAMS}
                order by p.id, array_position($4::uuid[], s.id)) x
        order by x.rank, x.start_char, x.id
        limit $5`,
      [brainId, view.level, view.sections, ids, cap, view.link ?? null],
    );
    return rows.map(toPassage);
  });
}

/** Task S20 (m3): a passage next to another in the same record: "before" or "after" `of`. */
export type NeighbourPassage = { of: string; side: "before" | "after"; passage: PacketPassage };

/**
 * Task S20 (m3): for each given passage, the one just before and the one just after it in the same record, by
 * (start_char, id), when the asker may see it (the rule above). The neighbour is the very next passage of the record:
 * a hidden one is dropped, never skipped over. Given passages are not removed here (the caller decides what is sent).
 */
export async function passageNeighbours(
  tx: Tx,
  brainId: string,
  view: AskerView,
  ids: string[],
): Promise<NeighbourPassage[]> {
  if (ids.length === 0) return [];
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<PassageRow & { of: string; side: "before" | "after" }>(
      `with src as materialized (
         select s.id, s.record_id, s.start_char from passage s where s.brain_id = $1 and s.id = any($4::uuid[])),
       adj as materialized (
         select s.id as of, 'before'::text as side, n.id
           from src s cross join lateral (
             select p.id from passage p where p.brain_id = $1 and p.record_id = s.record_id
                and (p.start_char, p.id) < (s.start_char, s.id)
              order by p.start_char desc, p.id desc limit 1) n
         union all
         select s.id, 'after'::text, n.id
           from src s cross join lateral (
             select p.id from passage p where p.brain_id = $1 and p.record_id = s.record_id
                and (p.start_char, p.id) > (s.start_char, s.id)
              order by p.start_char, p.id limit 1) n),
       seen as materialized (${seenIds(5)} and p.id in (select a.id from adj a))
       select a.of::text as of, a.side, p.id::text, p.record_id::text, r.title, r.doc_date::text, p.body,
              (select array_agg(c.id::text order by c.id) from claim c
                where c.brain_id = $1 and c.record_id = p.record_id) as anchors, 0::float8 as score
         from adj a
         join passage p on p.brain_id = $1 and p.id = a.id
         join record r on r.brain_id = p.brain_id and r.id = p.record_id
        where p.id in (select v.id from seen v) and ${ASKER_PARAMS}`,
      [brainId, view.level, view.sections, ids, view.link ?? null],
    );
    return rows.map((r) => ({ of: r.of, side: r.side, passage: toPassage(r) }));
  });
}

/** Task O1: the mix with the lift of whose paper it is (./owner.ts). Off (no setting, or b 0): the list as it is. */
export async function ownerLifted(
  tx: Tx,
  brainId: string,
  fused: Fused[],
  owner: PassageSearch["owner"],
): Promise<Fused[]> {
  if (!owner || owner.b <= 0 || fused.length === 0) return fused;
  const read = await ownerRead(
    tx,
    brainId,
    fused.map((f) => f.id),
  );
  if (!leanAllowed(read.kind, read.state)) return fused;
  const lean = leanOf(owner.question, read.own, [...read.metas.values()]);
  return liftList(fused, tiersOf(read), lean, owner.b);
}

/**
 * Task R19b: the mix with the date lift. Only for a question with a time word. A passage's stated dates are its record's
 * doc_date with basis "stated" and the true_from of its facts with basis "stated" (never file, relative or assumed dates, and
 * no date at all counts as none). Passages in the window move up by b; none is removed. Off (no setting, b 0, no time word,
 * no stated date among the candidates): the list as it is, and `applied` is null.
 */
export async function timeLifted(
  tx: Tx,
  brainId: string,
  fused: Fused[],
  time: PassageSearch["time"],
): Promise<{ list: Fused[]; applied: PassageFound["timeLift"] | null }> {
  if (!time || time.b <= 0 || fused.length === 0) return { list: fused, applied: null };
  const asked = readWindow(time.question);
  if (!asked) return { list: fused, applied: null };
  const rows = await tx.query<{ id: string; d: string }>(
    `select p.id::text as id, x.d::text as d
       from passage p
       join record r on r.brain_id = p.brain_id and r.id = p.record_id
      cross join lateral (
        select r.doc_date as d where r.doc_date is not null and r.doc_date_basis = 'stated'
        union
        select c.true_from from claim c
         where c.brain_id = p.brain_id and c.passage_id = p.id and c.true_from is not null and c.date_basis = 'stated') x
      where p.brain_id = $1 and p.id = any($2::uuid[])`,
    [brainId, fused.map((f) => f.id)],
  );
  const stated = new Map<string, string[]>();
  for (const r of rows) stated.set(r.id, [...(stated.get(r.id) ?? []), r.d]);
  const win: ResolvedWindow | null = resolveWindow(
    asked,
    rows.map((r) => r.d),
  );
  if (!win) return { list: fused, applied: null };
  const got = liftByWindow(fused, stated, win, time.b);
  return {
    list: got.list,
    applied: got.lifted > 0 ? { ...win, lifted: got.lifted } : null,
  };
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
              (select count(*) from (${seenIds(4)}) v)::int as visible,
              (select count(*) from passage p where p.brain_id = $1 and p.sensitivity <= $2
                  and not exists (select 1 from claim c where c.brain_id = $1 and c.record_id = p.record_id))::int
                as no_facts`,
      [brainId, view.level, view.sections, view.link ?? null],
    );
    const r = rows[0];
    return { all: r?.all ?? 0, visible: r?.visible ?? 0, hiddenNoFacts: r?.no_facts ?? 0 };
  });
}
