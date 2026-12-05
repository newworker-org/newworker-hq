// The Sorter's reads and writes (job B3; workers/sorter.yaml; config/sorter.yaml). Every function
// names the Brain for its own statements (inBrain), so the seal decides row by row. SQL takes
// parameters only: ids, dates and codes go as parameters and arrays, never joined into the text.
// The rules live in src/work/sorter-rules.ts and are pure; this file reads, writes, and nothing else.
//
// Bounded: a page is `page` facts read by key (id after the last one done, never an offset); the
// older facts are read by claim_about with a lateral limit; one statement for a whole page.
//
// Brain words: queue_item and run_step are not sealed per Brain, so nothing written here to
// queue_item holds a fact's text, a quote, a thing's name or a file name. Titles are fixed
// texts and payloads hold ids and fixed codes only.

import { holdTask } from "./loop.js";
import { inBrain, type Tx } from "./tx.js";

export type SortFact = {
  id: string;
  aboutId: string | null;
  thingName: string | null;
  thingKind: string | null;
  /** The kind of the thing that thing is merged into, when it is merged. */
  mergedKind: string | null;
  /** The thing, what it is merged into, and what is merged into either (one hop). Empty with no thing. */
  family: string[];
  section: string;
  body: string;
  quote: string | null;
  trueFrom: string | null;
  trueTo: string | null;
  trust: string;
  checkVerdict: string | null;
  dateBasis: string | null;
  questionCode: string | null;
  /** No fact from another record is about this fact's thing or its family. */
  newThing: boolean;
  /** No other live fact of the Brain answers this fact's question_code. */
  closesGap: boolean;
};

export type SortPage = {
  record: { title: string; date: string | null; batchId: string | null } | null;
  brainKind: string;
  /** The screen order of the Brain's areas (section.pos). */
  areaOrder: Record<string, number>;
  /** At most `page` facts, by id. */
  facts: SortFact[];
  /** True when facts after these remain: the next page starts after the last of these. */
  more: boolean;
};

export type OlderFact = {
  id: string;
  aboutId: string | null;
  thingName: string | null;
  section: string;
  body: string;
  quote: string | null;
  trueFrom: string | null;
  trueTo: string | null;
  trust: string;
  state: string;
  recordId: string;
  title: string;
  date: string | null;
};

/** Older facts for one new fact (`forId`), or for every new fact with no thing in an area (`forSection`). */
export type OlderRow = OlderFact & { forId: string | null; forSection: string | null };

type FactRow = {
  id: string;
  about_id: string | null;
  thing_name: string | null;
  thing_kind: string | null;
  merged_kind: string | null;
  family: string[];
  section_code: string;
  body: string;
  quote: string | null;
  true_from: string | null;
  true_to: string | null;
  trust: string;
  check_verdict: string | null;
  date_basis: string | null;
  question_code: string | null;
};

/**
 * The next page of the facts a Sorter run sorts: this record, this Brain, written by a worker with a
 * passage, live, not confirmed, and either checked by the parent Checker task or not checked at all.
 * `parentTaskId` null (a hand task): every fact of the record that passes the other tests.
 */
export async function sortPage(
  tx: Tx,
  brainId: string,
  input: { recordId: string; parentTaskId: string | null; after: string | null; page: number },
): Promise<SortPage> {
  return inBrain(tx, brainId, async () => {
    const rec = await tx.query<{ title: string; date: string | null; batch_id: string | null }>(
      `select title, coalesce(doc_date, (file_date at time zone 'UTC')::date)::text as date,
              batch_id::text
         from record where brain_id = $1 and id = $2`,
      [brainId, input.recordId],
    );
    const kind = await tx.query<{ kind: string }>("select kind from brain where id = $1", [
      brainId,
    ]);
    const brainKind = kind[0]?.kind ?? "company";
    const areas = await tx.query<{ code: string; pos: number }>(
      "select code, pos from section where brain_kind = $1",
      [brainKind],
    );
    const rows = await tx.query<FactRow>(
      `select c.id::text, c.about_id::text, t.name as thing_name, t.kind as thing_kind,
              m.kind as merged_kind,
              case when c.about_id is null then '{}'::text[] else array(
                select y::text from (
                  select c.about_id as y
                  union select t.merged_into
                  union select x.id from thing x
                         where x.brain_id = c.brain_id and x.merged_into in (c.about_id, t.merged_into)
                ) q where y is not null) end as family,
              c.section_code, c.body, c.quote, c.true_from::text, c.true_to::text, c.trust,
              c.check_verdict, c.date_basis, c.question_code
         from claim c
         left join thing t on t.brain_id = c.brain_id and t.id = c.about_id
         left join thing m on m.brain_id = c.brain_id and m.id = t.merged_into
        where c.brain_id = $1 and c.record_id = $2 and c.origin = 'worker'
          and c.passage_id is not null and c.state = 'live' and c.trust <> 'confirmed'
          and ($3::uuid is null or c.checked_task_id = $3 or c.check_verdict is null)
          and ($4::uuid is null or c.id > $4)
        order by c.id
        limit $5`,
      [brainId, input.recordId, input.parentTaskId, input.after, input.page + 1],
    );
    const more = rows.length > input.page;
    const page = rows.slice(0, input.page);
    const known = await knownMarks(tx, brainId, input.recordId, page);
    return {
      record: rec[0] ? { title: rec[0].title, date: rec[0].date, batchId: rec[0].batch_id } : null,
      brainKind,
      areaOrder: Object.fromEntries(areas.map((a) => [a.code, a.pos])),
      facts: page.map((r) => ({
        id: r.id,
        aboutId: r.about_id,
        thingName: r.thing_name,
        thingKind: r.thing_kind,
        mergedKind: r.merged_kind,
        family: r.family,
        section: r.section_code,
        body: r.body,
        quote: r.quote,
        trueFrom: r.true_from,
        trueTo: r.true_to,
        trust: r.trust,
        checkVerdict: r.check_verdict,
        dateBasis: r.date_basis,
        questionCode: r.question_code,
        // A fact with no thing is about the Brain's own subject: never "a new thing".
        newThing: r.about_id !== null && !known.things.has(r.id),
        closesGap: r.question_code !== null && !known.questions.has(r.question_code),
      })),
      more,
    };
  });
}

/**
 * One statement for the whole page: which facts have a fact of another record about their thing or
 * family, and which question codes another live fact of the Brain already answers.
 */
async function knownMarks(
  tx: Tx,
  brainId: string,
  recordId: string,
  page: FactRow[],
): Promise<{ things: Set<string>; questions: Set<string> }> {
  const out = { things: new Set<string>(), questions: new Set<string>() };
  if (page.length === 0) return out;
  const withThing = page
    .filter((r) => r.about_id !== null)
    .map((r) => ({ id: r.id, family: r.family }));
  const codes = [
    ...new Set(page.map((r) => r.question_code).filter((q): q is string => q !== null)),
  ];
  const rows = await tx.query<{ k: string; ref: string }>(
    `select 'thing' as k, x.id::text as ref
       from jsonb_to_recordset($2::jsonb) as x(id uuid, family uuid[])
      where exists (select 1 from claim c
                     where c.brain_id = $1 and c.about_id = any(x.family)
                       and c.record_id is distinct from $3::uuid and c.state in ('live', 'proposed'))
     union all
     select 'question', q
       from unnest($4::text[]) as q
      where exists (select 1 from claim c
                     where c.brain_id = $1 and c.question_code = q and c.state = 'live'
                       and c.kind <> 'gap' and c.record_id is distinct from $3::uuid)`,
    [brainId, JSON.stringify(withThing), recordId, codes],
  );
  for (const r of rows) (r.k === "thing" ? out.things : out.questions).add(r.ref);
  return out;
}

type OlderSql = {
  for_id: string | null;
  for_section: string | null;
  id: string;
  about_id: string | null;
  thing_name: string | null;
  section_code: string;
  body: string;
  quote: string | null;
  true_from: string | null;
  true_to: string | null;
  trust: string;
  state: string;
  record_id: string;
  title: string;
  date: string | null;
};

/**
 * The older facts of a whole page in one statement. For a fact with a thing: facts about the same
 * family in the same area, from another record, with a passage, live (or an earlier waiting fact of
 * a worker), whose period overlaps, newest first, at most `readPerFact`. For facts with no thing:
 * the same, once for each area (all facts with no thing in an area count as one thing).
 */
export async function sortCandidates(
  tx: Tx,
  brainId: string,
  recordId: string,
  facts: SortFact[],
  readPerFact: number,
): Promise<OlderRow[]> {
  if (facts.length === 0) return [];
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<OlderSql>(
      `with f as (
         select * from jsonb_to_recordset($2::jsonb)
           as x(id uuid, about_id uuid, family uuid[], section text, d_from date, d_to date))
       select f.id::text as for_id, null::text as for_section, o.*
         from f cross join lateral (
           select c.id::text, c.about_id::text, t.name as thing_name, c.section_code, c.body, c.quote,
                  c.true_from::text, c.true_to::text, c.trust, c.state, c.record_id::text, r.title,
                  coalesce(r.doc_date, (r.file_date at time zone 'UTC')::date)::text as date
             from claim c
             join record r on r.brain_id = c.brain_id and r.id = c.record_id
             left join thing t on t.brain_id = c.brain_id and t.id = c.about_id
            where c.brain_id = $1 and f.about_id is not null and c.about_id = any(f.family)
              and c.section_code = f.section and c.record_id is distinct from $3::uuid
              and c.passage_id is not null
              and (c.state = 'live' or (c.state = 'proposed' and c.origin = 'worker'))
              and (c.true_to is null or f.d_from is null or c.true_to >= f.d_from)
              and (f.d_to is null or c.true_from is null or c.true_from <= f.d_to)
            order by c.created_at desc, c.id desc
            limit $4) o
       union all
       select null, s.section, o.*
         from (select distinct section from f where about_id is null) s cross join lateral (
           select c.id::text, c.about_id::text, null::text, c.section_code, c.body, c.quote,
                  c.true_from::text, c.true_to::text, c.trust, c.state, c.record_id::text, r.title,
                  coalesce(r.doc_date, (r.file_date at time zone 'UTC')::date)::text as date
             from claim c
             join record r on r.brain_id = c.brain_id and r.id = c.record_id
            where c.brain_id = $1 and c.about_id is null and c.section_code = s.section
              and c.record_id is distinct from $3::uuid and c.passage_id is not null
              and (c.state = 'live' or (c.state = 'proposed' and c.origin = 'worker'))
            order by c.created_at desc, c.id desc
            limit $4) o`,
      [
        brainId,
        JSON.stringify(
          facts.map((x) => ({
            id: x.id,
            about_id: x.aboutId,
            family: x.family,
            section: x.section,
            d_from: x.trueFrom,
            d_to: x.trueTo,
          })),
        ),
        recordId,
        readPerFact,
      ],
    );
    return rows.map((r) => ({
      forId: r.for_id,
      forSection: r.for_section,
      id: r.id,
      aboutId: r.about_id,
      thingName: r.thing_name,
      section: r.section_code,
      body: r.body,
      quote: r.quote,
      trueFrom: r.true_from,
      trueTo: r.true_to,
      trust: r.trust,
      state: r.state,
      recordId: r.record_id,
      title: r.title,
      date: r.date,
    }));
  });
}

/** What the page writes for one waiting fact. `title` and every code are fixed texts. */
export type WaitingWrite = {
  claimId: string;
  kind: "clash" | "approve";
  title: string;
  reasons: string[];
  otherIds: string[];
  area: string;
  /** The older facts this one clashes with: one `clashes` tie each. */
  clashesWith: string[];
};

export type PageWrite = {
  recordId: string;
  batchId: string | null;
  waiting: WaitingWrite[];
  /** The facts that stay live as onaysız, with their area: the spot checks are picked from these. */
  live: { id: string; area: string }[];
};

export type SpotExisting = { claimId: string; recordId: string | null; area: string | null };

/** The spot checks the batch already has, as the pick sees them, and the ids it picks. Pure; src/work/sorter-rules.ts. */
export type PickSpots = (existing: SpotExisting[]) => string[];

export type Written = { moved: number; ties: number; items: number; spots: number };

/**
 * One page, all or none, under the record's lock: the waiting facts go to proposed, the ties of the
 * clashes, one Queue item for each fact that moved and has none open, then the spot checks under the
 * batch's lock. Every guard makes a second run of the same page write nothing. A runner that lost
 * its lease writes nothing.
 */
export async function writeSort(
  tx: Tx,
  brainId: string,
  by: { taskId: string; worker: string; attempts: number },
  page: PageWrite,
  pick: PickSpots,
  limits: { perBatch: number },
): Promise<Written> {
  if (!(await holdTask(tx, { id: by.taskId, attempts: by.attempts }))) {
    throw new Error("the task is no longer this runner's: no sorting was written");
  }
  return inBrain(tx, brainId, async () => {
    await tx.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [
      `sorter:record:${page.recordId}`,
    ]);
    const out: Written = { moved: 0, ties: 0, items: 0, spots: 0 };
    if (page.waiting.length > 0) {
      const moved = await tx.query<{ id: string }>(
        `update claim set state = 'proposed'
          where brain_id = $1 and id = any($2::uuid[]) and state = 'live' and trust <> 'confirmed'
          returning id::text`,
        [brainId, page.waiting.map((w) => w.claimId)],
      );
      const movedIds = new Set(moved.map((m) => m.id));
      out.moved = movedIds.size;
      const mine = page.waiting.filter((w) => movedIds.has(w.claimId));
      const from: string[] = [];
      const to: string[] = [];
      for (const w of mine) {
        for (const old of w.clashesWith) {
          from.push(w.claimId);
          to.push(old);
        }
      }
      if (from.length > 0) {
        const ties = await tx.query(
          `insert into claim_tie (brain_id, from_id, to_id, tie)
           select $1, f, t, 'clashes' from unnest($2::uuid[], $3::uuid[]) as x(f, t)
           on conflict do nothing returning from_id`,
          [brainId, from, to],
        );
        out.ties = ties.length;
      }
      if (mine.length > 0) {
        const items = await tx.query(
          `insert into queue_item (brain_id, kind, title, payload, claim_id, record_id, task_id, worker)
           select $1, x.kind, x.title, x.payload, x.claim_id, $3::uuid, $4::uuid, $5
             from jsonb_to_recordset($2::jsonb)
               as x(kind text, title text, payload jsonb, claim_id uuid)
            where not exists (select 1 from queue_item q
                               where q.claim_id = x.claim_id and q.state = 'open'
                                 and q.kind <> 'score')
           returning id`,
          [
            brainId,
            JSON.stringify(
              mine.map((w) => ({
                kind: w.kind,
                title: w.title,
                claim_id: w.claimId,
                payload: {
                  claim_id: w.claimId,
                  record_id: page.recordId,
                  task_id: by.taskId,
                  reasons: w.reasons,
                  other_claim_ids: w.otherIds.slice(0, 5),
                  area: w.area,
                },
              })),
            ),
            page.recordId,
            by.taskId,
            by.worker,
          ],
        );
        out.items = items.length;
      }
    }
    if (page.batchId !== null && page.live.length > 0) {
      // One batch's picks are made one record at a time, never two at once.
      await tx.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [
        `sorter:batch:${page.batchId}`,
      ]);
      const have = await tx.query<{
        claim_id: string;
        record_id: string | null;
        area: string | null;
      }>(
        `select claim_id::text, record_id::text, payload->>'area' as area
           from queue_item
          where brain_id = $1 and kind = 'score' and payload->>'batch_id' = $2
          order by created_at, id
          limit $3`,
        [brainId, page.batchId, limits.perBatch],
      );
      const picked = pick(
        have.map((h) => ({ claimId: h.claim_id, recordId: h.record_id, area: h.area })),
      );
      if (picked.length > 0) {
        const areaOf = new Map(page.live.map((l) => [l.id, l.area]));
        const spots = await tx.query(
          `insert into queue_item (brain_id, kind, title, payload, claim_id, record_id, task_id, worker)
           select $1, 'score', 'Kontrol örneği', x.payload, x.claim_id, $3::uuid, $4::uuid, $5
             from jsonb_to_recordset($2::jsonb) as x(claim_id uuid, payload jsonb)
            where exists (select 1 from claim c
                           where c.brain_id = $1 and c.id = x.claim_id and c.state = 'live')
              and not exists (select 1 from queue_item q
                               where q.claim_id = x.claim_id and q.kind = 'score')
           returning id`,
          [
            brainId,
            JSON.stringify(
              picked.map((id) => ({
                claim_id: id,
                payload: {
                  claim_id: id,
                  record_id: page.recordId,
                  batch_id: page.batchId,
                  task_id: by.taskId,
                  area: areaOf.get(id) ?? "",
                },
              })),
            ),
            page.recordId,
            by.taskId,
            by.worker,
          ],
        );
        out.spots = spots.length;
      }
    }
    return out;
  });
}

/** A Sorter task that waits to be taken, for pnpm engine:sort (no parent: it sorts every fact of the record). Answers its id. */
export async function queueSort(
  tx: Tx,
  brainId: string,
  recordId: string,
  budgetUsd: string,
): Promise<string> {
  const rows = await tx.query<{ id: string }>(
    `insert into task (brain_id, worker, kind, trigger, input, budget_usd, state)
     values ($1, 'sorter', 'intake', 'hand', $2::jsonb, $3::numeric, 'queued') returning id::text`,
    [brainId, JSON.stringify({ record_id: recordId }), budgetUsd],
  );
  const id = rows[0]?.id;
  if (!id) throw new Error("the task was not written");
  return id;
}
