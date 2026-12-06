// Change sets (B10A, api.md "Grades, gold cases, change sets"; data.md "Change sets: the rules").
//
// A set of changes to facts is proposed, approved once and undone once. Nothing is deleted: a line moves a fact
// between states and keeps the state it found (`before_state`), so an undo is exact.
//
// Every statement runs inside `inBrain` with the Brain named. SQL takes parameters only. A fact's words never leave
// these reads: a line has ids and states, and the only words are `note` (a file's title), which a person below
// the file's level does not get.
//
// The locks, one order for every piece of work that touches a set:
//   clash group -> queue items (by id) -> change set -> lines (by n) -> facts (by id, old and new in one statement)
// `for no key update` on sets and facts: a tie or an item written at the same moment only needs their key.
// The order makes a deadlock rare, not impossible, so the callers run every piece of work through `workAgain`.

import { CHANGE_SET_PAGE_LINES, CHANGE_SET_UNDO_DAYS } from "@hq/contracts";
import type { AskerView } from "./answer.js";
import { askedAsOf } from "./ask.js";
import { writeAudit } from "./audit.js";
import { holdTask } from "./loop.js";
import { type NewStep, writeStep } from "./money.js";
import { carryTies, lockOpenItems, type TiePair, uncarryClash } from "./ties.js";
import { inBrain, type Tx } from "./tx.js";

export type ChangeRefusalCode =
  | "not_found"
  | "already_decided"
  | "too_late"
  | "brain_archived"
  | "busy";

/** A refusal the route answers. Thrown, so a piece of work that wrote something rolls back. */
export class ChangeRefusal extends Error {
  constructor(readonly code: ChangeRefusalCode) {
    super(code);
  }
}

export const APPLIER = "change-apply";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const iso = (col: string) => `to_char(${col} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

export type ChangeSetRow = {
  id: string;
  kind: "fix" | "remove_file" | "replace_file" | "resort_file";
  state: string;
  record_id: string | null;
  new_record_id: string | null;
  lines: number;
  made_at: string;
  decided_at: string | null;
  applied_at: string | null;
  undo_until: string | null;
  undone_at: string | null;
  note: string | null;
};

export type ChangeLineRow = {
  n: number;
  claim_id: string;
  action: "retire" | "replace";
  new_claim_id: string | null;
  before_state: "proposed" | "live" | "closed" | "superseded" | "rejected";
  state: "waiting" | "applied" | "undone";
};

type Brain = { id: string; state: string };

async function brainOf(tx: Tx, slug: string): Promise<Brain | null> {
  const rows = await tx.query<Brain>("select id::text, state from brain where slug = $1", [slug]);
  return rows[0] ?? null;
}

async function viewOf(tx: Tx, brainId: string, view: AskerView | null): Promise<AskerView> {
  return view ?? askedAsOf(tx, brainId);
}

/** The columns of a set as the screen reads it. $2 is the asker's level: a file's title is given from its level. */
const SET_VIEW = `s.id::text, s.kind, s.state, s.record_id::text, s.new_record_id::text, s.lines,
       ${iso("s.made_at")} as made_at, ${iso("s.decided_at")} as decided_at, ${iso("s.applied_at")} as applied_at,
       ${iso("s.undo_until")} as undo_until, ${iso("s.undone_at")} as undone_at,
       case when s.kind = 'fix' then s.note
            when r.id is not null and r.sensitivity <= $2::int then s.note end as note
  from change_set s left join record r on r.brain_id = s.brain_id and r.id = s.record_id`;

async function setView(
  tx: Tx,
  brainId: string,
  id: string,
  level: number,
): Promise<ChangeSetRow | null> {
  const rows = await tx.query<ChangeSetRow>(
    `select ${SET_VIEW} where s.brain_id = $1 and s.id = $3::uuid`,
    [brainId, level, id],
  );
  return rows[0] ?? null;
}

// ---------- reads ----------

/** GET changes: newest first by the key `change_set_brain`. Null: no Brain with this slug. */
export async function changeList(
  tx: Tx,
  slug: string,
  filter: { state?: string; before?: string; limit: number },
  view: AskerView | null = null,
): Promise<{ sets: ChangeSetRow[] } | null> {
  const brain = await brainOf(tx, slug);
  if (brain === null) return null;
  return inBrain(tx, brain.id, async () => {
    const v = await viewOf(tx, brain.id, view);
    const sets = await tx.query<ChangeSetRow>(
      `select ${SET_VIEW}
        where s.brain_id = $1 and ($3::text is null or s.state = $3)
          and ($4::timestamptz is null or s.made_at < $4::timestamptz)
        order by s.made_at desc, s.id desc limit $5::int`,
      [brain.id, v.level, filter.state ?? null, filter.before ?? null, filter.limit],
    );
    return { sets };
  });
}

/**
 * Which of a set of lines the asker may see: the old fact and the new one are within level and area. The facts are
 * found by key with `id = any(array(...))`, one lookup for each, so the plan does not depend on the table's
 * statistics (a join the planner takes for one row can walk the whole Brain's facts for each line).
 * $1 brain, $2 level, $3 areas; the CTE `ls` holds the lines.
 */
const VIS = `vis as materialized (
     select c.id from claim c
      where c.brain_id = $1 and c.sensitivity <= $2::int and c.section_code = any($3::text[])
        and c.id = any(array(select claim_id from ls union select new_claim_id from ls where new_claim_id is not null)))`;
const SEEN = `(ls.claim_id in (select id from vis) and (ls.new_claim_id is null or ls.new_claim_id in (select id from vis)))`;
/**
 * With no view named, the asker is the one of v1 (level 4, every area; `askedAsOf`): every fact is seen and nothing is
 * looked up. A view that is named filters. The parameters are still mentioned so the database knows their types.
 */
const SEEN_ALL = {
  vis: "vis as materialized (select null::uuid as id where false and $1::uuid is not null and $2::int is not null and $3::text[] is not null)",
  seen: "true",
};
const SEEN_BY_VIEW = { vis: VIS, seen: SEEN };

type SeenLine = ChangeLineRow & { seen: boolean };
const lineOf = ({ seen: _seen, ...line }: SeenLine): ChangeLineRow => line;

/** GET changes/:id: the set, its counts by action and its first lines. Null: not in this Brain. */
export async function changeRead(
  tx: Tx,
  slug: string,
  id: string,
  examples: number,
  view: AskerView | null = null,
): Promise<{
  set: ChangeSetRow;
  by_action: { retire: number; replace: number };
  examples: ChangeLineRow[];
} | null> {
  if (!UUID.test(id)) return null;
  const brain = await brainOf(tx, slug);
  if (brain === null) return null;
  return inBrain(tx, brain.id, async () => {
    const v = await viewOf(tx, brain.id, view);
    const f = view === null ? SEEN_ALL : SEEN_BY_VIEW;
    const set = await setView(tx, brain.id, id, v.level);
    if (!set) return null;
    const counts = await tx.query<{ action: "retire" | "replace"; n: number }>(
      `with ls as materialized (
         select l.action, l.claim_id, l.new_claim_id from change_set_line l
          where l.brain_id = $1 and l.set_id = $4::uuid),
       ${f.vis}
       select ls.action, count(*)::int as n from ls where ${f.seen} group by ls.action`,
      [brain.id, v.level, v.sections, id],
    );
    const first = await tx.query<SeenLine>(
      `with ls as materialized (
         select l.n, l.claim_id, l.action, l.new_claim_id, l.before_state, l.state
           from change_set_line l where l.brain_id = $1 and l.set_id = $4::uuid order by l.n limit $5::int),
       ${f.vis}
       select ls.n, ls.claim_id::text as claim_id, ls.action, ls.new_claim_id::text as new_claim_id, ls.before_state, ls.state,
              ${f.seen} as seen from ls order by ls.n`,
      [brain.id, v.level, v.sections, id, examples],
    );
    const lines = first.filter((l) => l.seen).map(lineOf);
    const by = { retire: 0, replace: 0 };
    for (const c of counts) by[c.action] = c.n;
    return { set, by_action: by, examples: lines };
  });
}

/** GET changes/:id/lines: keyed by the line's number. `next` is the number to send as `after`, or null. */
export async function changeLines(
  tx: Tx,
  slug: string,
  id: string,
  after: number,
  limit: number,
  view: AskerView | null = null,
): Promise<{ lines: ChangeLineRow[]; next: number | null } | null> {
  if (!UUID.test(id)) return null;
  const brain = await brainOf(tx, slug);
  if (brain === null) return null;
  return inBrain(tx, brain.id, async () => {
    const v = await viewOf(tx, brain.id, view);
    const f = view === null ? SEEN_ALL : SEEN_BY_VIEW;
    if (!(await setView(tx, brain.id, id, v.level))) return null;
    const rows = await tx.query<SeenLine>(
      `with ls as materialized (
         select l.n, l.claim_id, l.action, l.new_claim_id, l.before_state, l.state
           from change_set_line l
          where l.brain_id = $1 and l.set_id = $4::uuid and l.n > $5::int order by l.n limit $6::int),
       ${f.vis}
       select ls.n, ls.claim_id::text as claim_id, ls.action, ls.new_claim_id::text as new_claim_id, ls.before_state, ls.state,
              ${f.seen} as seen from ls order by ls.n`,
      [brain.id, v.level, v.sections, id, after, limit + 1],
    );
    // `next` is keyed by the lines read, so a line the asker may not see leaves a short page, never a gap.
    const read = rows.slice(0, limit);
    const last = read[read.length - 1];
    return {
      lines: read.filter((l) => l.seen).map(lineOf),
      next: rows.length > limit && last ? last.n : null,
    };
  });
}

// ---------- tasks ----------

type ApplyDo = "apply" | "undo";

async function queueApplier(
  tx: Tx,
  brainId: string,
  setId: string,
  what: ApplyDo,
  personId: string | null,
  dedupe: string | null,
): Promise<string> {
  const rows = await tx.query<{ id: string }>(
    `insert into task (brain_id, worker, kind, trigger, input, budget_usd, state, asked_by, dedupe)
     values ($1, $2, 'manual', 'hand', $3::jsonb, 0, 'queued', $4::uuid, $5) returning id::text`,
    [brainId, APPLIER, JSON.stringify({ change_set_id: setId, do: what }), personId, dedupe],
  );
  const id = rows[0]?.id;
  if (!id) throw new Error("the task was not written");
  return id;
}

// ---------- approve, dismiss ----------

type Decided = { taskId: string | null; set: ChangeSetRow | null };

/**
 * The decision on a set whose own open queue item the caller already holds (locked). The set is locked here, checked
 * `proposed`, and moved. The caller closes the item. Approve: the set goes `applying` (it was `approved` for this
 * one piece of work) and the applier's task is queued. Dismiss: the set is `dismissed` and its waiting new facts
 * `rejected`.
 */
export async function decideSet(
  tx: Tx,
  brainId: string,
  setId: string,
  personId: string,
  decision: "approve" | "dismiss",
): Promise<Decided> {
  if (!UUID.test(setId)) throw new ChangeRefusal("not_found");
  return inBrain(tx, brainId, async () => {
    const found = await tx.query<{ state: string }>(
      `select state from change_set where brain_id = $1 and id = $2::uuid for no key update`,
      [brainId, setId],
    );
    const set = found[0];
    if (!set) throw new ChangeRefusal("not_found");
    if (set.state !== "proposed") throw new ChangeRefusal("already_decided");
    if (decision === "approve") {
      await tx.query(
        `update change_set set state = 'applying', decided_by = $3::uuid, decided_at = now()
          where brain_id = $1 and id = $2::uuid and state = 'proposed'`,
        [brainId, setId, personId],
      );
      const taskId = await queueApplier(
        tx,
        brainId,
        setId,
        "apply",
        personId,
        `change:apply:${setId}`,
      );
      await writeAudit(tx, personId, "change.approve", `change_set:${setId}`, { task: taskId });
      return { taskId, set: null };
    }
    await tx.query(
      `update change_set set state = 'dismissed', decided_by = $3::uuid, decided_at = now()
        where brain_id = $1 and id = $2::uuid and state = 'proposed'`,
      [brainId, setId, personId],
    );
    // The waiting new facts of a fix, locked in id order and rejected in one statement.
    await tx.query(
      `with locked as (
         select c.id from claim c
          where c.brain_id = $1 and c.state = 'proposed'
            and c.id in (select l.new_claim_id from change_set_line l
                          where l.brain_id = $1 and l.set_id = $2::uuid and l.new_claim_id is not null)
          order by c.id for no key update)
       update claim c set state = 'rejected', retired_reason = 'dismissed'
         from locked where c.id = locked.id`,
      [brainId, setId],
    );
    await writeAudit(tx, personId, "change.dismiss", `change_set:${setId}`);
    return { taskId: null, set: await setView(tx, brainId, setId, 4) };
  });
}

/** Locks the set's own open item (found through `queue_open_record`) and closes it after `after` ran. */
async function onItem(
  tx: Tx,
  slug: string,
  id: string,
  personId: string,
  decision: "approve" | "dismiss",
  view: AskerView | null,
): Promise<Decided & { view: AskerView }> {
  if (!UUID.test(id)) throw new ChangeRefusal("not_found");
  const brain = await brainOf(tx, slug);
  if (brain === null) throw new ChangeRefusal("not_found");
  if (brain.state === "archived") throw new ChangeRefusal("brain_archived");
  return inBrain(tx, brain.id, async () => {
    const v = await viewOf(tx, brain.id, view);
    const set = (
      await tx.query<{
        kind: string;
        instruction_record_id: string | null;
        new_record_id: string | null;
      }>(
        "select kind, instruction_record_id::text, new_record_id::text from change_set where brain_id = $1 and id = $2::uuid",
        [brain.id, id],
      )
    )[0];
    if (!set) throw new ChangeRefusal("not_found");
    const recordId = set.kind === "fix" ? set.instruction_record_id : set.new_record_id;
    if (recordId === null) throw new ChangeRefusal("already_decided");
    // A set is ready to approve only with its open item: lock it first (items before the set).
    const items = await tx.query<{ id: string }>(
      `select q.id::text from queue_item q
        where q.brain_id = $1 and q.record_id = $2::uuid and q.state = 'open' and q.kind = 'approve'
          and q.payload->>'change_set_id' = $3
        order by q.id for update of q`,
      [brain.id, recordId, id],
    );
    const item = items[0];
    if (!item) throw new ChangeRefusal("already_decided");
    const done = await decideSet(tx, brain.id, id, personId, decision);
    const closed = await tx.query(
      `update queue_item set state = $2, decision = $3, decided_by = $4::uuid, decided_at = now()
        where id = $1::uuid and state = 'open' returning id`,
      [item.id, decision === "approve" ? "done" : "dismissed", decision, personId],
    );
    if (closed.length !== 1) throw new ChangeRefusal("already_decided");
    return { ...done, view: v };
  });
}

/** POST changes/:id/approve. Run through `workAgain`. */
export async function approveChange(
  tx: Tx,
  slug: string,
  id: string,
  personId: string,
  view: AskerView | null = null,
): Promise<{ task_id: string }> {
  const done = await onItem(tx, slug, id, personId, "approve", view);
  if (done.taskId === null) throw new Error("the task was not written");
  return { task_id: done.taskId };
}

/** POST changes/:id/dismiss. Run through `workAgain`. */
export async function dismissChange(
  tx: Tx,
  slug: string,
  id: string,
  personId: string,
  view: AskerView | null = null,
): Promise<{ set: ChangeSetRow }> {
  const done = await onItem(tx, slug, id, personId, "dismiss", view);
  const brain = await brainOf(tx, slug);
  if (!brain) throw new ChangeRefusal("not_found");
  const set = await inBrain(tx, brain.id, () => setView(tx, brain.id, id, done.view.level));
  if (!set) throw new ChangeRefusal("not_found");
  return { set };
}

// ---------- undo ----------

/** POST changes/:id/undo. The set `applied` and inside its 30 days goes `undoing`, and the applier's task is queued. */
export async function undoChange(
  tx: Tx,
  slug: string,
  id: string,
  personId: string,
): Promise<{ task_id: string }> {
  if (!UUID.test(id)) throw new ChangeRefusal("not_found");
  const brain = await brainOf(tx, slug);
  if (brain === null) throw new ChangeRefusal("not_found");
  if (brain.state === "archived") throw new ChangeRefusal("brain_archived");
  return inBrain(tx, brain.id, async () => {
    const found = await tx.query<{ state: string; late: boolean }>(
      `select state, coalesce(undo_until < now(), false) as late from change_set
        where brain_id = $1 and id = $2::uuid for no key update`,
      [brain.id, id],
    );
    const set = found[0];
    if (!set) throw new ChangeRefusal("not_found");
    if (set.state !== "applied") throw new ChangeRefusal("already_decided");
    if (set.late) throw new ChangeRefusal("too_late");
    await tx.query(
      `update change_set set state = 'undoing', undone_by = $3::uuid
        where brain_id = $1 and id = $2::uuid and state = 'applied'`,
      [brain.id, id, personId],
    );
    const taskId = await queueApplier(tx, brain.id, id, "undo", personId, `change:undo:${id}`);
    await writeAudit(tx, personId, "change.undo", `change_set:${id}`, { task: taskId });
    return { task_id: taskId };
  });
}

/** The Brain of a set, found through its applier's task (the sets are sealed, the tasks are not). Null: none. */
export async function brainOfSet(tx: Tx, setId: string): Promise<string | null> {
  if (!UUID.test(setId)) return null;
  const rows = await tx.query<{ brain_id: string }>(
    `select brain_id::text from task where worker = $1 and input->>'change_set_id' = $2 and brain_id is not null limit 1`,
    [APPLIER, setId],
  );
  return rows[0]?.brain_id ?? null;
}

/** Queues a fresh task for a set stuck `applying` or `undoing` (pnpm engine:change resume). Null: it is neither. */
export async function resumeChange(tx: Tx, brainId: string, setId: string): Promise<string | null> {
  if (!UUID.test(setId)) return null;
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<{ state: string }>(
      "select state from change_set where brain_id = $1 and id = $2::uuid for no key update",
      [brainId, setId],
    );
    const state = rows[0]?.state;
    if (state !== "applying" && state !== "undoing") return null;
    return queueApplier(tx, brainId, setId, state === "applying" ? "apply" : "undo", null, null);
  });
}

// ---------- Kaldır ----------
//
// A removed file (`record.removed_at`) is read by no worker and no search. Every read of `record` and `passage` in
// both services, as of B10A, and whether it leaves a removed file out:
//
// FILTERED (`removed_at is null`, or the passage's record is not in the removed list):
//   passages.ts SEEN_IDS (word search, meaning search through visibleIds, tablePieces, passageNeighbours, the
//     `visible` count) and the statements that take their passages from it; seen-drift.ts and the reference
//     statements of test/db/passages-same-lists.test.ts (kept equal to it); knowledge.passagesOf and writeClaims
//     (the Reader; the write also locks its record `for share`); checks.draftsOf (the Checker); sorting.sortPage
//     (the Sorter's facts); uploads.dropLines (both statements of the drop's file list); sheets.claimSheet and
//     recordSheet; ask.starterPicks ("newest_source"); links.linksSeenBy and links.extraPassages (Ask's links).
//   undoPage here: a fact whose file was removed since is left as it is.
//
// NOT FILTERED, and why:
//   Facts. Ask's fact search (answer.ts), the thing sheet, the Sorter's older facts (sorting.sortCandidates) and the
//     Replacer read facts by state. A removed file's facts are retired by this set's own pages, so they are hidden
//     once the applier task has run (until then, and while a failed task waits for `pnpm engine:change resume`, they
//     can still be read: the brief's design). The joins to `record` in answer.ts, grades.ts, end-dates.ts,
//     exam-samples.ts and measure.ts only fetch a fact's title and dates.
//   Passages and titles of an answer already kept: answer.quotedPassages and ask.ts (the sources of a past answer
//     are history).
//   Reads by id for one record the caller already has: reading.recordInfo and sorting.ts:109 (title and date),
//     replace.ts (passages of a record named by a live fact), uploads state read, grades.ts (a report's own
//     record), loop.ts INPUT_IDS (an id exists in the Brain), queue.ts clash-group titles (two titles).
//   Hand commands and the eval code, which never answer a person: meaning.ts (passagesForLine, passageTexts and the
//     counts: embedding a removed file's passages costs money and gives search nothing until an undo), owner.ts
//     (writes meta.owner), links-scan.ts and links-write.ts (the `engine:links` command can write a relation fact
//     about a removed paper), title-facts.ts (a removed file with no facts can get a title fact from the hand
//     command), file-sync.ts, exam*.ts, measure.ts, plant.ts, reading-check.ts, load-test.ts, rounds.ts and
//     search.ts (the research counts and web lookups of a round).
//   Hashes. records.seenBefore and keepFile, uploads.seenHashes and recordWithHash: a removed file still holds its
//     hash, so the same file dropped again is skipped as seen (`unique (brain_id, sha256)`; see the report of B10A).
//   The record service (services/record, db.py): it reads and writes only the record it was given (its state, meta
//     and pages) and looks up another record of the same hash. It has no grant on `removed_at` and answers no one.

/** POST files/:id/remove. One piece of work. Answers the set's id and the applier's task. */
export async function removeFile(
  tx: Tx,
  slug: string,
  recordId: string,
  personId: string,
  view: AskerView | null = null,
): Promise<{ change_set_id: string; task_id: string }> {
  if (!UUID.test(recordId)) throw new ChangeRefusal("not_found");
  const brain = await brainOf(tx, slug);
  if (brain === null) throw new ChangeRefusal("not_found");
  if (brain.state === "archived") throw new ChangeRefusal("brain_archived");
  return inBrain(tx, brain.id, async () => {
    const v = await viewOf(tx, brain.id, view);
    const rec = (
      await tx.query<{ title: string; removed: boolean }>(
        `select title, removed_at is not null as removed from record
          where brain_id = $1 and id = $2::uuid and sensitivity <= $3::int for no key update`,
        [brain.id, recordId, v.level],
      )
    )[0];
    if (!rec) throw new ChangeRefusal("not_found");
    if (rec.removed) throw new ChangeRefusal("busy");
    const busy = await tx.query(
      `select 1 from change_set
        where brain_id = $1
          and (record_id = $2::uuid or new_record_id = $2::uuid or instruction_record_id = $2::uuid)
          and state in ('proposed', 'applying', 'undoing') limit 1`,
      [brain.id, recordId],
    );
    if (busy.length > 0) throw new ChangeRefusal("busy");
    const made = await tx.query<{ id: string }>(
      `insert into change_set (brain_id, kind, state, record_id, made_by, decided_by, decided_at, note)
       values ($1, 'remove_file', 'applying', $2::uuid, $3::uuid, $3::uuid, now(), $4) returning id::text`,
      [brain.id, recordId, personId, rec.title],
    );
    const setId = made[0]?.id;
    if (!setId) throw new Error("the set was not written");
    // One retire line for each live or proposed fact of the file, in one statement.
    await tx.query(
      `with ins as (
         insert into change_set_line (brain_id, set_id, n, claim_id, action, before_state)
         select $1, $2::uuid, row_number() over (order by c.id), c.id, 'retire', c.state
           from claim c where c.brain_id = $1 and c.record_id = $3::uuid and c.state in ('live', 'proposed')
         returning 1)
       update change_set set lines = (select count(*) from ins)::int where brain_id = $1 and id = $2::uuid`,
      [brain.id, setId, recordId],
    );
    await tx.query(
      `update record set removed_at = now(), removed_by = $3::uuid
        where brain_id = $1 and id = $2::uuid and removed_at is null`,
      [brain.id, recordId, setId],
    );
    const taskId = await queueApplier(
      tx,
      brain.id,
      setId,
      "apply",
      personId,
      `change:apply:${setId}`,
    );
    await tx.query(
      "update change_set set task_id = $3::uuid where brain_id = $1 and id = $2::uuid",
      [brain.id, setId, taskId],
    );
    await writeAudit(tx, personId, "file.remove", `record:${recordId}`, { change_set: setId });
    return { change_set_id: setId, task_id: taskId };
  });
}

// ---------- the pages ----------

/** Who runs the page: its step is written in the same piece of work, and the task must still be this runner's. */
export type PageBy = {
  taskId: string;
  attempts: number;
  worker: string;
  workerVersion: number | null;
};

export type PageResult = {
  /** No page is left (the set is `applied`/`undone`, or it was not ours to move). */
  done: boolean;
  applied: number;
  skipped: number;
  /** The lines of the page. */
  lines: number;
};

const pageStep = (
  by: PageBy,
  verb: string,
  n: number,
  message: Record<string, number>,
): NewStep => ({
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

type Wanted = { id: string; state: string; reason: string | null; was: string };

/** One statement for the page's facts. Throws when a row did not move: the page rolls back whole. */
async function moveFacts(tx: Tx, brainId: string, moves: Wanted[]): Promise<void> {
  if (moves.length === 0) return;
  const rows = await tx.query(
    `update claim c set state = x.state, retired_reason = x.reason
       from unnest($2::uuid[], $3::text[], $4::text[], $5::text[]) as x(id, state, reason, was)
      where c.brain_id = $1 and c.id = x.id and c.state = x.was
      returning c.id`,
    [
      brainId,
      moves.map((m) => m.id),
      moves.map((m) => m.state),
      moves.map((m) => m.reason),
      moves.map((m) => m.was),
    ],
  );
  if (rows.length !== moves.length) throw new Error("a fact of the page moved under its lock");
}

type FactNow = { state: string; reason: string | null; removed: boolean };

/** The facts locked in id order. `removed`: the fact's file has `removed_at` (read in the same statement). */
async function lockFacts(tx: Tx, brainId: string, ids: string[]): Promise<Map<string, FactNow>> {
  const rows = await tx.query<{
    id: string;
    state: string;
    retired_reason: string | null;
    removed: boolean;
  }>(
    `select c.id::text, c.state, c.retired_reason,
            exists (select 1 from record r where r.brain_id = c.brain_id and r.id = c.record_id
                       and r.removed_at is not null) as removed
       from claim c
      where c.brain_id = $1 and c.id = any($2::uuid[]) order by c.id for no key update of c`,
    [brainId, ids],
  );
  return new Map(
    rows.map((r) => [r.id, { state: r.state, reason: r.retired_reason, removed: r.removed }]),
  );
}

const LIVE = new Set(["live", "proposed"]);

/**
 * One page of an approved set: up to 500 `waiting` lines, one piece of work (run it through `workAgain`). A page that
 * finds no waiting line ends the set: the last page of a removed file first adds lines for any fact written meanwhile.
 * A set that is not `applying` is left as it is.
 */
export async function applyPage(
  tx: Tx,
  brainId: string,
  setId: string,
  by?: PageBy,
): Promise<PageResult> {
  return inBrain(tx, brainId, async () => {
    if (by && !(await holdTask(tx, { id: by.taskId, attempts: by.attempts })))
      throw new Error("the task is no longer this runner's");
    const set = (
      await tx.query<{
        kind: string;
        state: string;
        record_id: string | null;
        decided_by: string | null;
      }>(
        `select kind, state, record_id::text, decided_by::text from change_set
          where brain_id = $1 and id = $2::uuid for no key update`,
        [brainId, setId],
      )
    )[0];
    if (set?.state !== "applying") return { done: true, applied: 0, skipped: 0, lines: 0 };
    const lines = await tx.query<{
      n: number;
      claim_id: string;
      action: string;
      new_claim_id: string | null;
    }>(
      `select n, claim_id::text, action, new_claim_id::text from change_set_line
        where brain_id = $1 and set_id = $2::uuid and state = 'waiting'
        order by n limit $3::int for update`,
      [brainId, setId, CHANGE_SET_PAGE_LINES],
    );
    if (lines.length === 0) return finishApply(tx, brainId, setId, set.kind, set.record_id, by);

    const olds = lines.map((l) => l.claim_id);
    const facts = [
      ...new Set([...olds, ...lines.flatMap((l) => (l.new_claim_id ? [l.new_claim_id] : []))]),
    ];
    // Items before facts. The items on the old facts, and the clash items that name them. The close below reads the
    // open items again once the facts are locked: one written by a run that committed while this page waited is closed too.
    await lockOpenItems(tx, brainId, olds);
    const now = await lockFacts(tx, brainId, facts);

    const moves = new Map<string, Wanted>();
    const gone: string[] = [];
    const pairs: TiePair[] = [];
    const before: string[] = [];
    let skipped = 0;
    for (const l of lines) {
      const old = now.get(l.claim_id);
      const was = old?.state ?? "rejected";
      before.push(was);
      const nw = l.new_claim_id ? now.get(l.new_claim_id) : undefined;
      if (LIVE.has(was) && l.action === "replace" && nw?.state !== "proposed") {
        // The new fact is no longer proposed (its file was removed, a later set retired it): taking the old fact away
        // would leave nothing in its place, and an undo could not bring it back. The line does nothing.
        skipped += 1;
      } else if (LIVE.has(was)) {
        gone.push(l.claim_id);
        if (l.action === "retire") {
          moves.set(l.claim_id, { id: l.claim_id, state: "rejected", reason: "change_set", was });
        } else if (l.new_claim_id) {
          moves.set(l.claim_id, { id: l.claim_id, state: "superseded", reason: "change_set", was });
          moves.set(l.new_claim_id, {
            id: l.new_claim_id,
            state: "live",
            reason: null,
            was: "proposed",
          });
          pairs.push({ old: l.claim_id, new: l.new_claim_id });
        }
      } else {
        skipped += 1;
        if (l.action === "replace" && l.new_claim_id && nw?.state === "proposed") {
          moves.set(l.new_claim_id, {
            id: l.new_claim_id,
            state: "rejected",
            reason: "stale",
            was: "proposed",
          });
        }
      }
    }
    await moveFacts(tx, brainId, [...moves.values()]);
    await tx.query(
      `update change_set_line l set state = 'applied', before_state = x.before_state
         from unnest($3::int[], $4::text[]) as x(n, before_state)
        where l.brain_id = $1 and l.set_id = $2::uuid and l.n = x.n and l.state = 'waiting'`,
      [brainId, setId, lines.map((l) => l.n), before],
    );
    // Every open item on a fact that left live or proposed is closed as everywhere else, and marked with the set.
    if (gone.length > 0) {
      await tx.query(
        `update queue_item
            set state = 'dismissed', decision = 'superseded', decided_by = $3::uuid, decided_at = now(),
                payload = payload || jsonb_build_object('closed_by_set', $2::text)
          where brain_id = $1 and state = 'open' and claim_id = any($4::uuid[])`,
        [brainId, setId, set.decided_by, gone],
      );
    }
    await carryTies(tx, brainId, pairs);
    const applied = lines.length - skipped;
    if (by) await writeStep(tx, pageStep(by, "applied", lines.length, { applied, skipped }));
    return { done: false, applied, skipped, lines: lines.length };
  });
}

async function finishApply(
  tx: Tx,
  brainId: string,
  setId: string,
  kind: string,
  recordId: string | null,
  by?: PageBy,
): Promise<PageResult> {
  if (kind === "remove_file" && recordId) {
    // A fact written while the file was being removed: a line for it, and the next page moves it.
    const added = await tx.query<{ n: number }>(
      `with top as (select coalesce(max(n), 0) as m from change_set_line where brain_id = $1 and set_id = $2::uuid),
            ins as (
              insert into change_set_line (brain_id, set_id, n, claim_id, action, before_state)
              select $1, $2::uuid, top.m + row_number() over (order by c.id), c.id, 'retire', c.state
                from claim c, top
               where c.brain_id = $1 and c.record_id = $3::uuid and c.state in ('live', 'proposed')
                 and not exists (select 1 from change_set_line l where l.set_id = $2::uuid and l.claim_id = c.id)
               order by c.id limit $4::int
              returning 1)
       select count(*)::int as n from ins`,
      [brainId, setId, recordId, CHANGE_SET_PAGE_LINES],
    );
    const n = added[0]?.n ?? 0;
    if (n > 0) {
      await tx.query(
        "update change_set set lines = lines + $3::int where brain_id = $1 and id = $2::uuid",
        [brainId, setId, n],
      );
      if (by) await writeStep(tx, pageStep(by, "swept", n, { added: n }));
      return { done: false, applied: 0, skipped: 0, lines: 0 };
    }
  }
  await tx.query(
    `update change_set
        set state = 'applied', applied_at = now(), undo_until = now() + make_interval(days => $3::int)
      where brain_id = $1 and id = $2::uuid and state = 'applying'`,
    [brainId, setId, CHANGE_SET_UNDO_DAYS],
  );
  if (by) await writeStep(tx, pageStep(by, "applied", 0, { applied: 0, skipped: 0 }));
  return { done: true, applied: 0, skipped: 0, lines: 0 };
}

/**
 * One page of an undo: up to 500 `applied` lines, one piece of work. A line whose `before_state` was not live or
 * proposed did nothing and undoes nothing. A fact someone changed after the apply is left as it is.
 */
export async function undoPage(
  tx: Tx,
  brainId: string,
  setId: string,
  by?: PageBy,
): Promise<PageResult> {
  return inBrain(tx, brainId, async () => {
    if (by && !(await holdTask(tx, { id: by.taskId, attempts: by.attempts })))
      throw new Error("the task is no longer this runner's");
    const set = (
      await tx.query<{
        kind: string;
        state: string;
        decided_at: string | null;
        applied_at: string | null;
        undone_by: string | null;
      }>(
        `select kind, state, decided_at::text, applied_at::text, undone_by::text from change_set
          where brain_id = $1 and id = $2::uuid for no key update`,
        [brainId, setId],
      )
    )[0];
    if (set?.state !== "undoing") return { done: true, applied: 0, skipped: 0, lines: 0 };
    const lines = await tx.query<{
      n: number;
      claim_id: string;
      action: string;
      new_claim_id: string | null;
      before_state: string;
    }>(
      `select n, claim_id::text, action, new_claim_id::text, before_state from change_set_line
        where brain_id = $1 and set_id = $2::uuid and state = 'applied'
        order by n limit $3::int for update`,
      [brainId, setId, CHANGE_SET_PAGE_LINES],
    );
    if (lines.length === 0) {
      if (set.kind === "remove_file") {
        await tx.query(
          `update record set removed_at = null, removed_by = null
            where brain_id = $1 and removed_by = $2::uuid`,
          [brainId, setId],
        );
      }
      await tx.query(
        `update change_set set state = 'undone', undone_at = now()
          where brain_id = $1 and id = $2::uuid and state = 'undoing'`,
        [brainId, setId],
      );
      if (by) await writeStep(tx, pageStep(by, "undone", 0, { restored: 0, left: 0 }));
      return { done: true, applied: 0, skipped: 0, lines: 0 };
    }
    const real = lines.filter((l) => LIVE.has(l.before_state));
    const facts = [
      ...new Set([
        ...real.map((l) => l.claim_id),
        ...real.flatMap((l) => (l.new_claim_id ? [l.new_claim_id] : [])),
      ]),
    ];
    // Items first (the open items on a new fact, and the open clash items that name one), then the facts.
    const news = real.flatMap((l) => (l.new_claim_id ? [l.new_claim_id] : []));
    await lockOpenItems(tx, brainId, news, news);
    const now = facts.length > 0 ? await lockFacts(tx, brainId, facts) : new Map<string, FactNow>();
    const moves = new Map<string, Wanted>();
    const back: TiePair[] = [];
    const restored: string[] = [];
    let left = 0;
    // A fact whose file was removed since stays as it is: putting it back would show a removed file in every read.
    // (A Kaldır's own lines are its file's facts: its file is removed until its last page, and they are the point.)
    const gone = (f: FactNow | undefined) => set.kind !== "remove_file" && f?.removed === true;
    for (const l of real) {
      const old = now.get(l.claim_id);
      if (gone(old) || (l.new_claim_id && gone(now.get(l.new_claim_id)))) left += 1;
      else if (l.action === "retire") {
        if (old?.state === "rejected" && old.reason === "change_set") {
          moves.set(l.claim_id, {
            id: l.claim_id,
            state: l.before_state,
            reason: null,
            was: "rejected",
          });
          restored.push(l.claim_id);
        } else left += 1;
      } else {
        const nw = l.new_claim_id ? now.get(l.new_claim_id) : undefined;
        if (
          l.new_claim_id &&
          nw?.state === "live" &&
          old?.state === "superseded" &&
          old.reason === "change_set"
        ) {
          moves.set(l.claim_id, {
            id: l.claim_id,
            state: l.before_state,
            reason: null,
            was: "superseded",
          });
          moves.set(l.new_claim_id, {
            id: l.new_claim_id,
            state: "rejected",
            reason: "undone",
            was: "live",
          });
          back.push({ old: l.claim_id, new: l.new_claim_id });
          restored.push(l.claim_id);
        } else left += 1;
      }
    }
    await moveFacts(tx, brainId, [...moves.values()]);
    // An item that waits on a new fact this undo rejected is closed (a spot check, a clash that waited on it), with
    // the mark the apply uses. Its time is after the apply, so no undo opens it again.
    const rejectedNew = [...moves.values()].filter((m) => m.state === "rejected").map((m) => m.id);
    if (rejectedNew.length > 0) {
      await tx.query(
        `update queue_item
            set state = 'dismissed', decision = 'superseded', decided_by = $3::uuid, decided_at = now(),
                payload = payload || jsonb_build_object('closed_by_set', $2::text)
          where brain_id = $1 and state = 'open' and claim_id = any($4::uuid[])`,
        [brainId, setId, set.undone_by, rejectedNew],
      );
    }
    await tx.query(
      `update change_set_line set state = 'undone'
        where brain_id = $1 and set_id = $2::uuid and n = any($3::int[]) and state = 'applied'`,
      [brainId, setId, lines.map((l) => l.n)],
    );
    // The items this set closed, whose fact is live or proposed again, are open again.
    if (restored.length > 0 && set.decided_at !== null && set.applied_at !== null) {
      await tx.query(
        `update queue_item q
            set state = 'open', decision = null, decided_by = null, decided_at = null,
                payload = q.payload - 'closed_by_set'
          where q.id in (
                  select i.id from queue_item i
                   where i.brain_id = $1 and i.decided_at >= $4::timestamptz and i.decided_at <= $5::timestamptz
                     and i.state = 'dismissed' and i.decision = 'superseded'
                     and i.payload->>'closed_by_set' = $2 and i.claim_id = any($3::uuid[])
                     and exists (select 1 from claim c where c.brain_id = $1 and c.id = i.claim_id
                                  and c.state in ('live', 'proposed'))
                   order by i.id for update of i)`,
        [brainId, setId, restored, set.decided_at, set.applied_at],
      );
    }
    await uncarryClash(tx, brainId, back);
    if (by)
      await writeStep(
        tx,
        pageStep(by, "undone", lines.length, { restored: restored.length, left }),
      );
    return {
      done: false,
      applied: restored.length,
      skipped: lines.length - restored.length,
      lines: lines.length,
    };
  });
}

/** A piece of work whose refusal comes back as `{ refused }` and nothing was written (the route answers it). */
export async function refusedChange<T>(
  run: Promise<T>,
): Promise<{ ok: T } | { refused: ChangeRefusalCode }> {
  try {
    return { ok: await run };
  } catch (cause) {
    if (cause instanceof ChangeRefusal) return { refused: cause.code };
    throw cause;
  }
}
