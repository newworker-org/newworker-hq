// The upload review's reads and writes (job B2b; docs/contracts/api.md, "Drops and uploads"; data.md,
// "Reports and outputs"). Every function is one piece of work in one Brain (inBrain), takes parameters
// only, and reads a file only when it is not removed. A task's reads here have a fixed number of
// statements whatever the drop's size: the counts, at most two for the file sample, one for its facts, one
// for the ten updates, one check for open tasks, then the lock and the write.

import { systemTick } from "./phases.js";
import { inBrain, type Tx } from "./tx.js";

const UUID = "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$";

/** The workers whose open tasks keep a drop from being at rest: they all name a record of it. */
export const PIPELINE_WORKERS = ["parser", "reader", "checker", "matcher", "sorter"] as const;

/** A drop is at rest when nothing of it is still on its way (the same words as `settledOf` in uploads.ts). */
const OPEN_KEYS = ["upload:sending", "file:received", "file:parsed", "file:sorted"] as const;
const atRest = (counts: Record<string, number>): boolean =>
  OPEN_KEYS.every((k) => (counts[k] ?? 0) === 0);

const lockOf = (batchId: string) => `review:batch:${batchId}`;

// ---------- the round ----------

export type RoundTask = { dedupe: string; state: string; lastMs: number };
export type RoundBatch = {
  id: string;
  /** Live facts of the drop (`facts:live`). Always above zero: a drop with none is not read at all. */
  live: number;
  /** Nothing of the drop is still on its way (the same words as `settledOf` in uploads.ts). */
  settled: boolean;
  /** Every reporter task already made for the drop (`review:<id>:...`), so a step is never tried twice. */
  tasks: RoundTask[];
};

/**
 * What the round needs to know about a Brain's drops, in one statement: the drops made since `since` that have
 * no frozen edition and at least one live fact, newest first, at most `limit`, each with its live count, whether
 * it is at rest and the reporter tasks it already has. A drop with no live fact takes no place among the
 * `limit`, so an old real drop is never pushed out by empty newer ones.
 *
 * The round's statements for one Brain (the loop's `reviewRound`): this one; then, for a drop that is at
 * rest and has no last-edition task yet, one `tasksOpen`; then one insert for each task it queues, and none for a
 * step or last edition that already has a task. A round that finds nothing to queue is one statement.
 */
export async function roundBatches(
  tx: Tx,
  brainId: string,
  since: Date,
  limit: number,
): Promise<RoundBatch[]> {
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<{ id: string; live: number; open: number; tasks: unknown }>(
      `select b.id::text as id, c.live, c.open,
              coalesce((select jsonb_agg(jsonb_build_object(
                          'dedupe', t.dedupe, 'state', t.state,
                          'last_ms', (extract(epoch from coalesce(
                                        (select max(s.at) from run_step s where s.task_id = t.id), t.created_at)) * 1000)::float8)
                        order by t.created_at, t.id)
                         from task t
                        where t.brain_id = b.brain_id and t.worker = 'reporter'
                          and t.dedupe like 'review:' || b.id::text || ':%'), '[]'::jsonb) as tasks
         from batch b
         cross join lateral (
           select coalesce(sum(s.n) filter (where s.key = 'facts:live'), 0)::int as live,
                  coalesce(sum(s.n) filter (where s.key = any($4::text[])), 0)::int as open
             from tally_sum s
            where s.brain_id = b.brain_id and s.batch_id = b.id
              and s.key = any($5::text[])) c
        where b.brain_id = $1 and b.made_at >= $2 and c.live > 0
          and not exists (select 1 from report r
                           where r.brain_id = b.brain_id and r.scope = 'batch'
                             and r.scope_key = b.id::text and not r.room and r.frozen)
        order by b.made_at desc, b.id desc limit $3`,
      [brainId, since, limit, [...OPEN_KEYS], ["facts:live", ...OPEN_KEYS]],
    );
    return rows.map((r) => ({
      id: r.id,
      live: r.live,
      settled: r.open === 0,
      tasks: (r.tasks as { dedupe: string; state: string; last_ms: number }[]).map((t) => ({
        dedupe: t.dedupe,
        state: t.state,
        lastMs: Number(t.last_ms),
      })),
    }));
  });
}

async function countsIn(tx: Tx, brainId: string, batchId: string): Promise<Record<string, number>> {
  const rows = await tx.query<{ key: string; n: string }>(
    "select key, n::text as n from tally_sum where brain_id = $1 and batch_id = $2::uuid order by key",
    [brainId, batchId],
  );
  const counts: Record<string, number> = {};
  for (const r of rows) counts[r.key] = Number(r.n);
  return counts;
}

/** The drop's counts: at most TALLY_ROWS_MAX rows of `tally_sum`, one keyed read. */
export const batchCounts = (tx: Tx, brainId: string, batchId: string) =>
  inBrain(tx, brainId, () => countsIn(tx, brainId, batchId));

async function openIn(tx: Tx, brainId: string, batchId: string): Promise<boolean> {
  const rows = await tx.query<{ open: boolean }>(
    `select exists (
       select 1 from task t
         join record r on r.brain_id = t.brain_id
                      and r.id = (case when t.input ->> 'record_id' ~ '${UUID}'
                                       then (t.input ->> 'record_id')::uuid end)
        where t.brain_id = $1 and t.state in ('queued', 'running', 'waiting')
          and t.worker = any($3::text[]) and r.batch_id = $2::uuid) as open`,
    [brainId, batchId, [...PIPELINE_WORKERS]],
  );
  return rows[0]?.open === true;
}

/** Whether a task of the pipeline that names a record of the drop is still queued, running or waiting. */
export const tasksOpen = (tx: Tx, brainId: string, batchId: string) =>
  inBrain(tx, brainId, () => openIn(tx, brainId, batchId));

export type Queued = "queued" | "exists" | "no_card";

/**
 * A `reporter` task for the drop, once for each dedupe. The budget is the card's. Written as queueGrade
 * writes its task: `on conflict (dedupe) do nothing`. Its input is ids and codes only.
 */
export async function queueReview(
  tx: Tx,
  brainId: string,
  batchId: string,
  dedupe: string,
): Promise<Queued> {
  const rows = await tx.query<{ cards: number; made: number }>(
    `with card as (select card -> 'budget' ->> 'usd' as usd from worker_card
                    where worker = 'reporter' and status = 'current'),
          made as (insert into task (brain_id, worker, kind, trigger, input, budget_usd, state, dedupe)
                   select $1, 'reporter', 'summary', 'hand', $2::jsonb, card.usd::numeric, 'queued', $3
                     from card where card.usd is not null
                   on conflict (dedupe) do nothing returning id)
     select (select count(*) from card where usd is not null)::int as cards,
            (select count(*) from made)::int as made`,
    [brainId, JSON.stringify({ scope: "batch", batch_id: batchId }), dedupe],
  );
  const row = rows[0];
  if (!row || row.cards === 0) return "no_card";
  return row.made > 0 ? "queued" : "exists";
}

// ---------- the task ----------

export type TaskState = {
  batch: boolean;
  frozen: boolean;
  dedupe: string | null;
  /** This task has already written its edition (its handover says so, written with the report). */
  mine: boolean;
  /** An edition of the drop was written after this task was made. */
  newer: boolean;
  /** A last-edition task of the drop (another than this one) exists, in any state. */
  finalMade: boolean;
  /** The Brain holds level 3 back (brain.hold_level3): nothing of level 3 may be sent. */
  hold: boolean;
};

/** What a `reporter` task needs to know before it asks anything. */
export async function taskState(
  tx: Tx,
  brainId: string,
  batchId: string,
  taskId: string,
): Promise<TaskState> {
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<{
      batch: boolean;
      frozen: boolean;
      dedupe: string | null;
      mine: boolean;
      newer: boolean;
      final_made: boolean;
      hold: boolean;
    }>(
      `select exists (select 1 from batch where brain_id = $1 and id = $2::uuid) as batch,
              exists (select 1 from report r
                       where r.brain_id = $1 and r.scope = 'batch' and r.scope_key = $2::text
                         and not r.room and r.frozen) as frozen,
              t.dedupe, coalesce(t.handover like 'edition % written%', false) as mine,
              exists (select 1 from report r
                       where r.brain_id = $1 and r.scope = 'batch' and r.scope_key = $2::text
                         and not r.room and r.written_at > t.created_at) as newer,
              exists (select 1 from task f
                       where f.brain_id = $1 and f.id <> t.id
                         and f.dedupe like 'review:' || $2::text || ':final%') as final_made,
              exists (select 1 from brain b where b.id = $1 and b.hold_level3) as hold
         from task t where t.id = $3::uuid and t.brain_id = $1`,
      [brainId, batchId, taskId],
    );
    const row = rows[0];
    if (!row)
      return {
        batch: false,
        frozen: false,
        dedupe: null,
        mine: false,
        newer: false,
        finalMade: false,
        hold: false,
      };
    return {
      batch: row.batch,
      frozen: row.frozen,
      dedupe: row.dedupe,
      mine: row.mine,
      newer: row.newer,
      finalMade: row.final_made,
      hold: row.hold,
    };
  });
}

/**
 * Up to `limit` files of the drop that are read and not removed, by key: the ids after `start`, and, when
 * that gives fewer, the ids from the beginning up to it. The database sorts the drop's ids (`record_batch`
 * has no id order), so this is for a task and never for a page.
 */
export async function sampleFiles(
  tx: Tx,
  brainId: string,
  batchId: string,
  start: string,
  limit: number,
): Promise<string[]> {
  return inBrain(tx, brainId, async () => {
    const after = await tx.query<{ id: string }>(
      `select r.id::text as id from record r
        where r.brain_id = $1 and r.batch_id = $2::uuid and r.state = 'read'
          and r.removed_at is null and r.id > $3::uuid
        order by r.id limit $4`,
      [brainId, batchId, start, limit],
    );
    const ids = after.map((r) => r.id);
    if (ids.length >= limit) return ids;
    const wrapped = await tx.query<{ id: string }>(
      `select r.id::text as id from record r
        where r.brain_id = $1 and r.batch_id = $2::uuid and r.state = 'read'
          and r.removed_at is null and r.id <= $3::uuid
        order by r.id limit $4`,
      [brainId, batchId, start, limit - ids.length],
    );
    return [...ids, ...wrapped.map((r) => r.id)];
  });
}

export type FactRow = {
  id: string;
  file_id: string;
  area: string;
  area_name: string;
  body: string;
  sensitivity: number;
};

/**
 * At most `perFile` facts of each file (through `claim_record`): live, with a change kind, and of level
 * `maxLevel` or lower (3 at most: a dropped file's facts are level 3 until sorted, and level 4 is never read).
 * A Brain that holds level 3 back passes 2, so nothing of level 3 is read to be sent. The wrapper masks the
 * identifiers in what is sent. One statement whatever the number of files.
 */
export async function factsOfFiles(
  tx: Tx,
  brainId: string,
  fileIds: string[],
  perFile: number,
  maxLevel: number,
): Promise<FactRow[]> {
  if (fileIds.length === 0) return [];
  // One pass with a row number for each file, not one look-up for each file: with no statistics yet a look-up
  // for each file can walk the Brain's whole claim index 300 times.
  return inBrain(tx, brainId, () =>
    tx.query<FactRow>(
      `select y.id::text as id, y.record_id::text as file_id, y.section_code as area,
              s.name as area_name, y.body, y.sensitivity
         from (select x.id, x.record_id, x.section_code, x.body, x.sensitivity, x.created_at,
                      row_number() over (partition by x.record_id
                                         order by (x.trust = 'draft'), x.created_at, x.id) as rn
                 from claim x
                where x.brain_id = $1 and x.record_id = any($2::uuid[]) and x.state = 'live'
                  and x.change_kind is not null and x.sensitivity <= $4) y
         join section s on s.brain_kind = (select kind from brain where id = $1) and s.code = y.section_code
        where y.rn <= $3
        order by y.record_id, y.created_at, y.id`,
      [brainId, fileIds, perFile, maxLevel],
    ),
  );
}

export type UpdateRow = { id: string; short: string };

/**
 * The most important updates of the drop, in one statement: live facts with the change kind `updated` and a
 * level of `maxLevel` or lower (see factsOfFiles), in files not removed, ranked by trust (checked or confirmed first), the area's
 * screen order, a dated change before an undated one (newest first), then newest, then id; at most
 * `perFile` of one file, so one price list cannot fill the list.
 */
export async function topUpdates(
  tx: Tx,
  brainId: string,
  batchId: string,
  limit: number,
  perFile: number,
  maxLevel: number,
): Promise<UpdateRow[]> {
  return inBrain(tx, brainId, () =>
    tx.query<UpdateRow>(
      `with u as (
         select c.id, c.short, c.record_id, s.pos, c.true_from, c.created_at,
                (c.trust in ('checked', 'confirmed')) as sure,
                row_number() over (partition by c.record_id
                                   order by (c.trust in ('checked', 'confirmed')) desc, s.pos,
                                            (c.true_from is not null) desc, c.true_from desc nulls last,
                                            c.created_at desc, c.id) as rn
           from record r
           join claim c on c.record_id = r.id and c.brain_id = r.brain_id
           join section s on s.brain_kind = (select kind from brain where id = $1) and s.code = c.section_code
          where r.brain_id = $1 and r.batch_id = $2::uuid and r.removed_at is null
            and c.state = 'live' and c.change_kind = 'updated' and c.sensitivity <= $5)
       select id::text as id, short from u
        where rn <= $4
        order by sure desc, pos, (true_from is not null) desc, true_from desc nulls last, created_at desc, id
        limit $3`,
      [brainId, batchId, limit, perFile, maxLevel],
    ),
  );
}

// ---------- the write ----------

export type Edition = {
  batchId: string;
  taskId: string;
  /** The last edition: frozen in the same piece of work, when the drop is still at rest. */
  final: boolean;
  /** R4: the topic key of a sheet (report.topic). A sheet is written unfrozen: the freeze is a later step (R5). */
  topic?: string;
  body: unknown;
  /** Every fact the writer saw, the ten updates among them, with `used` for the ones the body cites. */
  links: { id: string; used: boolean }[];
  /**
   * Called under the lock with the ids of the linked facts that are still live in a file not removed. It gives
   * the body and links to write without the others, or null when too little is left to write.
   */
  rebuild: (
    live: ReadonlySet<string>,
  ) => { body: unknown; links: { id: string; used: boolean }[] } | null;
};

export type EditionWritten =
  | { kind: "written"; reportId: string; edition: number; frozen: boolean }
  | { kind: "skipped"; why: "frozen" | "again" | "newer" | "changed" };

/**
 * One edition, all or none, under `pg_advisory_xact_lock` on `review:batch:<id>`: the lock, a look at whether
 * the drop is frozen or this task already wrote, the edition number (the newest plus one, read under the
 * lock), the report, its links (every fact the writer saw), the freeze (insert first, then update: the
 * database refuses an insert that is already frozen), the task's own mark, and the phase ticks. The level
 * of the report is the database's.
 */
export async function writeEdition(tx: Tx, brainId: string, w: Edition): Promise<EditionWritten> {
  const done = await inBrain(tx, brainId, async (): Promise<EditionWritten> => {
    await tx.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [lockOf(w.batchId)]);
    const state = await tx.query<{ frozen: boolean; last: number; mine: boolean; newer: boolean }>(
      `select coalesce((select bool_or(r.frozen) from report r
                         where r.brain_id = $1 and r.scope = 'batch' and r.scope_key = $2::text and not r.room), false) as frozen,
              coalesce((select max(r.edition) from report r
                         where r.brain_id = $1 and r.scope = 'batch' and r.scope_key = $2::text and not r.room), 0)::int as last,
              coalesce((select t.handover like 'edition % written%' from task t
                         where t.id = $3::uuid and t.brain_id = $1), false) as mine,
              exists (select 1 from report r, task t
                       where t.id = $3::uuid and t.brain_id = $1
                         and r.brain_id = $1 and r.scope = 'batch' and r.scope_key = $2::text
                         and not r.room and r.written_at > t.created_at) as newer`,
      [brainId, w.batchId, w.taskId],
    );
    const s = state[0];
    if (!s) throw new Error("the drop's editions were not read");
    if (s.frozen) return { kind: "skipped", why: "frozen" };
    if (s.mine) return { kind: "skipped", why: "again" };
    // A running edition is not written once a newer edition stands: it would repeat it.
    if (!w.final && s.newer) return { kind: "skipped", why: "newer" };
    // The calls took minutes. A fact that is no longer live, or whose file was removed since, is not summed.
    const stillLive = await tx.query<{ id: string }>(
      `select c.id::text as id from claim c
         join record r on r.id = c.record_id and r.brain_id = c.brain_id
        where c.brain_id = $1 and c.id = any($2::uuid[]) and c.state = 'live' and r.removed_at is null`,
      [brainId, w.links.map((l) => l.id)],
    );
    const live = new Set(stillLive.map((r) => r.id));
    const kept = live.size === w.links.length ? { body: w.body, links: w.links } : w.rebuild(live);
    if (kept === null) return { kind: "skipped", why: "changed" };
    // The last edition freezes only if the drop is still at rest and its pipeline tasks are done.
    const freeze =
      w.topic === undefined &&
      w.final &&
      atRest(await countsIn(tx, brainId, w.batchId)) &&
      !(await openIn(tx, brainId, w.batchId));
    const edition = s.last + 1;
    const made = await tx.query<{ id: string }>(
      `insert into report (brain_id, scope, scope_key, edition, room, body, sensitivity, frozen, written_by, topic)
       values ($1, 'batch', $2::text, $3, false, $4::jsonb, 1, false, 'reporter', $5::text)
       returning id::text as id`,
      [brainId, w.batchId, edition, JSON.stringify(kept.body), w.topic ?? null],
    );
    const reportId = made[0]?.id;
    if (!reportId) throw new Error("the report was not written");
    await tx.query(
      `insert into report_claim (report_id, brain_id, claim_id, used)
       select $1::uuid, $2, x.id, x.used from unnest($3::uuid[], $4::boolean[]) as x (id, used)`,
      [reportId, brainId, kept.links.map((l) => l.id), kept.links.map((l) => l.used)],
    );
    // The check that every claim a body names is one of its links is deferred to the end of the piece of work,
    // when no Brain is named and the seal would hide the links from it. Run it now, with the Brain named.
    await tx.query("set constraints report_cites_linked immediate");
    if (freeze) {
      await tx.query("update report set frozen = true where brain_id = $1 and id = $2::uuid", [
        brainId,
        reportId,
      ]);
    }
    await tx.query("update task set handover = $3 where id = $1::uuid and brain_id = $2", [
      w.taskId,
      brainId,
      `edition ${edition} written (report ${reportId})`,
    ]);
    return { kind: "written", reportId, edition, frozen: freeze };
  });
  if (done.kind !== "written") return done;
  // The phase ticks, after the Brain is named no more (systemTick names it itself). Our own Brain has no phase.
  const brain = await tx.query<{ phase: string | null }>("select phase from brain where id = $1", [
    brainId,
  ]);
  if (brain[0]?.phase) {
    const source = { code: "batch", id: w.batchId };
    if (done.edition === 1) await systemTick(tx, brainId, "p2-paket", source);
    if (done.frozen) await systemTick(tx, brainId, "p3-yukleme", source);
  }
  return done;
}
