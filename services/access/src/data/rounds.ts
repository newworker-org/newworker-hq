// A research round's money and its tree of tasks (docs/contracts/api.md, "Research rounds (C5)";
// events.md, "Money", rule 3).
//
// A round is its root task (worker "research-plan", kind "research", no parent) and every task
// below it by parent_id: the fetchers it queued, their Readers, the Checkers and Matchers after
// them. The round's cap is the root's budget_usd, written from the budget row "run:<depth>" when
// the round starts, so it never changes under a running round.
//
// Tasks are not sealed per Brain yet. Since 0040 every task carries root_id, the id of its job's first task, with the
// index task_root (root_id, created_at): the live read (./round-live.ts) takes a round's tasks by it. The walks below
// still go down by parent_id within the root's Brain (task_brain), which gives the same tasks.

import type { BrainKind } from "@hq/contracts";
import { askGap } from "./gap-words.js";
import { queryKey } from "./search.js";
import { shownOk } from "./shown.js";
import { inBrain, type Tx } from "./tx.js";

/** The worker of a round's root task. */
export const ROUND_WORKER = "research-plan";
/** The kind of a round's root task. */
export const ROUND_KIND = "research";
/** How far up the walk from a task to its root goes: reader, fetcher, root is 2. */
export const ROUND_DEPTH_MAX = 10;

export type RoundRoot = {
  id: string;
  brainId: string;
  /** The round's cap in dollars, as plain decimal text. */
  capUsd: string;
};

/**
 * The round a task belongs to: walk up by parent_id, by primary key, at most ROUND_DEPTH_MAX steps,
 * to the first task that is a root. Null when the task is in no round.
 */
export async function roundOf(tx: Tx, taskId: string): Promise<RoundRoot | null> {
  const rows = await tx.query<{ id: string; brain_id: string; cap: string }>(
    `with recursive up as (
       select t.id, t.parent_id, t.worker, t.kind, t.brain_id, t.budget_usd, 0 as depth
         from task t where t.id = $1
       union all
       select p.id, p.parent_id, p.worker, p.kind, p.brain_id, p.budget_usd, up.depth + 1
         from up join task p on p.id = up.parent_id
        where up.depth < $4)
     select id::text, brain_id::text, budget_usd::text as cap from up
      where parent_id is null and worker = $2 and kind = $3 and brain_id is not null
      order by depth limit 1`,
    [taskId, ROUND_WORKER, ROUND_KIND, ROUND_DEPTH_MAX],
  );
  const row = rows[0];
  return row ? { id: row.id, brainId: row.brain_id, capUsd: row.cap } : null;
}

/**
 * The round's money, spent plus held, over the root and every task below it, each counted as
 * spendOf counts one task (its spent_usd, or the sum of its steps if that were ever more, plus
 * what it holds). One recursive query, limited to the root's Brain and to tasks created at or after
 * the root (the index task_brain). Exact decimal text.
 */
export async function roundSpend(tx: Tx, rootId: string): Promise<string> {
  const rows = await tx.query<{ usd: string }>(
    `with recursive root as (select id, brain_id, created_at from task where id = $1),
          r as (
            select id from root
            union all
            select t.id from task t, root, r
             where t.parent_id = r.id and t.brain_id = root.brain_id and t.created_at >= root.created_at)
     select coalesce(sum(greatest(t.spent_usd, s.cost) + t.held_usd), 0)::text as usd
       from r join task t on t.id = r.id
       cross join lateral (select coalesce(sum(x.cost_usd), 0) as cost
                             from run_step x where x.task_id = t.id) s`,
    [rootId],
  );
  return rows[0]?.usd ?? "0";
}

// ---------- what the round's handler (src/work/research-plan.ts) reads and writes ----------

/** One question a round may ask: a hole of the Brain, or a gap fact. */
export type Candidate = {
  /** The key the model and the steps use: the hole's code, or "gap-" and the start of the gap's id. */
  key: string;
  kind: "hole" | "gap";
  /** A hole's code, like "B3". */
  code: string | null;
  /** A gap's claim id. */
  claimId: string | null;
  /** The area's code. */
  area: string;
  /**
   * What is asked, for the research worker only (a machine, between DATA lines): a hole's body, or the gap's body (the
   * Ask's own question when there is one). Never shown to a person: the plan read names a gap by shownBody (B-S6).
   */
  text: string;
};

const GAP_KEY_LENGTH = 8;
/** The highest level a fact can have (data.md, rule 9). */
const MAX_LEVEL = 4;
/** The key of a gap in a round: short and plain, for the model and the steps. */
export const gapKey = (claimId: string) =>
  `gap-${claimId.replace(/-/g, "").slice(0, GAP_KEY_LENGTH)}`;

/**
 * A live gap no live claim closes (a "closes" tie from a live claim), at or below a level. Only the
 * numbers of the statement's parameters go into the text, never a value.
 */
const gapOpen = (brain: number, level: number) =>
  `c.brain_id = $${brain} and c.kind = 'gap' and c.state = 'live' and c.sensitivity <= $${level}
  and not exists (select 1 from claim_tie t join claim x on x.id = t.from_id and x.brain_id = t.brain_id
                   where t.brain_id = c.brain_id and t.to_id = c.id and t.tie = 'closes' and x.state = 'live'
                     and x.kind <> 'target' and ${shownOk("x")})`;

/**
 * R4.1: a question of the kind ("q") answered: a live fact of the Brain that the second reader passed (or that is not
 * a worker's page fact), dated inside the question's window (a JSON object of years per code; an undated fact is never
 * held back). The one rule of roundClosed, the candidates and the round's count of what is left, so a question that
 * only an unchecked or too old fact "answers" is asked again in the next round. Only parameter numbers go in.
 */
const answered = (brain: number, windows: number) =>
  `exists (select 1 from claim c left join record r on r.brain_id = c.brain_id and r.id = c.record_id
            where c.brain_id = $${brain} and c.state = 'live' and c.question_code = q.code and ${shownOk("c")}
              and c.kind <> 'target'
              and (coalesce(c.true_from, r.doc_date) is null
                   or ($${windows}::jsonb ->> q.code) is null
                   or coalesce(c.true_from, r.doc_date)
                        >= current_date - make_interval(years => ($${windows}::jsonb ->> q.code)::int)))`;

/**
 * The questions a round may take, in order, at most "limit", each read with its own limit:
 *   1. the live gaps an Ask left (its answer found nothing), with the person's own question;
 *   2. the holes, in area and question order (an area only we see is left out: it is our opinion
 *      of them, and the open web cannot answer it);
 *   3. the other live gaps, newest first.
 * Only gaps at or below "gapMaxLevel": a gap above it would reach a search engine.
 */
export async function roundCandidates(
  tx: Tx,
  brainId: string,
  input: { limit: number; gapMaxLevel: number; windows?: Readonly<Record<string, number>> },
): Promise<Candidate[]> {
  const kinds = await tx.query<{ kind: BrainKind }>("select kind from brain where id = $1", [
    brainId,
  ]);
  const kind = kinds[0]?.kind;
  if (kind === undefined) return [];
  return inBrain(tx, brainId, async () => {
    const out: Candidate[] = [];
    const taken = new Set<string>();
    const add = (c: Candidate) => {
      if (taken.has(c.key) || out.length >= input.limit) return;
      taken.add(c.key);
      out.push(c);
    };
    const gaps = (rows: { id: string; section_code: string; text: string }[]) => {
      for (const r of rows) {
        add({
          key: gapKey(r.id),
          kind: "gap",
          code: null,
          claimId: r.id,
          area: r.section_code,
          text: r.text,
        });
      }
    };
    // 1. An Ask that found nothing leaves a gap in the same piece of work: its task's answer has the question.
    gaps(
      await tx.query(
        `select c.id::text, c.section_code, a.question as text
           from claim c
           join answer a on a.brain_id = c.brain_id and a.task_id = c.task_id and a.found = false
          where ${gapOpen(1, 2)}
          order by c.created_at desc, c.id limit $3`,
        [brainId, input.gapMaxLevel, input.limit],
      ),
    );
    // 2. The holes of the Brain's kind: questions no live claim answers.
    if (out.length < input.limit) {
      const holes = await tx.query<{ code: string; section_code: string; body: string }>(
        `select q.code, q.section_code, q.body
           from question q join section s on s.brain_kind = q.brain_kind and s.code = q.section_code
          where q.brain_kind = $2 and not s.us_only and not ${answered(1, 4)}
          order by s.pos, s.code, q.pos, q.code limit $3`,
        [brainId, kind, input.limit - out.length, JSON.stringify(input.windows ?? {})],
      );
      for (const h of holes) {
        add({
          key: h.code,
          kind: "hole",
          code: h.code,
          claimId: null,
          area: h.section_code,
          text: h.body,
        });
      }
    }
    // 3. The other live gaps, newest first.
    if (out.length < input.limit) {
      gaps(
        await tx.query(
          `select c.id::text, c.section_code, c.body as text
             from claim c
            where ${gapOpen(1, 2)}
              and not exists (select 1 from answer a
                               where a.brain_id = c.brain_id and a.task_id = c.task_id and a.found = false)
            order by c.created_at desc, c.id limit $3`,
          [brainId, input.gapMaxLevel, input.limit - out.length],
        ),
      );
    }
    return out;
  });
}

/**
 * The gaps the round's own Readers wrote and nothing closes, newest first, at most "limit": what
 * step NEXT may add when the first pass asked fewer questions than the depth allows.
 */
export async function roundOwnGaps(
  tx: Tx,
  brainId: string,
  rootId: string,
  input: { limit: number; gapMaxLevel: number },
): Promise<Candidate[]> {
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<{ id: string; section_code: string; text: string }>(
      `with recursive root as (select id, brain_id, created_at from task where id = $4),
            r as (
              select id from root
              union all
              select t.id from task t, root, r
               where t.parent_id = r.id and t.brain_id = root.brain_id and t.created_at >= root.created_at)
       select c.id::text, c.section_code, c.body as text
         from claim c
        where ${gapOpen(1, 2)} and c.task_id in (select id from r)
        order by c.created_at desc, c.id limit $3`,
      [brainId, input.gapMaxLevel, input.limit, rootId],
    );
    return rows.map((r) => ({
      key: gapKey(r.id),
      kind: "gap" as const,
      code: null,
      claimId: r.id,
      area: r.section_code,
      text: r.text,
    }));
  });
}

/** A question of a round as a step keeps it: keys and ids only, never text. */
export type RoundQuestion = {
  key: string;
  kind: "hole" | "gap";
  code?: string;
  claim_id?: string;
};

/**
 * The keys of the questions that are closed now: a hole with a live claim of its code, a gap a live claim closes.
 * R4.1: only a fact the second reader passed closes one (shown.ts), and a question with a time window (config/
 * research.yaml, question_windows: code to years) only by a fact dated inside it. A fact with no date of its own
 * takes its page's date; one with neither is not held back.
 */
export async function roundClosed(
  tx: Tx,
  brainId: string,
  questions: RoundQuestion[],
  windows: Readonly<Record<string, number>> = {},
): Promise<Set<string>> {
  const codes = questions.filter((q) => q.kind === "hole").map((q) => q.code ?? "");
  const gaps = questions.filter((q) => q.kind === "gap").map((q) => q.claim_id ?? "");
  const closed = new Set<string>();
  await inBrain(tx, brainId, async () => {
    if (codes.length > 0) {
      const rows = await tx.query<{ code: string }>(
        `select q.code from unnest($2::text[]) as q(code) where ${answered(1, 3)}`,
        [brainId, codes, JSON.stringify(windows)],
      );
      for (const r of rows) closed.add(r.code);
    }
    if (gaps.length > 0) {
      // Closed: a live claim ties "closes" to it, or the gap itself is no longer live.
      const rows = await tx.query<{ id: string }>(
        `select g.id::text from claim g
          where g.brain_id = $1 and g.id = any($2::uuid[])
            and (g.state <> 'live'
                 or exists (select 1 from claim_tie t join claim x on x.id = t.from_id and x.brain_id = t.brain_id
                             where t.brain_id = g.brain_id and t.to_id = g.id and t.tie = 'closes'
                               and x.state = 'live' and x.kind <> 'target' and ${shownOk("x")}))`,
        [brainId, gaps],
      );
      for (const r of rows) closed.add(gapKey(r.id));
    }
  });
  return new Set(
    questions
      .filter((q) => (q.kind === "hole" ? closed.has(q.code ?? "") : closed.has(q.key)))
      .map((q) => q.key),
  );
}

/** The results a search kept in its lookup record, as the handler reads them back. */
export type KeptLookup = {
  title: string;
  recordId: string;
  /** The task that ran the search (the lookup's meta.task). */
  taskId: string | null;
  results: {
    rank: number;
    title: string;
    url: string;
    date: string | null;
    snippet: string | null;
  }[];
};

/** The lookup records of these queries (title and kind), found by the query in any case (meta.query_key), or by its exact title for an older record. Nothing else of the Brain is read. */
export async function roundLookups(
  tx: Tx,
  brainId: string,
  titles: string[],
): Promise<KeptLookup[]> {
  if (titles.length === 0) return [];
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<{
      title: string;
      id: string;
      task: string | null;
      results: unknown;
    }>(
      `select title, id::text, meta->>'task' as task, meta->'results' as results
         from record
        where brain_id = $1 and kind = 'web' and origin = 'lookup'
          and (meta->>'query_key' = any($3::text[]) or title = any($2::text[]))`,
      [brainId, titles, titles.map(queryKey)],
    );
    return rows.map((r) => ({
      title: r.title,
      recordId: r.id,
      taskId: r.task,
      results: Array.isArray(r.results) ? (r.results as KeptLookup["results"]) : [],
    }));
  });
}

/** Tasks of the round, other than its root, that are queued, running, waiting, or waiting for a person (0040). */
export async function roundOpenTasks(tx: Tx, rootId: string): Promise<number> {
  const rows = await tx.query<{ n: number }>(
    `with recursive root as (select id, brain_id, created_at from task where id = $1),
          r as (
            select id from root
            union all
            select t.id from task t, root, r
             where t.parent_id = r.id and t.brain_id = root.brain_id and t.created_at >= root.created_at)
     select count(*)::int as n from r join task t on t.id = r.id
      where t.id <> $1 and t.state in ('queued', 'running', 'waiting', 'person')`,
    [rootId],
  );
  return rows[0]?.n ?? 0;
}

/**
 * The round's tasks that have not begun (not the root) are stopped, with the reason: the queued
 * ones and the waiting ones (a Reader the record service started under a fetcher waits until the
 * loop funds it). A task that runs goes on to its end. Answers how many.
 */
export async function stopRoundQueued(tx: Tx, rootId: string, why: string): Promise<number> {
  const rows = await tx.query(
    `with recursive root as (select id, brain_id, created_at from task
                              where id = $1 and parent_id is null and worker = $3 and kind = $4),
          r as (
            select id from root
            union all
            select t.id from task t, root, r
             where t.parent_id = r.id and t.brain_id = root.brain_id and t.created_at >= root.created_at)
     update task set state = 'stopped', handover = $2
      where id in (select id from r) and id <> $1 and state in ('queued', 'waiting')
      returning id`,
    [rootId, why.slice(0, 1000), ROUND_WORKER, ROUND_KIND],
  );
  return rows.length;
}

export type RoundCounts = {
  pagesRead: number;
  newClaims: number;
  costUsd: string;
  gapsLeft: number;
};

/** R4.1, the Denetle step of a pass: what the second reader did to the round's facts so far, and what it cost. */
export type RoundCheck = {
  /** Facts of the round's pages the second reader passed (trust checked). */
  passed: number;
  /** Thrown out: the verdict "broken" (by the model or by code). */
  thrown: number;
  /** "Not sure": left for a person, still unchecked. */
  notSure: number;
  /** Worker facts with no verdict yet: "denetlenmedi". */
  waiting: number;
  /** What the round's checker tasks cost, in USD, as text: its own line of the round's cost. */
  costUsd: string;
};

/** The statement of roundCheck's facts: $1 the Brain, $2 the round's page records. */
export const ROUND_CHECK_SQL = `select count(*) filter (where c.check_verdict = 'holds')::int as passed,
       count(*) filter (where c.check_verdict = 'broken')::int as thrown,
       count(*) filter (where c.check_verdict = 'not_sure')::int as not_sure,
       count(*) filter (where c.check_verdict is null and c.trust = 'draft' and c.state in ('live', 'proposed'))::int as waiting
  from claim c
 where c.brain_id = $1 and c.record_id = any($2::uuid[]) and c.origin = 'worker' and c.passage_id is not null`;

/**
 * R4.1: the Denetle line of a round: the verdicts on the facts of its page records (by id), and the money its
 * checker tasks spent, from their steps. Counts and ids only.
 */
export async function roundCheck(
  tx: Tx,
  brainId: string,
  rootId: string,
  recordIds: string[],
): Promise<RoundCheck> {
  const cost = await tx.query<{ usd: string }>(
    `with recursive root as (select id, brain_id, created_at from task where id = $1),
          r as (
            select id, worker from root join task using (id)
            union all
            select t.id, t.worker from task t, root, r
             where t.parent_id = r.id and t.brain_id = root.brain_id and t.created_at >= root.created_at)
     select coalesce(sum(s.cost_usd), 0)::text as usd from run_step s
      where s.task_id in (select id from r where worker = $2)`,
    [rootId, CHECK_WORKER],
  );
  const rows = await inBrain(tx, brainId, () =>
    tx.query<{ passed: number; thrown: number; not_sure: number; waiting: number }>(
      ROUND_CHECK_SQL,
      [brainId, recordIds],
    ),
  );
  const r = rows[0];
  return {
    passed: r?.passed ?? 0,
    thrown: r?.thrown ?? 0,
    notSure: r?.not_sure ?? 0,
    waiting: r?.waiting ?? 0,
    costUsd: cost[0]?.usd ?? "0",
  };
}

/**
 * R4.2 (0071): a page that refused us. A rule of the site (robots.txt) or an answer of "not allowed" (401, 403, 429,
 * 451) is "engellendi", never "kamuya açık değil": the record service keeps the reason and the status in meta.
 */
export const BLOCKED_PAGE_SQL = `(r.state in ('failed', 'skipped')
   and (r.meta ->> 'reason' = 'robots' or (r.meta ->> 'http_status') in ('401', '403', '429', '451')))`;

/** The statement of roundLooked: $1 the Brain, $2 the round's root, $3 questions, $4 their page ids as JSON arrays. */
export const ROUND_LOOKED_SQL = `insert into looked (brain_id, task_id, question, state, places)
  select $1, $2, q.question,
         case when bool_or(coalesce(${BLOCKED_PAGE_SQL}, false)) then 'blocked' else 'none' end,
         coalesce((array_agg(distinct h.host) filter (where h.host ~ '^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?$'))[1:20],
                  '{}')
    from unnest($3::text[], $4::jsonb[]) as q(question, pages)
    left join lateral jsonb_array_elements_text(q.pages) p(id) on true
    left join record r on r.brain_id = $1 and r.id = p.id::uuid
    left join lateral (select lower(substring(r.url from '^https?://(?:[^/?#@]*@)?(?:www[.])?([^/:?#@]+)')) as host) h
           on true
   where q.question ~ '^[A-Za-z0-9._-]{1,40}$'
   group by q.question
  on conflict (brain_id, task_id, question) do nothing
  returning 1`;

/**
 * R4.2 (0071, list 3 line 8): the round's questions left without an answer, each with the pages read for it: "bakıldı,
 * yok" with the hosts looked at, or "engellendi" when one of them refused us. Written once a round, at its end.
 */
export async function roundLooked(
  tx: Tx,
  brainId: string,
  rootId: string,
  open: { question: string; pages: string[] }[],
): Promise<number> {
  if (open.length === 0) return 0;
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query(ROUND_LOOKED_SQL, [
      brainId,
      rootId,
      open.map((o) => o.question),
      open.map((o) => JSON.stringify(o.pages)),
    ]);
    return rows.length;
  });
}

/** The second reader's worker name (workers/checker.yaml). */
export const CHECK_WORKER = "checker";

/**
 * What a check writes: the round's pages fetched and read (of the placeholder records it queued,
 * by id), the live claims written from them, the money its tasks' steps cost, and the Brain's open
 * questions (holes plus open live gaps).
 */
export async function roundCounts(
  tx: Tx,
  brainId: string,
  rootId: string,
  recordIds: string[],
  windows: Readonly<Record<string, number>> = {},
): Promise<RoundCounts> {
  const kinds = await tx.query<{ kind: BrainKind }>("select kind from brain where id = $1", [
    brainId,
  ]);
  const kind = kinds[0]?.kind ?? "company";
  const cost = await tx.query<{ usd: string }>(
    `with recursive root as (select id, brain_id, created_at from task where id = $1),
          r as (
            select id from root
            union all
            select t.id from task t, root, r
             where t.parent_id = r.id and t.brain_id = root.brain_id and t.created_at >= root.created_at)
     select coalesce(sum(s.cost_usd), 0)::text as usd from run_step s where s.task_id in (select id from r)`,
    [rootId],
  );
  return inBrain(tx, brainId, async () => {
    const read = await tx.query<{ n: number }>(
      `select count(*)::int as n from record
        where brain_id = $1 and id = any($2::uuid[]) and state in ('parsed', 'sorted', 'read')`,
      [brainId, recordIds],
    );
    const claims = await tx.query<{ n: number }>(
      `select count(*)::int as n from claim
        where brain_id = $1 and state = 'live' and record_id = any($2::uuid[])`,
      [brainId, recordIds],
    );
    const left = await tx.query<{ n: number }>(
      `select (select count(*) from question q where q.brain_kind = $2 and not ${answered(1, 4)})::int
            + (select count(*) from claim c where ${gapOpen(1, 3)})::int as n`,
      [brainId, kind, MAX_LEVEL, JSON.stringify(windows)],
    );
    return {
      pagesRead: read[0]?.n ?? 0,
      newClaims: claims[0]?.n ?? 0,
      costUsd: cost[0]?.usd ?? "0",
      gapsLeft: left[0]?.n ?? 0,
    };
  });
}

/** The round's question texts, for the Reader: a hole's body from "question", a gap's body from its claim. */
export async function roundQuestionTexts(
  tx: Tx,
  brainId: string,
  questions: RoundQuestion[],
): Promise<{ key: string; text: string }[]> {
  const kinds = await tx.query<{ kind: BrainKind }>("select kind from brain where id = $1", [
    brainId,
  ]);
  const kind = kinds[0]?.kind;
  if (kind === undefined) return [];
  const codes = questions.filter((q) => q.kind === "hole").map((q) => q.code ?? "");
  const gaps = questions.filter((q) => q.kind === "gap").map((q) => q.claim_id ?? "");
  const text = new Map<string, string>();
  if (codes.length > 0) {
    const rows = await tx.query<{ code: string; body: string }>(
      "select code, body from question where brain_kind = $1 and code = any($2::text[])",
      [kind, codes],
    );
    for (const r of rows) text.set(r.code, r.body);
  }
  if (gaps.length > 0) {
    await inBrain(tx, brainId, async () => {
      // B-S6: a gap an Ask left carries neutral words; the Reader gets the question from its answer row, as the
      // round's candidates do. A machine reads it, between DATA lines (work/reader.ts, roundBlock), never a person.
      const rows = await tx.query<{ id: string; body: string }>(
        `select c.id::text, coalesce(a.question, c.body) as body
           from claim c
           left join answer a on a.brain_id = c.brain_id and a.task_id = c.task_id and a.found = false
                             and ${askGap("c")}
          where c.brain_id = $1 and c.kind = 'gap' and c.id = any($2::uuid[])`,
        [brainId, gaps],
      );
      for (const r of rows) text.set(gapKey(r.id), r.body);
    });
  }
  return questions.flatMap((q) => {
    const t = text.get(q.kind === "hole" ? (q.code ?? "") : q.key);
    return t === undefined ? [] : [{ key: q.key, text: t }];
  });
}

/**
 * The questions of the newest pass step of the round the task belongs to (a note step "queued",
 * target "round pass <n>", written by the root): keys, kinds and ids. Empty when the task is in no round.
 */
export async function roundQuestionsOfTask(
  tx: Tx,
  taskId: string,
): Promise<{ brainId: string; rootId: string; questions: RoundQuestion[] } | null> {
  const root = await roundOf(tx, taskId);
  if (root === null) return null;
  const rows = await tx.query<{ message: { questions?: unknown } | null }>(
    `select message from run_step
      where task_id = $1 and verb = 'queued' and target ~ '^round pass [0-9]+$'
      order by n desc limit 1`,
    [root.id],
  );
  const list = rows[0]?.message?.questions;
  const questions = Array.isArray(list) ? (list as RoundQuestion[]) : [];
  return { brainId: root.brainId, rootId: root.id, questions };
}

/** Titles and states of records of this Brain, by id: the queries (lookups) and pages a round has made. */
export async function roundRecords(
  tx: Tx,
  brainId: string,
  ids: string[],
): Promise<
  {
    id: string;
    title: string;
    state: string;
    origin: string;
    url: string | null;
    final_url: string | null;
  }[]
> {
  if (ids.length === 0) return [];
  return inBrain(tx, brainId, () =>
    tx.query(
      `select id::text, title, state, origin, url, meta ->> 'final_url' as final_url from record
        where brain_id = $1 and id = any($2::uuid[])`,
      [brainId, ids],
    ),
  );
}

/**
 * Task R1.1: one web page record of the Brain, for the list reader: its state and where its raw copy is kept. A page
 * the record service skipped as a copy of another (meta.duplicate_of) gives that one's copy. Null: no such page.
 */
export async function roundPage(
  tx: Tx,
  brainId: string,
  id: string,
): Promise<{ state: string; storageKey: string | null } | null> {
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<{
      state: string;
      storage_key: string | null;
      copy_key: string | null;
    }>(
      `select r.state, r.storage_key,
              (select o.storage_key from record o
                where o.brain_id = r.brain_id and o.id::text = r.meta ->> 'duplicate_of') as copy_key
         from record r
        where r.brain_id = $1 and r.id = $2 and r.kind = 'web'`,
      [brainId, id],
    );
    const r = rows[0];
    if (!r) return null;
    return { state: r.state, storageKey: r.storage_key ?? r.copy_key };
  });
}

/** One row of a public list, as the list reader writes it (task R1.1): a thing with no fact, its source the list page. */
export type ListedRow = { name: string; kind: string; sectionCode: string; typeKey: string | null };

/**
 * Task R1.1: writes the rows of a list page as listed things (migration 0050), once each: a row whose name the page
 * listed already is skipped. Returns how many were new.
 */
export async function roundKeepListed(
  tx: Tx,
  brainId: string,
  listRecordId: string,
  rows: ListedRow[],
): Promise<number> {
  if (rows.length === 0) return 0;
  return inBrain(tx, brainId, async () => {
    const written = await tx.query<{ id: string }>(
      `insert into thing (brain_id, kind, name, section_code, type_key, listed_from)
       select $1, r.kind, r.name, r.section_code, r.type_key, $2
         from unnest($3::text[], $4::text[], $5::text[], $6::text[]) as r(name, kind, section_code, type_key)
       on conflict (brain_id, listed_from, name) where listed_from is not null do nothing
       returning id::text`,
      [
        brainId,
        listRecordId,
        rows.map((r) => r.name),
        rows.map((r) => r.kind),
        rows.map((r) => r.sectionCode),
        rows.map((r) => r.typeKey),
      ],
    );
    return written.length;
  });
}

/** What a pass's plan record holds, in the Brain: per question key, the queries planned for it. */
export type PlannedQueries = Record<string, { q: string; lang: string; country: string }[]>;

const planTitle = (rootId: string, pass: number) => `round plan ${rootId} pass ${pass}`;

/**
 * Keeps the queries a pass planned inside the Brain, before any search, as a lookup record with no
 * text (its meta holds them). A step is not sealed and its message holds ids only. When the pass
 * has its record already (a cut-off take wrote it), that one is kept and its queries are returned:
 * a record is never written twice.
 */
export async function roundPlanKeep(
  tx: Tx,
  brainId: string,
  rootId: string,
  pass: number,
  queries: PlannedQueries,
): Promise<{ id: string; queries: PlannedQueries }> {
  return inBrain(tx, brainId, async () => {
    const title = planTitle(rootId, pass);
    const there = await tx.query<{ id: string; queries: unknown }>(
      `select id::text, meta->'queries' as queries from record
        where brain_id = $1 and kind = 'web' and origin = 'lookup' and title = $2 limit 1`,
      [brainId, title],
    );
    const old = there[0];
    if (old) return { id: old.id, queries: (old.queries ?? {}) as PlannedQueries };
    const rows = await tx.query<{ id: string }>(
      `insert into record (brain_id, kind, origin, title, sensitivity, state, meta)
       values ($1, 'web', 'lookup', $2, 1, 'received', $3::jsonb)
       returning id::text`,
      [brainId, title, JSON.stringify({ round_plan: true, task: rootId, pass, queries })],
    );
    const id = rows[0]?.id;
    if (!id) throw new Error("the plan record was not written");
    return { id, queries };
  });
}

/** The queries a pass's plan record holds. Empty when the record is not in this Brain. */
export async function roundPlanRead(
  tx: Tx,
  brainId: string,
  recordId: string,
): Promise<PlannedQueries> {
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<{ queries: unknown }>(
      `select meta->'queries' as queries from record
        where brain_id = $1 and id = $2 and origin = 'lookup' and meta->>'round_plan' = 'true'`,
      [brainId, recordId],
    );
    return (rows[0]?.queries ?? {}) as PlannedQueries;
  });
}
