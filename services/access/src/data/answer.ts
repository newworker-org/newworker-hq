// What the Answerer reads and writes in its task's Brain (docs/contracts/data.md, "Matches,
// answers and the exam"; spec section 5). Every statement names the Brain and the asker's view
// (a level and area codes), so a fact above that view is never read, not even to count it.
// SQL takes parameters only. No new index: names and words are folded in the statement, so
// thing_name_trgm cannot serve the name road any more (a scan is fine at our size); the
// exact-words road is worked out at query time.
// Case: the stored text is folded in the statement (work/fold.ts, the letter pairs are parameters)
// and the asker's words and names in code, so the database's language setting does not matter.

import { THING_KINDS_PERSON } from "@hq/contracts";
import {
  CAPITALS,
  fold,
  foldSql,
  LATIN_FROM,
  LATIN_TO,
  latin,
  latinSql,
  SMALLS,
  unmark,
} from "../work/fold.js";
import { DEFAULT_MIX, fuse, MEANING_DEPTH, type Mix, type Via } from "./fuse.js";
import { askGapBody, askGapShort } from "./gap-words.js";
import { inBrain, type Tx } from "./tx.js";
import { nearestSql, wordQueries } from "./word-query.js";

/**
 * What the asker may see: the highest level and the area codes (as exam_question.asked_as_*). `link` (contract line
 * F5.7): the share link a prospect asked through. Then every reader narrows to what that link's guest reads: facts in
 * share_claims_of(link) (0083), passages such a fact rests on, no person. Set only by the Answerer's tools, from the
 * answer row (work/run.ts).
 */
export type AskerView = { level: number; sections: string[]; link?: string | null };

/**
 * Contract line F5.7: the guest's narrowing as SQL, for a statement whose parameter $n is the link (null: no link,
 * nothing narrows) and $n+1 the kinds that are people. `facts(c)`: the fact is one the link's guest reads. `things(t)`:
 * the thing is not a person (a person is level 3, so the level already keeps them out; this says it again).
 */
export function guestSql(n: number) {
  return {
    facts: (alias: string) =>
      `($${n}::uuid is null or ${alias}.id in (select public.share_claims_of($${n}::uuid)))`,
    things: (alias: string) => `($${n}::uuid is null or ${alias}.kind <> all($${n + 1}::text[]))`,
  };
}

/** The two parameters guestSql reads, in its order. */
export const guestParams = (view: AskerView): [string | null, string[]] => [
  view.link ?? null,
  [...THING_KINDS_PERSON],
];

export type PacketFact = {
  id: string;
  kind: string;
  /** The fact's sentence, in Turkish (claim.body). */
  statement: string;
  /** The source's own words. */
  quote: string | null;
  /** The thing it is about. */
  thing: string | null;
  section: string;
  /** The passage it was read from (null: typed by a person). */
  passageId: string | null;
  trueFrom: string | null;
  trueTo: string | null;
  dateBasis: string | null;
  /** The day the Brain learned it. */
  learned: string;
  /**
   * How well it matches, higher is better (R7). Each distinct question word the fact holds adds
   * its weight, ln(1 + N / df): N is the facts the asker may see, df how many of them hold the
   * word, so a rarer word is worth more. A word found only once Turkish letters are made plain
   * counts half. The thing's name adds 0.3 of all the words' weights, and a link one step out adds
   * 0.3 of that. The name is held under 0.35 of "more than half the words, each as light as the
   * lightest" (call: K). A fact with a bare majority of the words, all found only in plain
   * letters, is worth at least 0.5 K. A fact that is both named and linked gets
   * 0.35 K + 0.3 x 0.35 K = 0.455 K, which is under 0.5 K, so a name alone, or a name with a
   * link, never beats a fact that holds most of the words. With no word found the name is 1 and
   * the link 0.3. Only facts the asker may see are counted. The
   * number has no unit: compare it, do not read it. Ties: a fact's own date (newer first, no date
   * last), then the id. The time a fact was written never counts.
   */
  score: number;
  /** Set when search by meaning ran: found by its words, by its meaning, or both. A meaning-only fact has score 0. */
  via?: Via;
};

export type FoundFacts = { facts: PacketFact[] };

/** The most facts one fetch hands to the trim. Trimming to 40 is the worker's, in code. */
export const FETCH_CAP = 200;

/** Only these may be Known: a fact that is current, and Checked or Confirmed. Never a draft. */
const READABLE = `c.state = 'live' and c.trust in ('checked', 'confirmed')
  and c.kind not in ('gap', 'guess', 'idea')`;

type FactRow = {
  id: string;
  kind: string;
  statement: string;
  quote: string | null;
  thing: string | null;
  section: string;
  passage_id: string | null;
  true_from: string | null;
  true_to: string | null;
  date_basis: string | null;
  learned: string;
  score: number;
};

const toFact = (r: FactRow): PacketFact => ({
  id: r.id,
  kind: r.kind,
  statement: r.statement,
  quote: r.quote,
  thing: r.thing,
  section: r.section,
  passageId: r.passage_id,
  trueFrom: r.true_from,
  trueTo: r.true_to,
  dateBasis: r.date_basis,
  learned: r.learned,
  score: r.score,
});

/** A fact's columns, as the search returns them, for facts found by id (meaning only: no word score). */
const factSelect = (
  things: string,
) => `select c.id::text, c.kind, c.body as statement, c.quote, t.name as thing,
       c.section_code as section, c.passage_id::text, c.true_from::text, c.true_to::text, c.date_basis,
       (c.created_at at time zone 'UTC')::date::text as learned, 0::float8 as score
  from claim c
  left join thing t on t.brain_id = c.brain_id and t.id = c.about_id
       and t.sensitivity <= $2 and t.section_code = any($3::text[]) and ${things}`;

/** What a fact search takes. "meaning": the question's vector, or its vector then its rewrites' (as "[0.1,...]"). */
export type FactSearch = {
  names: string[];
  words: string[];
  meaning?: string | string[] | null;
  /** The words of each rewrite of the question: one more word list each, with no names (task S2). */
  alsoWords?: string[][];
  /** The mix of the lists. Left out: equal weights, k 60. */
  mix?: Mix;
  /** Also rank by the words cut to this many letters, for the measure only; it is not mixed in here. */
  cutTo?: number;
};

/** The lists a fact search ranks, before they are mixed: the measure (task S2) mixes them its own ways. */
export type FactLists = {
  /** The facts the words and names reach, best first (R7), with their columns. */
  words: PacketFact[];
  /** The facts each rewrite's words reach, in the same form. */
  also: PacketFact[][];
  /** The ids of the nearest facts for each vector, nearest first. */
  meanings: string[][];
  /** The facts the question's words cut to their first letters reach (only when asked: the grid's retest). */
  cut: PacketFact[];
};

export const asVectors = (meaning: string | string[] | null | undefined): string[] =>
  meaning === null || meaning === undefined ? [] : Array.isArray(meaning) ? meaning : [meaning];

/** The lists of one search, in the asker's view. */
export async function factLists(
  tx: Tx,
  brainId: string,
  view: AskerView,
  search: FactSearch,
): Promise<FactLists> {
  return inBrain(tx, brainId, () => listsOf(tx, brainId, view, search));
}

/**
 * Two roads, both inside the view, scored by matched words (R7). Names: things whose name or other name is close (pg_trgm),
 * their merge group, and links one step out. Exact words: full text, "turkish", on statement and
 * quote. A claim is in when either road reaches it. Beside them, the nearest facts by meaning, for the question
 * and for each rewrite of it; all the lists are mixed by weighted rank (./fuse.ts).
 */
export async function findFacts(
  tx: Tx,
  brainId: string,
  view: AskerView,
  search: FactSearch,
): Promise<FoundFacts> {
  return inBrain(tx, brainId, async () => {
    const lists = await listsOf(tx, brainId, view, search);
    const vectors = asVectors(search.meaning);
    if (vectors.length === 0) return { facts: lists.words };
    const mixed = fuse(
      [lists.words.map((f) => f.id), ...lists.also.map((l) => l.map((f) => f.id))],
      lists.meanings,
      search.mix ?? DEFAULT_MIX,
    );
    const have = new Map([...lists.words, ...lists.also.flat()].map((f) => [f.id, f]));
    const missing = mixed.filter((m) => !have.has(m.id)).map((m) => m.id);
    if (missing.length > 0) {
      const g = guestSql(5);
      const more = await tx.query<FactRow>(
        `${factSelect(g.things("t"))} where c.brain_id = $1 and c.id = any($4::uuid[])
            and c.sensitivity <= $2 and c.section_code = any($3::text[]) and ${READABLE} and ${g.facts("c")}`,
        [brainId, view.level, view.sections, missing, ...guestParams(view)],
      );
      for (const r of more) have.set(r.id, toFact(r));
    }
    return {
      facts: mixed.flatMap((m) => {
        const f = have.get(m.id);
        return f ? [{ ...f, via: m.via }] : [];
      }),
    };
  });
}

async function listsOf(
  tx: Tx,
  brainId: string,
  view: AskerView,
  search: FactSearch,
): Promise<FactLists> {
  // The planner prices the word match high and starts JIT: 0.6 s of compiling for a 0.3 s statement.
  // Off for this transaction only.
  await tx.query("select set_config('jit', 'off', true)");
  // Contract line F5.7: a guest's narrowing, at $9 and $10 of the name road.
  const seen = `t.brain_id = $1 and t.sensitivity <= $2 and t.section_code = any($3::text[]) and ${guestSql(9).things("t")}`;
  // hit is MATERIALIZED: the name match runs once. A new Brain's things are not in the table's statistics yet,
  // so the planner guesses one row and may otherwise run the whole match again for every thing of the Brain.
  const group = await tx.query<{ id: string }>(
    `with recursive hit as materialized (
         select t.id from thing t
          where ${seen}
            and exists (select 1 from unnest($4::text[]) as n(name)
                         where ${foldSql("t.name", 5, 6)} = n.name
                            or ${latinSql(foldSql("t.name", 5, 6), 7, 8)} = ${latinSql("n.name", 7, 8)}
                            or (${foldSql("t.name", 5, 6)} % n.name
                                and similarity(${foldSql("t.name", 5, 6)}, n.name) >= 0.45)
                            or exists (select 1 from unnest(t.aliases) as a(name)
                                        where ${foldSql("a.name", 5, 6)} = n.name
                                           or ${latinSql(foldSql("a.name", 5, 6), 7, 8)} = ${latinSql("n.name", 7, 8)}
                                           or (${foldSql("a.name", 5, 6)} % n.name
                                               and similarity(${foldSql("a.name", 5, 6)}, n.name) >= 0.45)))),
       up as (
         select t.id, t.merged_into from thing t where t.id in (select id from hit)
         union
         select t.id, t.merged_into from thing t join up on t.id = up.merged_into where ${seen}),
       roots as (
         select id from up where not exists (select 1 from up u where u.id = up.merged_into)),
       down as (
         select id from roots
         union
         select t.id from thing t join down d on t.merged_into = d.id where ${seen})
       select id::text from down`,
    [
      brainId,
      view.level,
      view.sections,
      search.names.map(fold),
      CAPITALS,
      SMALLS,
      LATIN_FROM,
      LATIN_TO,
      ...guestParams(view),
    ],
  );
  const ids = group.map((g) => g.id);
  const next = await tx.query<{ id: string }>(
    `select distinct (case when c.about_id = any($4::uuid[]) then c.to_id else c.about_id end)::text as id
         from claim c
        where c.brain_id = $1 and c.sensitivity <= $2 and c.section_code = any($3::text[])
          and c.kind = 'relation' and ${READABLE} and ${guestSql(5).facts("c")}
          and (c.about_id = any($4::uuid[]) or c.to_id = any($4::uuid[]))`,
    [brainId, view.level, view.sections, ids, view.link ?? null],
  );
  const near = next.map((n) => n.id);
  // One run of the words road, for one set of words. The names (ids, near) are the question's alone.
  const wordRoad = async (
    terms: string[],
    named: string[],
    linked: string[],
    cut: number | null = null,
  ): Promise<PacketFact[]> => {
    // Quote marks become spaces on both sides (see MARKS), so “Örnek” is found by Örnek.
    const words = [...new Set(terms.flatMap((w) => unmark(fold(w)).split(/\s+/)))].filter(
      (w) => w.length > 0,
    );
    // $10 and $11: a guest's narrowing (contract line F5.7); $12 the cut.
    const q = wordQueries("w.word", latinSql("w.word", 8, 9), cut === null ? null : 12);
    const g = guestSql(10);
    const rows = await tx.query<FactRow>(
      // q: the question's words, each tested on its own. v: one pass over the asker's facts (also what n counts), on the
      // word lists stored on each fact (claim.words, and claim.words_plain with plain letters; 0008).
      // wt: a word's weight from how many facts of the view hold it.
      // b: the name and link bonus, kept under the sum of "most of the words" (see the comment above).
      `with q as materialized (
         select w.i, ${q.ex} as ex, ${q.pl} as pl
           from unnest($6::text[]) with ordinality as w(word, i)),
       v as materialized (
           select c.id, c.true_from,
                  (c.about_id = any($4::uuid[]) or c.to_id = any($4::uuid[])) as named,
                  (c.about_id = any($5::uuid[]) or c.to_id = any($5::uuid[])) as linked,
                  h.ex_hits, h.pl_hits
             from claim c
             cross join lateral (
               select coalesce(array_agg(q.i) filter (where c.words @@ q.ex), '{}'::bigint[]) as ex_hits,
                      coalesce(array_agg(q.i) filter (where c.words_plain @@ q.pl), '{}'::bigint[]) as pl_hits
                 from q) h
            where c.brain_id = $1 and c.sensitivity <= $2 and c.section_code = any($3::text[])
              and ${READABLE} and ${g.facts("c")}),
       n as (select count(*)::float8 as n from v),
       m as materialized (
         select * from v
          where named or linked or cardinality(ex_hits) > 0 or cardinality(pl_hits) > 0),
       df as (
         select u.i, count(*)::float8 as df
           from m cross join lateral (select distinct x as i from unnest(m.ex_hits || m.pl_hits) x) u
          group by u.i),
       wt as (select df.i, ln(1 + n.n / df.df) as w from df cross join n),
       b as (
         select case when s.cnt = 0 then 1.0
                     else least(0.3 * s.total, 0.35 * (floor(s.cnt / 2.0) + 1) * s.minw) end as name
           from (select count(*) as cnt, coalesce(sum(w), 0) as total, coalesce(min(w), 0) as minw
                   from wt) s),
       top as (
         select m.id, m.true_from,
                round((coalesce((select sum(wt.w * case when wt.i = any(m.ex_hits) then 1.0 else 0.5 end)
                                   from wt where wt.i = any(m.ex_hits || m.pl_hits)), 0)
                       + case when m.named then b.name else 0 end
                       + case when m.linked then 0.3 * b.name else 0 end)::numeric, 6)::float8 as score
           from m cross join b
          order by score desc, m.true_from desc nulls last, m.id
          limit $7)
       select c.id::text, c.kind, c.body as statement, c.quote, t.name as thing,
              c.section_code as section, c.passage_id::text, c.true_from::text, c.true_to::text, c.date_basis,
              (c.created_at at time zone 'UTC')::date::text as learned, top.score
         from top join claim c on c.brain_id = $1 and c.id = top.id
         left join thing t on t.brain_id = c.brain_id and t.id = c.about_id
              and t.sensitivity <= $2 and t.section_code = any($3::text[]) and ${g.things("t")}
        order by top.score desc, top.true_from desc nulls last, top.id`,
      [
        brainId,
        view.level,
        view.sections,
        named,
        linked,
        words,
        FETCH_CAP,
        LATIN_FROM,
        LATIN_TO,
        ...guestParams(view),
        ...(cut === null ? [] : [cut]),
      ],
    );
    return rows.map(toFact);
  };
  const facts = await wordRoad(search.words, ids, near);
  // A rewrite has no names, so it reaches facts by its words alone. No word, no list.
  const also: PacketFact[][] = [];
  for (const terms of search.alsoWords ?? []) {
    also.push(terms.length === 0 ? [] : await wordRoad(terms, [], []));
  }
  // The nearest facts of the same view for each vector (exact order, no index). A fact with no meaning is
  // in the word lists only.
  const vectors = asVectors(search.meaning);
  const meanings: string[][] = vectors.map(() => []);
  if (vectors.length > 0) {
    const nearest = await tx.query<{ i: number; id: string }>(
      nearestSql(
        "with",
        `(select c.id, c.meaning from claim c
          where c.brain_id = $1 and c.sensitivity <= $2 and c.section_code = any($3::text[])
            and ${READABLE} and ${guestSql(6).facts("c")})`,
      ),
      [brainId, view.level, view.sections, vectors, MEANING_DEPTH, view.link ?? null],
    );
    for (const r of nearest) meanings[r.i - 1]?.push(r.id);
  }
  const cutFacts = search.cutTo ? await wordRoad(search.words, [], [], search.cutTo) : [];
  return { words: facts, also, meanings, cut: cutFacts };
}

/**
 * The quotes of the retired or replaced facts read from each of these passages (state superseded
 * or rejected, or a fact that a newer fact replaces). Used only to compare in code: a passage
 * sentence that holds one of them is an old statement (task S1b). Never sent to the model.
 */
export async function retiredQuotes(
  tx: Tx,
  brainId: string,
  passageIds: string[],
  /**
   * Task R19a2 (switch reader_end_dates): a fact counts as replaced only when the newer fact that replaces it is live
   * with trust checked or confirmed. A draft, or a fact the Checker broke, retires nothing. Off: as it was.
   */
  endDates = false,
): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (passageIds.length === 0) return out;
  return inBrain(tx, brainId, async () => {
    const replaced = endDates
      ? `exists (select 1 from claim n where n.brain_id = $1 and n.replaces = c.id
                   and n.state = 'live' and n.trust in ('checked', 'confirmed'))`
      : `exists (select 1 from claim n where n.brain_id = $1 and n.replaces = c.id)`;
    const rows = await tx.query<{ passage_id: string; quote: string }>(
      `select c.passage_id::text, c.quote from claim c
        where c.brain_id = $1 and c.passage_id = any($2::uuid[]) and coalesce(c.quote, '') <> ''
          and c.kind <> 'relation'
          and (c.state in ('superseded', 'rejected') or ${replaced})`,
      [brainId, passageIds],
    );
    for (const r of rows) out.set(r.passage_id, [...(out.get(r.passage_id) ?? []), r.quote]);
    return out;
  });
}

/** A fact and the live, checked newer fact that replaces it (task R19a2). Statements are claim.body. */
export type ReplacedFact = {
  oldPassageId: string;
  oldQuote: string;
  oldStatement: string;
  /** The day the old fact ended: its true_to, else the newer fact's true_from (YYYY-MM-DD). Null: neither is known. */
  replacedOn: string | null;
  newPassageId: string;
  newQuote: string;
  newStatement: string;
};

/**
 * Pairs (old fact, live checked newer fact that replaces it) where either fact was read from one of these passages and
 * the asker may see both (level and areas). An old fact stays live with its period closed (data.md rule 11). A
 * superseded fact is a correction (rule 2), never read here. The ids and the passages are parameters; the Brain is named by the seal and by $1.
 */
export async function replacedFacts(
  tx: Tx,
  brainId: string,
  view: AskerView,
  passageIds: string[],
): Promise<ReplacedFact[]> {
  if (passageIds.length === 0) return [];
  return inBrain(tx, brainId, () =>
    tx.query<ReplacedFact>(
      `select o.passage_id::text as "oldPassageId", o.quote as "oldQuote", o.body as "oldStatement",
              to_char(coalesce(o.true_to, n.true_from), 'YYYY-MM-DD') as "replacedOn",
              n.passage_id::text as "newPassageId", n.quote as "newQuote", n.body as "newStatement"
         from claim n
         join claim o on o.brain_id = n.brain_id and o.id = n.replaces
        where n.brain_id = $1 and n.state = 'live' and n.trust in ('checked', 'confirmed')
          and o.state = 'live' and o.kind <> 'relation' and n.kind <> 'relation'
          and coalesce(o.quote, '') <> '' and coalesce(n.quote, '') <> ''
          and o.passage_id is not null and n.passage_id is not null
          and (o.passage_id = any($2::uuid[]) or n.passage_id = any($2::uuid[]))
          and o.sensitivity <= $3 and o.section_code = any($4::text[])
          and n.sensitivity <= $3 and n.section_code = any($4::text[])
          and ${guestSql(5).facts("o")} and ${guestSql(5).facts("n")}
        order by n.created_at, n.id`,
      [brainId, passageIds, view.level, view.sections, view.link ?? null],
    ),
  );
}

export type AnswerWrite = {
  /** The Known sentences, as the worker keeps them (src/work/answerer.ts, KnownSentence). */
  known: unknown[];
  thinking: string;
  found: boolean;
  msTotal: number;
  oldestFact: string | null;
};

export type AnswerPacket = {
  /** Every fact the model was shown. */
  seen: string[];
  /**
   * Every fact of the record of each passage the model saw, put in as "seen" so the
   * answer's level, worked out from the facts of the packet, is never below the passage's.
   */
  anchors?: string[];
  /** The facts each Known sentence names, with the sentence's number from 0. */
  used: { claimId: string; sentence: number }[];
  /**
   * The hole to log when nothing is Known, by its area and level only: its words are written neutral (B-S6,
   * data/gap-words.ts), never the question. Null: none.
   */
  gap: { section: string; level: number } | null;
};

/** The question of an answer row the task's maker wrote. Null: no such row in this Brain. */
export async function questionOf(
  tx: Tx,
  brainId: string,
  taskId: string,
  answerId: string,
): Promise<string | null> {
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<{ question: string }>(
      "select question from answer where brain_id = $1 and id = $2 and task_id = $3",
      [brainId, answerId, taskId],
    );
    return rows[0]?.question ?? null;
  });
}

/**
 * The turn before this one in its conversation: its question, and the things its answer rested on (most used first).
 * "ownThing": the question asked now names a thing of the Brain itself, so the earlier subject is not carried.
 */
export type EarlierTurn = { question: string; things: string[]; ownThing: boolean };

/**
 * What the previous turn of this answer's conversation was about (conversational query rewriting without a model:
 * the stored turn already holds it). Null: this is the first turn, or the row is not this task's. The things are the
 * live, not merged things of the facts the previous answer used, at most three, most used first.
 */
export async function earlierTurnOf(
  tx: Tx,
  brainId: string,
  taskId: string,
  answerId: string,
  asked: string,
  view: AskerView,
): Promise<EarlierTurn | null> {
  // Contract line F5.7: a guest's question is one turn alone; nothing of another answer steers it.
  if (view.link) return null;
  return inBrain(tx, brainId, async () => {
    const prev = await tx.query<{ id: string; question: string }>(
      `select p.id::text, p.question from answer a
         join answer p on p.brain_id = a.brain_id and p.conversation_id = a.conversation_id and p.turn = a.turn - 1
        where a.brain_id = $1 and a.id = $2 and a.task_id = $3 and a.conversation_id is not null`,
      [brainId, answerId, taskId],
    );
    const before = prev[0];
    if (!before) return null;
    // Read under the asker's view as it is now (review SW6, 5): a fact since rejected, or now above their level or
    // outside their sections, steers nothing, and neither does a thing they cannot see.
    const things = await tx.query<{ name: string }>(
      `select t.name from answer_fact f
         join claim c on c.brain_id = f.brain_id and c.id = f.claim_id
         join thing t on t.brain_id = c.brain_id and t.id = c.about_id
        where f.brain_id = $1 and f.answer_id = $2 and f.use = 'used' and t.merged_into is null
          and c.sensitivity <= $3 and c.section_code = any($4::text[]) and ${READABLE}
          and t.sensitivity <= $3 and t.section_code = any($4::text[])
        group by t.id, t.name order by count(*) desc, t.name limit 3`,
      [brainId, before.id, view.level, view.sections],
    );
    // A follow-up that names a thing of its own changes subject (review SW6, 4): rewriting resolves a reference, it
    // never stacks two subjects. Only a whole name counts (review SW6-2, 4): the name's words, folded, stand as a run
    // of whole words in the question, never inside another word. A name has three letters or more, an alias four.
    const own = await tx.query<{ hit: boolean }>(
      `select exists (
         select 1 from thing t
          where t.brain_id = $1 and t.merged_into is null
            and t.sensitivity <= $3 and t.section_code = any($4::text[])
            and ((char_length(btrim(t.name)) >= 3 and strpos($2, ${wordsSql("t.name")}) > 0)
                 or exists (select 1 from unnest(t.aliases) as a(name)
                             where char_length(btrim(a.name)) >= 4 and strpos($2, ${wordsSql("a.name")}) > 0))) as hit`,
      [
        brainId,
        questionWords(asked),
        view.level,
        view.sections,
        CAPITALS,
        SMALLS,
        LATIN_FROM,
        LATIN_TO,
      ],
    );
    return {
      question: before.question,
      things: things.map((t) => t.name),
      ownThing: own[0]?.hit === true,
    };
  });
}

/** Words that point back at a thing already spoken of: "bu vade" is the earlier one, not a thing of that name. */
const POINTERS = new Set(["bu", "su", "o", "bunun", "sunun", "onun", "bunu", "sunu", "onu"]);

/**
 * The question as whole words for the name match of `earlierTurn` (review SW6-2, 4): Turkish fold, plain Latin
 * letters, every run of other characters one space, a space at each end. A word right after a pointer ("bu", "şu",
 * "o") is left out, since "Bu vade" refers back and names no new thing.
 */
export function questionWords(question: string): string {
  const words = latin(fold(unmark(question)))
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w !== "");
  const kept = words.map((w, i) => (i > 0 && POINTERS.has(words[i - 1] as string) ? "" : w));
  return ` ${kept.join(" ")} `;
}

/** The same words of a name in SQL, padded with a space each side; the fold's letters are $5 to $8. */
const wordsSql = (expression: string): string =>
  `' ' || btrim(regexp_replace(${latinSql(foldSql(expression, 5, 6), 7, 8)}, '[^a-z0-9]+', ' ', 'g')) || ' '`;

/**
 * Fills the answer row the task's maker wrote (found false, known empty, ms_total null): the Known
 * sentences, Thinking, one row per fact seen and per fact a Known sentence names, and the gap, all
 * in one piece of work. Once: a row with ms_total set is finished, and a second call writes
 * nothing. The answer's level is the database's to work out.
 */
export async function writeAnswer(
  tx: Tx,
  brainId: string,
  by: { taskId: string; worker: string; version: number; answerId: string },
  answer: AnswerWrite,
  packet: AnswerPacket,
): Promise<{ id: string; already: boolean }> {
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<{ id: string }>(
      `update answer set known = $4::jsonb, thinking = $5, found = $6, ms_total = $7,
                         oldest_fact = $8::date
        where brain_id = $1 and id = $2 and task_id = $3 and ms_total is null
        returning id::text`,
      [
        brainId,
        by.answerId,
        by.taskId,
        JSON.stringify(answer.known),
        answer.thinking,
        answer.found,
        Math.max(0, Math.round(answer.msTotal)),
        answer.oldestFact,
      ],
    );
    const id = rows[0]?.id;
    if (!id) {
      const done = await tx.query<{ id: string }>(
        "select id::text from answer where brain_id = $1 and id = $2 and task_id = $3",
        [brainId, by.answerId, by.taskId],
      );
      if (done[0]) return { id: done[0].id, already: true };
      throw new Error("the task's answer row is not there");
    }
    // One statement for every row (task B2): the rows are the same, in the same order. The statement-level trigger
    // of a later migration then works the answer's level out once; today's row trigger still does it for each row.
    const seen = [...new Set([...packet.seen, ...(packet.anchors ?? [])])];
    await tx.query(
      `insert into answer_fact (brain_id, answer_id, claim_id, use, sentence)
       select $1, $2, r.claim_id, r.use, r.sentence
         from unnest($3::uuid[], $4::text[], $5::int[]) with ordinality as r(claim_id, use, sentence, n)
        order by r.n`,
      [
        brainId,
        id,
        [...seen, ...packet.used.map((u) => u.claimId)],
        [...seen.map(() => "seen"), ...packet.used.map(() => "used")],
        [...seen.map(() => null), ...packet.used.map((u) => u.sentence)],
      ],
    );
    if (packet.gap) {
      // B-S6: the gap names its area only, never the question (data/gap-words.ts). The asker has the question in
      // their chat; research reads it from this answer row.
      await tx.query(
        `insert into claim (brain_id, kind, section_code, short, body, origin, task_id, worker,
                            worker_version, sensitivity_stated)
         select x.brain_id, 'gap', x.section_code, ${askGapShort("x")}, ${askGapBody("x")}, 'worker', $3, $4, $5, $6
           from (select $1::uuid as brain_id, $2::text as section_code) x`,
        [brainId, packet.gap.section, by.taskId, by.worker, by.version, packet.gap.level],
      );
    }
    return { id, already: false };
  });
}

/**
 * An Answerer task that waits to be taken, and its answer row, in one piece of work. The task's
 * input holds ids and codes only (rule 8): the question sits in the answer row, which is not
 * finished until ms_total is set. Answers the task's id and the answer's id.
 */
export async function queueAnswer(
  tx: Tx,
  brainId: string,
  input: {
    question: string;
    asked_by: string | null;
    asked_as: { level: number; sections: string[] };
  },
  budgetUsd: string,
): Promise<{ task: string; answer: string }> {
  const answer = crypto.randomUUID();
  const rows = await tx.query<{ id: string }>(
    `insert into task (brain_id, worker, kind, trigger, input, budget_usd, state, asked_by)
     values ($1, 'answerer', 'ask', 'hand', $2::jsonb, $3::numeric, 'queued', $4) returning id::text`,
    [
      brainId,
      JSON.stringify({ answer_id: answer, asked_by: input.asked_by, asked_as: input.asked_as }),
      budgetUsd,
      input.asked_by,
    ],
  );
  const task = rows[0]?.id;
  if (!task) throw new Error("the task was not written");
  await inBrain(tx, brainId, () =>
    tx.query(
      `insert into answer (id, brain_id, task_id, question, asked_by, known, found, ms_total, sensitivity)
       values ($1, $2, $3, $4, $5, '[]'::jsonb, false, null, 2)`,
      [answer, brainId, task, input.question, input.asked_by],
    ),
  );
  return { task, answer };
}

export type AnswerView = {
  id: string;
  question: string;
  asked_by: string | null;
  known: {
    n: number;
    sentence: string;
    facts: string[];
    /** The passages a sentence quotes: the passage's id and the exact quote cut from it. */
    passages?: { id: string; quote: string }[];
    count?: number;
    sum?: string;
  }[];
  thinking: string | null;
  found: boolean;
  ms_total: number | null;
  oldest_fact: string | null;
  sensitivity: number;
  seen: number;
  used: { claim_id: string; sentence: number; statement: string }[];
  /** The source of each sentence that quotes a passage: where it is and what it says. */
  passages: { sentence: number; passage_id: string; quote: string; record_title: string }[];
  cost_usd: string;
};

/**
 * The passages the Known sentences quote, each with its record's title: what a person needs to see
 * under a sentence that rests on source text. Also used by the exam sheet.
 */
export async function quotedPassages(
  tx: Tx,
  brainId: string,
  known: { n?: number; passages?: { id: string; quote: string }[] }[],
): Promise<AnswerView["passages"]> {
  const quoted = known.flatMap((k) =>
    (k.passages ?? []).map((p) => ({ sentence: k.n ?? 0, id: p.id, quote: p.quote })),
  );
  if (quoted.length === 0) return [];
  const titles = await tx.query<{ id: string; title: string }>(
    `select p.id::text, r.title from passage p
       join record r on r.brain_id = p.brain_id and r.id = p.record_id
      where p.brain_id = $1 and p.id = any($2::uuid[])`,
    [brainId, quoted.map((q) => q.id)],
  );
  return quoted.map((q) => ({
    sentence: q.sentence,
    passage_id: q.id,
    quote: q.quote,
    record_title: titles.find((t) => t.id === q.id)?.title ?? "",
  }));
}

/** The answer of one task, its facts used, and what the task cost. Null: none yet. */
export async function answerOfTask(
  tx: Tx,
  brainId: string,
  taskId: string,
): Promise<AnswerView | null> {
  return inBrain(tx, brainId, async () => {
    const a = await tx.query<Omit<AnswerView, "seen" | "used" | "passages" | "cost_usd">>(
      `select id::text, question, asked_by::text, known, thinking, found, ms_total,
              oldest_fact::text, sensitivity::int
         from answer where brain_id = $1 and task_id = $2`,
      [brainId, taskId],
    );
    const row = a[0];
    if (!row) return null;
    const facts = await tx.query<{
      claim_id: string;
      use: string;
      sentence: number | null;
      statement: string;
    }>(
      `select f.claim_id::text, f.use, f.sentence, c.body as statement
         from answer_fact f join claim c on c.brain_id = f.brain_id and c.id = f.claim_id
        where f.brain_id = $1 and f.answer_id = $2 order by f.sentence nulls last, f.created_at`,
      [brainId, row.id],
    );
    const passages = await quotedPassages(tx, brainId, row.known);
    const cost = await tx.query<{ usd: string }>(
      "select coalesce(sum(cost_usd), 0)::text as usd from run_step where task_id = $1",
      [taskId],
    );
    return {
      ...row,
      seen: facts.filter((f) => f.use === "seen").length,
      used: facts
        .filter((f) => f.use === "used")
        .map((f) => ({ claim_id: f.claim_id, sentence: f.sentence ?? 0, statement: f.statement })),
      passages,
      cost_usd: cost[0]?.usd ?? "0",
    };
  });
}
