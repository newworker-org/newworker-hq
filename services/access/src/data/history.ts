// Geçmiş: one line for every act (migration 0057; plan 4, task G.1).
//
// The database writes the line for every act whose own row says who did it: a step (run_step), a person's decision
// (queue_item), a change applied or undone (change_set), an act on a fact and its undo (claim_act, claim_act_undo), a
// danger act and a limit lifted. This module writes the lines of the acts whose rows do not say who: a Brain's life
// move and a section changed or put back. A writer built later that has no trigger calls writeHistory too.
//
// A line is written in the same piece of work as its act, so an act that is rolled back leaves no line.

import type { HistoryKind, HistorySource } from "@hq/contracts";
import { inBrain, type Tx } from "./tx.js";

export type HistoryWrite = {
  /** Empty: a house line. */
  brainId: string | null;
  kind: HistoryKind;
  /** A fixed word: the act, such as "pause" or "set". At most 60 letters. */
  act: string;
  personId?: string | null;
  worker?: string | null;
  /** On what, in plain words. Cut at 500 letters. */
  target?: string | null;
  source: HistorySource;
  sourceId?: string | null;
  /** Before and after, ids and short values. */
  detail?: Record<string, unknown>;
};

/** Adds one line. A Brain's line is added in that Brain; a house line in none. */
export async function writeHistory(tx: Tx, line: HistoryWrite): Promise<void> {
  const insert = () =>
    tx.query(
      `insert into history_line (brain_id, kind, act, person_id, worker, target, source, source_id, detail)
       values ($1, $2, left($3, 60), $4, $5, left($6, 500), $7, $8, $9)`,
      [
        line.brainId,
        line.kind,
        line.act,
        line.personId ?? null,
        line.worker ?? null,
        line.target ?? null,
        line.source,
        line.sourceId ?? null,
        JSON.stringify(line.detail ?? {}),
      ],
    );
  if (line.brainId === null) await insert();
  else await inBrain(tx, line.brainId, insert);
}

// ---------- the read (plan 4, task G.2) ----------

/** The filters of one view of the log, already checked by the route. */
export type HistoryFilter = {
  kinds: readonly HistoryKind[] | null;
  /** A person's id or an agent's key. */
  who: string | null;
  /** Days, Istanbul's: the first and the last day shown. */
  from: string | null;
  to: string | null;
  /** Words in the line's act or target, any case. */
  q: string | null;
};

export type HistoryRow = {
  id: string;
  job: boolean;
  steps: number;
  at: Date;
  kind: HistoryKind;
  act: string;
  person_id: string | null;
  person_name: string | null;
  worker: string | null;
  target: string | null;
  result: "ok" | "failed" | "skipped" | "blocked";
  cost_usd: string;
  source: HistorySource;
  source_id: string | null;
  detail: Record<string, unknown>;
  brain_slug: string | null;
  brain_name: string | null;
  total: string;
};

// The lines of one scope that pass the filters. $1 the Brain (null: the house's lines), $2 kinds, $3 who, $4 from,
// $5 to, $6 words. A day is Istanbul's (config/packages.yaml's zone).
const FILTERED = `
  select h.* from history_line h
   where (case when $1::uuid is null then h.brain_id is null else h.brain_id = $1::uuid end)
     and ($2::text[] is null or h.kind = any ($2::text[]))
     and ($3::text is null or h.person_id::text = $3::text or h.worker = $3::text)
     and ($4::date is null or h.at >= ($4::date)::timestamp at time zone 'Europe/Istanbul')
     and ($5::date is null or h.at < ($5::date + 1)::timestamp at time zone 'Europe/Istanbul')
     and ($6::text is null or strpos(lower(h.act || ' ' || coalesce(h.target, '') || ' ' || coalesce(h.worker, '')), lower($6::text)) > 0
          or exists (select from person p where p.id = h.person_id and strpos(lower(p.name), lower($6::text)) > 0))`;

// Entries: a job's steps fold into one entry keyed by the job; every other line is its own. Newest first.
// An entry shows its newest line's words; a job adds its step count, the sum of its cost and of its facts (claims),
// and its worst result, so its head agrees with the steps it opens to.
const ENTRIES = `
  with l as (${FILTERED}),
  e as (
    select coalesce(case when l.kind = 'step' then l.job_id end, l.id) as key,
           bool_or(l.kind = 'step' and l.job_id is not null) as job,
           count(*)::int as steps,
           max(l.at) as at,
           sum(l.cost_usd) as cost,
           sum(case when jsonb_typeof(l.detail -> 'claims') = 'number' then (l.detail ->> 'claims')::numeric end) as claims,
           (array_agg(l.id order by l.at desc, l.id desc))[1] as last_id,
           case when bool_or(l.result = 'failed') then 'failed' when bool_or(l.result = 'blocked') then 'blocked'
                when bool_and(l.result = 'skipped') then 'skipped' else 'ok' end as result
      from l group by 1
  )
  select e.key::text as id, e.job, e.steps, e.at, h.kind, h.act, h.person_id::text, p.name as person_name, h.worker,
         h.target, e.result, e.cost::text as cost_usd, h.source, h.source_id::text,
         case when e.job then h.detail || jsonb_build_object('claims', coalesce(e.claims, 0)) else h.detail end as detail,
         b.slug as brain_slug, b.name as brain_name, count(*) over ()::text as total
    from e join history_line h on h.id = e.last_id
    left join person p on p.id = h.person_id
    left join brain b on b.id = h.brain_id
   order by e.at desc, e.key desc
   limit $7 offset $8`;

const filterValues = (brainId: string | null, f: HistoryFilter) => [
  brainId,
  f.kinds === null ? null : [...f.kinds],
  f.who,
  f.from,
  f.to,
  f.q,
];

/** One scope's entries, newest first: "limit" of them after "offset". Each row carries the scope's total. */
async function scopeEntries(
  tx: Tx,
  brainId: string | null,
  f: HistoryFilter,
  limit: number,
  offset: number,
): Promise<{ rows: HistoryRow[]; total: number }> {
  const read = async () => {
    const rows = await tx.query<HistoryRow>(ENTRIES, [...filterValues(brainId, f), limit, offset]);
    let total = Number(rows[0]?.total ?? 0);
    if (rows.length === 0 && offset > 0) {
      // Past the end: the count still comes, from a read with no offset.
      const first = await tx.query<HistoryRow>(ENTRIES, [...filterValues(brainId, f), 1, 0]);
      total = Number(first[0]?.total ?? 0);
    }
    return { rows, total };
  };
  return brainId === null ? read() : inBrain(tx, brainId, read);
}

/** Who acted in one scope's filtered lines (the who chip), at most 50 of each. */
async function scopeWho(tx: Tx, brainId: string | null, f: HistoryFilter) {
  const read = () =>
    tx.query<{ person_id: string | null; name: string | null; worker: string | null }>(
      `with l as (${FILTERED})
       (select distinct l.person_id::text, p.name, null::text as worker
          from l join person p on p.id = l.person_id limit 50)
       union all
       (select distinct null::text, null::text, l.worker from l where l.worker is not null limit 50)`,
      filterValues(brainId, { ...f, who: null }),
    );
  return brainId === null ? read() : inBrain(tx, brainId, read);
}

export type HistoryPage = {
  rows: HistoryRow[];
  total: number;
  people: { id: string; name: string }[];
  workers: string[];
};

/**
 * A page of the log. One Brain: its own lines. The HQ (brainIds given): every Brain named one by one (the seal lets
 * a statement read one Brain), and the house's lines, merged newest first. Each scope gives its first page*perPage
 * entries, so the merge is exact for the asked page.
 */
export async function historyPage(
  tx: Tx,
  scope: { brainId: string } | { brainIds: readonly string[] },
  f: HistoryFilter,
  page: number,
  perPage: number,
): Promise<HistoryPage> {
  const offset = (page - 1) * perPage;
  const scopes: (string | null)[] =
    "brainId" in scope ? [scope.brainId] : [null, ...scope.brainIds];
  let rows: HistoryRow[] = [];
  let total = 0;
  const people = new Map<string, string>();
  const workers = new Set<string>();
  for (const s of scopes) {
    const one =
      scopes.length === 1
        ? await scopeEntries(tx, s, f, perPage, offset)
        : await scopeEntries(tx, s, f, offset + perPage, 0);
    rows.push(...one.rows);
    total += one.total;
    for (const w of await scopeWho(tx, s, f)) {
      if (w.person_id !== null && w.name !== null) people.set(w.person_id, w.name);
      if (w.worker !== null) workers.add(w.worker);
    }
  }
  if (scopes.length > 1) {
    rows.sort(
      (a, b) => b.at.getTime() - a.at.getTime() || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0),
    );
    rows = rows.slice(offset, offset + perPage);
  }
  return {
    rows,
    total,
    people: [...people]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name, "tr")),
    workers: [...workers].sort(),
  };
}

/** The steps a job's entry folds, oldest first, in the Brain named (or the house's when brainId is null). */
export async function historyJobSteps(
  tx: Tx,
  brainId: string | null,
  jobId: string,
): Promise<HistoryRow[]> {
  const read = () =>
    tx.query<HistoryRow>(
      `select h.id::text, false as job, 1 as steps, h.at, h.kind, h.act, h.person_id::text, null::text as person_name,
              h.worker, h.target, h.result, h.cost_usd::text, h.source, h.source_id::text, h.detail,
              b.slug as brain_slug, b.name as brain_name, '0' as total
         from history_line h left join brain b on b.id = h.brain_id
        where (case when $1::uuid is null then h.brain_id is null else h.brain_id = $1::uuid end)
          and h.job_id = $2::uuid and h.kind = 'step'
        order by h.at, h.step_n, h.id
        limit 1000`,
      [brainId, jobId],
    );
  return brainId === null ? read() : inBrain(tx, brainId, read);
}
