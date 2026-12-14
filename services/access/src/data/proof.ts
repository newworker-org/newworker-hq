// What pnpm proof reads and measures (engine line, step 1): numbers about the reading of files, and, for the one
// proof Brain, the facts' own words so the key can be matched in the process. Nothing here leaves the process as
// text: the command prints numbers only (the repository is public, and so are its run logs).
//
// Knowledge tables (record, passage, claim, queue_item) are read with the Brain named, one Brain at a time
// (inBrain). task and run_step are not sealed, as in data/status.ts. SQL takes parameters only.

import { inBrain, type Tx } from "./tx.js";

/** The stages of a file's chain, by the worker that does each. The link step is the Linker. */
export const PROOF_STAGES = [
  ["parser", "parser"],
  ["reader", "reader"],
  ["checker", "checker"],
  ["sorter", "sorter"],
  ["link", "linker"],
] as const;
export type ProofStage = (typeof PROOF_STAGES)[number][0];

/**
 * One stage of one file: the first and last step times (seconds since 1970), how many of its tasks are open, and how
 * many ended failed.
 */
export type StageRaw = {
  first: number | null;
  last: number | null;
  tasks: number;
  open: number;
  failed: number;
};

/**
 * Why the held facts of a file that carry "low_confidence" carry it (config/sorter.yaml, low_confidence): the Checker
 * said not_sure, the date was taken from the file (date_basis file), both, or neither (a call that could not compare).
 * The four add up to the file's low_confidence count.
 */
export type LowRaw = { not_sure: number; file_date: number; both: number; other: number };

/** Steps of a file's chain that ended failed, counted by worker, verb and reason: three codes, never a text. */
export type FailRaw = { worker: string; verb: string; reason: string; n: number };

/** One file, as numbers. `id` is for matching inside the process and is never printed. */
export type FileRaw = {
  id: string;
  /** Seconds since 1970 when the file was kept (record.fetched_at). */
  kept: number;
  state: string;
  pages: number;
  passages: number;
  facts: { total: number; live: number; proposed: number; rejected: number };
  stages: Record<ProofStage, StageRaw>;
  /** Queue items opened for the file, by kind. */
  cards: Record<string, number>;
  /** Held (proposed) facts that carry each reason. */
  reasons: Record<string, number>;
  low: LowRaw;
  fails: FailRaw[];
  usd: number;
};

export type FileSelect = { days: number } | { recordIds: string[] };

/** Every Brain's id, oldest first: "Beyin 1" is the first. Brain is not sealed. */
export async function proofBrainIds(tx: Tx): Promise<string[]> {
  const rows = await tx.query<{ id: string }>("select id::text from brain order by created_at, id");
  return rows.map((r) => r.id);
}

const emptyStage = (): StageRaw => ({ first: null, last: null, tasks: 0, open: 0, failed: 0 });

/**
 * The files (kind file) of one Brain and the numbers of each: pages, passages, facts, the time each stage's steps
 * began and ended, the queue items, the reasons and the money. A file is chosen by its age (`days`) or by id.
 */
export async function proofFiles(tx: Tx, brainId: string, select: FileSelect): Promise<FileRaw[]> {
  return inBrain(tx, brainId, async () => {
    const ids = "recordIds" in select ? select.recordIds : null;
    const days = "days" in select ? select.days : 0;
    const records = await tx.query<{
      id: string;
      kept: number;
      state: string;
      pages: number;
      passages: number;
      total: number;
      live: number;
      proposed: number;
      rejected: number;
    }>(
      `select r.id::text as id, extract(epoch from r.fetched_at)::float8 as kept, r.state,
              coalesce(r.pages, 0)::int as pages,
              (select count(*)::int from passage p where p.brain_id = $1 and p.record_id = r.id) as passages,
              (select count(*)::int from claim c where c.brain_id = $1 and c.record_id = r.id and c.kind = 'fact') as total,
              (select count(*)::int from claim c where c.brain_id = $1 and c.record_id = r.id and c.kind = 'fact' and c.state = 'live') as live,
              (select count(*)::int from claim c where c.brain_id = $1 and c.record_id = r.id and c.kind = 'fact' and c.state = 'proposed') as proposed,
              (select count(*)::int from claim c where c.brain_id = $1 and c.record_id = r.id and c.kind = 'fact' and c.state = 'rejected') as rejected
         from record r
        where r.brain_id = $1 and r.kind = 'file'
          and (case when $3::text[] is null then r.fetched_at >= now() - $2::int * interval '1 day'
                    else r.id::text = any ($3::text[]) end)
        order by r.fetched_at, r.id`,
      [brainId, days, ids],
    );
    if (records.length === 0) return [];
    const recordIds = records.map((r) => r.id);

    // Tasks: the file's parser task is the root; every follow-up carries its root_id (migration 0040).
    const stageRows = await tx.query<{
      record_id: string;
      worker: string;
      first: number | null;
      last: number | null;
      tasks: number;
      open: number;
      failed: number;
      usd: string;
    }>(
      `select p.input ->> 'record_id' as record_id, t.worker,
              extract(epoch from min(s.at))::float8 as first,
              extract(epoch from max(s.at))::float8 as last,
              count(distinct t.id)::int as tasks,
              (count(distinct t.id) filter (where t.state not in ('done', 'failed', 'stopped')))::int as open,
              (count(distinct t.id) filter (where t.state = 'failed'))::int as failed,
              coalesce(sum(s.cost_usd), 0)::text as usd
         from task p
         join task t on t.root_id = p.id
         left join run_step s on s.task_id = t.id
        where p.brain_id = $1 and p.worker = 'parser' and p.parent_id is null and not (p.input ? 'part')
          and p.input ->> 'record_id' = any ($2::text[])
        group by 1, 2`,
      [brainId, recordIds],
    );
    const cardRows = await tx.query<{ rid: string; kind: string; n: number }>(
      `select coalesce(q.record_id::text, q.payload ->> 'record_id') as rid, q.kind, count(*)::int as n
         from queue_item q
        where q.brain_id = $1 and coalesce(q.record_id::text, q.payload ->> 'record_id') = any ($2::text[])
        group by 1, 2`,
      [brainId, recordIds],
    );
    const reasonRows = await tx.query<{ rid: string; reason: string; n: number }>(
      `select coalesce(q.record_id::text, q.payload ->> 'record_id') as rid, x.reason, count(*)::int as n
         from queue_item q
         join claim c on c.id = q.claim_id and c.brain_id = $1 and c.state = 'proposed'
        cross join lateral jsonb_array_elements_text(
              case when jsonb_typeof(q.payload -> 'reasons') = 'array' then q.payload -> 'reasons' else '[]'::jsonb end
            ) as x(reason)
        where q.brain_id = $1 and coalesce(q.record_id::text, q.payload ->> 'record_id') = any ($2::text[])
        group by 1, 2`,
      [brainId, recordIds],
    );
    const lowRows = await tx.query<{ rid: string } & LowRaw>(
      `select coalesce(q.record_id::text, q.payload ->> 'record_id') as rid,
              (count(*) filter (where c.check_verdict = 'not_sure' and c.date_basis is distinct from 'file'))::int as not_sure,
              (count(*) filter (where c.check_verdict is distinct from 'not_sure' and c.date_basis = 'file'))::int as file_date,
              (count(*) filter (where c.check_verdict = 'not_sure' and c.date_basis = 'file'))::int as both,
              (count(*) filter (where c.check_verdict is distinct from 'not_sure' and c.date_basis is distinct from 'file'))::int as other
         from queue_item q
         join claim c on c.id = q.claim_id and c.brain_id = $1 and c.state = 'proposed'
        where q.brain_id = $1 and coalesce(q.record_id::text, q.payload ->> 'record_id') = any ($2::text[])
          and jsonb_typeof(q.payload -> 'reasons') = 'array' and q.payload -> 'reasons' ? 'low_confidence'
        group by 1`,
      [brainId, recordIds],
    );
    // A step that ended failed, anywhere under the file's root task. Worker, verb and reason are codes.
    const failRows = await tx.query<{ record_id: string } & FailRaw>(
      `select p.input ->> 'record_id' as record_id, s.worker, s.verb, coalesce(s.reason, 'none') as reason,
              count(*)::int as n
         from task p
         join task t on t.root_id = p.id
         join run_step s on s.task_id = t.id and s.state = 'failed'
        where p.brain_id = $1 and p.worker = 'parser' and p.parent_id is null and not (p.input ? 'part')
          and p.input ->> 'record_id' = any ($2::text[])
        group by 1, 2, 3, 4
        order by 1, 2, 3, 4`,
      [brainId, recordIds],
    );

    return records.map((r): FileRaw => {
      const stages = Object.fromEntries(
        PROOF_STAGES.map(([name]) => [name, emptyStage()]),
      ) as Record<ProofStage, StageRaw>;
      let usd = 0;
      for (const row of stageRows) {
        if (row.record_id !== r.id) continue;
        usd += Number(row.usd);
        const found = PROOF_STAGES.find(([, worker]) => worker === row.worker);
        if (!found) continue;
        stages[found[0]] = {
          first: row.first,
          last: row.last,
          tasks: row.tasks,
          open: row.open,
          failed: row.failed,
        };
      }
      const cards: Record<string, number> = {};
      for (const c of cardRows) if (c.rid === r.id) cards[c.kind] = c.n;
      const reasons: Record<string, number> = {};
      for (const c of reasonRows) if (c.rid === r.id) reasons[c.reason] = c.n;
      const lowRow = lowRows.find((l) => l.rid === r.id);
      const low: LowRaw = {
        not_sure: lowRow?.not_sure ?? 0,
        file_date: lowRow?.file_date ?? 0,
        both: lowRow?.both ?? 0,
        other: lowRow?.other ?? 0,
      };
      const fails = failRows
        .filter((f) => f.record_id === r.id)
        .map((f): FailRaw => ({ worker: f.worker, verb: f.verb, reason: f.reason, n: f.n }));
      return {
        id: r.id,
        kept: r.kept,
        state: r.state,
        pages: r.pages,
        passages: r.passages,
        facts: { total: r.total, live: r.live, proposed: r.proposed, rejected: r.rejected },
        stages,
        cards,
        reasons,
        low,
        fails,
        usd,
      };
    });
  });
}

/** The last asks (the Answerer's tasks) of every Brain: seconds from queued to the last step, and the money. */
export async function proofAsks(
  tx: Tx,
  limit: number,
): Promise<{ seconds: number | null; usd: number }[]> {
  const rows = await tx.query<{ seconds: number | null; usd: string }>(
    `select extract(epoch from max(s.at) - t.created_at)::float8 as seconds,
            coalesce(sum(s.cost_usd), 0)::text as usd
       from task t left join run_step s on s.task_id = t.id
      where t.worker = 'answerer'
      group by t.id, t.created_at
      order by t.created_at desc limit $1`,
    [limit],
  );
  return rows.map((r) => ({ seconds: r.seconds, usd: Number(r.usd) }));
}

/**
 * The last research rounds: minutes from the first to the last step, the pages read, the money. A page of the web is
 * one fetcher task that ended done (a page that failed is not counted); a file in the round is one parser task.
 */
export async function proofRounds(
  tx: Tx,
  limit: number,
): Promise<{ minutes: number | null; pages: number; usd: number }[]> {
  const rows = await tx.query<{ minutes: number | null; pages: number; usd: string }>(
    `select extract(epoch from max(s.at) - min(s.at))::float8 / 60 as minutes,
            (select count(*)::int from task f
              where f.root_id = t.id
                and ((f.worker = 'fetcher' and f.state = 'done')
                  or (f.worker = 'parser' and not (f.input ? 'part')))) as pages,
            coalesce(sum(s.cost_usd), 0)::text as usd
       from task t
       left join task u on u.root_id = t.id
       left join run_step s on s.task_id = u.id
      where t.worker = 'research-plan' and t.kind = 'research' and t.parent_id is null
      group by t.id, t.created_at
      order by t.created_at desc limit $1`,
    [limit],
  );
  return rows.map((r) => ({ minutes: r.minutes, pages: r.pages, usd: Number(r.usd) }));
}

/** What a Brain holds, in counts: the proof run empties the Brain when any is above zero. */
export async function proofHolds(tx: Tx, brainId: string): Promise<number> {
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<{ n: number }>(
      `select ((select count(*) from record where brain_id = $1)
             + (select count(*) from claim where brain_id = $1)
             + (select count(*) from thing where brain_id = $1)
             + (select count(*) from passage where brain_id = $1))::int as n`,
      [brainId],
    );
    return rows[0]?.n ?? 0;
  });
}

/** A fact's own words, for the key's matching inside the process. Never printed. */
export type ProofFact = {
  id: string;
  recordId: string;
  state: string;
  statement: string;
  quote: string;
};

/** The facts of some files of the proof Brain, in their own words, and the pairs a person was shown as a clash. */
export async function proofFacts(
  tx: Tx,
  brainId: string,
  recordIds: string[],
): Promise<{ facts: ProofFact[]; clashes: [string, string][] }> {
  return inBrain(tx, brainId, async () => {
    const facts = await tx.query<{
      id: string;
      record_id: string;
      state: string;
      statement: string;
      quote: string | null;
    }>(
      `select id::text, record_id::text, state, body as statement, quote
         from claim
        where brain_id = $1 and kind = 'fact' and record_id::text = any ($2::text[])
        order by created_at, id`,
      [brainId, recordIds],
    );
    const items = await tx.query<{ claim_id: string; others: string[] }>(
      `select q.claim_id::text,
              coalesce(array(select jsonb_array_elements_text(
                case when jsonb_typeof(q.payload -> 'other_claim_ids') = 'array'
                     then q.payload -> 'other_claim_ids' else '[]'::jsonb end)), '{}') as others
         from queue_item q
        where q.brain_id = $1 and q.kind = 'clash' and q.claim_id is not null`,
      [brainId],
    );
    const ties = await tx.query<{ a: string; b: string }>(
      `select t.from_id::text as a, t.to_id::text as b
         from claim_tie t join claim c on c.id = t.from_id and c.brain_id = $1
        where t.tie = 'clashes'`,
      [brainId],
    );
    const clashes: [string, string][] = [
      ...items.flatMap((i) => i.others.map((o): [string, string] => [i.claim_id, o])),
      ...ties.map((t): [string, string] => [t.a, t.b]),
    ];
    return {
      facts: facts.map((f) => ({
        id: f.id,
        recordId: f.record_id,
        state: f.state,
        statement: f.statement,
        quote: f.quote ?? "",
      })),
      clashes,
    };
  });
}
