// The load test's own data module (task L1). Like the exam's, it is separate from createData: no
// worker can reach it. Every function runs in one transaction as hq_app and names its Brain
// (inBrain). SQL takes parameters only. It writes made-up "Örnek" rows into a database of its own
// and times findFacts as the Answerer calls it. It changes neither findFacts nor the score.

import type { DbPool } from "../platform/types.js";
import { CAPITALS, foldSql, SMALLS } from "../work/fold.js";
import { type AskerView, type FactSearch, findFacts, type PacketFact } from "./answer.js";
import { findPassages, type PacketPassage, type PassageSearch } from "./passages.js";
import { inBrain, type Tx, work } from "./tx.js";

export type NewThing = { name: string; kind: string; section: string };
export type NewFact = {
  kind: string;
  about: string | null;
  to: string | null;
  relation: string | null;
  section: string;
  statement: string;
  quote: string;
  from: string | null;
  level: number;
  trust: "checked" | "draft";
};

const COLUMNS = `brain_id, kind, about_id, to_id, relation, section_code, short, body, origin, quote,
  trust, state, check_verdict, checked_by_worker, checked_by_version, checked_at, true_from,
  date_basis, sensitivity_stated`;

async function insertFacts(tx: Tx, brainId: string, facts: NewFact[]): Promise<string[]> {
  const col = <T>(f: (x: NewFact) => T) => facts.map(f);
  const rows = await tx.query<{ id: string }>(
    `insert into claim (${COLUMNS})
     select $1::uuid, a.kind, a.about_id, a.to_id, a.relation, a.sec, left(a.body, 48), a.body,
            'import', a.quote, a.trust, 'live',
            case when a.trust = 'checked' then 'holds' end,
            case when a.trust = 'checked' then 'ornek-checker' end,
            case when a.trust = 'checked' then 1 end,
            case when a.trust = 'checked' then now() end,
            a.true_from::date, case when a.true_from is not null then 'stated' end, a.level
       from unnest($2::text[], $3::uuid[], $4::uuid[], $5::text[], $6::text[], $7::text[],
                   $8::text[], $9::text[], $10::int[], $11::text[])
            with ordinality as a(kind, about_id, to_id, relation, sec, body, quote, true_from,
                                 level, trust, ord)
      order by a.ord
     returning id::text`,
    [
      brainId,
      col((f) => f.kind),
      col((f) => f.about),
      col((f) => f.to),
      col((f) => f.relation),
      col((f) => f.section),
      col((f) => f.statement),
      col((f) => f.quote),
      col((f) => f.from),
      col((f) => f.level),
      col((f) => f.trust),
    ],
  );
  return rows.map((r) => r.id);
}

export type FindOutcome = { ms: number; over: boolean; facts: PacketFact[] };
export type FindPassagesOutcome = { ms: number; over: boolean; passages: PacketPassage[] };
export type FindPartsOutcome = FindPassagesOutcome & {
  rule: number;
  words: number;
  meaning: number;
  mix: number;
  lists: string[][];
};

/** Rows of a statement that PostgreSQL says it cut at the time limit (57014). */
const isCut = (e: unknown) => (e as { code?: string } | null)?.code === "57014";

export function createLoadTestData(pool: DbPool) {
  return {
    makeBrain: (slug: string, name: string) =>
      work(pool, async (tx) => {
        const rows = await tx.query<{ id: string }>(
          "insert into brain (kind, slug, name, state) values ('company', $1, $2, 'target') returning id::text",
          [slug, name],
        );
        const id = rows[0]?.id;
        if (!id) throw new Error("the Brain was not made");
        return id;
      }),

    /** Writes things, one transaction. Answers name to id. Names must be different. */
    addThings: (brainId: string, things: NewThing[]) =>
      work(pool, (tx) =>
        inBrain(tx, brainId, async () => {
          const rows = await tx.query<{ id: string; name: string }>(
            `insert into thing (brain_id, kind, name, section_code, sensitivity_stated)
             select $1, t.kind, t.name, t.sec, 1
               from unnest($2::text[], $3::text[], $4::text[]) as t(kind, name, sec)
             returning id::text, name`,
            [
              brainId,
              things.map((t) => t.kind),
              things.map((t) => t.name),
              things.map((t) => t.section),
            ],
          );
          return new Map(rows.map((r) => [r.name, r.id]));
        }),
      ),

    /** Writes facts in one transaction. Answers their ids, in the order given. */
    addFacts: (brainId: string, facts: NewFact[]) =>
      work(pool, (tx) => inBrain(tx, brainId, () => insertFacts(tx, brainId, facts))),

    /**
     * Made-up meanings (the loader's own, never the model's): every fact with none gets seeded random
     * numbers, in one piece of work. The search then has a meaning to read for every row. The numbers depend on the
     * row (hashtext * 0): written without that, the database works the array out once and gives every row the same
     * point (found in B2: L1 and P2's "random points" were one point).
     */
    giveMeanings: (brainId: string, seed: number) =>
      work(pool, (tx) =>
        inBrain(tx, brainId, async () => {
          await tx.query("select set_config('jit', 'off', true)"); // see addPassages
          await tx.query("select setseed($1::float8)", [(seed % 1000) / 1000]);
          const done = await tx.query<{ id: string }>(
            `update claim set meaning = (array(select random() - 0.5 + 0 * hashtext(claim.id::text) from generate_series(1, 1024)))::vector
              where brain_id = $1 and meaning is null returning id`,
            [brainId],
          );
          return done.length;
        }),
      ),

    /** Sets the meaning of the named facts (the planted ones), as "[0.1,...]" each. */
    setMeanings: (brainId: string, rows: { id: string; vector: string }[]) =>
      work(pool, (tx) =>
        inBrain(tx, brainId, async () => {
          for (const r of rows) {
            await tx.query(
              "update claim set meaning = $3::vector where brain_id = $1 and id = $2",
              [brainId, r.id, r.vector],
            );
          }
        }),
      ),

    /** How many facts the Brain holds. */
    countFacts: (brainId: string) =>
      work(pool, (tx) =>
        inBrain(tx, brainId, async () => {
          const r = await tx.query<{ n: number }>(
            "select count(*)::int as n from claim where brain_id = $1",
            [brainId],
          );
          return r[0]?.n ?? 0;
        }),
      ),

    /** Of these ids, how many are facts of this Brain (the seal shows others as not there). */
    countOf: (brainId: string, ids: string[]) =>
      work(pool, (tx) =>
        inBrain(tx, brainId, async () => {
          const r = await tx.query<{ n: number }>(
            "select count(*)::int as n from claim where brain_id = $1 and id = any($2::uuid[])",
            [brainId, ids],
          );
          return r[0]?.n ?? 0;
        }),
      ),

    /**
     * findFacts as an answer calls it: one piece of work, as hq_app, the Brain named with inBrain
     * inside findFacts. The only addition is a time limit for this transaction (set_config with
     * true): a call that passes it is cut by the database and reported as "over".
     */
    find: async (
      brainId: string,
      view: AskerView,
      search: FactSearch,
      cutMs: number,
    ): Promise<FindOutcome> => {
      const started = performance.now();
      try {
        const found = await work(pool, async (tx) => {
          await tx.query("select set_config('statement_timeout', $1, true)", [`${cutMs}ms`]);
          return findFacts(tx, brainId, view, search);
        });
        return { ms: performance.now() - started, over: false, facts: found.facts };
      } catch (cause) {
        if (!isCut(cause)) throw cause;
        return { ms: performance.now() - started, over: true, facts: [] };
      }
    },

    /**
     * Passages for the load test (task S2): "count" records, each with one passage of the text of 8 facts
     * in a row and one of those facts linked to it, so the rule that shows a passage sees a record with a fact.
     * Made-up meanings (seeded random numbers) when "meaning" is true. Answers how many passages were made.
     */
    addPassages: (brainId: string, count: number, meaning: boolean, seed: number) =>
      work(pool, (tx) =>
        inBrain(tx, brainId, async () => {
          // JIT off for this piece of work: on the local server the vector extension's compiled helper file
          // is from another compiler, and a big statement that starts JIT ends the connection (FATAL: failed to load summary).
          await tx.query("select set_config('jit', 'off', true)");
          await tx.query("select setseed($1::float8)", [(seed % 1000) / 1000]);
          // Eight facts of text for each passage. While the Brain has eight facts for every passage, the windows
          // do not touch (the first form of this test). With more passages than that the windows slide by fewer
          // facts and overlap, so a Brain can hold about as many passages as facts (a real Brain: 0.58 a fact).
          // Each passage's record gets one fact of its own: the window's first.
          const made = await tx.query<{ id: string; first: string }>(
            `with f as (
               select c.id, c.body, row_number() over (order by c.id) - 1 as rn
                 from claim c where c.brain_id = $1 and c.record_id is null and c.sensitivity <= 2),
             cfg as (
               select count(*)::int as n,
                      case when $2::int * 8 <= count(*) then 8 else greatest(1, count(*)::int / greatest($2::int, 1)) end as stride,
                      least($2::int, count(*)::int) as cnt
                 from f),
             g as (
               select g.g, string_agg(f.body, ' ' order by k.k) as body, (array_agg(f.id order by k.k))[1] as first
                 from cfg cross join generate_series(0, cfg.cnt - 1) g(g) cross join generate_series(0, 7) k(k)
                 join f on f.rn = (g.g::bigint * cfg.stride + k.k) % cfg.n
                group by g.g),
             r as (
               insert into record (brain_id, kind, origin, title, state, sensitivity)
               select $1, 'note', 'typed', 'Örnek belge ' || g.g, 'parsed', 1 from g order by g.g
               returning id, title)
             , p as (
               insert into passage (record_id, brain_id, body, sensitivity, meaning)
               select r.id, $1, g.body, 1,
                      case when $3::boolean then (array(select random() - 0.5 + 0 * hashtext(g.g::text) from generate_series(1, 1024)))::vector end
                 from g join r on r.title = 'Örnek belge ' || g.g
               returning record_id)
             update claim c set record_id = r.id
               from g join r on r.title = 'Örnek belge ' || g.g
              where c.brain_id = $1 and c.id = g.first
              returning c.id::text as id, g.first::text as first`,
            [brainId, count, meaning],
          );
          return made.length;
        }),
      ),

    /**
     * Gives one passage that holds each statement a meaning of its own (the planted facts' points), so the
     * planted question's meaning is near a passage. Answers each passage id (null when none holds the text).
     */
    setPassageMeanings: (brainId: string, rows: { statement: string; vector: string }[]) =>
      work(pool, (tx) =>
        inBrain(tx, brainId, async () => {
          const ids: (string | null)[] = [];
          for (const r of rows) {
            const done = await tx.query<{ id: string }>(
              `update passage set meaning = $3::vector
                where brain_id = $1 and id = (select p.id from passage p where p.brain_id = $1
                                                and strpos(p.body, $2) > 0 order by p.id limit 1)
                returning id::text`,
              [brainId, r.statement, r.vector],
            );
            ids.push(done[0]?.id ?? null);
          }
          return ids;
        }),
      ),

    /**
     * findPassages as an answer calls it, and the seconds by part: the rule for who sees a passage, the word
     * lists, the meaning pass, and what is left (the mix and the reading of the best). A thin Tx times the three
     * statements and passes everything through as it is. Also answers the meaning lists' ids (nearest first),
     * each as the pass returned it, so a list shorter than asked is seen ("asked": MEANING_DEPTH or the visible
     * passages that hold a meaning, whichever is smaller; "short": lists with fewer).
     */
    findPParts: async (
      brainId: string,
      view: AskerView,
      search: PassageSearch,
      cutMs: number,
    ): Promise<FindPartsOutcome> => {
      const started = performance.now();
      const parts = { rule: 0, words: 0, meaning: 0 };
      const lists: string[][] = [];
      let meaningStatements = 0;
      try {
        const found = await work(pool, async (tx) => {
          await tx.query("select set_config('statement_timeout', $1, true)", [`${cutMs}ms`]);
          const spy: Tx = {
            query: async <R>(sql: string, values?: unknown[]) => {
              const t0 = performance.now();
              const rows = await tx.query<R>(sql, values);
              const dt = performance.now() - t0;
              const head = sql.trimStart();
              if (head.startsWith("select x.id::text from (")) parts.rule += dt;
              // The word lists: the word table's statement (0011, "with s"), or the match on each passage's
              // lists (the cut words, or more than TABLE_WORDS_MAX words, "with q").
              else if (
                head.startsWith("with s as materialized") ||
                head.startsWith("with q as materialized")
              )
                parts.words += dt;
              else if (
                sql.includes(".meaning <=>") ||
                sql.includes("halfvec(1024)") ||
                sql.includes("hnsw.")
              ) {
                parts.meaning += dt;
                // Only the first meaning statement's lists (the index pass, or the exact one): a list made again
                // exactly after a short index list is numbered within the redone lists only.
                const lists_rows = (rows as { i?: number }[]).some((r) => r.i !== undefined);
                if (lists_rows && ++meaningStatements > 1) return rows;
                for (const r of rows as { i?: number; id?: string }[]) {
                  if (r.i === undefined || r.id === undefined) continue;
                  const list = lists[r.i - 1] ?? [];
                  list.push(r.id);
                  lists[r.i - 1] = list;
                }
              }
              return rows;
            },
          };
          return findPassages(spy, brainId, view, search);
        });
        const ms = performance.now() - started;
        return {
          ms,
          over: false,
          passages: found.passages,
          rule: parts.rule,
          words: parts.words,
          meaning: parts.meaning,
          mix: ms - parts.rule - parts.words - parts.meaning,
          lists,
        };
      } catch (cause) {
        if (!isCut(cause)) throw cause;
        return {
          ms: performance.now() - started,
          over: true,
          passages: [],
          rule: parts.rule,
          words: parts.words,
          meaning: parts.meaning,
          mix: 0,
          lists,
        };
      }
    },

    /** findPassages as an answer calls it, with the same time limit as "find". */
    findP: async (
      brainId: string,
      view: AskerView,
      search: PassageSearch,
      cutMs: number,
    ): Promise<FindPassagesOutcome> => {
      const started = performance.now();
      try {
        const found = await work(pool, async (tx) => {
          await tx.query("select set_config('statement_timeout', $1, true)", [`${cutMs}ms`]);
          return findPassages(tx, brainId, view, search);
        });
        return { ms: performance.now() - started, over: false, passages: found.passages };
      } catch (cause) {
        if (!isCut(cause)) throw cause;
        return { ms: performance.now() - started, over: true, passages: [] };
      }
    },

    /**
     * EXPLAIN (ANALYZE, BUFFERS) of the search statements findFacts sends, as hq_app, once: the words'
     * statement and, when the search has a meaning, the nearest-by-meaning statement. A thin Tx hands
     * findFacts everything as it is, except that these statements are sent behind
     * "explain (analyze, buffers)". findFacts itself is not changed. The question's vector is shortened
     * in the plan text (it would print 1,024 numbers).
     */
    explain: (brainId: string, view: AskerView, search: FactSearch, limitMs: number) =>
      work(pool, async (tx) => {
        await tx.query("select set_config('statement_timeout', $1, true)", [`${limitMs}ms`]);
        const plan: string[] = [];
        const meaning: string[] = [];
        const short = (line: string) => line.replace(/\[[-0-9.e,]{80,}\]/g, "[vector]");
        const spy: Tx = {
          query: async <R>(sql: string, values?: unknown[]) => {
            const isWords = sql.trimStart().startsWith("with q as materialized");
            const isMeaning = !isWords && sql.includes("n.meaning <=>") && meaning.length === 0;
            if (!isWords && !isMeaning) return tx.query<R>(sql, values);
            const rows = await tx.query<Record<string, string>>(
              `explain (analyze, buffers) ${sql}`,
              values,
            );
            for (const r of rows) (isWords ? plan : meaning).push(short(r["QUERY PLAN"] ?? ""));
            // The words' statement is not read again. The meaning one is: its ids go on to the mix.
            return isWords ? [] : tx.query<R>(sql, values);
          },
        };
        await findFacts(spy, brainId, view, search);
        if (plan.length === 0)
          throw new Error("findFacts did not send the statement that was expected");
        if (search.meaning && meaning.length === 0)
          throw new Error("findFacts did not send the meaning statement that was expected");
        return { words: plan, meaning };
      }),

    /**
     * Facts of the asker's view that hold each word (the search's own folding and "turkish"
     * configuration), and the view's size. For the report: shows the spread is as stated.
     */
    wordCounts: (brainId: string, view: AskerView, words: string[]) =>
      work(pool, (tx) =>
        inBrain(tx, brainId, async () => {
          const rows = await tx.query<{ word: string; df: number; n: number }>(
            `with t as materialized (
               select to_tsvector('turkish', ${foldSql("c.body || ' ' || coalesce(c.quote, '')", 5, 6)}) as v
                 from claim c
                where c.brain_id = $1 and c.sensitivity <= $2 and c.section_code = any($3::text[])
                  and c.state = 'live' and c.trust in ('checked', 'confirmed')
                  and c.kind not in ('gap', 'guess', 'idea'))
             select w.word, count(*) filter (where t.v @@ plainto_tsquery('turkish', w.word))::int as df,
                    count(*)::int as n
               from unnest($4::text[]) as w(word) cross join t
              group by w.word`,
            [brainId, view.level, view.sections, words, CAPITALS, SMALLS],
          );
          return rows;
        }),
      ),

    /** Facts of this Brain under each thing name (for the broad things). */
    factsUnder: (brainId: string, names: string[]) =>
      work(pool, (tx) =>
        inBrain(tx, brainId, async () =>
          tx.query<{ name: string; n: number }>(
            `select t.name, count(c.id)::int as n
               from thing t left join claim c on c.brain_id = t.brain_id and c.about_id = t.id
              where t.brain_id = $1 and t.name = any($2::text[])
              group by t.name`,
            [brainId, names],
          ),
        ),
      ),
  };
}

export type LoadTestData = ReturnType<typeof createLoadTestData>;
