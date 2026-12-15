// The close of a research round (brief W6, part A): queueing it at a round's end, the state it waits on, its
// sample of facts, the packs it may pick, and the card and pack it writes. Every function takes the Brain's id.
// The facts are read through scopeSample (data/reports.ts), inside the seal. brain.card and brain.pack are written
// on the brain row by id, under the lock startRound takes (data/research.ts), so a start and a close never lose
// each other's fields.

import { type CompanyCard, THING_KINDS_PERSON } from "@hq/contracts";
import { queueGrade } from "./grades.js";
import { type NewStep, writeStep } from "./money.js";
import {
  queueReport,
  reportDedupe,
  reportLockKey,
  type SampleRow,
  SPENT_SLACK,
  scopeSample,
} from "./reports.js";
import { ROUND_KIND, ROUND_WORKER, roundOpenTasks } from "./rounds.js";
import { inBrain, type Tx } from "./tx.js";

export const CLOSE_WORKER = "research-close";
export const CLOSE_CARD_TARGET = "close card";
export const CLOSE_GROUPS_TARGET = "close groups";
export const CLOSE_REPORT_TARGET = "close report";
export const CLOSE_GRADE_TARGET = "close grade";
/** W6 need 6: the step that marked the Brain's room-safe facts for the room (data.md rule 5). */
export const CLOSE_ROOM_TARGET = "close room";
/** W6 need 6: the step that asked the reporter for the room edition, or skipped it. */
export const CLOSE_ROOM_REPORT_TARGET = "close room report";
/** W6 need 6: the step that wrote the draft Brain's approval item (Bekleyen, payload report_id). */
export const CLOSE_ROOM_ITEM_TARGET = "close room item";

/** The statement that queues a close. Its budget is the close card's budget.usd ($3). */
export const QUEUE_CLOSE_SQL = `insert into task (brain_id, worker, kind, trigger, asked_by, input, budget_usd, state, wake_at, dedupe)
     select $1, $4, $5, 'hand', r.asked_by, jsonb_build_object('round_task_id', r.id), $3::numeric, 'queued',
            now() + interval '60 seconds', 'close:' || r.id
       from task r where r.id = $2 and r.brain_id = $1
     on conflict (dedupe) do nothing returning id::text`;

/**
 * Queues the close of a round whose root ends done: one task a round (dedupe close:<root>), no parent, so it is
 * outside the round's cap. Answers the task's id, the id already queued, or null when no close card is current (the
 * round still ends done: a missing card never fails a round).
 */
export async function queueClose(tx: Tx, brainId: string, rootId: string): Promise<string | null> {
  const card = await tx.query<{ usd: string | null }>(
    "select card->'budget'->>'usd' as usd from worker_card where worker = $1 and status = 'current'",
    [CLOSE_WORKER],
  );
  const usd = card[0]?.usd;
  if (!usd) return null;
  const made = await tx.query<{ id: string }>(QUEUE_CLOSE_SQL, [
    brainId,
    rootId,
    usd,
    CLOSE_WORKER,
    ROUND_KIND,
  ]);
  if (made[0]) return made[0].id;
  const there = await tx.query<{ id: string }>(
    "select id::text from task where dedupe = $1 and brain_id = $2",
    [`close:${rootId}`, brainId],
  );
  return there[0]?.id ?? null;
}

export type CloseState = {
  /** Null: no such Brain. */
  brain: {
    name: string;
    kind: string;
    state: string;
    life: string;
    pack: string | null;
    hold: boolean;
  } | null;
  /** The root's state. Null: the root is not a round root of this Brain. */
  root: string | null;
  /** The round's tasks other than the root that are queued, running or waiting. */
  open: number;
  /** When the close task was made. */
  madeAt: Date | null;
};

export async function closeState(
  tx: Tx,
  brainId: string,
  rootId: string,
  closeId: string,
): Promise<CloseState> {
  const brains = await tx.query<{
    name: string;
    kind: string;
    state: string;
    life: string;
    pack: string | null;
    hold: boolean;
  }>("select name, kind, state, life, pack, hold_level3 as hold from brain where id = $1", [
    brainId,
  ]);
  const roots = await tx.query<{ state: string }>(
    "select state from task where id = $1 and brain_id = $2 and worker = $3 and kind = $4",
    [rootId, brainId, ROUND_WORKER, ROUND_KIND],
  );
  const made = await tx.query<{ at: Date }>(
    "select created_at as at from task where id = $1 and brain_id = $2",
    [closeId, brainId],
  );
  const root = roots[0]?.state ?? null;
  return {
    brain: brains[0] ?? null,
    root,
    open: root === null ? 0 : await roundOpenTasks(tx, rootId),
    madeAt: made[0]?.at ?? null,
  };
}

/** The CLOSE call's facts: the whole Brain's sample, at most areas x facts_per_area rows, in one statement. */
export function closeSample(
  tx: Tx,
  brainId: string,
  limits: { perArea: number; areas: number },
): Promise<SampleRow[]> {
  return scopeSample(
    tx,
    brainId,
    { scope: "brain", key: "" },
    { perGroup: limits.perArea, groups: limits.areas },
  );
}

/** The statement of closeSources: $1 the Brain, $2 the sample's record ids. */
export const CLOSE_SOURCES_SQL = `select r.id::text, r.origin, r.url,
       (select x->>'date' from record l
               cross join lateral jsonb_array_elements(
                 case when jsonb_typeof(l.meta->'results') = 'array' then l.meta->'results' else '[]'::jsonb end) x
         where l.brain_id = $1 and l.origin = 'lookup' and r.url is not null
           and rtrim(x->>'url', '/') = rtrim(r.url, '/') and x->>'date' is not null
         order by l.fetched_at limit 1) as page_date
       from record r
      where r.brain_id = $1 and r.id = any($2::uuid[])`;

/**
 * The records the sample's facts stand on (brief R4): id, origin and address, for at most the record ids given, in one
 * statement inside the seal, and the date the search that found the page gave it (0051), when one did. The close
 * decides from them where each fact stands (work/site-rules.ts).
 */
export function closeSources(
  tx: Tx,
  brainId: string,
  recordIds: readonly string[],
): Promise<{ id: string; origin: string; url: string | null; page_date: string | null }[]> {
  const ids = [...new Set(recordIds)];
  if (ids.length === 0) return Promise.resolve([]);
  return inBrain(tx, brainId, () =>
    tx.query<{ id: string; origin: string; url: string | null; page_date: string | null }>(
      CLOSE_SOURCES_SQL,
      [brainId, ids],
    ),
  );
}

/** The statement of closeConfirmed: $1 the Brain, $2 the sample's fact ids. */
export const CLOSE_CONFIRMED_SQL = `select id::text from claim
      where brain_id = $1 and id = any($2::uuid[]) and trust = 'confirmed'`;

/**
 * The sample's facts a person confirmed (trust confirmed), in one statement inside the seal (review of R4, finding 6):
 * a person's word on a fact counts as a given site's.
 */
export async function closeConfirmed(
  tx: Tx,
  brainId: string,
  factIds: readonly string[],
): Promise<string[]> {
  const ids = [...new Set(factIds)];
  if (ids.length === 0) return [];
  const rows = await inBrain(tx, brainId, () =>
    tx.query<{ id: string }>(CLOSE_CONFIRMED_SQL, [brainId, ids]),
  );
  return rows.map((r) => r.id);
}

/** The packs a close may pick (core is not a pack), each with up to 6 of its type labels. */
export const PACKS_SQL = `select pack, (array_agg(label order by key))[1:6] as labels
      from thing_type where pack <> 'core' group by pack order by pack limit 50`;

export function packsOf(tx: Tx): Promise<{ pack: string; labels: string[] }[]> {
  return tx.query<{ pack: string; labels: string[] }>(PACKS_SQL);
}

/** The kept card merged into the stored one (work/close-rules.ts mergeFound), passed in so this module stays free of it. */
export type CloseMerge = (
  stored: unknown,
) => { card: CompanyCard; fields: number; keptOurs: number; keptConfirmed: number } | "unreadable";

export type CloseCardWritten =
  | { kind: "again" }
  | {
      kind: "written";
      fields: number;
      keptOurs: number;
      keptConfirmed: number;
      packSet: boolean;
      /** The pack was kept: the Brain had one, or the database refused it (HQ003). */
      packRefused: boolean;
      unreadable: boolean;
    };

/**
 * The card's found fields and the pack, and the step that says so, all or none. Under the card's lock: a step
 * "wrote close card" of this task already there writes nothing. A stored card that is not a company card is not
 * touched. The pack is set only when the Brain has none; a refusal by the database (HQ003) is counted, never thrown.
 */
export async function writeCloseCard(
  tx: Tx,
  brainId: string,
  kept: { pack: string | null; dropped: number; droppedWhy?: Record<string, number> },
  merge: CloseMerge,
  step: NewStep,
): Promise<CloseCardWritten> {
  const held = await tx.query<{ card: unknown; pack: string | null }>(
    "select card, pack from brain where id = $1 for update",
    [brainId],
  );
  const row = held[0];
  if (!row) throw new Error("the Brain is gone");
  const done = await tx.query(
    "select 1 from run_step where task_id = $1 and verb = 'wrote' and target = $2 limit 1",
    [step.taskId, CLOSE_CARD_TARGET],
  );
  if (done.length > 0) return { kind: "again" };

  const merged = merge(row.card);
  const unreadable = merged === "unreadable";
  if (merged !== "unreadable") {
    // R4.1 (0069): the database reads every fact the card adds and refuses one not checked yet, so the Brain is named.
    await inBrain(tx, brainId, () =>
      tx.query("update brain set card = $2::jsonb where id = $1", [
        brainId,
        JSON.stringify(merged.card),
      ]),
    );
  }
  let packSet = false;
  let packRefused = false;
  if (kept.pack !== null && row.pack === null) {
    await tx.query("savepoint close_pack");
    try {
      const set = await tx.query(
        "update brain set pack = $2 where id = $1 and pack is null returning 1",
        [brainId, kept.pack],
      );
      packSet = set.length === 1;
      await tx.query("release savepoint close_pack");
    } catch (cause) {
      await tx.query("rollback to savepoint close_pack");
      await tx.query("release savepoint close_pack");
      if ((cause as { code?: string }).code !== "HQ003") throw cause;
      packRefused = true;
    }
  } else if (kept.pack !== null) {
    packRefused = true;
  }
  const counts = {
    fields: merged === "unreadable" ? 0 : merged.fields,
    keptOurs: merged === "unreadable" ? 0 : merged.keptOurs,
    keptConfirmed: merged === "unreadable" ? 0 : merged.keptConfirmed,
  };
  await writeStep(tx, {
    ...step,
    message: {
      fields: counts.fields,
      kept_ours: counts.keptOurs,
      kept_confirmed: counts.keptConfirmed,
      dropped: kept.dropped,
      dropped_why: kept.droppedWhy ?? {},
      pack_set: packSet,
      pack_kept: packRefused,
      unreadable,
    },
  });
  return { kind: "written", ...counts, packSet, packRefused, unreadable };
}

// ---------- W6B: the first report and its grade ----------

const WHOLE = { scope: "brain" as const, key: "" };
/** W6 need 6: the room edition of the whole Brain. Its editions are numbered apart from the ordinary ones. */
const ROOM = { scope: "brain" as const, key: "", room: true };
const atOf = (room: boolean) => (room ? ROOM : WHOLE);
const OPEN_TRY = ["queued", "running", "waiting"];

/** The Brain's live facts, from its counts (tally_sum `facts:live`), in one statement. */
export function liveFacts(tx: Tx, brainId: string): Promise<number> {
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<{ n: number }>(
      `select coalesce(sum(n), 0)::int as n from tally_sum
        where brain_id = $1 and batch_id is null and key = 'facts:live'`,
      [brainId],
    );
    return rows[0]?.n ?? 0;
  });
}

/** The newest whole-Brain edition that is not a room edition, through report_latest. Null: there is none. */
export const NEWEST_EDITION_SQL = `select id::text, edition from report
      where brain_id = $1 and scope = 'brain' and scope_key = '' and not room
      order by edition desc limit 1`;
/** W6 need 6: the newest room edition, through report_latest as the ordinary one. */
export const NEWEST_ROOM_SQL = `select id::text, edition from report
      where brain_id = $1 and scope = 'brain' and scope_key = '' and room
      order by edition desc limit 1`;
const newestSql = (room: boolean) => (room ? NEWEST_ROOM_SQL : NEWEST_EDITION_SQL);

export function newestEdition(
  tx: Tx,
  brainId: string,
  room = false,
): Promise<{ id: string; edition: number } | null> {
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<{ id: string; edition: number }>(newestSql(room), [brainId]);
    return rows[0] ?? null;
  });
}

/**
 * Asks the reporter for the next whole-Brain edition, and writes the step that says so, all or none. Under the
 * reporter's own write lock on the scope (data/reports.ts, writeScopeEdition), so the newest number cannot move under
 * it. An edition already queued (reportRound's first edition) answers its open task: nothing is queued twice.
 */
export async function queueCloseReport(
  tx: Tx,
  brainId: string,
  input: { rootId: string; tries: number; room?: boolean },
  step: NewStep,
): Promise<{ edition: number; taskId: string }> {
  const room = input.room === true;
  await tx.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [
    reportLockKey(brainId, WHOLE),
  ]);
  const newest = await newestEdition(tx, brainId, room);
  const edition = (newest?.edition ?? 0) + 1;
  const root = await tx.query<{ asked_by: string | null }>(
    "select asked_by::text from task where id = $1 and brain_id = $2",
    [input.rootId, brainId],
  );
  const made = await queueReport(tx, brainId, {
    ...atOf(room),
    edition,
    trigger: "hand",
    askedBy: root[0]?.asked_by ?? null,
    tries: input.tries,
  });
  await writeStep(tx, { ...step, message: { edition, task_id: made.taskId } });
  return { edition, taskId: made.taskId };
}

/**
 * Asks once more for edition `edition` when it is not written, no try of it is open and fewer than `tries` tries of it
 * were made (the tasks that hold its dedupes). Under the reporter's write lock, as queueCloseReport; no step is written
 * (the close's one `close report` step stays). Created false: nothing was queued.
 */
export async function askCloseReportAgain(
  tx: Tx,
  brainId: string,
  input: { rootId: string; edition: number; tries: number; room?: boolean },
): Promise<{ created: boolean }> {
  const room = input.room === true;
  await tx.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [
    reportLockKey(brainId, WHOLE),
  ]);
  const newest = await newestEdition(tx, brainId, room);
  if (newest !== null && newest.edition >= input.edition) return { created: false };
  const dedupes = Array.from({ length: input.tries + SPENT_SLACK }, (_, i) =>
    reportDedupe(brainId, atOf(room), input.edition, i + 1),
  );
  const made = await tx.query<{ n: number; open: boolean }>(
    `select count(*)::int as n, coalesce(bool_or(state = any($3::text[])), false) as open
       from task where dedupe = any($2::text[]) and brain_id = $1`,
    [brainId, dedupes, OPEN_TRY],
  );
  const m = made[0];
  if (!m || m.open || m.n >= input.tries) return { created: false };
  const root = await tx.query<{ asked_by: string | null }>(
    "select asked_by::text from task where id = $1 and brain_id = $2",
    [input.rootId, brainId],
  );
  const again = await queueReport(tx, brainId, {
    ...atOf(room),
    edition: input.edition,
    trigger: "hand",
    askedBy: root[0]?.asked_by ?? null,
    tries: input.tries,
  });
  return { created: again.created };
}

export type CloseEdition =
  | { kind: "written"; reportId: string; edition: number }
  | { kind: "open" }
  | { kind: "none" };

/**
 * Whether edition `edition` (or a newer one) of the whole Brain is written, else whether a try of it is still open.
 * One statement: the newest edition through report_latest, the tries by their dedupes (point look-ups).
 */
export async function closeEdition(
  tx: Tx,
  brainId: string,
  edition: number,
  tries: number,
  room = false,
): Promise<CloseEdition> {
  const dedupes = Array.from({ length: tries + SPENT_SLACK }, (_, i) =>
    reportDedupe(brainId, atOf(room), edition, i + 1),
  );
  const rows = await inBrain(tx, brainId, () =>
    tx.query<{ id: string | null; edition: number | null; open: boolean }>(
      `select n.id, n.edition,
              exists (select 1 from task t where t.dedupe = any($2::text[]) and t.brain_id = $1
                         and t.state = any($3::text[])) as open
         from (select 1) one
         left join lateral (${newestSql(room)}) n on true`,
      [brainId, dedupes, OPEN_TRY],
    ),
  );
  const row = rows[0];
  if (row?.id && row.edition !== null && row.edition >= edition) {
    return { kind: "written", reportId: row.id, edition: row.edition };
  }
  return row?.open ? { kind: "open" } : { kind: "none" };
}

/** Queues the grade of the close's edition against research-close's rubric, and the step that says so, all or none. */
export async function queueCloseGrade(
  tx: Tx,
  brainId: string,
  input: { closeTaskId: string; cardN: number; reportId: string },
  step: NewStep,
): Promise<string> {
  const id = await queueGrade(tx, brainId, {
    taskId: input.closeTaskId,
    worker: CLOSE_WORKER,
    cardN: input.cardN,
    reportId: input.reportId,
  });
  await writeStep(tx, { ...step, message: { report_id: input.reportId, task_id: id } });
  // 0042 (C6): the edition is the result of the close's job and of the round it closes (the close's input names it).
  await tx.query(
    `update task set result_kind = 'report', result_id = $3::uuid
      where brain_id = $1 and parent_id is null
        and (id = $2 or id = (select (c.input ->> 'round_task_id')::uuid from task c
                               where c.id = $2 and c.brain_id = $1 and c.input ? 'round_task_id'))`,
    [brainId, input.closeTaskId, input.reportId],
  );
  return id;
}

// ---------- W6 need 6: the room edition and the draft Brain's approval ----------

/**
 * The statement that marks the Brain's facts for the room (data.md rule 5, the room rule of contract PR 4): live,
 * `checked` or `confirmed`, level 2 or lower, not a guess, an idea or an objection, in an area that is not ours only and
 * whose floor is 2 or lower, and resting on a record the fetcher kept from a public page (origin `crawl` or `lookup`)
 * that is not removed. A fact from a file a person dropped is never marked by code. Prices are kept out by the areas:
 * the price question (F3) is in F, which is ours only. Line E3 (15 Dec 2026): a fact in a money or people area, or about
 * a person, is marked only when a person confirmed it (trust `confirmed`, which the table lets only a person's
 * confirmed_by give). Money and people areas: $2, a list of "kind:code" (config/sorter.yaml guarded_areas). About a
 * person: the thing it is about, the thing that one is merged into, or a thing merged into either, has a kind in $3
 * (THING_KINDS_PERSON), the same family the Sorter reads (data/sorting.ts, family_person). $1 the Brain. Answers the
 * ids it marked.
 */
export const MARK_ROOM_SQL = `update claim c set seen_by = 'room'
         from record r, brain b, section s
        where c.brain_id = $1 and c.seen_by = 'us' and c.state = 'live'
          and c.trust in ('checked', 'confirmed') and c.sensitivity <= 2
          and c.kind not in ('guess', 'idea', 'objection')
          and r.brain_id = c.brain_id and r.id = c.record_id and r.origin in ('crawl', 'lookup')
          and r.removed_at is null
          and b.id = c.brain_id and s.brain_kind = b.kind and s.code = c.section_code
          and not s.us_only and s.sensitivity_floor <= 2
          and (c.trust = 'confirmed' or (
            b.kind || ':' || c.section_code <> all ($2::text[])
            and not exists (
              select 1 from thing t
               where t.brain_id = c.brain_id and t.id = c.about_id
                 and exists (
                   select 1 from thing x
                    where x.brain_id = c.brain_id and x.kind = any ($3::text[])
                      and (x.id = t.id or x.id = t.merged_into
                           or x.merged_into = t.id or x.merged_into = t.merged_into))
            )))
       returning c.id`;

/**
 * Marks the Brain's room-safe facts for the room and writes the step that says how many (`marked`) and how many live
 * facts now are for the room (`room`), all or none. Safe twice: a fact already marked is not counted again.
 */
export async function markRoom(
  tx: Tx,
  brainId: string,
  step: NewStep,
  /** The money and people areas, each as "kind:code" (the research close builds them from config/sorter.yaml). */
  guarded: readonly string[],
): Promise<{ marked: number; room: number }> {
  return inBrain(tx, brainId, async () => {
    const marked = (await tx.query(MARK_ROOM_SQL, [brainId, [...guarded], [...THING_KINDS_PERSON]]))
      .length;
    const room = await tx.query<{ n: number }>(
      `select count(*)::int as n from claim c
         join brain b on b.id = c.brain_id
         join section s on s.brain_kind = b.kind and s.code = c.section_code
        where c.brain_id = $1 and c.state = 'live' and c.seen_by = 'room'
          and c.trust in ('checked', 'confirmed') and c.sensitivity <= 2
          and not s.us_only and s.sensitivity_floor <= 2`,
      [brainId],
    );
    const counts = { marked, room: room[0]?.n ?? 0 };
    await writeStep(tx, { ...step, message: counts });
    return counts;
  });
}

/** The words of the draft Brain's approval item, as Bekleyen stores them (Turkish at the source, task F11.1). */
export const ROOM_ITEM_TITLE = "Taslak Beyin bağlantıdan önce onayınızı bekliyor";

/**
 * W6 need 6: the draft Brain's approval, one Bekleyen item of kind `approve` with `payload { report_id }` naming the room
 * edition (`roomReportPayload`; points_at the report), made by the close, and the step that says so, all or none. One
 * item a room edition: an item already made for it is answered, and nothing is written twice. A report that is not an
 * unfrozen room edition of this Brain is refused (thrown). A newer edition replaces the older ones: an older open
 * approval item of this Brain is closed as superseded when the new one is written, so only the newest draft waits.
 */
export async function writeRoomItem(
  tx: Tx,
  brainId: string,
  input: { reportId: string; closeTaskId: string },
  step: NewStep,
): Promise<{ itemId: string; created: boolean }> {
  return inBrain(tx, brainId, async () => {
    const report = await tx.query<{ ok: boolean }>(
      `select (room and not frozen) as ok from report where brain_id = $1 and id = $2::uuid for update`,
      [brainId, input.reportId],
    );
    if (report[0]?.ok !== true)
      throw new Error("the report is not an unfrozen room edition of this Brain");
    const there = await tx.query<{ id: string }>(
      `select id::text from queue_item
        where brain_id = $1 and kind = 'approve' and payload ->> 'report_id' = $2
        order by created_at limit 1`,
      [brainId, input.reportId],
    );
    if (there[0]) return { itemId: there[0].id, created: false };
    const made = await tx.query<{ id: string }>(
      `insert into queue_item (brain_id, kind, title, payload, task_id, worker)
       values ($1, 'approve', $2, jsonb_build_object('report_id', $3::text), $4::uuid, $5)
       returning id::text`,
      [brainId, ROOM_ITEM_TITLE, input.reportId, input.closeTaskId, CLOSE_WORKER],
    );
    const itemId = made[0]?.id;
    if (!itemId) throw new Error("the approval item was not written");
    await tx.query(
      `update queue_item set state = 'dismissed', decision = 'superseded', decided_at = now()
        where brain_id = $1 and kind = 'approve' and state = 'open' and payload ? 'report_id' and id <> $2::uuid`,
      [brainId, itemId],
    );
    await writeStep(tx, { ...step, message: { report_id: input.reportId, item_id: itemId } });
    return { itemId, created: true };
  });
}
