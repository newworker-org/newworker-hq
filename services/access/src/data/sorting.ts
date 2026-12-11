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

import { type ClaimChangeKind, THING_KINDS_PERSON } from "@hq/contracts";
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
  /** Any thing of the family is a person kind (the thing, what it is merged into, or what is merged into either). */
  familyPerson: boolean;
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
  record: {
    title: string;
    date: string | null;
    batchId: string | null;
    /** Task R1.2: its origin (see PageOrigin). */
    origin: Omit<PageOrigin, "id">;
  } | null;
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
  /** Task R1.2: the older fact's page is a web page read from the web, and the first page of its origin. */
  recordWeb: boolean;
  recordRoot: string;
  recordHost: string | null;
};

/** An older fact with the group of new facts it was read for (see `groupOf`). */
export type OlderRow = OlderFact & { group: string };

/** What the older-fact read answers: the rows, and the group each new fact of the page belongs to. */
export type Older = { rows: OlderRow[]; groups: Record<string, string> };

type FactRow = {
  id: string;
  about_id: string | null;
  thing_name: string | null;
  thing_kind: string | null;
  merged_kind: string | null;
  family: string[];
  family_person: boolean;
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
    const rec = await tx.query<{
      title: string;
      date: string | null;
      batch_id: string | null;
      web: boolean;
      root: string;
      named: boolean;
      host: string | null;
    }>(
      `select title, coalesce(doc_date, (file_date at time zone 'UTC')::date)::text as date,
              batch_id::text, (kind = 'web' and origin = 'crawl') as web,
              coalesce(same_text_as, id)::text as root,
              exists (select 1 from record c where c.brain_id = r.brain_id and c.same_text_as = r.id) as named,
              lower(substring(coalesce(r.address, r.url) from '^[A-Za-z]+://([^/:?#]+)')) as host
         from record r where brain_id = $1 and id = $2`,
      [brainId, input.recordId],
    );
    const kind = await tx.query<{ kind: string }>("select kind from brain where id = $1", [
      brainId,
    ]);
    const brainKind = kind[0]?.kind;
    if (!brainKind) throw new Error("the Brain has no kind: nothing was sorted");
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
              case when c.about_id is null then false else exists (
                select 1 from thing x
                 where x.brain_id = c.brain_id and x.kind = any($6::text[])
                   and x.id in (
                     select c.about_id union select t.merged_into
                     union select z.id from thing z
                            where z.brain_id = c.brain_id and z.merged_into in (c.about_id, t.merged_into))
              ) end as family_person,
              c.section_code, c.body, c.quote, c.true_from::text, c.true_to::text, c.trust,
              c.check_verdict, c.date_basis, c.question_code
         from claim c
         left join thing t on t.brain_id = c.brain_id and t.id = c.about_id
         left join thing m on m.brain_id = c.brain_id and m.id = t.merged_into
        where c.brain_id = $1 and c.record_id = $2 and c.origin = 'worker'
          and c.passage_id is not null and c.state = 'live' and c.trust <> 'confirmed'
          and not exists (select 1 from record rr where rr.brain_id = $1 and rr.id = $2 and rr.removed_at is not null)
          and ($3::uuid is null or c.checked_task_id = $3 or c.check_verdict is null)
          and ($4::uuid is null or c.id > $4)
        order by c.id
        limit $5`,
      [
        brainId,
        input.recordId,
        input.parentTaskId,
        input.after,
        input.page + 1,
        [...THING_KINDS_PERSON],
      ],
    );
    const more = rows.length > input.page;
    const page = rows.slice(0, input.page);
    const known = await knownMarks(tx, brainId, input.recordId, page);
    return {
      record: rec[0]
        ? {
            title: rec[0].title,
            date: rec[0].date,
            batchId: rec[0].batch_id,
            origin: { web: rec[0].web, root: rec[0].root, named: rec[0].named, host: rec[0].host },
          }
        : null,
      brainKind,
      areaOrder: Object.fromEntries(areas.map((a) => [a.code, a.pos])),
      facts: page.map((r) => ({
        id: r.id,
        aboutId: r.about_id,
        thingName: r.thing_name,
        thingKind: r.thing_kind,
        mergedKind: r.merged_kind,
        family: r.family,
        familyPerson: r.family_person,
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
  grp: string;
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
  record_id: string | null;
  title: string;
  date: string | null;
  web: boolean | null;
  root: string | null;
  host: string | null;
};

/** The title of the source of a fact a person typed, which has no file. Words for the model only; never stored. */
const TYPED_BY_A_PERSON = "typed by a person";

/**
 * The group a new fact is compared within: the same area and the same family of things; every fact
 * with no thing in an area is one group. One read serves a whole group.
 */
const groupOf = (f: Pick<SortFact, "section" | "family">): string =>
  `${f.section}|${f.family.length === 0 ? "-" : [...f.family].sort().join(",")}`;

/**
 * The older facts of a whole page, one read for each group of the page (never one for each fact): facts
 * about the family (or, for facts with no thing, about no thing) in the same area, from another record
 * (or typed by a person, which has no file), live (or an earlier waiting fact of a worker), confirmed
 * facts first, then newest first, at most `readPerFact` for every new fact of the group. Whose period
 * overlaps whose, and the best of them, is decided in code (poolsOf, pickCandidates). The confirmed come first so a
 * thing with many newer facts cannot crowd a confirmed one out of the comparison.
 */
export async function sortCandidates(
  tx: Tx,
  brainId: string,
  recordId: string,
  facts: SortFact[],
  readPerFact: number,
): Promise<Older> {
  const groups: Record<string, string> = {};
  const size = new Map<string, { family: string[]; section: string; n: number }>();
  for (const f of facts) {
    const key = groupOf(f);
    groups[f.id] = key;
    const g = size.get(key);
    if (g) g.n += 1;
    else size.set(key, { family: f.family, section: f.section, n: 1 });
  }
  if (facts.length === 0) return { rows: [], groups };
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<OlderSql>(
      `with g as (
         select * from jsonb_to_recordset($2::jsonb) as x(key text, family uuid[], section text, lim int))
       select g.key as grp, o.*
         from g cross join lateral (
           select c.id::text, c.about_id::text, t.name as thing_name, c.section_code, c.body, c.quote,
                  c.true_from::text, c.true_to::text, c.trust, c.state, c.record_id::text,
                  coalesce(r.title, $4::text) as title,
                  coalesce(r.kind = 'web' and r.origin = 'crawl', false) as web,
                  coalesce(r.same_text_as, r.id)::text as root,
                  lower(substring(coalesce(r.address, r.url) from '^[A-Za-z]+://([^/:?#]+)')) as host,
                  coalesce(r.doc_date, (r.file_date at time zone 'UTC')::date,
                           (c.created_at at time zone 'UTC')::date)::text as date
             from claim c
             left join record r on r.brain_id = c.brain_id and r.id = c.record_id
             left join thing t on t.brain_id = c.brain_id and t.id = c.about_id
            where c.brain_id = $1 and c.section_code = g.section
              and ((cardinality(g.family) > 0 and c.about_id = any(g.family))
                   or (cardinality(g.family) = 0 and c.about_id is null))
              and c.record_id is distinct from $3::uuid
              and (c.passage_id is not null or (c.origin = 'hand' and c.kind = 'fact'))
              and (c.state = 'live' or (c.state = 'proposed' and c.origin = 'worker'))
            order by (c.trust = 'confirmed') desc, c.created_at desc, c.id desc
            limit g.lim) o`,
      [
        brainId,
        JSON.stringify(
          [...size].map(([key, g]) => ({
            key,
            family: g.family,
            section: g.section,
            lim: g.n * readPerFact,
          })),
        ),
        recordId,
        TYPED_BY_A_PERSON,
      ],
    );
    return {
      groups,
      rows: rows.map((r) => ({
        group: r.grp,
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
        recordId: r.record_id ?? "",
        title: r.title,
        date: r.date,
        recordWeb: r.web === true,
        recordRoot: r.root ?? r.record_id ?? "",
        recordHost: r.host,
      })),
    };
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
  /** The kind of change the batch made of this fact (written once by writeSort). */
  changeKind: ClaimChangeKind;
};

export type PageWrite = {
  recordId: string;
  batchId: string | null;
  waiting: WaitingWrite[];
  /** The facts that stay live as onaysız, with their area: the spot checks are picked from these. */
  live: { id: string; area: string; changeKind: ClaimChangeKind }[];
};

export type SpotExisting = { claimId: string; recordId: string | null; area: string | null };

/** The spot checks the batch already has, as the pick sees them, and the ids it picks. Pure; src/work/sorter-rules.ts. */
export type PickSpots = (existing: SpotExisting[]) => string[];

export type Written = {
  moved: number;
  /** The facts that moved to proposed in this write. */
  movedIds: string[];
  ties: number;
  items: number;
  spots: number;
  /** The live facts that got their change_kind in this write. */
  kindIds: string[];
};

/**
 * Thread M: the Sorter's writes of one Brain go one after another. Each moves facts, and every fact that moves
 * touches the reports that saw it (claim_moves_reports, 0017): with one Brain report, many Sorter tasks at once
 * waited for that one row and for each other's facts in a ring. First paid run at 32 tasks, 10 Dec 2026: 68 of 290
 * Sorter tasks ended on "deadlock detected" after their three tries. The writes are short; the model calls before
 * them still run side by side. A lock for this transaction only, taken before any row.
 */
export async function lockSorterWrites(tx: Tx, brainId: string): Promise<void> {
  await tx.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [
    `sorter:brain:${brainId}`,
  ]);
}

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
  await lockSorterWrites(tx, brainId);
  if (!(await holdTask(tx, { id: by.taskId, attempts: by.attempts }))) {
    throw new Error("the task is no longer this runner's: no sorting was written");
  }
  return inBrain(tx, brainId, async () => {
    await tx.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [
      `sorter:record:${page.recordId}`,
    ]);
    const out: Written = { moved: 0, movedIds: [], ties: 0, items: 0, spots: 0, kindIds: [] };
    // The one order of the data module (data/changes.ts): queue items (by id), then facts (by id). A change-set page
    // takes its locks in that order, so a page and this write never wait for each other the other way round.
    const touched = [
      ...new Set([...page.waiting.map((w) => w.claimId), ...page.live.map((l) => l.id)]),
    ];
    if (touched.length > 0) {
      await tx.query(
        `select id from queue_item
          where brain_id = $1 and state = 'open' and claim_id = any($2::uuid[]) order by id for update`,
        [brainId, touched],
      );
      await tx.query(
        `select id from claim where brain_id = $1 and id = any($2::uuid[]) order by id for no key update`,
        [brainId, touched],
      );
    }
    if (page.waiting.length > 0) {
      const moved = await tx.query<{ id: string }>(
        // change_kind is written once, first answer wins (the column's trigger refuses a different
        // value): a fact a rerun moves to proposed keeps the kind the first run gave it.
        `update claim c set state = 'proposed', change_kind = coalesce(c.change_kind, x.kind)
           from unnest($2::uuid[], $3::text[]) as x(id, kind)
          where c.brain_id = $1 and c.id = x.id and c.state = 'live' and c.trust <> 'confirmed'
          returning c.id::text`,
        [brainId, page.waiting.map((w) => w.claimId), page.waiting.map((w) => w.changeKind)],
      );
      const movedIds = new Set(moved.map((m) => m.id));
      out.moved = movedIds.size;
      out.movedIds = [...movedIds];
      if (movedIds.size > 0) {
        // A fact that now waits has its waiting item. A spot check it held is void: close it, so the fact
        // has one open item and a person is not asked to check a fact that is no longer live.
        await tx.query(
          `update queue_item set state = 'dismissed', decision = 'superseded', decided_at = now()
            where brain_id = $1 and claim_id = any($2::uuid[]) and kind = 'score' and state = 'open'`,
          [brainId, out.movedIds],
        );
      }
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
        // A clash item belongs to the open group of its pair of files: this record and the record of the first
        // older fact it clashes with. Two statements, so the second reads the groups a parallel run committed
        // (one snapshot for both would leave its items with no group). Two facts of one file clash inside it: no group.
        const rows = JSON.stringify(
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
        );
        const fresh = `x as (
             select * from jsonb_to_recordset($2::jsonb)
               as x(kind text, title text, payload jsonb, claim_id uuid)
              where not exists (select 1 from queue_item q
                                 where q.claim_id = x.claim_id and q.state = 'open'
                                   and q.kind <> 'score'))`;
        await tx.query(
          `with ${fresh},
           pairs as (
             select distinct least($3::uuid, o.record_id) as a, greatest($3::uuid, o.record_id) as b
               from x join claim o on o.brain_id = $1 and o.id = (x.payload->'other_claim_ids'->>0)::uuid
              where x.kind = 'clash' and o.record_id is not null and o.record_id <> $3::uuid)
           insert into clash_group (brain_id, record_a, record_b)
           select $1::uuid, a, b from pairs
           on conflict do nothing`,
          [brainId, rows, page.recordId],
        );
        const items = await tx.query(
          `with ${fresh},
           pairs as (
             select distinct x.claim_id, least($3::uuid, o.record_id) as a, greatest($3::uuid, o.record_id) as b
               from x join claim o on o.brain_id = $1 and o.id = (x.payload->'other_claim_ids'->>0)::uuid
              where x.kind = 'clash' and o.record_id is not null and o.record_id <> $3::uuid)
           insert into queue_item (brain_id, kind, title, payload, claim_id, record_id, task_id, worker, group_id)
           select $1, x.kind, x.title, x.payload, x.claim_id, $3::uuid, $4::uuid, $5,
                  (select g.id from pairs p join clash_group g
                      on g.brain_id = $1 and g.record_a = p.a and g.record_b = p.b and g.state = 'open'
                    where p.claim_id = x.claim_id limit 1)
             from x
           returning id`,
          [brainId, rows, page.recordId, by.taskId, by.worker],
        );
        out.items = items.length;
      }
    }
    if (page.live.length > 0) {
      // The live facts' kind, in the same piece of work. Only a fact with none yet: a rerun writes nothing.
      const kinds = await tx.query<{ id: string }>(
        `update claim c set change_kind = x.kind
           from unnest($2::uuid[], $3::text[]) as x(id, kind)
          where c.brain_id = $1 and c.id = x.id and c.change_kind is null
          returning c.id`,
        [brainId, page.live.map((l) => l.id), page.live.map((l) => l.changeKind)],
      );
      out.kindIds = kinds.map((k) => k.id);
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

/** A web page and the first page of its origin (task R1.2, migration 0054). */
export type PageOrigin = {
  id: string;
  /** A web page read from the web: the only kind that has an origin by text. */
  web: boolean;
  /** The first page of its origin: what it repeats, or itself. */
  root: string;
  /** Another page already names this one as the page it repeats. */
  named: boolean;
  /** The host of its address, small letters; null when it has none. */
  host: string | null;
};

/** At most this many characters of a page's passages are read to tell its origin. */
export const ORIGIN_CHARS = 60_000;

/** The passages of these pages, the first ORIGIN_CHARS characters of each, in page order (task R1.2). Read only. */
export async function sortPassages(
  tx: Tx,
  brainId: string,
  recordIds: string[],
): Promise<Map<string, string[]>> {
  return inBrain(tx, brainId, async () => {
    const bodies = await tx.query<{ record_id: string; body: string }>(
      `select record_id::text, body from (
         select p.record_id, p.body,
                sum(length(p.body)) over (partition by p.record_id
                                           order by p.page nulls first, p.start_char nulls first, p.id) as upto
           from passage p
          where p.brain_id = $1 and p.record_id = any($2::uuid[])) x
        where x.upto - length(x.body) < $3
        order by record_id, upto`,
      [brainId, recordIds, ORIGIN_CHARS],
    );
    const passages = new Map<string, string[]>();
    for (const b of bodies) {
      const list = passages.get(b.record_id) ?? [];
      list.push(b.body);
      passages.set(b.record_id, list);
    }
    return passages;
  });
}

/**
 * Keeps that a web page repeats the text of the first page of an origin (record.same_text_as, set once). Nothing is
 * written when the page has an origin already or another page names it: the database refuses those (0054). Answers
 * whether it was written.
 */
export async function keepOrigin(
  tx: Tx,
  brainId: string,
  recordId: string,
  rootId: string,
): Promise<boolean> {
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<{ id: string }>(
      `update record r set same_text_as = $3
        where r.brain_id = $1 and r.id = $2 and r.same_text_as is null and r.id <> $3
          and not exists (select 1 from record c where c.brain_id = r.brain_id and c.same_text_as = r.id)
          and exists (select 1 from record o where o.brain_id = r.brain_id and o.id = $3
                       and o.kind = 'web' and o.origin = 'crawl' and o.same_text_as is null)
        returning r.id::text`,
      [brainId, recordId, rootId],
    );
    return rows.length > 0;
  });
}
