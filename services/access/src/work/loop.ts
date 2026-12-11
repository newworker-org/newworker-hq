// The round before step 1 of the worker loop (docs/contracts/worker.md, "The loop"): it gives
// the record service's follow-up tasks their money and queues them (task A2,
// src/data/follow-ups.ts). The loop itself is src/work/run.ts, which runs this round first in
// every tick. Nothing calls a tick on the live site's timer yet.

import { type ReasonCode, UPLOAD_ABORT_DAYS } from "@hq/contracts";
import type { Data, FundRound } from "../data/index.js";
import { reportDedupe, type ScopeKey } from "../data/reports.js";
import { findOwner, HEAD_CHARS, TAIL_CHARS } from "../load/owner.js";
import { brainMonthOf, MONTH_LOCK_WAIT_MS, monthWindow } from "../model/index.js";
import type { Clock, FileStore } from "../platform/types.js";
import { type ReportConfig, readReportConfig } from "./report-config.js";
import { type ReviewConfig, readReviewConfig } from "./review-config.js";
import { finalKey, readKey, stepKey, stepOf } from "./review-rules.js";

/**
 * One round before step 1: waiting follow-up tasks get their card's budget, inside the month's
 * cap, and become "queued". Safe to run again at any time, also from two loops at once.
 */
export async function queueFollowUps(deps: {
  data: Pick<Data, "fundFollowUps">;
  clock: Clock;
  log: (line: string) => void;
  lockWaitMs?: number;
  /** At most this many tasks in one round (default: the round's own limit). */
  limit?: number;
}): Promise<FundRound> {
  const round = await deps.data.fundFollowUps({
    month: monthWindow(deps.clock.now()),
    lockWaitMs: deps.lockWaitMs ?? MONTH_LOCK_WAIT_MS,
    ...(deps.limit === undefined ? {} : { limit: deps.limit }),
  });
  if (round.kind === "busy") {
    deps.log("follow-up tasks: the month's lock was busy; the next round tries again");
    return round;
  }
  for (const f of round.funded) {
    deps.log(`follow-up task ${f.task} of ${f.worker} queued with ${f.budgetUsd} dollars`);
  }
  if (round.waiting.length > 0) {
    deps.log(`follow-up tasks: ${round.waiting.length} wait, the month has no room for them yet`);
  }
  return round;
}

const ownerLast = new WeakMap<object, number>();
/** At most this often, and this many records for each Brain in one round. */
export const OWNER_EVERY_MS = 30_000;
export const OWNER_BATCH = 200;

/**
 * Task O1: a round of the loop that finds whose paper a new or changed file is (load/owner.ts), so a Brain stays current
 * with no hand command. A record is taken when it has passages and its stored answer is missing or made for another file
 * (sha256). Code only, no model, no money. A failure is logged and never stops the tick.
 */
export async function ownerRound(deps: {
  data: Pick<Data, "brainsForDrift" | "recordsForOwner" | "writeOwners">;
  clock: Clock;
  log: (line: string) => void;
}): Promise<number> {
  if (typeof deps.data.recordsForOwner !== "function") return 0;
  const now = deps.clock.now().getTime();
  if (now - (ownerLast.get(deps.data) ?? Number.NEGATIVE_INFINITY) < OWNER_EVERY_MS) return 0;
  ownerLast.set(deps.data, now);
  let done = 0;
  try {
    for (const b of await deps.data.brainsForDrift()) {
      const rows = await deps.data.recordsForOwner(b.id, {
        after: null,
        limit: OWNER_BATCH,
        again: false,
        head: HEAD_CHARS + 200,
        tail: TAIL_CHARS,
      });
      if (rows.length === 0) continue;
      done += await deps.data.writeOwners(
        b.id,
        rows.map((r) => ({
          id: r.id,
          owner: findOwner({ title: r.title, first: r.first, last: r.last }, r.sha256),
        })),
      );
    }
    if (done > 0) deps.log(`owner: ${done} records read for whose paper they are`);
  } catch (cause) {
    deps.log(
      `owner round failed, the next one tries again: ${cause instanceof Error ? cause.message : String(cause)}`,
    );
  }
  return done;
}

const tallyLast = new WeakMap<object, number>();
/** The count deltas of a Brain are looked at this often. */
export const TALLY_EVERY_MS = 60_000;

/**
 * Upkeep of the counts (data.md, "Compaction schedule"): for each Brain, when more than 1,000 deltas wait,
 * fold them. Reads one bounded count; folds with the form that takes the Brain named, never another.
 * A failure is logged and never stops the tick.
 */
export async function tallyRound(deps: {
  data: Pick<Data, "brainsForDrift" | "tallyBacklog" | "tallyCompact">;
  clock: Clock;
  log: (line: string) => void;
}): Promise<number> {
  const now = deps.clock.now().getTime();
  if (now - (tallyLast.get(deps.data) ?? Number.NEGATIVE_INFINITY) < TALLY_EVERY_MS) return 0;
  tallyLast.set(deps.data, now);
  let folded = 0;
  try {
    for (const b of await deps.data.brainsForDrift()) {
      if (await deps.data.tallyBacklog(b.id)) folded += await deps.data.tallyCompact(b.id);
    }
    if (folded > 0) deps.log(`counts: ${folded} delta rows folded`);
  } catch (cause) {
    deps.log(
      `counts round failed, the next one tries again: ${cause instanceof Error ? cause.message : String(cause)}`,
    );
  }
  return folded;
}

/** One fold for the Brain of a task that has just ended. Never throws. */
export async function compactAfterTask(deps: {
  data: Pick<Data, "tallyCompact">;
  log: (line: string) => void;
  brainId: string | null;
}): Promise<void> {
  if (deps.brainId === null) return;
  try {
    await deps.data.tallyCompact(deps.brainId);
  } catch (cause) {
    deps.log(
      `counts fold after a task failed: ${cause instanceof Error ? cause.message : String(cause)}`,
    );
  }
}

const abortLast = new WeakMap<object, number>();
export const ABORT_EVERY_MS = 10 * 60_000;
export const ABORT_BATCH = 100;

/**
 * An upload still sending after UPLOAD_ABORT_DAYS is aborted, as R2 drops its parts then: its parts are
 * thrown away and it ends `aborted`. At most 100 a Brain in a round. A failure is logged and never stops the tick.
 */
export async function abortRound(deps: {
  data: Pick<Data, "brainsForDrift" | "staleUploads" | "abortUpload">;
  files?: FileStore | undefined;
  clock: Clock;
  log: (line: string) => void;
}): Promise<number> {
  if (!deps.files) return 0;
  const now = deps.clock.now().getTime();
  if (now - (abortLast.get(deps.data) ?? Number.NEGATIVE_INFINITY) < ABORT_EVERY_MS) return 0;
  abortLast.set(deps.data, now);
  let done = 0;
  try {
    for (const b of await deps.data.brainsForDrift()) {
      for (const u of await deps.data.staleUploads(b.id, UPLOAD_ABORT_DAYS, ABORT_BATCH)) {
        try {
          if (u.storage_key !== null && u.r2_upload_id !== null) {
            await deps.files.abortParts(u.storage_key, u.r2_upload_id);
            // The object a refused finish joined and could not delete is under this upload's own key.
            await deps.files.remove(u.storage_key);
          }
          await deps.data.abortUpload(b.id, u.id);
          done += 1;
        } catch (cause) {
          deps.log(
            `abort of upload ${u.id} failed, the next round tries again: ${cause instanceof Error ? cause.message : String(cause)}`,
          );
        }
      }
    }
    if (done > 0) deps.log(`uploads: ${done} left sending for ${UPLOAD_ABORT_DAYS} days, aborted`);
  } catch (cause) {
    deps.log(
      `abort round failed, the next one tries again: ${cause instanceof Error ? cause.message : String(cause)}`,
    );
  }
  return done;
}

const archiveLast = new WeakMap<object, number>();
export const ARCHIVE_EVERY_MS = 60_000;
export const ARCHIVE_BATCH = 500;

/**
 * Task T6: nothing runs in an archived Brain. The archive call stops its queued and waiting tasks; this round stops
 * what lands there afterwards (a run that ends "later", a follow-up), at most 500 in a round, every minute.
 * A running task is not touched. A failure is logged and never stops the tick.
 */
export async function archiveRound(deps: {
  data: Pick<Data, "stopArchivedTasks">;
  clock: Clock;
  log: (line: string) => void;
}): Promise<number> {
  const now = deps.clock.now().getTime();
  if (now - (archiveLast.get(deps.data) ?? Number.NEGATIVE_INFINITY) < ARCHIVE_EVERY_MS) return 0;
  archiveLast.set(deps.data, now);
  try {
    const stopped = (await deps.data.stopArchivedTasks(ARCHIVE_BATCH)).length;
    if (stopped > 0) deps.log(`archived Brains: ${stopped} tasks stopped`);
    return stopped;
  } catch (cause) {
    deps.log(
      `archive round failed, the next one tries again: ${cause instanceof Error ? cause.message : String(cause)}`,
    );
    return 0;
  }
}

const waitsLast = new WeakMap<object, number>();
/** The sweep of waits that ran out (migration 0040) runs at most this often, at most this many steps a sweep. */
export const WAITS_EVERY_MS = 60_000;

/**
 * A step that waited for a person past its wait_until stops ("Durdu", reason wait_expired; data/jobs.ts). Like the
 * archive round: at most once in WAITS_EVERY_MS, and a failure is logged and tried again on the next one.
 */
export async function expiredWaitsRound(deps: {
  data: Pick<Data, "jobs">;
  clock: Clock;
  log: (line: string) => void;
}): Promise<number> {
  const now = deps.clock.now().getTime();
  if (now - (waitsLast.get(deps.data) ?? Number.NEGATIVE_INFINITY) < WAITS_EVERY_MS) return 0;
  waitsLast.set(deps.data, now);
  try {
    const ended = await deps.data.jobs.endExpiredWaits();
    if (ended > 0) deps.log(`waits that ran out: ${ended} steps stopped`);
    return ended;
  } catch (cause) {
    deps.log(
      `the round of waits that ran out failed, the next one tries again: ${cause instanceof Error ? cause.message : String(cause)}`,
    );
    return 0;
  }
}

const daysLast = new WeakMap<object, number>();

/**
 * 0072 (S4.1b): a Brain marked for deletion whose day has come gets one card ("bekleme bitti"; data/danger.ts). As
 * often as the waits round, and a failure is logged and tried again on the next one.
 */
export async function dangerDayRound(deps: {
  data: Pick<Data, "danger">;
  clock: Clock;
  log: (line: string) => void;
}): Promise<number> {
  const now = deps.clock.now().getTime();
  if (now - (daysLast.get(deps.data) ?? Number.NEGATIVE_INFINITY) < WAITS_EVERY_MS) return 0;
  daysLast.set(deps.data, now);
  try {
    // The day is Istanbul's, as delete_after is written (data/danger.ts, eraseWait).
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(
      deps.clock.now(),
    );
    const made = await deps.data.danger.dayCards(today);
    if (made > 0) deps.log(`deletion days that came: ${made} cards`);
    return made;
  } catch (cause) {
    deps.log(
      `the round of deletion days failed, the next one tries again: ${cause instanceof Error ? cause.name : "error"}`,
    );
    return 0;
  }
}

const monthLast = new WeakMap<object, number>();

/**
 * S2.2. The new month (midnight in config/packages.yaml's month_time_zone): the steps that wait on a Brain's month or a
 * team's month, on a card written before the month began, go on (data/cap-waits.ts). Like the round of waits that ran
 * out: at most once in WAITS_EVERY_MS, and a failure is logged and tried again on the next one. A step that waits on
 * its own cap or its round's still waits for its person.
 */
export async function newMonthRound(deps: {
  data: Pick<Data, "jobs">;
  clock: Clock;
  log: (line: string) => void;
  monthZone?: string;
}): Promise<number> {
  const now = deps.clock.now();
  if (now.getTime() - (monthLast.get(deps.data) ?? Number.NEGATIVE_INFINITY) < WAITS_EVERY_MS)
    return 0;
  monthLast.set(deps.data, now.getTime());
  try {
    const back = await deps.data.jobs.liftForNewMonth(
      brainMonthOf(now, deps.monthZone ?? "UTC").firstDay,
    );
    if (back.length > 0)
      deps.log(`a new month: ${back.length} steps that waited on a Brain's limit go on`);
    return back.length;
  } catch (cause) {
    deps.log(
      `the new-month round failed, the next one tries again: ${cause instanceof Error ? cause.message : String(cause)}`,
    );
    return 0;
  }
}

const pausedLast = new WeakMap<object, Map<string, number>>();
const pausedRoundLast = new WeakMap<object, number>();
/** The read of paused workers runs at most this often; each worker's note stays at most once in WAIT_NOTE_MS. */
export const PAUSED_EVERY_MS = 60_000;

/**
 * Task T6: while a paused worker has work due, one note (reason "paused") on its oldest due task, at most once for
 * each worker in WAIT_NOTE_MS, so the screen can say who is paused after a reload. The task is not taken, leased
 * or changed. No due task: no note. The read runs at most once in PAUSED_EVERY_MS. Never throws: a failure is
 * logged.
 */
export async function pausedNotes(deps: {
  data: Pick<Data, "duePausedTasks" | "writeStep">;
  clock: Clock;
  log: (line: string) => void;
}): Promise<number> {
  const now = deps.clock.now();
  const since = now.getTime() - (pausedRoundLast.get(deps.data) ?? Number.NEGATIVE_INFINITY);
  if (since < PAUSED_EVERY_MS) return 0;
  pausedRoundLast.set(deps.data, now.getTime());
  const last = pausedLast.get(deps.data) ?? new Map<string, number>();
  pausedLast.set(deps.data, last);
  let wrote = 0;
  try {
    for (const task of await deps.data.duePausedTasks()) {
      // A1.3: a worker paused everywhere and a team paused in one Brain each get their note: the key names the Brain.
      const key = `paused:${task.worker}:${task.brainId}`;
      if (now.getTime() - (last.get(key) ?? Number.NEGATIVE_INFINITY) < WAIT_NOTE_MS) continue;
      try {
        await writeNote(deps.data, task, "paused", now);
        // Set after the write: a failed write is tried again on the next tick.
        last.set(key, now.getTime());
        wrote += 1;
      } catch (cause) {
        deps.log(
          `paused note failed, the next tick tries again: ${cause instanceof Error ? cause.message : String(cause)}`,
        );
      }
    }
  } catch (cause) {
    deps.log(
      `paused note failed, the next tick tries again: ${cause instanceof Error ? cause.message : String(cause)}`,
    );
  }
  return wrote;
}

const reviewLast = new WeakMap<object, number>();
/** A last edition that failed or was stopped is queued again after this long. */
export const REVIEW_RETRY_MS = 60 * 60_000;
const DAY_MS = 24 * 60 * 60_000;
/** At most this many drops are looked at for each Brain in one round. */
export const REVIEW_BATCHES = 20;

/**
 * The upload review's round (job B2b; config/review.yaml): for each Brain, the drops made in the last
 * `look_back_days` that have no frozen edition, newest first. A running edition is queued at the steps 1, 4, 16,
 * 64 ... of the drop's live facts, once for each step (the task's dedupe). The last edition is queued when the
 * drop is at rest and no task of the pipeline that names one of its records is open; one that failed or was
 * stopped is queued again after an hour, at most `final_tries` times. A failure is logged and never stops the tick.
 */
export async function reviewRound(deps: {
  data: Pick<Data, "brainsForDrift" | "review">;
  clock: Clock;
  log: (line: string) => void;
  config?: ReviewConfig;
}): Promise<number> {
  const config = deps.config ?? readReviewConfig();
  const now = deps.clock.now().getTime();
  if (now - (reviewLast.get(deps.data) ?? Number.NEGATIVE_INFINITY) < config.roundSeconds * 1000)
    return 0;
  reviewLast.set(deps.data, now);
  let queued = 0;
  try {
    const since = new Date(now - config.lookBackDays * DAY_MS);
    for (const b of await deps.data.brainsForDrift()) {
      for (const drop of await deps.data.review.roundBatches(b.id, since, REVIEW_BATCHES)) {
        const batchId = drop.id;
        try {
          const made = new Set(drop.tasks.map((t) => t.dedupe));
          const finals = drop.tasks.filter((t) => readKey(t.dedupe)?.final);
          // The last edition, when it is due, is the only one queued: a running edition beside it repeats it.
          if (drop.settled) {
            const open = finals.some((t) => ["queued", "running", "waiting"].includes(t.state));
            const last = finals.reduce((m, t) => Math.max(m, t.lastMs), 0);
            const waits =
              open ||
              finals.length >= config.finalTries ||
              (finals.length > 0 && now - last < REVIEW_RETRY_MS);
            if (!waits && !(await deps.data.review.tasksOpen(b.id, batchId))) {
              if (
                (await deps.data.review.queue(
                  b.id,
                  batchId,
                  finalKey(batchId, finals.length + 1),
                )) === "queued"
              ) {
                queued += 1;
                deps.log(`review: the last edition of drop ${batchId} queued`);
              }
              continue;
            }
          }
          // A running edition, once for each step; none once a last edition has been asked for.
          const step = stepOf(drop.live, config.stepFactor);
          if (step > 0 && finals.length === 0 && !made.has(stepKey(batchId, step))) {
            if (
              (await deps.data.review.queue(b.id, batchId, stepKey(batchId, step))) === "queued"
            ) {
              queued += 1;
              deps.log(`review: an edition of drop ${batchId} queued at ${step} live facts`);
            }
          }
        } catch (cause) {
          deps.log(
            `review of drop ${batchId} failed, the next round tries again: ${cause instanceof Error ? cause.message : String(cause)}`,
          );
        }
      }
    }
  } catch (cause) {
    deps.log(
      `review round failed, the next one tries again: ${cause instanceof Error ? cause.message : String(cause)}`,
    );
  }
  return queued;
}

const reportLast = new WeakMap<object, number>();
const HOUR_MS = 60 * 60_000;

/**
 * The reports' round (job B6B; config/reports.yaml), every `round_seconds`, never throwing (a failure is one log line).
 * For each Brain that is not archived: the first edition of the whole Brain once it holds `first_at` live bilgi, and a
 * rewrite of a scope that has an edition when `rewrite_after` new live bilgi landed since its newest edition and
 * `rest_hours` have passed. A group or a thing gets its first edition only when a person asks. At most `auto_per_day`
 * editions a Brain in 24 hours; the month is asked first, as POST reports asks it; an edition number is tried once
 * (a failed one shows in Sorunlar, and a person can ask again).
 */
export async function reportRound(deps: {
  data: Pick<Data, "brainsForDrift" | "reports">;
  clock: Clock;
  log: (line: string) => void;
  config?: ReportConfig;
}): Promise<number> {
  const config = deps.config ?? readReportConfig();
  const now = deps.clock.now().getTime();
  if (now - (reportLast.get(deps.data) ?? Number.NEGATIVE_INFINITY) < config.roundSeconds * 1000)
    return 0;
  reportLast.set(deps.data, now);
  let queued = 0;
  try {
    for (const b of await deps.data.brainsForDrift()) {
      try {
        const state = await deps.data.reports.round(b.id, config.roundScopes, config.autoPerDay);
        if (state.archived) continue;
        let auto = state.auto;
        const queueIt = async (at: ScopeKey, edition: number): Promise<void> => {
          if (auto >= config.autoPerDay) return;
          if (await deps.data.reports.dedupeTaken(reportDedupe(b.id, at, edition, 1))) return;
          if (!(await deps.data.reports.scopeState(b.id, at)).exists) return;
          const month = monthWindow(deps.clock.now());
          if (!(await deps.data.reports.monthRoom(month, MONTH_LOCK_WAIT_MS))) {
            deps.log(`reports: the month has no room; ${at.scope} of Brain ${b.id} waits`);
            return;
          }
          const made = await deps.data.reports.queue(b.id, {
            scope: at.scope,
            key: at.key,
            edition,
            trigger: "schedule",
            askedBy: null,
            tries: 1,
          });
          if (made.created) {
            auto += 1;
            queued += 1;
            deps.log(
              `reports: edition ${edition} of the ${at.scope} report of Brain ${b.id} queued`,
            );
          }
        };
        // The tally of live facts is only a first look: the count that decides is the one the writer reads from
        // (no gaps, guesses or ideas, no removed record, nothing above a held Brain's level), so a first try never
        // ends "nothing to write yet" on a Brain the round picked.
        if (!state.hasBrain && state.live >= config.firstAt) {
          const whole: ScopeKey = { scope: "brain", key: "" };
          const readable = await deps.data.reports.newSince(
            b.id,
            whole,
            new Date(0),
            config.firstAt,
          );
          if (readable >= config.firstAt) await queueIt(whole, 1);
        }
        for (const s of state.scopes) {
          if (auto >= config.autoPerDay) break;
          if (now - s.writtenAt.getTime() < config.restHours * HOUR_MS) continue;
          const at: ScopeKey = { scope: s.scope, key: s.key };
          // roundScopes already left out a scope whose next edition has a first try, before any newSince walk.
          const fresh = await deps.data.reports.newSince(
            b.id,
            at,
            s.writtenAt,
            config.rewriteAfter,
          );
          if (fresh >= config.rewriteAfter) await queueIt(at, s.edition + 1);
        }
      } catch (cause) {
        deps.log(
          `reports of Brain ${b.id} failed, the next round tries again: ${cause instanceof Error ? cause.message : String(cause)}`,
        );
      }
    }
  } catch (cause) {
    deps.log(
      `report round failed, the next one tries again: ${cause instanceof Error ? cause.message : String(cause)}`,
    );
  }
  return queued;
}

const waitLast = new WeakMap<object, Map<string, number>>();
/** At most one waiting note for each reason in this many milliseconds. */
export const WAIT_NOTE_MS = 300_000;

/** What a person reads in the note's `error`: fixed English, no Brain words (events.md, "A step"). */
const WAIT_WORDS = {
  model_down: "waiting: no model key",
  cap: "waiting: the run's cap is reached",
  no_room: "waiting: the month has no room",
  // The screen reads this exact text as the loop's wait note (apps/hq/src/shell/wait.ts, HELD_WAIT_NOTE).
  held_back: "waiting: this Brain holds level 3 text back",
  // Task T6: a paused worker has work due (pausedNotes). The screen reads the reason, not these words.
  paused: "waiting: this worker is paused",
} as const;

/**
 * Task A3A: the loop says why work waits. One note for each Brain (kind "note", verb "skipped", state "skipped", the reason) on one task
 * that waits for that reason, at most once for each reason in each Brain in WAIT_NOTE_MS, so the live strip can say "Sırada" and why
 * instead of a mark that blinks for good. For "model_down" and "cap" the task is the oldest due task of a worker that
 * calls a model (`workers`); for "held_back" the oldest due task in each Brain that holds level 3 back, of a worker whose
 * model work waits there (dueHeldTask); for "no_room" it is `task`, a follow-up the month has no room for. The task is not taken,
 * not leased and not changed. No task: no note. Never throws: a failure is logged.
 */
export async function waitNotes(
  deps: {
    data: Pick<Data, "dueModelTask" | "dueHeldTask" | "taskWorker" | "writeStep">;
    clock: Clock;
    log: (line: string) => void;
  },
  input: { reason: keyof typeof WAIT_WORDS; workers: string[]; tasks?: string[] },
): Promise<boolean> {
  try {
    const now = deps.clock.now();
    const last = waitLast.get(deps.data) ?? new Map<string, number>();
    waitLast.set(deps.data, last);
    let tasks: { id: string; worker: string; brainId: string }[] = [];
    if (input.reason === "no_room") {
      for (const id of input.tasks ?? []) {
        const t = await deps.data.taskWorker(id);
        if (t) tasks.push({ id, ...t });
      }
    } else if (input.reason === "held_back") {
      tasks = await deps.data.dueHeldTask(input.workers);
    } else {
      tasks = await deps.data.dueModelTask(input.workers);
    }
    // One note for each reason in each Brain, on that Brain's own task: no Brain's note is read by another.
    const seen = new Set<string>();
    let wrote = false;
    for (const task of tasks) {
      if (seen.has(task.brainId)) continue;
      seen.add(task.brainId);
      const key = `${input.reason}:${task.brainId}`;
      if (now.getTime() - (last.get(key) ?? Number.NEGATIVE_INFINITY) < WAIT_NOTE_MS) continue;
      try {
        await writeNote(deps.data, task, input.reason, now);
        // Set after the write: a failed write is tried again on the next tick.
        last.set(key, now.getTime());
        wrote = true;
      } catch (cause) {
        deps.log(
          `waiting note failed, the next tick tries again: ${cause instanceof Error ? cause.message : String(cause)}`,
        );
      }
    }
    return wrote;
  } catch (cause) {
    deps.log(
      `waiting note failed, the next tick tries again: ${cause instanceof Error ? cause.message : String(cause)}`,
    );
    return false;
  }
}

async function writeNote(
  data: Pick<Data, "writeStep">,
  task: { id: string; worker: string },
  reason: keyof typeof WAIT_WORDS,
  now: Date,
): Promise<void> {
  await data.writeStep({
    taskId: task.id,
    worker: task.worker,
    workerVersion: null,
    kind: "note",
    verb: "skipped",
    target: null,
    state: "skipped",
    model: null,
    tokensIn: null,
    tokensOut: null,
    tokensCacheRead: null,
    tokensCacheWrite: null,
    tokensCacheWrite1h: null,
    costUsd: "0",
    ms: null,
    error: WAIT_WORDS[reason],
    message: null,
    at: now,
    reason: reason satisfies ReasonCode,
  });
}
