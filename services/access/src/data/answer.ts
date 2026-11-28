// What the Answerer reads and writes in its task's Brain (docs/contracts/data.md, "Matches,
// answers and the exam"; spec section 5). Every statement names the Brain and the asker's view
// (a level and area codes), so a fact above that view is never read, not even to count it.
// SQL takes parameters only. No new index: names and words are folded in the statement, so
// thing_name_trgm cannot serve the name road any more (a scan is fine at our size); the
// exact-words road is worked out at query time.
// Case: the stored text is folded in the statement (work/fold.ts, the letter pairs are parameters)
// and the asker's words and names in code, so the database's language setting does not matter.

import { CAPITALS, fold, foldSql, LATIN_FROM, LATIN_TO, latinSql, SMALLS } from "../work/fold.js";
import { inBrain, type Tx } from "./tx.js";

/** What the asker may see: the highest level and the area codes (as exam_question.asked_as_*). */
export type AskerView = { level: number; sections: string[] };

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
  trueFrom: string | null;
  trueTo: string | null;
  dateBasis: string | null;
  /** The day the Brain learned it. */
  learned: string;
  /** Where it was found: 2 the thing's name, 2 exact words, 1 the words once Turkish letters are made plain, 1 a link one step out. */
  score: number;
};

export type FoundFacts = { facts: PacketFact[] };

/** The most facts one fetch hands to the trim. Trimming to 40 is the worker's, in code. */
export const FETCH_CAP = 200;

/** Only these may be Known: a fact that is current, and Checked or Confirmed. Never a draft. */
const READABLE = `c.state = 'live' and c.trust in ('checked', 'confirmed')
  and c.kind not in ('gap', 'guess', 'idea')`;

/**
 * Two roads, both inside the view. Names: things whose name or other name is close (pg_trgm),
 * their merge group, and links one step out. Exact words: full text, "turkish", on statement and
 * quote. A claim is in when either road reaches it.
 */
export async function findFacts(
  tx: Tx,
  brainId: string,
  view: AskerView,
  search: { names: string[]; words: string[] },
): Promise<FoundFacts> {
  return inBrain(tx, brainId, async () => {
    const seen = `t.brain_id = $1 and t.sensitivity <= $2 and t.section_code = any($3::text[])`;
    const group = await tx.query<{ id: string }>(
      `with recursive hit as (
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
      ],
    );
    const ids = group.map((g) => g.id);
    const next = await tx.query<{ id: string }>(
      `select distinct (case when c.about_id = any($4::uuid[]) then c.to_id else c.about_id end)::text as id
         from claim c
        where c.brain_id = $1 and c.sensitivity <= $2 and c.section_code = any($3::text[])
          and c.kind = 'relation' and ${READABLE}
          and (c.about_id = any($4::uuid[]) or c.to_id = any($4::uuid[]))`,
      [brainId, view.level, view.sections, ids],
    );
    const near = next.map((n) => n.id);
    const rows = await tx.query<{
      id: string;
      kind: string;
      statement: string;
      quote: string | null;
      thing: string | null;
      section: string;
      true_from: string | null;
      true_to: string | null;
      date_basis: string | null;
      learned: string;
      score: number;
    }>(
      `select id, kind, statement, quote, thing, section, true_from, true_to, date_basis, learned,
              (case when named then 2 else 0 end
               + case when worded then 2 when plain then 1 else 0 end
               + case when linked then 1 else 0 end)::int as score
         from (select c.id::text, c.kind, c.body as statement, c.quote, t.name as thing,
                      c.section_code as section, c.true_from::text, c.true_to::text, c.date_basis,
                      (c.created_at at time zone 'UTC')::date::text as learned,
                      (c.about_id = any($4::uuid[]) or c.to_id = any($4::uuid[])) as named,
                      exists (select 1 from unnest($6::text[]) as w(word)
                               where to_tsvector('turkish', ${foldSql("c.body || ' ' || coalesce(c.quote, '')", 8, 9)})
                                     @@ plainto_tsquery('turkish', w.word)) as worded,
                      exists (select 1 from unnest($6::text[]) as w(word)
                               where to_tsvector('turkish', ${latinSql(foldSql("c.body || ' ' || coalesce(c.quote, '')", 8, 9), 10, 11)})
                                     @@ plainto_tsquery('turkish', ${latinSql("w.word", 10, 11)})) as plain,
                      (c.about_id = any($5::uuid[]) or c.to_id = any($5::uuid[])) as linked,
                      c.created_at
                 from claim c left join thing t on t.brain_id = c.brain_id and t.id = c.about_id
                        and t.sensitivity <= $2 and t.section_code = any($3::text[])
                where c.brain_id = $1 and c.sensitivity <= $2 and c.section_code = any($3::text[])
                  and ${READABLE}) x
        where named or worded or plain or linked
        order by score desc, coalesce(true_from, learned) desc, created_at desc, id
        limit $7`,
      [
        brainId,
        view.level,
        view.sections,
        ids,
        near,
        search.words.map(fold),
        FETCH_CAP,
        CAPITALS,
        SMALLS,
        LATIN_FROM,
        LATIN_TO,
      ],
    );
    return {
      facts: rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        statement: r.statement,
        quote: r.quote,
        thing: r.thing,
        section: r.section,
        trueFrom: r.true_from,
        trueTo: r.true_to,
        dateBasis: r.date_basis,
        learned: r.learned,
        score: r.score,
      })),
    };
  });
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
  /** The facts each Known sentence names, with the sentence's number from 0. */
  used: { claimId: string; sentence: number }[];
  /** The hole to log when nothing is Known. Null: none. */
  gap: { section: string; short: string; body: string; level: number } | null;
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
    for (const claimId of new Set(packet.seen)) {
      await tx.query(
        "insert into answer_fact (brain_id, answer_id, claim_id, use) values ($1, $2, $3, 'seen')",
        [brainId, id, claimId],
      );
    }
    for (const u of packet.used) {
      await tx.query(
        `insert into answer_fact (brain_id, answer_id, claim_id, use, sentence)
         values ($1, $2, $3, 'used', $4)`,
        [brainId, id, u.claimId, u.sentence],
      );
    }
    if (packet.gap) {
      await tx.query(
        `insert into claim (brain_id, kind, section_code, short, body, origin, task_id, worker,
                            worker_version, sensitivity_stated)
         values ($1, 'gap', $2, $3, $4, 'worker', $5, $6, $7, $8)`,
        [
          brainId,
          packet.gap.section,
          packet.gap.short,
          packet.gap.body,
          by.taskId,
          by.worker,
          by.version,
          packet.gap.level,
        ],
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
  known: { n: number; sentence: string; facts: string[]; count?: number; sum?: string }[];
  thinking: string | null;
  found: boolean;
  ms_total: number | null;
  oldest_fact: string | null;
  sensitivity: number;
  seen: number;
  used: { claim_id: string; sentence: number; statement: string }[];
  cost_usd: string;
};

/** The answer of one task, its facts used, and what the task cost. Null: none yet. */
export async function answerOfTask(
  tx: Tx,
  brainId: string,
  taskId: string,
): Promise<AnswerView | null> {
  return inBrain(tx, brainId, async () => {
    const a = await tx.query<Omit<AnswerView, "seen" | "used" | "cost_usd">>(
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
      cost_usd: cost[0]?.usd ?? "0",
    };
  });
}
