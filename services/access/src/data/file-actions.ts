// The two file actions that are not Kaldır (B10C): Yeni sürüm (`replace_file`) and Yeniden ayır (`resort_file`).
// Both are change sets: the pages, the ties, the undo and the 30 days are those of data/changes.ts.
//
// Yeni sürüm: the new file comes by the normal upload with `replaces` = the old record. When the upload keeps the
// record (`startReplace`, inside that piece of work) a `replace_file` set is written `proposed` with no lines, and
// the applier's task `fill` waits until the new file is at rest (`fillReplace`), then writes one `retire` line for each
// live or proposed fact of the OLD file and the one `approve` item. Approve retires them and, in the last page, hides
// the old file. The new file's facts came by the normal road and are never the set's.
//
// Yeniden ayır: the person's own action, no model. A new fact that is a full copy of each fact of the file whose
// area is another, in the area the hint names, and one `replace` line for each. No fact is changed in place.
//
// Run each through `workAgain`. `startReplace` runs inside its caller's `inBrain`; the others open their own.

import { writeAudit } from "./audit.js";
import { ChangeRefusal, queueApplier } from "./changes.js";
import { holdTask } from "./loop.js";
import { type NewStep, writeStep } from "./money.js";
import { inBrain, type Tx } from "./tx.js";

/** The most facts one Yeniden ayır moves (one write, one set). */
export const RESORT_MAX_FACTS = 5000;
/** A Yeni sürüm whose file is not read after this long fails (`note 'not_read'`). */
export const FILL_GIVE_UP_HOURS = 6;
/** Tasks read when asking "is the new file still being worked on": bounded by the set's time and this limit. */
const TASKS_LOOKED_AT = 500;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const BUSY = `select 1 from change_set
               where brain_id = $1
                 and (record_id = $2::uuid or new_record_id = $2::uuid or instruction_record_id = $2::uuid)
                 and state in ('proposed', 'applying', 'undoing') limit 1`;

/**
 * Whether this record can be replaced by a new version: it is in this Brain, not removed, and no set that names it
 * is waiting or moving. Reads only (the upload route asks before it stores a byte). Call it inside `inBrain`.
 */
export async function replacesOk(tx: Tx, brainId: string, oldId: string): Promise<boolean> {
  if (!UUID.test(oldId)) return false;
  const rec = await tx.query(
    "select 1 from record where brain_id = $1 and id = $2::uuid and removed_at is null",
    [brainId, oldId],
  );
  if (rec.length === 0) return false;
  return (await tx.query(BUSY, [brainId, oldId])).length === 0;
}

/**
 * Called inside the upload's own piece of work, after the new record is kept: writes the `replace_file` set
 * (`proposed`, no lines, `note` the old file's title) and the applier's `fill` task. The old record is locked first, so
 * two uploads that replace one file at once cannot both be proposed. Throws `ChangeRefusal('busy')` when the old file
 * cannot be replaced: the whole piece of work, with the new record, rolls back and the route answers 400.
 * Runs inside the caller's `inBrain`: it names the Brain no more.
 */
export async function startReplace(
  tx: Tx,
  brainId: string,
  oldId: string,
  newId: string,
  personId: string | null,
): Promise<{ change_set_id: string; task_id: string }> {
  if (!UUID.test(oldId) || oldId.toLowerCase() === newId.toLowerCase())
    throw new ChangeRefusal("busy");
  const old = await tx.query<{ title: string }>(
    `select title from record where brain_id = $1 and id = $2::uuid and removed_at is null for no key update`,
    [brainId, oldId],
  );
  if (old.length === 0) throw new ChangeRefusal("busy");
  if ((await tx.query(BUSY, [brainId, oldId])).length > 0) throw new ChangeRefusal("busy");
  const made = await tx.query<{ id: string }>(
    `insert into change_set (brain_id, kind, state, record_id, new_record_id, made_by, note, lines)
     values ($1, 'replace_file', 'proposed', $2::uuid, $3::uuid, $4::uuid, $5, 0) returning id::text`,
    [brainId, oldId, newId, personId, old[0]?.title ?? null],
  );
  const setId = made[0]?.id;
  if (!setId) throw new Error("the set was not written");
  const taskId = await queueApplier(tx, brainId, setId, "fill", personId, `change:fill:${setId}`);
  await tx.query("update change_set set task_id = $3::uuid where brain_id = $1 and id = $2::uuid", [
    brainId,
    setId,
    taskId,
  ]);
  await writeAudit(tx, personId, "file.replace", `record:${newId}`, {
    change_set: setId,
    replaces: oldId,
  });
  return { change_set_id: setId, task_id: taskId };
}

/** `startReplace` for a caller whose check of the old file ran without a lock: if the file stopped being replaceable
 * in between, the new file stays an ordinary file (no set) and the upload still succeeds. Answers whether a set was made. */
export async function startReplaceOrKeep(
  tx: Tx,
  brainId: string,
  oldId: string,
  newId: string,
  personId: string | null,
): Promise<boolean> {
  try {
    await startReplace(tx, brainId, oldId, newId, personId);
    return true;
  } catch (e) {
    if (e instanceof ChangeRefusal) return false;
    throw e;
  }
}

export type Fill =
  /** The new file is not at rest yet (or the set is not ours to fill): come back later. */
  | { state: "waiting" }
  /** Lines and the item were written, or the set failed, or it was already filled: nothing more to do. */
  | { state: "done"; lines: number; failed: boolean };

const step = (by: FillBy, verb: string, n: number, message: Record<string, number>): NewStep => ({
  taskId: by.taskId,
  worker: by.worker,
  workerVersion: by.workerVersion,
  kind: "action",
  verb,
  target: `${n} lines`,
  state: "ok",
  model: null,
  tokensIn: null,
  tokensOut: null,
  tokensCacheRead: null,
  tokensCacheWrite: null,
  tokensCacheWrite1h: null,
  costUsd: "0",
  ms: null,
  error: null,
  message,
  at: new Date(),
});

export type FillBy = {
  taskId: string;
  attempts: number;
  worker: string;
  workerVersion: number | null;
};

/**
 * One look at a Yeni sürüm that waits for its file. One piece of work, run again on a deadlock, safe to run twice:
 * a set that is no longer `proposed` with no lines is left as it is.
 *
 * At rest: the new record's state is read, skipped, failed or needs_ocr, and no task of this Brain made since the set
 * that names the record is queued, running or waiting. Not at rest after 6 hours, or at rest with no fact: the set is
 * `failed`, note `not_read`. Else one `retire` line for each live or proposed fact of the old file, and the one item.
 */
export async function fillReplace(
  tx: Tx,
  brainId: string,
  setId: string,
  by?: FillBy,
): Promise<Fill> {
  if (!UUID.test(setId)) return { state: "done", lines: 0, failed: false };
  return inBrain(tx, brainId, async () => {
    if (by && !(await holdTask(tx, { id: by.taskId, attempts: by.attempts })))
      throw new Error("the task is no longer this runner's");
    const set = (
      await tx.query<{
        state: string;
        lines: number;
        record_id: string | null;
        new_record_id: string | null;
        late: boolean;
        made_at: string;
      }>(
        `select state, lines, record_id::text, new_record_id::text,
                made_at < now() - make_interval(hours => $3::int) as late, made_at::text
           from change_set
          where brain_id = $1 and id = $2::uuid and kind = 'replace_file' for no key update`,
        [brainId, setId, FILL_GIVE_UP_HOURS],
      )
    )[0];
    if (set?.state !== "proposed" || set.lines !== 0 || !set.record_id || !set.new_record_id)
      return { state: "done", lines: 0, failed: false };
    const fail = async (): Promise<Fill> => {
      await tx.query(
        `update change_set set state = 'failed', note = 'not_read'
          where brain_id = $1 and id = $2::uuid and state = 'proposed' and lines = 0`,
        [brainId, setId],
      );
      if (by) await writeStep(tx, step(by, "not_read", 0, { lines: 0 }));
      return { state: "done", lines: 0, failed: true };
    };
    const rec = (
      await tx.query<{ state: string }>(
        "select state from record where brain_id = $1 and id = $2::uuid",
        [brainId, set.new_record_id],
      )
    )[0];
    if (!rec) return await fail();
    const resting = ["read", "skipped", "failed", "needs_ocr"].includes(rec.state);
    if (!resting) return set.late ? await fail() : { state: "waiting" };
    // Work still moving on the new record: the tasks of this Brain made since the set, newest first, a bounded read.
    const busy = await tx.query(
      `select 1 from (select state, input from task
                       where brain_id = $1 and created_at >= $2::timestamptz
                       order by created_at desc limit $4::int) t
        where t.state in ('queued', 'running', 'waiting') and t.input->>'record_id' = $3 limit 1`,
      [brainId, set.made_at, set.new_record_id, TASKS_LOOKED_AT],
    );
    if (busy.length > 0) return set.late ? await fail() : { state: "waiting" };
    const gave = await tx.query(
      "select 1 from claim where brain_id = $1 and record_id = $2::uuid limit 1",
      [brainId, set.new_record_id],
    );
    if (gave.length === 0) return await fail();
    const wrote = await tx.query<{ n: number }>(
      `with ins as (
         insert into change_set_line (brain_id, set_id, n, claim_id, action, before_state)
         select $1, $2::uuid, row_number() over (order by c.id), c.id, 'retire', c.state
           from claim c where c.brain_id = $1 and c.record_id = $3::uuid and c.state in ('live', 'proposed')
         returning 1)
       update change_set set lines = (select count(*) from ins)::int
        where brain_id = $1 and id = $2::uuid and state = 'proposed' and lines = 0
        returning lines as n`,
      [brainId, setId, set.record_id],
    );
    const n = wrote[0]?.n ?? 0;
    await tx.query(
      `insert into queue_item (brain_id, kind, title, payload, record_id, task_id, worker)
       values ($1, 'approve', 'Yeni sürüm önerisi', $2::jsonb, $3::uuid, $4::uuid, $5)`,
      [
        brainId,
        JSON.stringify({ change_set_id: setId }),
        set.new_record_id,
        by?.taskId ?? null,
        by?.worker ?? null,
      ],
    );
    if (by) await writeStep(tx, step(by, "proposed", n, { lines: n }));
    return { state: "done", lines: n, failed: false };
  });
}

// ---------- Yeniden ayır ----------

export type Resorted = { task_id: string } | { bad_request: true };

/** POST files/:id/resort. One piece of work. A hint that is not an area code of the Brain's kind is a bad request. */
export async function resortFile(
  tx: Tx,
  brainId: string,
  recordId: string,
  personId: string,
  hint: string,
  level: number,
): Promise<Resorted> {
  if (!UUID.test(recordId)) throw new ChangeRefusal("not_found");
  return inBrain(tx, brainId, async () => {
    // The record first (as Kaldır does): two resorts of one file at once meet here, the second finds the first's set.
    const rec = (
      await tx.query<{ title: string }>(
        `select title from record
          where brain_id = $1 and id = $2::uuid and sensitivity <= $3::int and removed_at is null
          for no key update`,
        [brainId, recordId, level],
      )
    )[0];
    if (!rec) throw new ChangeRefusal("not_found");
    const area = (
      await tx.query<{ us_only: boolean }>(
        `select s.us_only from section s join brain b on b.kind = s.brain_kind
          where b.id = $1 and s.code = $2`,
        [brainId, hint],
      )
    )[0];
    if (!area) return { bad_request: true as const };
    if ((await tx.query(BUSY, [brainId, recordId])).length > 0) throw new ChangeRefusal("busy");
    const many = await tx.query<{ n: number }>(
      `select count(*)::int as n from (
         select 1 from claim c
          where c.brain_id = $1 and c.record_id = $2::uuid and c.state in ('live', 'proposed') and c.section_code <> $3
          limit $4::int) z`,
      [brainId, recordId, hint, RESORT_MAX_FACTS + 1],
    );
    const n = many[0]?.n ?? 0;
    if (n === 0 || n > RESORT_MAX_FACTS) return { bad_request: true as const };
    const made = await tx.query<{ id: string }>(
      `insert into change_set (brain_id, kind, state, record_id, made_by, decided_by, decided_at, note)
       values ($1, 'resort_file', 'applying', $2::uuid, $3::uuid, $3::uuid, now(), $4) returning id::text`,
      [brainId, recordId, personId, rec.title],
    );
    const setId = made[0]?.id;
    if (!setId) throw new Error("the set was not written");
    // One write (the state of each old fact is read by key, not joined: a join of the two lists is a nested loop):
    // a full copy of each fact in the new area (state proposed, replaces the old), one replace line each.
    // The old facts are locked in id order first; the copy keeps the proof, the trust, the dates and the keys.
    const wrote = await tx.query<{ n: number }>(
      `with locked as (
         select c.* from claim c
          where c.brain_id = $1 and c.record_id = $2::uuid and c.state in ('live', 'proposed') and c.section_code <> $3
          order by c.id limit $6::int for no key update of c),
       news as (
         insert into claim (brain_id, kind, about_id, to_id, relation, section_code, question_code, short, body,
                            grade, likelihood, seen_by, origin, record_id, passage_id, task_id, worker,
                            worker_version, created_by, due, state, replaces, true_from, true_to, date_basis,
                            sensitivity_stated, quote, trust, checked_by_worker, checked_by_version,
                            checked_task_id, checked_at, check_verdict, confirmed_by, confirmed_at, key_kind,
                            key_value)
         select o.brain_id, o.kind, o.about_id, o.to_id, o.relation, $3,
                (select q.code from question q join brain b on b.kind = q.brain_kind
                  where b.id = o.brain_id and q.code = o.question_code and q.section_code = $3),
                o.short, o.body, o.grade, o.likelihood,
                case when $4::boolean
                          or (select s.us_only from section s join brain b on b.kind = s.brain_kind
                               where b.id = o.brain_id and s.code = o.section_code)
                     then 'us' else o.seen_by end,
                o.origin, o.record_id, o.passage_id, o.task_id, o.worker, o.worker_version, o.created_by, o.due,
                'proposed', o.id, o.true_from, o.true_to, o.date_basis, greatest(o.sensitivity_stated, o.sensitivity), o.quote, o.trust,
                o.checked_by_worker, o.checked_by_version, o.checked_task_id, o.checked_at, o.check_verdict,
                o.confirmed_by, o.confirmed_at, o.key_kind, o.key_value
           from locked o
         returning id, replaces),
       made as (
         insert into change_set_line (brain_id, set_id, n, claim_id, action, new_claim_id, before_state)
         select $1, $5::uuid, row_number() over (order by x.replaces), x.replaces, 'replace', x.id,
                (select l.state from claim l where l.brain_id = $1 and l.id = x.replaces)
           from news x
         returning 1)
       update change_set set lines = (select count(*) from made)::int where brain_id = $1 and id = $5::uuid
       returning lines as n`,
      [brainId, recordId, hint, area.us_only, setId, RESORT_MAX_FACTS + 1],
    );
    // A Reader may have added facts after the count above: more than the cap rolls the whole write back.
    if ((wrote[0]?.n ?? 0) > RESORT_MAX_FACTS) throw new ChangeRefusal("busy");
    const taskId = await queueApplier(
      tx,
      brainId,
      setId,
      "apply",
      personId,
      `change:apply:${setId}`,
    );
    await tx.query(
      "update change_set set task_id = $3::uuid where brain_id = $1 and id = $2::uuid",
      [brainId, setId, taskId],
    );
    await writeAudit(tx, personId, "file.resort", `record:${recordId}`, {
      change_set: setId,
      to: hint,
      facts: n,
    });
    return { task_id: taskId };
  });
}
