// Jobs (docs/contracts/api.md, "Jobs"; data.md, "Jobs and the wait for a person", migration 0040).
// A job is a first task (parent_id empty) and every task below it; task.root_id names the first task.
// Tasks and steps are not sealed: their Brain comes from their own row. A job's notes are (job_note), so they are
// read and written inside the job's Brain.
//
// What a person can do to a job here: read it, add a note, end it ("İşi bitir"), put a stuck one back in line
// ("Tekrar dene"). What the loop does: put a step to wait for a person, put it back after the answer, end a wait that
// ran out.

import {
  JOB_NOTES_MAX,
  JOB_STEPS_MAX,
  type QuestionPayload,
  questionPayload,
  UPLOAD_JOB_DAYS,
} from "@hq/contracts";
import { writeAudit } from "./audit.js";
import { trackFiles } from "./file-totals.js";
import { MAX_TAKES } from "./loop.js";
import { ROUND_KIND, ROUND_WORKER } from "./rounds.js";
import { inBrain, type Tx } from "./tx.js";
import { waitDaysOf } from "./wait-days.js";

/** A1.2: a wait note of the loop (src/work/loop.ts, waitNotes and pausedNotes): it says why a step waits, not work. */
const WAIT_NOTE =
  "r.kind = 'note' and r.verb = 'skipped' and r.state = 'skipped' and r.reason is not null";

/** The states a step is still open in: it may run again or is running. */
const OPEN = "('queued', 'running', 'waiting', 'person')";

export type JobStepRow = {
  id: string;
  parent_id: string | null;
  worker: string;
  kind: string;
  state: string;
  wait_reason: string | null;
  wait_since: string | null;
  wait_until: string | null;
  wait_item: string | null;
  stop_reason: string | null;
  lease_held: boolean;
  started_at: string;
  ended_at: string | null;
  last_verb: string | null;
  last_at: string | null;
  cost_usd: string;
  /** A1.2: when a queued step is due (task.wake_at). */
  wake_at: string | null;
  /** A1.2: the newest of the loop's wait notes on the step (run_step note, verb "skipped"): its reason and when. */
  wait_note: string | null;
  wait_note_at: string | null;
  /** A1.2: the step's newest log line that is not a wait note: when it last did something. */
  did_at: string | null;
  /**
   * Contract list 7, line 7: the facts the step wrote, the sum of its log lines' `claims` (run_step). The only count a
   * log line holds today: no line keeps pages or files. 0 when it wrote none.
   */
  facts: number;
};

export type JobRow = {
  id: string;
  brain_id: string | null;
  worker: string;
  kind: string;
  state: string;
  brain: { slug: string; name: string } | null;
  started_by: { id: string; name: string } | null;
  stop_reason: string | null;
  ended_by: { id: string; name: string } | null;
  started_at: string;
  steps: JobStepRow[];
  more: boolean;
  notes: { id: string; by: { id: string; name: string }; body: string; at: string }[];
  /** 0042 (C6): what the job made, once known. */
  result: { kind: "batch" | "report" | "output"; id: string } | null;
  /** 0042 (C6): only on an upload job, its drop's counts as tally_sum keeps them. */
  upload_counts: Record<string, number> | null;
  /** Contract list 7, line 8: what the job is about, from the ids of its first task's input; null when none says. */
  subject: JobSubject | null;
  /**
   * Contract line F7.2: the one cap the money wrapper holds the whole job to, as text dollars: a research round's cap,
   * its root's `budget_usd` (events.md, Money rule 3). Null for any other job: each of its steps keeps its own cap.
   */
  cap_usd: string | null;
};

/**
 * Contract list 7, line 8. What a job is about: a research round's company (the Brain's legal name, else its name), a
 * meeting's or a file's title (the record its input names, read in the job's own Brain), a drop's file count.
 */
export type JobSubject = {
  kind: "company" | "meeting" | "file" | "drop";
  /** The record's id for a meeting or a file, so a customer's face can hide one of ours (auth/face.ts); else null. */
  id: string | null;
  name: string | null;
  files: number | null;
};

/** Contract list 7, line 8. The subject of a job's first task, from its input's ids; reads only in its own Brain. */
async function subjectOf(
  tx: Tx,
  root: {
    brain_id: string | null;
    kind: string;
    brain_name: string | null;
    legal_name: string | null;
    record_id: string | null;
  },
  uploadCounts: Record<string, number> | null,
): Promise<JobSubject | null> {
  if (uploadCounts !== null) {
    return { kind: "drop", id: null, name: null, files: uploadCounts["upload:sent"] ?? 0 };
  }
  if (root.brain_id === null) return null;
  if (root.record_id !== null) {
    const brainId = root.brain_id;
    const recordId = root.record_id;
    const rows = await inBrain(tx, brainId, () =>
      tx.query<{ kind: string; title: string }>(
        "select kind, title from record where brain_id = $1 and id = $2::uuid",
        [brainId, recordId],
      ),
    );
    const record = rows[0];
    if (!record) return null;
    return {
      kind: record.kind === "meeting" ? "meeting" : "file",
      id: recordId,
      name: record.title,
      files: null,
    };
  }
  if (root.kind === "research") {
    const name = root.legal_name ?? root.brain_name;
    return name === null ? null : { kind: "company", id: null, name, files: null };
  }
  return null;
}

/** 0042 (C6). The worker and kind of a drop's job. */
export const UPLOAD_WORKER = "upload";

/**
 * 0042 (C6). The first task of a drop's job, in the piece of work that makes the drop's row. It has no steps and is
 * never queued (state done); its drop is its result from the first write. Once per drop (dedupe upload:<batch id>).
 */
export async function writeUploadJob(
  tx: Tx,
  brainId: string,
  batchId: string,
  madeBy: string | null,
): Promise<void> {
  await tx.query(
    `insert into task (brain_id, worker, kind, trigger, asked_by, input, state, dedupe, result_kind, result_id)
     values ($1, 'upload', 'upload', 'hand', $3, jsonb_build_object('batch_id', $2::text), 'done',
             'upload:' || $2::text, 'batch', $2::uuid)
     on conflict (dedupe) do nothing`,
    [brainId, batchId, madeBy],
  );
}

/** 0042 (C6). How long a drop with no file sent yet counts as open. */
export const UPLOAD_EMPTY_MINUTES = 60;

/** 0042 (C6). The keys of a drop's tally that are not at rest yet (as settled reads them in GET batches/:id). */
const NOT_AT_REST = ["upload:sending", "file:received", "file:parsed", "file:sorted"] as const;

/**
 * 0042 (C6). Where a drop's job stands, from its counts: `queued` while no file was sent yet, `running` while a file
 * is still on the way or being read, `person` once every file is at rest and one waits for a person, else `done`.
 */
export function uploadState(
  counts: Record<string, number>,
  startedAt: string,
  now = Date.now(),
): "queued" | "running" | "person" | "done" {
  // A drop no file reached within UPLOAD_EMPTY_MINUTES (every file refused, or the page closed) has ended.
  if ((counts["upload:sent"] ?? 0) === 0)
    return now - Date.parse(startedAt) < UPLOAD_EMPTY_MINUTES * 60_000 ? "queued" : "done";
  if (NOT_AT_REST.some((key) => (counts[key] ?? 0) > 0)) return "running";
  if ((counts["file:needs_you"] ?? 0) > 0) return "person";
  return "done";
}

/**
 * 0042 (C6). The numbers an upload job's tile shows. Contract list 7, line 6: `facts_added` and `facts_waiting` are the
 * drop's `facts:live` and `facts:proposed` (the facts written from its files that are live, and those that wait in
 * Bekleyen), as GET batches/:id gives them in `counts`.
 */
export function uploadView(counts: Record<string, number>) {
  const files = counts["upload:sent"] ?? 0;
  const moving = NOT_AT_REST.reduce((n, key) => n + (counts[key] ?? 0), 0);
  const refused = Object.entries(counts)
    .filter(([key]) => key.startsWith("upload:refused:"))
    .reduce((n, [, v]) => n + v, 0);
  const problems =
    refused +
    (counts["upload:aborted"] ?? 0) +
    (counts["upload:failed"] ?? 0) +
    (counts["file:failed"] ?? 0) +
    (counts["file:needs_ocr"] ?? 0);
  return {
    files,
    at_rest: Math.max(files - moving, 0),
    needs_you: counts["file:needs_you"] ?? 0,
    problems,
    facts_added: counts["facts:live"] ?? 0,
    facts_waiting: counts["facts:proposed"] ?? 0,
    changed: counts["change:updated"] ?? 0,
    unreadable: unreadableOf(counts),
    links_added: counts["links:live"] ?? 0,
    steps: uploadSteps(counts),
  };
}

/** The sum of a drop's counts under these keys. A missing key is zero. */
const sumOf = (counts: Record<string, number>, keys: readonly string[]) =>
  keys.reduce((n, key) => n + (counts[key] ?? 0), 0);

/**
 * Contract line F3.4. Okunamayan, as the review counts the kind `unread` (api.md): the drop's refused uploads and its
 * files `skipped`, `failed` and `needs_ocr`. A file the record service skipped as a duplicate is not in it: the read
 * moves it to `upload:seen` first (`#duplicate`, as GET batches/:id does).
 */
export function unreadableOf(counts: Record<string, number>): number {
  const refused = Object.entries(counts)
    .filter(([key]) => key.startsWith("upload:refused:"))
    .reduce((n, [, v]) => n + v, 0);
  return refused + sumOf(counts, ["file:skipped", "file:failed", "file:needs_ocr"]);
}

/** Contract line F3.4. The file states each of the four steps counts (api.md, "An upload's result in numbers"). */
export const UPLOAD_STEP_STATES = {
  /** Geldi: every file kept as a record, in any state. */
  arrived: null,
  /** Okundu: past the parser, its text read. */
  read: ["parsed", "sorted", "needs_you", "read"],
  /** Ayrıldı: past the Sorter's split. */
  sorted: ["sorted", "read"],
  /** Anlaşıldı: at rest as `read`. */
  understood: ["read"],
} as const;

/**
 * Contract line F3.4. The four steps of a drop (Geldi, Okundu, Ayrıldı, Anlaşıldı) as counts of its files, each step
 * counting the files that reached it or went past it. `arrived` is the batch's `files` (every record of the drop). A file
 * `skipped` is in no later step: the counts cannot tell one skipped before its text was read from one skipped after.
 */
export function uploadSteps(counts: Record<string, number>) {
  const of = (states: readonly string[]) =>
    sumOf(
      counts,
      states.map((s) => `file:${s}`),
    );
  return {
    arrived: counts.files ?? 0,
    read: of(UPLOAD_STEP_STATES.read),
    sorted: of(UPLOAD_STEP_STATES.sorted),
    understood: of(UPLOAD_STEP_STATES.understood),
  };
}

/**
 * 0042 (C6). A drop's counts (its tally_sum rows), read in its Brain: one keyed read. With `duplicates` (contract line
 * F3.4), the files the record service skipped as duplicates move from `file:skipped` to `upload:seen` in the same
 * statement, as GET batches/:id moves them, so the job's Okunamayan and the review's agree.
 */
export async function dropCounts(tx: Tx, brainId: string, batchId: string, duplicates = false) {
  const rows = await inBrain(tx, brainId, () =>
    tx.query<{ key: string; n: string }>(
      duplicates
        ? `select key, n::text as n from tally_sum where brain_id = $1 and batch_id = $2
           union all
           select '#duplicate', count(*)::text from record
            where brain_id = $1 and batch_id = $2 and state = 'skipped' and meta ->> 'reason' = 'duplicate'`
        : "select key, n::text as n from tally_sum where brain_id = $1 and batch_id = $2",
      [brainId, batchId],
    ),
  );
  const counts: Record<string, number> = {};
  let copies = 0;
  for (const r of rows) {
    if (r.key === "#duplicate") copies = Number(r.n);
    else counts[r.key] = Number(r.n);
  }
  const moved = Math.min(copies, counts["file:skipped"] ?? 0);
  if (moved > 0) {
    counts["file:skipped"] = (counts["file:skipped"] ?? 0) - moved;
    if (counts["file:skipped"] === 0) delete counts["file:skipped"];
    counts["upload:seen"] = (counts["upload:seen"] ?? 0) + moved;
  }
  return counts;
}

/**
 * One job: its first task, its steps (first made first, at most JOB_STEPS_MAX, `more` when there were more) and its
 * notes. Null when "id" is not the first task of a job.
 */
export async function readJob(tx: Tx, id: string): Promise<JobRow | null> {
  const roots = await tx.query<{
    id: string;
    brain_id: string | null;
    worker: string;
    kind: string;
    state: string;
    slug: string | null;
    brain_name: string | null;
    asked_by: string | null;
    asked_name: string | null;
    stop_reason: string | null;
    ended_by: string | null;
    ended_name: string | null;
    started_at: string;
    result_kind: "batch" | "report" | "output" | null;
    result_id: string | null;
    legal_name: string | null;
    record_id: string | null;
    round_cap: string | null;
  }>(
    `select t.id::text, t.brain_id::text, t.worker, t.kind, t.state, b.slug, b.name as brain_name,
            case when t.worker = $2 and t.kind = $3 then t.budget_usd::text end as round_cap,
            b.legal_name,
            case when t.input->>'record_id' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                 then t.input->>'record_id' end as record_id,
            t.asked_by::text, pa.name as asked_name, t.stop_reason, t.ended_by::text, pe.name as ended_name,
            to_json(t.created_at)#>>'{}' as started_at, t.result_kind, t.result_id::text
       from task t
       left join brain b on b.id = t.brain_id
       left join person pa on pa.id = t.asked_by
       left join person pe on pe.id = t.ended_by
      where t.id = $1 and t.parent_id is null`,
    [id, ROUND_WORKER, ROUND_KIND],
  );
  const root = roots[0];
  if (!root) return null;
  const steps = await tx.query<JobStepRow>(
    `select t.id::text, t.parent_id::text, t.worker, t.kind, t.state, t.wait_reason,
            to_json(t.wait_since)#>>'{}' as wait_since, to_json(t.wait_until)#>>'{}' as wait_until,
            t.wait_item::text, t.stop_reason,
            (t.state = 'running' and t.lease_until > now()) as lease_held,
            to_json(t.created_at)#>>'{}' as started_at,
            case when t.state in ('done', 'failed', 'stopped')
                 then to_json(coalesce(s.last_at, t.created_at))#>>'{}' end as ended_at,
            s.last_verb, to_json(s.last_at)#>>'{}' as last_at, coalesce(s.cost, 0)::text as cost_usd,
            case when t.state = 'queued' then to_json(t.wake_at)#>>'{}' end as wake_at,
            s.wait_note, to_json(s.wait_note_at)#>>'{}' as wait_note_at, to_json(s.did_at)#>>'{}' as did_at,
            coalesce(s.facts, 0) as facts
       from task t
       left join lateral (
         select (array_agg(r.verb order by r.n desc))[1] as last_verb, max(r.at) as last_at, sum(r.cost_usd) as cost,
                (array_agg(r.reason order by r.n desc) filter (where ${WAIT_NOTE}))[1] as wait_note,
                max(r.at) filter (where ${WAIT_NOTE}) as wait_note_at,
                max(r.at) filter (where not (${WAIT_NOTE})) as did_at,
                coalesce(sum(r.claims), 0)::int as facts
           from run_step r where r.task_id = t.id) s on true
      where t.root_id = $1
      order by t.created_at, t.id
      limit $2`,
    [id, JOB_STEPS_MAX + 1],
  );
  const more = steps.length > JOB_STEPS_MAX;
  const uploadCounts =
    root.kind === "upload" && root.brain_id !== null && root.result_id !== null
      ? await dropCounts(tx, root.brain_id, root.result_id, true)
      : null;
  const notes =
    root.brain_id === null
      ? []
      : await inBrain(tx, root.brain_id, () =>
          tx.query<{ id: string; by_id: string; by_name: string; body: string; at: string }>(
            `select n.id::text, n.person_id::text as by_id, p.name as by_name, n.body,
                    to_json(n.created_at)#>>'{}' as at
               from job_note n join person p on p.id = n.person_id
              where n.brain_id = $1 and n.job_id = $2
              order by n.created_at, n.id
              limit $3`,
            [root.brain_id, id, JOB_NOTES_MAX],
          ),
        );
  return {
    id: root.id,
    brain_id: root.brain_id,
    worker: root.worker,
    kind: root.kind,
    state: root.state,
    brain: root.slug && root.brain_name ? { slug: root.slug, name: root.brain_name } : null,
    started_by: root.asked_by ? { id: root.asked_by, name: root.asked_name ?? "" } : null,
    stop_reason: root.stop_reason,
    ended_by: root.ended_by ? { id: root.ended_by, name: root.ended_name ?? "" } : null,
    started_at: root.started_at,
    steps: steps.slice(0, JOB_STEPS_MAX),
    more,
    notes: notes.map((n) => ({
      id: n.id,
      by: { id: n.by_id, name: n.by_name },
      body: n.body,
      at: n.at,
    })),
    result:
      root.result_kind && root.result_id ? { kind: root.result_kind, id: root.result_id } : null,
    upload_counts: uploadCounts,
    subject: await subjectOf(tx, root, uploadCounts),
    cap_usd: root.round_cap,
  };
}

/**
 * The one rule of a stuck job, as SQL, the same as the app's (apps/hq/src/shell/jobs.ts): a queued job is waiting its
 * turn, not stuck. Stuck: the job is open, no step waits for a person, a step is `running` with a live lease (a runner
 * holds it), and nothing in the job moved for $2 minutes (config/teams.yaml, stuck_minutes). Moved is the job's newest
 * log line or newest task, as the job's read says in at.since. A queued job, one waiting for its money and one whose
 * lease ran out are not stuck: the loop takes a lapsed lease again by itself. $1 narrows to one Brain, $3 to one job;
 * null for neither. "Tekrar dene" and the count of GET /api/queues both use it.
 */
const STUCK_JOBS = `select r.id
       from (select distinct root_id from task where state = 'running' and lease_until > now()) o
       join task r on r.id = o.root_id
      where ($1::uuid is null or r.brain_id = $1)
        and ($3::uuid is null or r.id = $3)
        and not exists (select 1 from task p where p.root_id = r.id and p.state = 'person')
        and (select greatest(max(t.created_at), max(s.last_at))
               from task t
               left join lateral (select max(x.at) as last_at from run_step x where x.task_id = t.id) s on true
              where t.root_id = r.id) < clock_timestamp() - make_interval(mins => $2)`;

/** How many open jobs are stuck: in the whole HQ, or in one Brain. */
export async function stuckJobs(
  tx: Tx,
  brainId: string | null,
  stuckMinutes: number,
): Promise<number> {
  const rows = await tx.query<{ n: number }>(`select count(*)::int as n from (${STUCK_JOBS}) j`, [
    brainId,
    stuckMinutes,
    null,
  ]);
  return rows[0]?.n ?? 0;
}

/** True while a step of the job is open. One keyed read through task_root. */
async function jobOpen(tx: Tx, id: string): Promise<boolean> {
  const rows = await tx.query<{ open: boolean }>(
    `select exists (select 1 from task where root_id = $1 and state in ${OPEN}) as open`,
    [id],
  );
  return rows[0]?.open === true;
}

/** The first task of a job and its Brain, locked, so a note and an end of the same job go one after the other. */
async function lockJob(tx: Tx, id: string): Promise<{ brain_id: string | null } | null> {
  const rows = await tx.query<{ brain_id: string | null }>(
    "select brain_id::text from task where id = $1 and parent_id is null for no key update",
    [id],
  );
  return rows[0] ?? null;
}

export type NoteResult =
  | { id: string; by: { id: string; name: string }; body: string; at: string }
  | "not_found"
  | "job_ended"
  | "too_many";

/**
 * A person's note to a running job. The next step of the job starts with it on top. "job_ended" when no step of the job
 * is open any more; "not_found" when there is no such job, or it names no Brain (a note lives in its job's Brain).
 */
export async function addJobNote(
  tx: Tx,
  id: string,
  personId: string,
  body: string,
): Promise<NoteResult> {
  const job = await lockJob(tx, id);
  if (!job || job.brain_id === null) return "not_found";
  if (!(await jobOpen(tx, id))) return "job_ended";
  const count = await inBrain(tx, job.brain_id, () =>
    tx.query<{ n: number }>(
      "select count(*)::int as n from job_note where brain_id = $1 and job_id = $2",
      [job.brain_id, id],
    ),
  );
  if ((count[0]?.n ?? 0) >= JOB_NOTES_MAX) return "too_many";
  const brainId = job.brain_id;
  const rows = await inBrain(tx, brainId, () =>
    tx.query<{ id: string; at: string }>(
      `insert into job_note (brain_id, job_id, person_id, body) values ($1, $2, $3, $4)
       returning id::text, to_json(created_at)#>>'{}' as at`,
      [brainId, id, personId, body],
    ),
  );
  const note = rows[0];
  if (!note) throw new Error("the note was not written");
  const names = await tx.query<{ name: string }>("select name from person where id = $1", [
    personId,
  ]);
  // The audit line names the job and no words: the words are the note's.
  await writeAudit(tx, personId, "job.note", `task:${id}`);
  return { id: note.id, by: { id: personId, name: names[0]?.name ?? "" }, body, at: note.at };
}

/**
 * A1.2: the notes of the job a task belongs to, oldest first, for the loop to put on top of the step's input. The job
 * and its Brain come from the task's own row (task_root); the notes are read in that Brain. Empty with no Brain. With
 * `madeBefore`, only the notes written before the task was made: a call at the batch door is built again in a later
 * run, and must be the same then, so a note written while it is out reaches the next step, not that call.
 */
export async function notesOfStep(tx: Tx, taskId: string, madeBefore = false): Promise<string[]> {
  const rows = await tx.query<{ root_id: string; brain_id: string | null; made: string }>(
    "select root_id::text, brain_id::text, to_json(created_at)#>>'{}' as made from task where id = $1",
    [taskId],
  );
  const row = rows[0];
  if (!row || row.brain_id === null) return [];
  const brainId = row.brain_id;
  const notes = await inBrain(tx, brainId, () =>
    tx.query<{ body: string }>(
      `select body from job_note
        where brain_id = $1 and job_id = $2 and ($4::timestamptz is null or created_at <= $4::timestamptz)
        order by created_at, id limit $3`,
      [brainId, row.root_id, JOB_NOTES_MAX, madeBefore ? row.made : null],
    ),
  );
  return notes.map((n) => n.body);
}

/** The notes of a job, oldest first, for its next step (the loop puts them on top). Empty with no Brain. */
export async function notesOfJob(
  tx: Tx,
  rootId: string,
  brainId: string | null,
): Promise<string[]> {
  if (brainId === null) return [];
  const rows = await inBrain(tx, brainId, () =>
    tx.query<{ body: string }>(
      "select body from job_note where brain_id = $1 and job_id = $2 order by created_at, id limit $3",
      [brainId, rootId, JOB_NOTES_MAX],
    ),
  );
  return rows.map((r) => r.body);
}

/**
 * "İşi bitir": every open step of the job stops, with the reason "ended" and the person. A step that is running keeps
 * its lease: its runner finishes the step it is on (nothing cuts a model call in half) and its end keeps "stopped"
 * (data/loop.ts, endRun). What was made so far is kept. "job_ended" when nothing was open.
 */
export async function endJob(
  tx: Tx,
  id: string,
  personId: string,
): Promise<{ stopped: number } | "not_found" | "job_ended"> {
  const job = await lockJob(tx, id);
  if (!job) return "not_found";
  // A Reader of the job that stops sends its file back from reading to searchable (data.md "Running totals of files").
  const readers = await tx.query<{ brain_id: string; record_id: string }>(
    `select brain_id::text, input ->> 'record_id' as record_id from task
      where root_id = $1 and worker = 'reader' and state in ${OPEN} and brain_id is not null
        and input ->> 'record_id' ~ '^[0-9a-f-]{36}$'`,
    [id],
  );
  const stop = () =>
    tx.query<{ id: string }>(
      `update task set state = 'stopped', stop_reason = 'ended', ended_by = $2,
                       wait_reason = null, wait_since = null, wait_until = null, wait_item = null,
                       lease_until = case when state = 'running' then lease_until end
        where root_id = $1 and state in ${OPEN}
        returning id::text`,
      [id, personId],
    );
  let rows: { id: string }[];
  const brainOf = readers[0]?.brain_id;
  if (brainOf) {
    rows = await trackFiles(
      tx,
      brainOf,
      readers.filter((r) => r.brain_id === brainOf).map((r) => r.record_id),
      stop,
    );
  } else rows = await stop();
  if (rows.length === 0) return "job_ended";
  await writeAudit(tx, personId, "job.end", `task:${id}`, { stopped: rows.length });
  return { stopped: rows.length };
}

export type RetryResult = { put_back: number } | "not_found" | "job_ended" | "not_stuck" | "held";

/**
 * "Tekrar dene": a stuck job (STUCK_JOBS) goes back in line. Only its `running` steps with a live lease and fewer than
 * MAX_TAKES takes are put back: state queued, no lease, due now, attempts kept. This is safe because every write of a
 * runner names the attempt it took the step with (id, attempts, state 'running'; data/loop.ts): the old runner's
 * keepLease, holdTask and endRun find nothing and write nothing, and the next takeTask raises attempts. Never touched:
 * a running step with no lease (startTask and the CLI hold it themselves), a step at MAX_TAKES (the loop fails it),
 * queued steps (a sleeper is not woken), and steps waiting for money, for a person, or ended.
 *
 * Only the steps put back are locked, in one statement, `skip locked`: a step a runner is writing right now is passed
 * over, and the root is not locked unless it is such a step (endRun locks a child, then the round's root). One log
 * line on the newest step put back (kind action, verb retried) moves the job, so a second press is not stuck; one
 * audit line job.retry with the person and how many steps went back. "held" when nothing could be put back: a runner
 * is writing, or every stuck step is at its take limit.
 */
export async function retryJob(
  tx: Tx,
  id: string,
  personId: string,
  stuckMinutes: number,
): Promise<RetryResult> {
  const roots = await tx.query<{ kind: string; open: boolean }>(
    `select r.kind, exists (select 1 from task t where t.root_id = r.id and t.state in ${OPEN}) as open
       from task r where r.id = $1 and r.parent_id is null`,
    [id],
  );
  const root = roots[0];
  if (!root) return "not_found";
  if (root.kind === "upload" || !root.open) return "job_ended";
  const stuck = await tx.query<{ id: string }>(STUCK_JOBS, [null, stuckMinutes, id]);
  if (stuck.length === 0) return "not_stuck";
  const back = await tx.query<{ id: string; made: string }>(
    `with pick as (
       select id from task
        where root_id = $1 and state = 'running' and lease_until > now() and attempts < $2
        for update skip locked)
     update task t set state = 'queued', lease_until = null, wake_at = now()
       from pick where t.id = pick.id
     returning t.id::text, to_char(t.created_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI:SS.US') as made`,
    [id, MAX_TAKES],
  );
  if (back.length === 0) return "held";
  // The newest step put back: the row is ours (locked), so its next log number is safe to take.
  const newest = back.reduce((a, r) =>
    r.made > a.made || (r.made === a.made && r.id > a.id) ? r : a,
  );
  await tx.query(
    `insert into run_step (task_id, n, brain_id, worker, kind, verb, at)
     select t.id, (select coalesce(max(n), 0) + 1 from run_step where task_id = t.id), t.brain_id, t.worker,
            'action', 'retried', clock_timestamp()
       from task t where t.id = $1`,
    [newest.id],
  );
  await writeAudit(tx, personId, "job.retry", `task:${id}`, { put_back: back.length });
  return { put_back: back.length };
}

/**
 * The loop puts a step it holds to wait for a person: "Sizi bekliyor", with its reason and, when there is one, the
 * Bekleyen item that asks. The lease goes: a waiting step is never taken. It names the attempt it holds, as every
 * write of the loop does (data/loop.ts). The take is given back when it was the only one, as endLater does, so a
 * step that waits many times is never failed for it. The wait lasts `days`, or its Brain's person_wait_days (0049).
 * False when the step is no longer the runner's.
 */
export async function waitForPerson(
  tx: Tx,
  input: {
    taskId: string;
    attempts: number;
    reason: "approve" | "question" | "cap";
    itemId: string | null;
    days?: number;
  },
): Promise<boolean> {
  const rows = await tx.query<{ id: string }>(
    `update task set state = 'person', lease_until = null, wait_reason = $3, wait_since = now(),
                     attempts = case when attempts = 1 then 0 else attempts end,
                     wait_until = now() + make_interval(days => coalesce($4::int, ${waitDaysOf("task")})),
                     wait_item = $5
      where id = $1 and attempts = $2 and state = 'running'
      returning id::text`,
    [input.taskId, input.attempts, input.reason, input.days ?? null, input.itemId],
  );
  return rows.length === 1;
}

/**
 * A1.1. What a step asks a person: a question (R10: the choices, the agent's pick, its reason) or an approval of what it
 * made, in its own words. Never more than this: no money, no settings, nothing a person must type.
 */
export type PersonAsk =
  | { reason: "question"; question: Omit<QuestionPayload, "chosen"> }
  | {
      reason: "approve";
      title: string;
      what: string;
      /**
       * A3.1: a team's gate (src/work/team-step.ts): where the work goes once it is passed, kept on the item under
       * `team_gate`, so the gate and what follows it are written in one piece of work with the wait.
       */
      gate?: Record<string, unknown>;
    };

/** A1.1. Marks a step's own approval item, so its answer is told back to that step (answersOf). */
export const STEP_ASK = "step_ask";
/** A3.1. Marks a team's gate on its approval item; the value is what the team runner keeps for after the gate. */
export const TEAM_GATE = "team_gate";

/**
 * A3.1. The newest gate a step asked at (its approval item with `team_gate`), whether answered or not: the team runner
 * goes on from it when the step is taken again. Null: the step asked at no gate.
 */
export async function gateOfTask(
  tx: Tx,
  taskId: string,
): Promise<{ item_id: string; state: string; decision: string | null; gate: unknown } | null> {
  const rows = await tx.query<{
    item_id: string;
    state: string;
    decision: string | null;
    gate: unknown;
  }>(
    `select id::text as item_id, state, decision, payload -> $2 as gate
       from queue_item
      where task_id = $1 and kind = 'approve' and payload ? $2
      order by created_at desc, id desc
      limit 1`,
    [taskId, TEAM_GATE],
  );
  return rows[0] ?? null;
}

/**
 * A1.1. A step the loop holds asks a person and waits: one Bekleyen item (kind `question` or `approve`) in the task's
 * Brain, naming the task, and the step in "Sizi bekliyor" on it, in one piece of work. Null, and nothing written,
 * when the step is no longer the runner's. A question of the wrong shape is thrown (questionPayload).
 */
export async function askPerson(
  tx: Tx,
  input: { taskId: string; attempts: number; ask: PersonAsk },
): Promise<string | null> {
  const tasks = await tx.query<{ brain_id: string | null; worker: string }>(
    "select brain_id::text, worker from task where id = $1 and attempts = $2 and state = 'running' for update",
    [input.taskId, input.attempts],
  );
  const task = tasks[0];
  if (!task) return null;
  const ask = input.ask;
  const [kind, title, payload] =
    ask.reason === "question"
      ? (["question", ask.question.question, questionPayload.parse(ask.question)] as const)
      : ([
          "approve",
          ask.title,
          { [STEP_ASK]: true, what: ask.what, ...(ask.gate ? { [TEAM_GATE]: ask.gate } : {}) },
        ] as const);
  const items = await tx.query<{ id: string }>(
    `insert into queue_item (brain_id, kind, title, payload, task_id, worker)
     values ($1, $2, $3, $4::jsonb, $5, $6) returning id::text`,
    [task.brain_id, kind, title.slice(0, 200), JSON.stringify(payload), input.taskId, task.worker],
  );
  const itemId = items[0]?.id;
  if (!itemId) throw new Error("the question was not written");
  if (
    !(await waitForPerson(tx, {
      taskId: input.taskId,
      attempts: input.attempts,
      reason: ask.reason,
      itemId,
    }))
  ) {
    throw new Error("the step was taken over while it asked");
  }
  return itemId;
}

/** A1.1. A person's answer to something a step asked, as the step reads it when it goes on. */
export type PersonAnswer = {
  item_id: string;
  kind: "question" | "approve" | "spend";
  decision: string;
  /** On a question: the key of the choice the person picked. */
  chosen: string | null;
  at: string;
};

/**
 * A1.1. The answers a step has had: its own questions and approvals, and the caps raised or not on its "spend" items,
 * decided, oldest first. Read when the step goes on, with the rest of the Brain, so it acts on what is true now.
 */
export async function answersOf(tx: Tx, taskId: string): Promise<PersonAnswer[]> {
  return tx.query<PersonAnswer>(
    `select id::text as item_id, kind, decision, payload->>'chosen' as chosen,
            to_json(decided_at)#>>'{}' as at
       from queue_item
      where task_id = $1 and state <> 'open' and decision is not null
        and (kind in ('question', 'spend') or (kind = 'approve' and payload ? $2))
      order by decided_at, id`,
    [taskId, STEP_ASK],
  );
}

/**
 * A person answered: each step that waited on this Bekleyen item goes back to "queued", due now, its wait cleared,
 * and the loop takes it again. The step reads the Brain again and repeats nothing it already wrote. Returns the steps
 * put back.
 */
export async function answeredItem(tx: Tx, itemId: string): Promise<string[]> {
  const rows = await tx.query<{ id: string }>(
    `update task set state = 'queued', wake_at = now(),
                     wait_reason = null, wait_since = null, wait_until = null, wait_item = null
      where wait_item = $1 and state = 'person'
      returning id::text`,
    [itemId],
  );
  return rows.map((r) => r.id);
}

/**
 * A1.1. "Bitir" on a cap: each step that waited on this "spend" item stops, with the reason cap, and keeps what it
 * made. Returns the steps stopped.
 */
export async function capNotRaised(tx: Tx, itemId: string): Promise<string[]> {
  const rows = await tx.query<{ id: string }>(
    `update task set state = 'stopped', stop_reason = 'cap',
                     handover = 'Stopped: the cap was reached and a person chose to end here.',
                     wait_reason = null, wait_since = null, wait_until = null, wait_item = null
      where wait_item = $1 and state = 'person'
      returning id::text`,
    [itemId],
  );
  return rows.map((r) => r.id);
}

/**
 * The loop's upkeep: a wait nobody answered by its wait_until ends the step, "Durdu" with the reason wait_expired, and
 * says so: its handover and one log line (note, verb wait_expired) give the days it waited. The item it waited on is
 * closed (dismissed, decision expired) once no other step still waits on it. Its job's other open steps go on as they
 * are. Returns how many it ended.
 */
export async function endExpiredWaits(tx: Tx): Promise<number> {
  const rows = await tx.query<{ id: string }>(
    `with due as (
       select id, wait_item, wait_since, wait_until from task
        where state = 'person' and wait_until <= now()
        order by wait_until, id limit 500 for update skip locked),
     gone as (
       update task t set state = 'stopped', stop_reason = 'wait_expired',
                         handover = 'Stopped: nobody answered in '
                                    || round(extract(epoch from due.wait_until - due.wait_since) / 86400)::int
                                    || ' days.',
                         wait_reason = null, wait_since = null, wait_until = null, wait_item = null
         from due where t.id = due.id
       returning t.id, t.brain_id, t.worker, t.handover, due.wait_item),
     closed as (
       update queue_item q set state = 'dismissed', decision = 'expired', decided_at = now()
        where q.id in (select wait_item from gone where wait_item is not null) and q.state = 'open'
          and not exists (select 1 from task o
                           where o.wait_item = q.id and o.state = 'person'
                             and o.id not in (select id from gone))
       returning q.id)
     insert into run_step (task_id, n, brain_id, worker, kind, verb, state, error, at)
     select g.id, (select coalesce(max(r.n), 0) + 1 from run_step r where r.task_id = g.id), g.brain_id, g.worker,
            'note', 'wait_expired', 'skipped', g.handover, clock_timestamp()
       from gone g
     returning task_id::text as id`,
  );
  return rows.length;
}

/** 0042 (C6). The most of a person's recent drops the list looks through for open ones. */
export const UPLOAD_JOBS_SCAN = 200;

/** The most jobs the list of open jobs returns. */
export const OPEN_JOBS_MAX = 20;

/**
 * The open jobs the left strip shows (work-area page): those the person started, and every job with a step that
 * waits for a person. Newest first, at most OPEN_JOBS_MAX. Only open steps are read (task_due, task_waiting,
 * task_person cover them), then each job as readJob reads it.
 */
export async function openJobs(tx: Tx, personId: string): Promise<JobRow[]> {
  const roots = await tx.query<{ id: string }>(
    `select r.id::text
       from (select distinct root_id from task where state in ${OPEN}) o
       join task r on r.id = o.root_id
      where r.asked_by = $1
         or exists (select 1 from task w where w.root_id = r.id and w.state = 'person')
      order by r.created_at desc, r.id desc
      limit $2`,
    [personId, OPEN_JOBS_MAX],
  );
  // 0042 (C6): an upload job has no open step; its drop says whether it is open. The person's drops of the last
  // UPLOAD_JOB_DAYS, newest first, through task_upload. Each drop's counts are read first (one keyed read in its
  // Brain), and only an open one is read whole, until OPEN_JOBS_MAX are found or UPLOAD_JOBS_SCAN drops are seen.
  const drops = await tx.query<{ id: string; brain_id: string; batch_id: string; at: string }>(
    `select id::text, brain_id::text, result_id::text as batch_id, to_json(created_at)#>>'{}' as at from task
      where kind = 'upload' and asked_by = $1 and created_at > now() - make_interval(days => $3)
      order by created_at desc, id desc
      limit $2`,
    [personId, UPLOAD_JOBS_SCAN, UPLOAD_JOB_DAYS],
  );
  const jobs: JobRow[] = [];
  for (const r of roots) {
    const job = await readJob(tx, r.id);
    if (job) jobs.push(job);
  }
  let openDrops = 0;
  for (const d of drops) {
    if (openDrops >= OPEN_JOBS_MAX) break;
    if (uploadState(await dropCounts(tx, d.brain_id, d.batch_id), d.at) === "done") continue;
    const job = await readJob(tx, d.id);
    if (job) {
      jobs.push(job);
      openDrops += 1;
    }
  }
  return jobs
    .sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at) || b.id.localeCompare(a.id))
    .slice(0, OPEN_JOBS_MAX);
}

/**
 * The open jobs of one Brain, by the worker of their first task. Open as the list of open jobs judges it: a step of
 * the job is open (an upload job has none, so it is never here). For GET /api/brains/:slug/teams.
 */
export async function openJobsOfBrain(
  tx: Tx,
  brainId: string,
): Promise<{ worker: string; n: number }[]> {
  return tx.query<{ worker: string; n: number }>(
    `select r.worker, count(*)::int as n
       from (select distinct root_id from task where state in ${OPEN}) o
       join task r on r.id = o.root_id
      where r.brain_id = $1
      group by r.worker
      order by r.worker`,
    [brainId],
  );
}

export type QueueWait = {
  worker: string;
  queued: number;
  queued_since: string | null;
  money: number;
  money_since: string | null;
  person: number;
  person_since: string | null;
};

/**
 * Per worker, what waits and how long the oldest has waited, so a job can say it is stuck instead of going silent:
 * queued and due (since its wake_at), waiting for its money (since it was made), waiting for a person (since
 * wait_since). Only open rows are read. Workers with nothing waiting are left out. With a Brain, only its tasks.
 */
export async function queueWaits(tx: Tx, brainId: string | null = null): Promise<QueueWait[]> {
  return tx.query<QueueWait>(
    `select worker,
            (count(*) filter (where state = 'queued'))::int as queued,
            to_json(min(wake_at) filter (where state = 'queued'))#>>'{}' as queued_since,
            (count(*) filter (where state = 'waiting'))::int as money,
            to_json(min(created_at) filter (where state = 'waiting'))#>>'{}' as money_since,
            (count(*) filter (where state = 'person'))::int as person,
            to_json(min(wait_since) filter (where state = 'person'))#>>'{}' as person_since
       from task
      where ((state = 'queued' and wake_at <= now()) or state in ('waiting', 'person'))
        and ($1::uuid is null or brain_id = $1)
      group by worker
      order by worker`,
    [brainId],
  );
}

/**
 * Contract line S1.6: the jobs (by root task) running now and waiting their turn or their money, in one Brain or all.
 * A running job is not also counted waiting. A job that waits only for a person is in neither.
 */
export type QueueJobs = { running: number; waiting: number; waiting_since: string | null };

export async function queueJobs(tx: Tx, brainId: string | null = null): Promise<QueueJobs> {
  const rows = await tx.query<QueueJobs>(
    `with open_jobs as (
       select root_id,
              bool_or(state = 'running') as running,
              bool_or((state = 'queued' and wake_at <= now()) or state = 'waiting') as waits,
              min(case when state = 'queued' and wake_at <= now() then wake_at
                       when state = 'waiting' then created_at end) as since
         from task
        where state in ('queued', 'running', 'waiting')
          and ($1::uuid is null or brain_id = $1)
        group by root_id)
     select (count(*) filter (where running))::int as running,
            (count(*) filter (where waits and not running))::int as waiting,
            to_json(min(since) filter (where waits and not running))#>>'{}' as waiting_since
       from open_jobs`,
    [brainId],
  );
  return rows[0] ?? { running: 0, waiting: 0, waiting_since: null };
}

/**
 * Contract list 6, A2-R1. Per worker of a job's first task in one Brain: how many of its jobs wait for a person now,
 * the one that has waited longest and since when, and when its newest job started. A team sums its workers'.
 */
export type WorkerJobStats = {
  worker: string;
  waiting: number;
  oldest_job: string | null;
  oldest_since: string | null;
  last_at: string | null;
};

export async function jobStatsOfBrain(tx: Tx, brainId: string): Promise<WorkerJobStats[]> {
  return tx.query<WorkerJobStats>(
    `with waits as (
       select r.worker, count(distinct w.root_id)::int as waiting,
              (array_agg(w.root_id::text order by w.wait_since, w.id))[1] as oldest_job,
              to_json(min(w.wait_since))#>>'{}' as oldest_since
         from task w join task r on r.id = w.root_id
        where w.state = 'person' and w.brain_id = $1
        group by r.worker),
     lasts as (
       select worker, to_json(max(created_at))#>>'{}' as last_at
         from task where brain_id = $1 and parent_id is null
        group by worker)
     select coalesce(w.worker, l.worker) as worker, coalesce(w.waiting, 0) as waiting, w.oldest_job,
            w.oldest_since, l.last_at
       from waits w full join lasts l on l.worker = w.worker
      order by 1`,
    [brainId],
  );
}

/**
 * Contract line F5.9: how long a team's job takes. `pairs` are (team key, worker) for every step worker of the teams
 * asked about. A job counts for a team when its first task's worker is one of the team's workers (as open_jobs
 * counts), in any Brain, when it ended done (the first task done and no task of the job open) and began in the last
 * 90 days. Its time is from the first task's start to the last moment of any of its tasks (the newest log line, or
 * the task's start). Per team: the median in minutes, rounded up, at least 1, and the number of jobs; a team with
 * fewer than TAKES_MIN_JOBS jobs has no entry. One statement for all teams. `task` is not sealed.
 */
export const TAKES_MIN_JOBS = 5;
export const TAKES_DAYS = 90;
export type TeamTakes = { team: string; minutes: number; jobs: number };

export async function teamTakes(
  tx: Tx,
  pairs: { team: string; worker: string }[],
): Promise<TeamTakes[]> {
  if (pairs.length === 0) return [];
  return tx.query<TeamTakes>(
    `with tw as (
       select distinct team, worker from unnest($1::text[], $2::text[]) as x(team, worker)),
     roots as (
       select r.id, r.worker, r.created_at
         from task r
        where r.parent_id is null and r.state = 'done'
          and r.worker = any($2::text[])
          and r.created_at >= now() - make_interval(days => $3::int)),
     jobs as (
       select r.id, r.worker, r.created_at,
              max(coalesce(s.last_at, t.created_at)) as ended_at,
              bool_or(t.state in ('queued', 'running', 'waiting', 'person')) as open
         from roots r
         join task t on t.root_id = r.id
         left join lateral (select max(x.at) as last_at from run_step x where x.task_id = t.id) s on true
        group by r.id, r.worker, r.created_at)
     select tw.team,
            greatest(1, ceil(percentile_cont(0.5) within group
              (order by greatest(extract(epoch from j.ended_at - j.created_at), 0)) / 60))::int as minutes,
            count(*)::int as jobs
       from tw join jobs j on j.worker = tw.worker and not j.open
      group by tw.team
     having count(*) >= $4::int
      order by tw.team`,
    [pairs.map((p) => p.team), pairs.map((p) => p.worker), TAKES_DAYS, TAKES_MIN_JOBS],
  );
}

/** Contract list 6, A2-R2: the most jobs one page of a team's jobs returns. */
export const TEAM_JOBS_MAX = 50;

/**
 * Contract list 6, A2-R2. One team's jobs in one Brain, by the worker of their first task, finished ones too, newest
 * first, before (`before`, `beforeId`) when given; each read as readJob reads it. `next`, `next_id` start the next page.
 */
export async function teamJobsOfBrain(
  tx: Tx,
  brainId: string,
  workers: string[],
  page: { before: string | null; beforeId: string | null; limit: number },
): Promise<{ jobs: JobRow[]; next: string | null; next_id: string | null }> {
  const limit = Math.min(Math.max(page.limit, 1), TEAM_JOBS_MAX);
  const roots = await tx.query<{ id: string; at: string }>(
    `select id::text, to_json(created_at)#>>'{}' as at from task
      where brain_id = $1 and parent_id is null and worker = any($2::text[])
        and ($3::timestamptz is null or created_at < $3::timestamptz
             or ($4::uuid is not null and created_at = $3::timestamptz and id < $4::uuid))
      order by created_at desc, id desc
      limit $5`,
    [brainId, workers, page.before, page.beforeId, limit + 1],
  );
  const jobs: JobRow[] = [];
  for (const r of roots.slice(0, limit)) {
    const job = await readJob(tx, r.id);
    if (job) jobs.push(job);
  }
  // The cursor is the last row's moment as the database wrote it (microseconds kept) and its id, so a job made in
  // the same moment as the last one of a page is on the next page, never lost.
  const last = roots.length > limit ? roots[limit - 1] : undefined;
  return { jobs, next: last?.at ?? null, next_id: last?.id ?? null };
}

/**
 * Contract list 7, line 9. One team's jobs in every Brain the team has (`brains`: `all`, the slugs, or `own` for our
 * own Brain only, as teamOfBrain judges it), by the worker of their first task, finished ones too, newest first, paged
 * as teamJobsOfBrain pages. `task` is not sealed; each job is read as readJob reads it, so its sealed parts (notes, the
 * record of its subject, a drop's counts) are read in that job's own Brain.
 */
export async function teamJobsAll(
  tx: Tx,
  workers: string[],
  brains: { all: true } | { own: true } | { slugs: string[] },
  page: { before: string | null; beforeId: string | null; limit: number },
): Promise<{ jobs: JobRow[]; next: string | null; next_id: string | null }> {
  const limit = Math.min(Math.max(page.limit, 1), TEAM_JOBS_MAX);
  const which = "all" in brains ? "all" : "own" in brains ? "own" : "slugs";
  const slugs = "slugs" in brains ? brains.slugs : [];
  const roots = await tx.query<{ id: string; at: string }>(
    `select t.id::text, to_json(t.created_at)#>>'{}' as at
       from task t join brain b on b.id = t.brain_id
      where t.parent_id is null and t.worker = any($1::text[])
        and ($2 = 'all' or ($2 = 'own' and b.kind = 'own') or ($2 = 'slugs' and b.slug = any($3::text[])))
        and ($4::timestamptz is null or t.created_at < $4::timestamptz
             or ($5::uuid is not null and t.created_at = $4::timestamptz and t.id < $5::uuid))
      order by t.created_at desc, t.id desc
      limit $6`,
    [workers, which, slugs, page.before, page.beforeId, limit + 1],
  );
  const jobs: JobRow[] = [];
  for (const r of roots.slice(0, limit)) {
    const job = await readJob(tx, r.id);
    if (job) jobs.push(job);
  }
  const last = roots.length > limit ? roots[limit - 1] : undefined;
  return { jobs, next: last?.at ?? null, next_id: last?.id ?? null };
}

/** GET /api/tasks/:id: at most this many trace lines of one task. */
export const TRACE_STEPS_MAX = 500;

export type TaskTraceRow = {
  id: string;
  worker: string;
  kind: string;
  state: string;
  handover: string | null;
  brain: { slug: string; name: string } | null;
  steps: {
    n: number;
    worker: string;
    verb: string;
    state: string;
    target: string | null;
    ms: number | null;
    claims: number;
    cost_usd: string;
    at: string;
    reason: string | null;
  }[];
};

/** GET /api/tasks/:id (api.md): one task and its log lines (run_step), in order. Null: no such task. */
export async function readTaskTrace(tx: Tx, id: string): Promise<TaskTraceRow | null> {
  const tasks = await tx.query<{
    id: string;
    worker: string;
    kind: string;
    state: string;
    handover: string | null;
    slug: string | null;
    brain_name: string | null;
  }>(
    `select t.id::text, t.worker, t.kind, t.state, t.handover, b.slug, b.name as brain_name
       from task t left join brain b on b.id = t.brain_id
      where t.id = $1`,
    [id],
  );
  const task = tasks[0];
  if (!task) return null;
  const steps = await tx.query<TaskTraceRow["steps"][number]>(
    `select n, worker, verb, state, target, ms, claims, cost_usd::text, to_json(at)#>>'{}' as at, reason
       from run_step where task_id = $1
      order by n
      limit $2`,
    [id, TRACE_STEPS_MAX],
  );
  return {
    id: task.id,
    worker: task.worker,
    kind: task.kind,
    state: task.state,
    handover: task.handover,
    brain: task.slug && task.brain_name ? { slug: task.slug, name: task.brain_name } : null,
    steps,
  };
}
