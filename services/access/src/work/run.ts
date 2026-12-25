// The worker loop: one loop runs every card (docs/contracts/worker.md, "The loop").
//
// One tick:
//   0. A2's round: waiting follow-up tasks of the record service get their card's budget.
//   1. Take the next due task of a worker with a handler, with a lease (for update skip locked).
//      While the open named run is full (src/data/runs.ts), only workers whose card calls no
//      model are taken: the others' tasks wait, untouched, and the tick says why (task E7a).
//   2. In the same statement: its worker's current card. A switched-off worker's task, or one
//      whose worker has no current card, is not taken and stays as it was.
//   4, 6. Run the worker's handler with three narrow tools: the model, through the money
//      wrapper, for the card's job; a step done by code; and the knowledge of the task's Brain.
//      It stops at the first of: the money caps (the wrapper), the card's seconds, three errors
//      in a row. The reason is written as a step "stopped" and in the handover.
//   7. End: the handover, the state, and follow-up tasks for the events the handler raised.
//
// Not built (call, by order of the brief): steps 3 and 5, a model that calls tools in a loop.
// The seam is the handler: today it builds its own request and calls tools.ask itself.

import {
  CLAIM_KINDS_WITHOUT_PASSAGE,
  claimProblems,
  PII_PLACEHOLDER,
  questionPayload,
  type ReasonCode,
  type RoutingJob,
  SHARE_LINK_MAX_SENSITIVITY,
} from "@hq/contracts";
import type {
  AnswerPacket,
  AnswerWrite,
  AskerView,
  CheckedFact,
  Data,
  DraftView,
  FactSearch,
  FoundFacts,
  NeighbourPassage,
  NewStep,
  PacketPassage,
  PassageFact,
  PassageFound,
  PassageRow,
  PassageSearch,
  ReplacedFact,
  TakenTask,
  Verdict,
  VerdictResult,
  WorkerClaim,
  WrittenStep,
} from "../data/index.js";
import type { PersonAnswer, PersonAsk } from "../data/jobs.js";
import type { ExtraPassage } from "../data/links.js";
import { ROUND_KIND, ROUND_WORKER, type RoundRoot } from "../data/rounds.js";
import type { PaperLink } from "../links/sentence.js";
import { passageLine } from "../load/line.js";
import { timeArgOf } from "../load/time-window.js";
import type { BatchLane } from "../model/batch.js";
import {
  type Answer,
  type Ask,
  createModel,
  MONTH_LOCK_WAIT_MS,
  monthWindow,
  type Queued,
} from "../model/index.js";
import { createMeaning, type MeaningProvider, vectorText } from "../model/meaning.js";
import { attoToUsd, usdToAtto } from "../model/price.js";
import type { ModelMessage } from "../model/provider.js";
import type { Cards, Clock, FileStore, ModelProvider } from "../platform/types.js";
import { toolPricesOf, type WebSearchConfig } from "../search/config-text.js";
import { createSearcher, type QueueAnswer, type SearchAnswer } from "../search/index.js";
import type { SearchOptions } from "../search/types.js";
import type { Team } from "../teams.js";
import { startBeat } from "./beat.js";
import { type LoopCard, readLoopCard } from "./card.js";
import {
  type CallFailure,
  failureOf,
  MODEL_RETRY_TARGET,
  MODEL_WAIT_TARGET,
  MODEL_WAIT_WORDS,
  modelWaitSeconds,
} from "./fail.js";
import { decodePage } from "./list-reader.js";
import {
  abortRound,
  archiveRound,
  compactAfterTask,
  dangerDayRound,
  expiredWaitsRound,
  newMonthRound,
  ownerRound,
  pausedNotes,
  queueFollowUps,
  reportRound,
  reviewRound,
  tallyRound,
  waitNotes,
} from "./loop.js";
import { pageWordsRound } from "./page-words.js";
import { printRound } from "./print.js";
import { type ReadingTools, readingTools } from "./reading-tools.js";
import { type RoundTools, roundTools } from "./round-tools.js";
import { PLAIN_SEARCH, type SearchConfig } from "./search-setting.js";
import { tapRoundInTick } from "./tap-round.js";
import type { Depth, FloorReason, StepSays } from "./team-runner.js";
import { afterTeamStep, resumeAtGate, teamPlace } from "./team-step.js";

/** The lease a take starts with, before the card says how long the run may take. */
export const TAKE_LEASE_SECONDS = 60;
/** The lease is the card's seconds plus this, so a run that is stopped on time keeps it. */
export const LEASE_MARGIN_SECONDS = 60;
/** After a stop, how long the loop waits for calls on their way, so their steps are written. */
export const SETTLE_MS = 30_000;
/** Three errors in a row stop a run (worker.md, "Rules for every worker"). */
export const ERRORS_IN_A_ROW = 3;

export type LoopTask = Omit<TakenTask, "card">;

export type StepInput = {
  verb: string;
  target?: string | null;
  kind?: "tool" | "action" | "note";
  state?: "ok" | "failed" | "skipped" | "blocked";
  error?: string | null;
  costUsd?: string;
  /** Data kept with the step (run_step.message, jsonb): never a model's message here, only what a handler names. */
  message?: unknown;
  /** Milliseconds the step stands for, when the handler timed it (task P2). Model and meaning steps set their own. */
  ms?: number;
  /** A REASON_CODES code for a failed or waiting step (run_step.reason), so a screen can name why. */
  reason?: ReasonCode;
};

export type ClaimsWritten = {
  /** Ids of the claims written. Empty in a dry run. */
  ids: string[];
  /** Claims that passed the checks: in a dry run, the ones that would have been written. */
  passed: number;
  refused: { index: number; why: string }[];
  step: WrittenStep;
};

export type AnswerTools = {
  /** The checked facts of the asker's view for these names and words. Nothing above it is read. */
  find(view: AskerView, search: FactSearch): Promise<FoundFacts>;
  /**
   * The meaning of the question, and of each rewrite of it, for the search ("[0.1,...]" each, in the order of the
   * texts), by one call through the meaning door (a step at price 0). "vector" is the first.
   * "why" says it was not used: not set up (then "off", no note) or refused or failed (the caller writes a note).
   */
  meaningOf(
    texts: string | string[],
  ): Promise<{ vector: string; vectors: string[] } | { why: string }>;
  /** The passages the asker may see for these words (src/data/passages.ts). */
  findPassages(
    view: AskerView,
    search: PassageSearch,
  ): Promise<{ passages: PacketPassage[] } & Partial<Omit<PassageFound, "passages">>>;
  /** The live checked facts read from these passages. Never sent to the model (task A6). */
  factsOfPassages(passageIds: string[]): Promise<PassageFact[]>;
  /** Quotes of retired or replaced facts read from these passages, to compare in code only. */
  retiredQuotes(passageIds: string[], endDates?: boolean): Promise<Map<string, string[]>>;
  /** Task R19a2: old facts and the live checked newer facts that replace them, for these passages (switch reader_end_dates). */
  replacedFacts?(view: AskerView, passageIds: string[]): Promise<ReplacedFact[]>;
  /** Task P10: the other pieces of the tables these passages are pieces of, inside the asker's view, at most `cap`. */
  tablePieces(view: AskerView, passageIds: string[], cap: number): Promise<PacketPassage[]>;
  /** Task S20 (m3): the passage before and after each of these, inside the asker's view (only with neighbours on). */
  neighbours?(view: AskerView, passageIds: string[]): Promise<NeighbourPassage[]>;
  /** Task O1: the issuer tag of each of these passages (only with owner_tag on). */
  ownerTagOfPassages?(passageIds: string[]): Promise<Map<string, string | null>>;
  /** Task P10: the table header row kept in each passage's context line (null: none). Only for the count rule. */
  headerOfPassages(passageIds: string[]): Promise<Map<string, string | null>>;
  /** Task S3: the line of context of each of these passages (null: it has none). Only for the title of a block. */
  lineOfPassages(passageIds: string[]): Promise<Map<string, string | null>>;
  /** Task P9: the old-against-new links the asker may see that touch these records (and the papers they lead to). */
  linksSeenBy(view: AskerView, recordIds: string[]): Promise<PaperLink[]>;
  /** Task P9: passages the asker may see, by id or by record, for the proof and the newer paper. */
  extraPassages(
    view: AskerView,
    by: { ids?: string[]; recordIds?: string[]; limitPerRecord?: number },
  ): Promise<ExtraPassage[]>;
  /** The question in the answer row the task's maker wrote. */
  question(answerId: string): Promise<string>;
  /** The previous turn of this answer's conversation (its question and its things). Null: the first turn. Optional: only the real tools have it. */
  earlier?(
    answerId: string,
    asked: string,
    view: AskerView,
  ): Promise<{ question: string; things: string[]; ownThing: boolean } | null>;
  /** Fills that row, its packet and, when nothing is known, the gap: all or none. Once. */
  write(
    answerId: string,
    answer: AnswerWrite,
    packet: AnswerPacket,
  ): Promise<{ id: string; already: boolean }>;
};

/**
 * The search tool of a card that lists "search_web" (src/search/). Search and queueing go through
 * the same money wrapper as the model calls, so the card's cap and the round's cap hold. Bound to
 * the task's Brain; a handler names none.
 */
export type WebTools = {
  /**
   * One query, one priced "found" step, its result list kept as a lookup record. A refusal by a cap
   * stops the run (StopRun "budget"); any other failure comes back as an answer with ok false and
   * counts toward three errors in a row.
   */
  search(input: { query: string; options?: SearchOptions }): Promise<SearchAnswer>;
  /**
   * Queues these addresses to read: under the round's root when the task is one (src/data/search.ts). `passagesOnly`:
   * the record service reads them into passages and starts no Reader (task R1.1, the list reader's pages).
   */
  queueAddresses(addresses: string[], options?: { passagesOnly?: boolean }): Promise<QueueAnswer>;
  /**
   * Task R1.1: a fetched web page of this Brain as kept (its HTML, at most `maxBytes`): undefined while it is not
   * fetched yet, null when it could not be fetched or read back.
   */
  pageOf(recordId: string, maxBytes: number): Promise<string | null | undefined>;
};

/** The three tools a handler gets. None of them takes a Brain: each is bound to the task's. */
export type Tools = {
  /** The search setting of this run (config/search.yaml). */
  search: SearchConfig;
  /**
   * One model call through the money wrapper: one step, with its call id. "job" is the card's
   * job, or one of its more_jobs; any other is refused with a reason. All calls share the card's
   * one budget.
   */
  ask(input: Omit<Ask, "job" | "task"> & { job?: RoutingJob }): Promise<Answer>;
  /**
   * CA4: one call through the batch door, for a run that can wait: Queued while it is out (the run comes back later
   * and asks again with the same request and target), then its answer as ask gives it. With no batch lane in this
   * loop, or for a Brain the lane does not send for, it is ask once nothing is out. The card's job only.
   */
  askInBatch(input: Omit<Ask, "job" | "task">): Promise<Answer | Queued>;
  /**
   * CA4: what the batch door has for this target, sending nothing: Queued while its request is out, the answer of an
   * ended request not yet told, or null. A run that may have requests out asks this before it sends the normal way.
   */
  fromBatch(input: Omit<Ask, "job" | "task">): Promise<Answer | Queued | null>;
  /** CA4: whether this task has a request at the batch door, out or not yet told. False with no lane. */
  batchWaiting(): Promise<boolean>;
  /** One step done by code. */
  step(input: StepInput): Promise<WrittenStep>;
  /** Only for a card that lists "search_web" (and a loop built with `web`). */
  web?: WebTools;
  /** The moment, as the loop's clock tells it. */
  now(): Date;
  /** The task's Brain, and no other. */
  brain: {
    passages(recordId: string): Promise<PassageRow[]>;
    /** A research round's reads and writes (src/work/round-tools.ts). */
    round: RoundTools;
    /** Checked against the card and the data contract first. A dry run writes none. */
    writeClaims(claims: WorkerClaim[]): Promise<ClaimsWritten>;
    /** The Checker's reads and writes (src/data/checks.ts). Draft claims of one record. */
    drafts(recordId: string): Promise<DraftView>;
    /** The verdict columns. One result per verdict. A dry run writes none and answers none. */
    writeVerdicts(verdicts: Verdict[]): Promise<VerdictResult[]>;
    /** Task R19a: the end dates the Reader noted, for the facts this record's Checker holds. A dry run writes none. */
    writeEndDates(recordId: string): Promise<{ noted: number; applied: number }>;
    /** Task R1.3: facts held in other records about these packed thing names (src/data/checks.ts). Reads only. */
    checkedElsewhere(recordId: string, names: string[], noThing: boolean): Promise<CheckedFact[]>;
    /** Task R1.3: the Brain's name and the things whose name holds it (the parts are among them). Reads only. */
    companyThings(): Promise<{ company: string | null; things: { id: string; name: string }[] }>;
    /**
     * Task R1.3: before the check, drafts moved to a part of the company and repeats retired. Answers the ids written.
     * A dry run writes none and answers none.
     */
    foldTwins(input: {
      repeats: { id: string; keptId: string }[];
      moves: { claimId: string; from: string | null; to: string }[];
    }): Promise<{ moved: string[]; retired: string[] }>;
    /** What the Reader reads and makes beyond that (src/work/reading-tools.ts). */
    reading: ReadingTools;
    /** What the Answerer reads and writes (src/data/answer.ts). */
    answers: AnswerTools;
  };
  /** The steps the task has already: a run taken again after its lease ran out sees them. */
  stepsBefore(): Promise<Awaited<ReturnType<Data["stepsOfTask"]>>>;
  /**
   * A1.1: what a person answered to this step (its questions and approvals, and its caps raised), oldest first. A run
   * taken again after a wait reads it here, and reads the Brain again through the other tools before it goes on.
   */
  answers(): Promise<PersonAnswer[]>;
  /**
   * A1.2: the notes people wrote on this step's job ("only 2025 figures"), oldest first, read once a run. The loop
   * already puts them on top of every model call this run makes (withNotes); a step that calls no model reads them
   * here.
   */
  notes(): Promise<readonly string[]>;
  /**
   * Task R2: why the last model call of this run failed, and whether that can pass; null when the last call answered
   * (or none was made). A handler that left work undone because of it says so in its result (later or failed).
   */
  failure(): CallFailure | null;
  /** Aborted when the run is stopped. */
  signal: AbortSignal;
};

export type HandlerResult = {
  handover: string;
  /**
   * The run comes back later: the task is queued again and wakes in "seconds" (60 to 3,600), with
   * this handover, no lease and no event. The take is given back when it was the only one, so a
   * task that waits for a long time is never failed for it (src/data/loop.ts, endLater).
   */
  later?: {
    seconds: number;
    /**
     * Task R2: the run waits for the model (its calls failed for a reason that can pass). The loop writes a wait
     * note with this reason, and the wait grows with each one (1, 2, 4 ... minutes, at most an hour) in place of
     * "seconds". Only for a task the loop took; a named task (a command) ends failed with the reason instead.
     */
    wait?: "model_down";
    /**
     * Thread L: the failure the run waits for. A handler with several calls at once names it, as the run's last
     * failure (tools.failure()) may be another call's. Without it, the run's last failure is used.
     */
    failure?: CallFailure;
  };
  /**
   * Task R2: the run ends failed, with a reason code a screen shows (Sorunlar): its calls failed for a reason that
   * cannot pass, and work is left undone. The events in "raise" are raised first, so what was done goes on.
   */
  failed?: { reason: ReasonCode; why: string };
  /** Events this run raised: each starts a task for every card whose starts_on names it. */
  raise?: { event: string; input: Record<string, string> }[];
  /**
   * A1.1: the step asks a person and waits ("Sizi bekliyor", reason question or approve): one Bekleyen item, and the
   * task waits on it with no lease, for its Brain's days. The events in "raise" are raised first, so no follow-up is
   * lost. After the answer the loop takes the task again: the handler runs anew, reads the Brain again and the answer
   * (tools.answers), and repeats nothing it already wrote.
   */
  wait?: PersonAsk;
  /**
   * A3.1: for a step of a runner team (config/teams.yaml, `runner: true`), what it made, for the file's named
   * conditions (team-runner.ts, CONDITIONS). Other steps' words here are not read.
   */
  says?: StepSays;
  /** A3.1: the floor reasons its work holds (a fact about a person or money, ...): the runner stops at a gate. */
  floor?: FloorReason[];
  /** A3.1: the job's depth, for a loop whose limit differs by depth. Left out: standard. */
  depth?: Depth;
};

/** A worker's code. Registered under the worker's name. */
export type Handler = (task: LoopTask, card: LoopCard, tools: Tools) => Promise<HandlerResult>;

/**
 * A handler may have a giveUp: it is told when its task ended failed or stopped, so work held for it is released and
 * nothing waits for good. "stopped" is the kind of stop, or null when the run failed. Its own failure is logged.
 */
export type GiveUp = (
  task: LoopTask,
  why: string,
  end: {
    data: Data;
    stopped: StopRun["why"] | null;
    /**
     * Task R2: true when the work ended for good for a reason about the task itself (a failure that cannot pass, a
     * fault in the worker's code, an error not known that used its tries). False when it ended for a reason that
     * can pass (a named run whose model was down), or by a stop that is not about the task (a cap, a person).
     */
    lasting: boolean;
  },
) => Promise<void>;

export type LoopDeps = {
  data: Data;
  provider: ModelProvider;
  clock: Clock;
  log: (line: string) => void;
  /** Where a Brain's month turns (config/packages.yaml, month_time_zone: readMonthZone). Left out: UTC. */
  monthZone?: string;
  /** S2.1. The teams by their first step, worker -> team key (teamFirstsOf over config/teams.yaml). Left out: no team cap. */
  teamFirsts?: Readonly<Record<string, string>>;
  /** No paid call while the budget table has no total (HQ_TOTAL_NEEDED: readTotalNeeded in ../settings.ts). */
  totalNeeded?: boolean;
  handlers: Record<string, Handler>;
  /**
   * A3.1: the teams of config/teams.yaml. A step of a job whose team has `runner: true` goes on by the file (the team
   * runner), not by its events. Left out: no team is run by its file.
   */
  teams?: readonly Team[];
  /**
   * There is no model key (pnpm work:run, src/model/off.ts): only the workers whose card calls no model are taken, and
   * the others' tasks wait, with a note that says why (src/work/loop.ts, waitNotes).
   */
  modelOff?: "model_down";
  /** The meaning server, when search by meaning is on (config/search.yaml, HQ_MEANING_URL). Null or left out: words only. */
  meaning?: MeaningProvider | null;
  /** config/search.yaml: the mix and the rewrites. Left out: equal weights, no rewrites (PLAIN_SEARCH). */
  search?: SearchConfig;
  /** config/ask.yaml, tap_next_turn: a tapped question back gets its next turn (work/tap-round.ts). Left out: off. */
  tapNextTurn?: boolean;
  /**
   * The searcher's settings: a card that lists "search_web" gets tools.web, built on the same
   * money wrapper. Left out: such a card fails its run with a plain reason.
   */
  web?: { config: WebSearchConfig; serperKey: string | null; files: FileStore };
  /** Kept files, for the round that aborts uploads left sending. Left out: that round does nothing. */
  files?: FileStore;
  /**
   * CA4: the batch door, one lane for the whole loop process (src/model/batch.ts). Left out: tools.askInBatch is
   * tools.ask.
   */
  batchLane?: BatchLane;
  /**
   * Review L1, finding 2: the loop process is stopping (src/work/pool.ts fires it after a grace). A run still going
   * stops at once, and its task is queued again with its lease and its take given back (STOPPING_HANDOVER).
   */
  stopping?: AbortSignal;
  /** Tests make these short. */
  settleMs?: number;
  lockWaitMs?: number;
  stepRetryMs?: number[];
};

export type RunEnd =
  | {
      /** "person" (A1.1): the step waits for a person ("Sizi bekliyor"). */
      state: "done" | "failed" | "stopped" | "person";
      why: string;
      task: string;
      followUps: string[];
      /**
       * Task L1: the run ended waiting for the model (a rate limit, the provider down or overloaded, a timeout), with
       * this reason. The loop of several tasks at once (src/work/pool.ts) then goes back to one task at a time for a while.
       */
      modelWait?: ReasonCode;
      /** Review L1, finding 5: the run ended on our own wait ("busy"), in these words. It does not slow the loop. */
      ownWait?: string;
    }
  | { state: "lost"; why: string; task: string; followUps: [] };

/** "why" is there only when the open run's cap kept tasks from being taken. */
export type TickResult = { kind: "idle"; why?: string } | ({ kind: "ran" } & RunEnd);
/** Task L1: what tickStart answers. "started": a task was taken and its run handed to `background`. */
export type StartResult = { kind: "idle"; why?: string } | { kind: "started"; task: string };

/** What a stop by "budget" names, by the cap that refused (src/model/index.ts, payload.cap). */
const CAP_WORDS: Record<string, string> = {
  worker: "the worker's own cap",
  run: "the root's own cap",
  named_run: "the named run's cap",
  round: "the round's cap",
  month: "the month's cap",
  brain_month: "the Brain's month",
  ask_reserve: "Ask's reserve for the month",
};

/** A stop: the run ends, and says why. */
export class StopRun extends Error {
  constructor(
    readonly why:
      | "budget"
      | "seconds"
      | "errors"
      | "refused"
      | "ended"
      | "lost"
      | "held"
      | "stopping",
    message: string,
    /** For "budget": which cap stopped it (worker, run, named_run, round, month). */
    readonly cap?: string,
  ) {
    super(message);
  }
}

const EVENT_NAME = /^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/;
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** Events that are not the loop's to raise: the record service's, and the two that are no event. */
const NOT_RAISED_HERE = new Set(["record.parsed", "schedule", "hand"]);

/** How long a run may ask to come back later (HandlerResult.later), in seconds. */
export const LATER_SECONDS = { min: 60, max: 3600 } as const;

/** A copy that cannot be changed, at any depth: what a handler is handed. */
function frozen<T>(value: T): T {
  const copy = structuredClone(value);
  const freeze = (v: unknown) => {
    if (v === null || typeof v !== "object" || Object.isFrozen(v)) return;
    for (const inner of Object.values(v)) freeze(inner);
    Object.freeze(v);
  };
  freeze(copy);
  return copy;
}

/** What a command says when the run it started under was closed. */
export const RUN_CLOSED_WHY = "the run was closed";

/**
 * Why the open named run takes no more model calls, or null when it does (or none is open):
 * its cap refused a call ("run.full"), or its money spent and held is at its cap. The wrapper
 * refuses every call then, so a task would only be stopped.
 */
export async function runCapReached(
  data: Pick<Data, "openRun">,
  startedUnder?: string,
): Promise<string | null> {
  const run = await data.openRun();
  // A command that started under a run goes on only while that same run is open.
  if (startedUnder !== undefined && run?.openId !== startedUnder) return RUN_CLOSED_WHY;
  if (run === null) return null;
  const tail =
    "No task of a worker that calls a model is taken until the run is stopped (pnpm engine:run stop).";
  const total = usdToAtto(run.spentUsd, "up") + usdToAtto(run.heldUsd, "up");
  const cap = usdToAtto(run.capUsd, "down");
  if (!run.full && total < cap) return null;
  return `run cap reached: the run "${run.name}" has $${attoToUsd(total)} spent or held of its $${attoToUsd(cap)} cap. ${tail}`;
}

/**
 * For a command that queues one task and runs it at once (engine:read, engine:check,
 * engine:ask, engine:exam run). True when the open run's cap is reached: then it says why, and
 * the command queues nothing, so no task is left waiting to run later outside the run's cap, or
 * to be paid twice when the command is run again.
 */
export async function refuseWhenRunFull(
  data: Pick<Data, "openRun">,
  say: (line: string) => void,
): Promise<boolean> {
  const reached = await runCapReached(data);
  if (reached === null) return false;
  say(reached);
  say("Nothing was queued.");
  return true;
}

/** The flag that lets an engine command make paid calls with no run open. */
export const NO_RUN_FLAG = "--no-run";

/**
 * For the engine commands that make paid calls. True when no run is open and the person did not
 * give --no-run: then it says why, and the command starts nothing. Without a run, only the
 * month's cap and the worker's own cap act, so the run's line cannot stop it.
 */
export async function refuseWithoutRun(
  data: Pick<Data, "openRun">,
  say: (line: string) => void,
  allowed: boolean,
): Promise<boolean> {
  if (allowed || (await data.openRun()) !== null) return false;
  say("No run is open, so no money line would stop this command.");
  say(
    `Open one first: pnpm engine:run start <name> [--cap <dollars>]. Or add ${NO_RUN_FLAG} to go on without.`,
  );
  say("Nothing was queued.");
  return true;
}

/**
 * After tick(deps, task) for a task the command queued: when the run's cap kept the loop from
 * taking it (the cap was reached between the check and the take), the task is stopped with the
 * reason, so it does not run later outside the cap.
 */
export async function stopIfNotTaken(
  data: Pick<Data, "stopQueuedTask">,
  taskId: string,
  done: TickResult,
): Promise<void> {
  if (done.kind === "idle" && done.why) await data.stopQueuedTask(taskId, done.why);
}

/** The workers among these whose current card calls no model (no job). */
async function workersWithoutModel(data: Data, workers: string[]): Promise<string[]> {
  const free: string[] = [];
  for (const w of workers) {
    const row = await data.currentCard(w);
    if (!row) continue;
    try {
      if (readLoopCard(w, row.card, row.n).job === null) free.push(w);
    } catch {
      // A card the loop cannot read is left out: the loop would not run it either.
    }
  }
  return free;
}

/**
 * One tick of the loop. "only" takes that one task, or none (pnpm model:try, tests). "rounds: false" skips the two
 * rounds before step 1 (follow-up money, whose paper): an Ask's tick (src/work/ask-runner.ts) runs its Answerer
 * task and nothing else. Every other caller, the exam among them, leaves it as it was.
 */
export async function tick(
  deps: LoopDeps,
  only?: string,
  options: { rounds?: boolean } = {},
): Promise<TickResult> {
  return (await tickWith(deps, only, options)) as TickResult;
}

/**
 * Task L1: a tick of the loop that does not wait for the task it takes. The run is handed to `background`, and the
 * tick answers "started". The run is exactly the one tick() waits for: its lease, its card, its caps, its calls one
 * after another. src/work/pool.ts keeps several of them running at once.
 */
export async function tickStart(
  deps: LoopDeps,
  background: (run: Promise<RunEnd>, task: string) => void,
): Promise<StartResult> {
  return (await tickWith(deps, undefined, { background })) as StartResult;
}

async function tickWith(
  deps: LoopDeps,
  only: string | undefined,
  options: { rounds?: boolean; background?: (run: Promise<RunEnd>, task: string) => void },
): Promise<TickResult | StartResult> {
  let round: Awaited<ReturnType<typeof queueFollowUps>> | null = null;
  if (options.rounds !== false) {
    round = await queueFollowUps({ data: deps.data, clock: deps.clock, log: deps.log });
    await ownerRound(deps);
    await tallyRound(deps);
    await abortRound(deps);
    await archiveRound(deps);
    await expiredWaitsRound(deps);
    await dangerDayRound(deps);
    await pageWordsRound(deps);
    await newMonthRound(deps);
    await pausedNotes(deps);
    await reviewRound(deps);
    await reportRound(deps);
    await printRound({ data: deps.data, files: deps.files, clock: deps.clock, log: deps.log });
    // A tapped question back gets its next turn (config/ask.yaml, off). Never on a tick that takes one named task:
    // that is the exam's way, and its path stays as it was.
    if (!only)
      await tapRoundInTick(
        { data: deps.data, log: deps.log, tapNextTurn: deps.tapNextTurn },
        deps.clock.now().getTime(),
      );
  }
  const reached = await runCapReached(deps.data);
  const all = Object.keys(deps.handlers);
  const free = reached === null && !deps.modelOff ? all : await workersWithoutModel(deps.data, all);
  const taken =
    free.length === 0
      ? null
      : await deps.data.takeTask({
          workers: free,
          leaseSeconds: TAKE_LEASE_SECONDS,
          // The loop leaves the model work of a Brain that holds level 3 back where it is: it waits
          // until the switch goes off. A named task (an Ask, the exam, model:try) is taken as before.
          ...(only ? { only } : { waitWhenHeld: true }),
        });
  let ran: TickResult | StartResult | null = null;
  if (taken && options.background) {
    options.background(runTaken(deps, taken, !only), taken.id);
    ran = { kind: "started", task: taken.id };
  } else if (taken) {
    ran = { kind: "ran", ...(await runTaken(deps, taken, !only)) };
  }
  // Work that waits says why: after an idle tick, or one that could take only the tasks that need no model.
  if (!only && (!ran || free.length < all.length)) {
    const modelWorkers = all.filter((w) => !free.includes(w));
    const waiting = round?.kind === "done" ? round.waiting.map((w) => w.task) : [];
    if (deps.modelOff) await waitNotes(deps, { reason: deps.modelOff, workers: modelWorkers });
    if (reached !== null) await waitNotes(deps, { reason: "cap", workers: modelWorkers });
    // With the model off the one true reason is model_down: follow-ups the month has no room for are only so
    // because funding reserves room while nobody spends.
    if (waiting.length > 0 && !deps.modelOff)
      await waitNotes(deps, { reason: "no_room", workers: [], tasks: waiting });
  }
  // A Brain that holds level 3 back says so on the work it keeps waiting, whatever else ran.
  if (!only) await waitNotes(deps, { reason: "held_back", workers: all });
  // The house beat (0036): every tick of the loop says it is alive, and whether it took a task (or left the work on
  // purpose: the open run's cap is reached and has its card). GET /api/health reads it. A beat that cannot be written
  // is logged: a lost beat must not stop the work (the health check then says so).
  if (!only && options.rounds !== false) {
    try {
      await deps.data.writeLoopBeat(taken !== null || reached !== null);
    } catch (cause) {
      deps.log(`the loop's house beat was not written: ${String(cause)}`);
    }
  }
  if (ran) return ran;
  return reached === null ? { kind: "idle" } : { kind: "idle", why: reached };
}

async function runTaken(deps: LoopDeps, taken: TakenTask, waitWhenHeld = false): Promise<RunEnd> {
  try {
    return await runTakenInner(deps, taken, waitWhenHeld);
  } finally {
    // Whatever the end, the Brain's counts are folded once: one cheap call (0 when another fold holds the lock).
    await compactAfterTask({ data: deps.data, log: deps.log, brainId: taken.brainId });
  }
}

/** How long a run held back by its Brain's switch waits before the loop may take it again. */
export const HELD_WAIT_SECONDS = LATER_SECONDS.min;
/** Review L1, finding 2: why a run ends when its loop process stops, and the handover its task is queued with. */
export const STOPPING_WORDS = "the loop was stopped";
export const STOPPING_HANDOVER =
  "Waiting: the loop was stopped while it ran. The loop takes it again.";
/** The handover of a task that waits while its Brain holds level 3 back. */
export const HELD_HANDOVER =
  "Waiting: this Brain holds level 3 text back. The loop takes it again when the switch is off.";

/**
 * "waitWhenHeld": a model call its Brain holds back (level 3) stops the run and the task is queued again, to wait for
 * the switch to go off (the loop does not take it meanwhile, takeTask). Without it (a named task), the handler gets
 * the refusal as an answer, as any failed call.
 */
async function runTakenInner(
  deps: LoopDeps,
  taken: TakenTask,
  waitWhenHeld: boolean,
): Promise<RunEnd> {
  const { data, clock, log } = deps;
  const { card: row, ...rest } = taken;
  // What the tools read is fixed here, once. The handler gets its own frozen copies, so nothing
  // it does to them can point a tool at another Brain, another task or a wider card.
  const task: LoopTask = frozen(rest);
  const taskId = task.id;
  const worker = task.worker;
  const brainOfTask = task.brainId;
  const own = Object.freeze({ id: taskId, attempts: task.attempts });
  const cut = (text: string) => text.slice(0, 500);

  const note = (
    verb: string,
    state: NewStep["state"],
    error: string | null,
    version: number | null,
    reason: ReasonCode | null = null,
    target: string | null = null,
  ) =>
    data.writeStep({
      taskId: task.id,
      worker: task.worker,
      workerVersion: version,
      kind: "note",
      verb,
      target,
      state,
      model: null,
      tokensIn: null,
      tokensOut: null,
      tokensCacheRead: null,
      tokensCacheWrite: null,
      tokensCacheWrite1h: null,
      costUsd: "0",
      ms: null,
      error: error === null ? null : cut(error),
      message: null,
      at: clock.now(),
      ...(reason ? { reason } : {}),
    });

  /**
   * Review R2, finding 9: the file a failed end is about, by its name, so the line in Sorunlar names it: the task's
   * record_id, read in its Brain. Null when the task has no file or its name cannot be read (the end goes on).
   */
  const fileOfTask = async (): Promise<string | null> => {
    const recordId = String(task.input.record_id ?? "");
    if (!task.brainId || !ID.test(recordId)) return null;
    try {
      const title = (await data.recordInfo(task.brainId, recordId))?.title?.trim();
      return title ? title : null;
    } catch (cause) {
      log(`task ${task.id}: the file of its end could not be read: ${String(cause)}`);
      return null;
    }
  };

  // The card the run uses is the row, not the file: the record service and A2 read the row too.
  let card: LoopCard;
  try {
    card = frozen(readLoopCard(task.worker, row.card, row.n));
    if (card.seconds === null) throw new Error("it has no budget.seconds, so a run has no end");
  } catch (cause) {
    const why = `card ${row.n} of ${task.worker} cannot be run: ${String((cause as Error).message ?? cause)}`;
    await note("failed", "failed", why, row.n);
    await data.endRun(own, "failed", why);
    return { state: "failed", why, task: task.id, followUps: [] };
  }
  if (card.tools.includes("search_web") && !deps.web) {
    const why = `card ${row.n} of ${task.worker} lists the tool search_web, and this loop has no search set up (no web settings)`;
    await note("failed", "failed", why, row.n);
    await data.endRun(own, "failed", why);
    return { state: "failed", why, task: task.id, followUps: [] };
  }
  const handler = deps.handlers[task.worker] as Handler;
  // A handler that has a giveUp (the grader) is told when its task ended failed or stopped, so work held
  // for its result is released and not left held for good. Its own failure is logged, never thrown.
  const giveUp = async (
    why: string,
    stopped: StopRun["why"] | null = null,
    lasting = stopped === null,
  ) => {
    const hook = (handler as Handler & { giveUp?: GiveUp }).giveUp;
    if (!hook) return;
    try {
      await hook(task, why, { data, stopped, lasting });
    } catch (cause) {
      log(`task ${task.id}: the give-up of ${task.worker} failed: ${String(cause)}`);
    }
  };
  const seconds = card.seconds as number;
  const version = card.version;
  const job = card.job;
  const jobs: readonly RoutingJob[] = job === null ? [] : [job, ...card.moreJobs];
  const budgetUsd = card.budgetUsd;
  const keepMessages = card.keepMessages;
  const writes: readonly string[] = [...card.writes];
  if (!(await data.keepLease(own, seconds + LEASE_MARGIN_SECONDS))) {
    return {
      state: "lost",
      why: "the task was taken by another runner",
      task: task.id,
      followUps: [],
    };
  }
  // A3.1: a step of a runner team. Taken again after its gate was answered, it goes on from the gate and its work
  // does not run again.
  const place = await teamPlace(deps, task);
  if (place !== null) {
    const resumed = await resumeAtGate(deps, task, own, card, place);
    if (resumed !== null) {
      if (resumed.state === "lost")
        return { state: "lost", why: resumed.why, task: taskId, followUps: [] };
      return { ...resumed, state: resumed.state, task: taskId };
    }
  }

  let stop: StopRun | null = null;
  const abort = new AbortController();
  let stopped: (s: StopRun) => void = () => {};
  const stopping = new Promise<StopRun>((done) => {
    stopped = done;
  });
  const stopWith = (s: StopRun): StopRun => {
    if (!stop) {
      stop = s;
      abort.abort(s);
      stopped(s);
    }
    return stop;
  };
  const timer = setTimeout(
    () => stopWith(new StopRun("seconds", `the card's ${seconds} seconds ran out`)),
    seconds * 1000,
  );
  // Review L1, finding 2: the loop process stops. The run ends now and its task is given back, not burned.
  const onStopping = () => stopWith(new StopRun("stopping", STOPPING_WORDS));
  if (deps.stopping?.aborted) onStopping();
  else deps.stopping?.addEventListener("abort", onStopping, { once: true });

  const onWay = new Set<Promise<unknown>>();
  const track = <T>(p: Promise<T>): Promise<T> => {
    onWay.add(p);
    p.then(
      () => onWay.delete(p),
      () => onWay.delete(p),
    );
    return p;
  };
  let errors = 0;
  /** Task R2: the last model call's failure in this run (null: it answered), as tools.failure() tells it. */
  let lastFailure: CallFailure | null = null;
  const counted = (failed: boolean) => {
    errors = failed ? errors + 1 : 0;
    if (errors >= ERRORS_IN_A_ROW) {
      throw stopWith(new StopRun("errors", `${ERRORS_IN_A_ROW} errors in a row`));
    }
  };
  /** Before each tool: not stopped, and still this runner's task. */
  const ready = async () => {
    if (stop) throw stop;
    if (!(await data.stillOurs(own))) {
      throw stopWith(new StopRun("lost", "the task is no longer this runner's"));
    }
  };

  // The task's round, found once for the whole run and passed down to every priced call. A task with
  // no parent that is not a round's root is in no round: it pays no query for it.
  const mayBeInRound =
    task.parentId !== null || (task.worker === ROUND_WORKER && task.kind === ROUND_KIND);
  let roundOfRun: Promise<RoundRoot | null> | null = null;
  const roundOfTask = (): Promise<RoundRoot | null> => {
    if (!mayBeInRound) return Promise.resolve(null);
    roundOfRun ??= data.roundOf(taskId);
    return roundOfRun;
  };

  // A1.2: the job's notes, read once a run (the first call that needs them), so every call of the run carries the same
  // ones. A call at the batch door carries only the notes written before the step was made: it is built again in a
  // later run to take its reply, and must be the same then (model/index.ts compares the request's hash). A failed read
  // is tried again on the next call.
  const notesRead = new Map<boolean, Promise<readonly string[]>>();
  const notesOfRun = (madeBefore = false): Promise<readonly string[]> => {
    let read = notesRead.get(madeBefore);
    if (!read) {
      read = data.jobs.notesOfStep(taskId, madeBefore).then((n) => Object.freeze([...n]));
      read.catch(() => notesRead.delete(madeBefore));
      notesRead.set(madeBefore, read);
    }
    return read;
  };

  /** CA4: one ask at the batch door (send) or a look there (no send); its answer is checked as ask's is. */
  async function atTheDoor(
    input: Omit<Ask, "job" | "task">,
    send: boolean,
  ): Promise<Answer | Queued | null> {
    await ready();
    if (job === null) throw new Error(`the card of ${worker} names no job: it calls no model`);
    const round = await track(roundOfTask());
    const asked: Ask = {
      ...input,
      messages: withNotes(input.messages, await track(notesOfRun(true))),
      job,
      task: { id: taskId, brainId: brainOfTask, worker, round, attempts: own.attempts },
    };
    const answer = await track(send ? model.askInBatch(asked) : model.fromBatch(asked));
    if (answer === null || "queued" in answer) return answer;
    // The answer may have waited at the door: the task must still be this runner's before it is used.
    await ready();
    lastFailure = answer.ok ? null : failureOf(answer);
    if (!answer.ok) {
      if (answer.why === "cap") throw stopWith(new StopRun("budget", answer.reason, answer.cap));
      if (answer.why === "no_route" || answer.why === "no_price") {
        throw stopWith(new StopRun("refused", answer.reason));
      }
      if (answer.why === "task_not_running") throw stopWith(new StopRun("ended", answer.reason));
      if (answer.why === "held_back" && answer.level3 && waitWhenHeld) {
        throw stopWith(new StopRun("held", answer.reason));
      }
    }
    counted(!answer.ok);
    return answer;
  }

  const cards: Cards = {
    get: async (w) => (w === worker ? { worker, version, budgetUsd, keepMessages } : null),
  };
  const model = createModel({
    data,
    provider: deps.provider,
    cards,
    clock,
    log,
    ...(deps.stepRetryMs ? { stepRetryMs: deps.stepRetryMs } : {}),
    // The price of the search tool that runs at the provider, when searches can be made here.
    ...(deps.web ? { toolPrices: toolPricesOf(deps.web.config) } : {}),
    // Second look at L1, finding 1: when the loop stops after its grace, a call on its way is cut and costed at its
    // hold (it may have been billed), never left for the sweep to set to 0.
    ...(deps.stopping ? { signal: deps.stopping } : {}),
    // Where a Brain's month turns (config/packages.yaml, month_time_zone).
    ...(deps.monthZone ? { monthZone: deps.monthZone } : {}),
    ...(deps.teamFirsts ? { teamFirsts: deps.teamFirsts } : {}),
    ...(deps.totalNeeded ? { totalNeeded: true } : {}),
    ...(deps.batchLane ? { lane: deps.batchLane } : {}),
  });
  // With no meaning server the rewrites would be paid for and never searched: they are off.
  const asked = deps.search ?? PLAIN_SEARCH;
  const searchConfig: SearchConfig = deps.meaning
    ? asked
    : { ...asked, rewrites: false, rewriteWords: false, madeUpAnswer: false };
  const meaning = deps.meaning
    ? createMeaning({ data, provider: deps.meaning, cards, clock, log })
    : null;
  const stepOf = (input: StepInput, more: Partial<NewStep> = {}): NewStep => ({
    taskId,
    worker,
    workerVersion: version,
    kind: input.kind ?? "tool",
    verb: input.verb,
    target: input.target ?? null,
    state: (input.state ?? "ok") as NewStep["state"],
    model: null,
    tokensIn: null,
    tokensOut: null,
    tokensCacheRead: null,
    tokensCacheWrite: null,
    tokensCacheWrite1h: null,
    costUsd: input.costUsd ?? "0",
    ms: input.ms ?? null,
    error: input.error ? cut(input.error) : null,
    message: input.message ?? null,
    at: clock.now(),
    ...(input.reason ? { reason: input.reason } : {}),
    ...more,
  });
  const brainId = (): string => {
    if (!brainOfTask) throw new Error("this task has no Brain");
    return brainOfTask;
  };

  // C2.4: the fence of a customer's question. Read once, from the answer row (never from the task's input): who asked,
  // and for a customer the areas they see. Every read of the Answerer below goes through it: the view keeps only their
  // areas (no H, no F), and no source we made (data/face.ts, OUR_ORIGINS) reaches the model, a note or a sentence. For
  // us (and the exam, the measure: no one asked) it changes nothing.
  let asker: Promise<{ sections: string[] } | null> | null = null;
  const customerAsker = () => {
    asker ??= data.customerAskerOf(brainId(), taskId);
    return asker;
  };
  // Contract line F5.7: the fence of a prospect's question through a share link. Read once, from the answer row (its
  // link_id, which only share_ask() writes), never from the task's input: the view keeps level 2 at most, only the areas
  // the link shows, and the link, so every reader narrows to what that link's guest reads (data/answer.ts,
  // data/passages.ts, data/links.ts). A guest's question also has no earlier turn, no paper links, no owner tag, no
  // first lines of another passage, and writes no gap.
  let guestRead: Promise<{ link: string; sections: string[] } | null> | null = null;
  const guestAsker = () => {
    guestRead ??= data.guestAskerOf(brainId(), taskId);
    return guestRead;
  };
  const fenced = async (view: AskerView): Promise<AskerView> => {
    const theirs = await customerAsker();
    const guest = await guestAsker();
    let out: AskerView = { level: view.level, sections: view.sections };
    if (theirs !== null) {
      out = { level: out.level, sections: out.sections.filter((s) => theirs.sections.includes(s)) };
    }
    if (guest !== null) {
      // The task's input names the same link, or the task is not what the row says it is.
      if (view.link != null && view.link !== guest.link) {
        throw new Error("the task's input names another share link than its answer row");
      }
      return {
        level: Math.min(out.level, SHARE_LINK_MAX_SENSITIVITY),
        sections: out.sections.filter((s) => guest.sections.includes(s)),
        link: guest.link,
      };
    }
    if (view.link != null)
      throw new Error("the task's input names a share link its answer row does not");
    return out;
  };
  /** The items whose source we made, gone; only for a customer's question. */
  const notOurs = async <T>(
    items: T[],
    of: (item: T) => { records?: (string | null)[]; passages?: (string | null)[] },
  ): Promise<T[]> => {
    if (items.length === 0 || (await customerAsker()) === null) return items;
    const ids = (list: (string | null)[] | undefined) =>
      (list ?? []).filter((x): x is string => typeof x === "string");
    const parts = items.map(of);
    const ours = await data.madeByUs(brainId(), {
      records: parts.flatMap((p) => ids(p.records)),
      passages: parts.flatMap((p) => ids(p.passages)),
    });
    if (ours.size === 0) return items;
    return items.filter((_, i) => {
      const p = parts[i] ?? {};
      return ![...ids(p.records), ...ids(p.passages)].some((id) => ours.has(id));
    });
  };

  const reading = readingTools({ data, brainId, own, dryRun: task.dryRun, ready, track });
  const round = roundTools({ data, taskId, brainId, ready });
  // The searcher is built on this task's own wrapper: its searches count in the card's cap and
  // the round's cap, in one step each (src/search/index.ts).
  const searcher =
    deps.web && card.tools.includes("search_web")
      ? createSearcher({
          data,
          model,
          config: deps.web.config,
          serperKey: deps.web.serperKey,
          clock,
          log,
          files: deps.web.files,
        })
      : null;
  const web: WebTools | undefined = searcher
    ? {
        async search(input) {
          await ready();
          const answer = await track(
            searcher.search({
              task: { id: taskId, brainId: brainOfTask, worker, round: await track(roundOfTask()) },
              query: input.query,
              ...(input.options ? { options: input.options } : {}),
            }),
          );
          if (!answer.ok) {
            if (answer.why === "cap")
              throw stopWith(new StopRun("budget", answer.reason, answer.cap));
            if (answer.why === "no_route" || answer.why === "no_price") {
              throw stopWith(new StopRun("refused", answer.reason));
            }
            if (answer.why === "task_not_running") {
              throw stopWith(new StopRun("ended", answer.reason));
            }
            // A search its Brain holds back (level 3) waits like a held model call: never an error.
            if (answer.why === "held_back" && answer.level3 && waitWhenHeld) {
              throw stopWith(new StopRun("held", answer.reason));
            }
          }
          counted(!answer.ok);
          return answer;
        },
        async queueAddresses(addresses, options) {
          await ready();
          if (task.dryRun) {
            return {
              queued: [],
              skipped: addresses.map((url) => ({ url, reason: "dry_run" as const })),
              knownRecords: [],
            };
          }
          const root = await track(roundOfTask());
          const done = await track(
            searcher.queueAddresses({
              brainId: brainId(),
              taskId,
              ...(root ? { rootId: root.id } : {}),
              addresses,
              ...(options?.passagesOnly === true ? { passagesOnly: true } : {}),
            }),
          );
          counted(false);
          return done;
        },
        async pageOf(recordId, maxBytes) {
          await ready();
          const files = deps.web?.files;
          const page = await track(data.roundPage(brainId(), recordId));
          if (page === null || page.state === "received") return page === null ? null : undefined;
          // Only a raw copy of this Brain's own (brains/<id>/raw/...) is read back, whatever the column says.
          if (
            page.storageKey === null ||
            files?.read === undefined ||
            !page.storageKey.startsWith(`brains/${brainId()}/raw/`)
          )
            return null;
          const bytes = await track(files.read(page.storageKey, maxBytes));
          return bytes === null ? null : decodePage(bytes);
        },
      }
    : undefined;
  const tools: Tools = {
    signal: abort.signal,
    search: searchConfig,
    now: () => clock.now(),
    ...(web ? { web } : {}),
    async ask(input) {
      await ready();
      if (job === null) throw new Error(`the card of ${worker} names no job: it calls no model`);
      const asked = input.job ?? job;
      if (!jobs.includes(asked)) {
        throw new Error(
          `the card of ${worker} may not ask for the job "${asked}": its jobs are ${jobs.join(", ")}`,
        );
      }
      const round = await track(roundOfTask());
      const answer = await track(
        model.ask({
          ...input,
          messages: withNotes(input.messages, await track(notesOfRun())),
          job: asked,
          task: { id: taskId, brainId: brainOfTask, worker, round },
        }),
      );
      lastFailure = answer.ok ? null : failureOf(answer);
      if (!answer.ok) {
        if (answer.why === "cap") throw stopWith(new StopRun("budget", answer.reason, answer.cap));
        if (answer.why === "no_route" || answer.why === "no_price") {
          throw stopWith(new StopRun("refused", answer.reason));
        }
        if (answer.why === "task_not_running") throw stopWith(new StopRun("ended", answer.reason));
        if (answer.why === "held_back" && answer.level3 && waitWhenHeld) {
          throw stopWith(new StopRun("held", answer.reason));
        }
      }
      counted(!answer.ok);
      return answer;
    },
    askInBatch: (input) => atTheDoor(input, true) as Promise<Answer | Queued>,
    fromBatch: (input) => atTheDoor(input, false),
    async batchWaiting() {
      if (!deps.batchLane) return false;
      await ready();
      return track(data.modelBatch.anyFor(taskId));
    },
    async step(input) {
      await ready();
      const written = await track(data.writeStep(stepOf(input)));
      // A note records what happened; it is not a tool error (worker.md: "three tool errors in a row"). The Sorter's
      // note on a call that can never pass would otherwise count that one failure twice (second review R2, 1).
      counted(input.state === "failed" && input.kind !== "note");
      return written;
    },
    brain: {
      reading,
      round,
      async passages(recordId) {
        await ready();
        return data.passagesOf(brainId(), recordId);
      },
      async writeClaims(claims) {
        await ready();
        const free: readonly string[] = CLAIM_KINDS_WITHOUT_PASSAGE;
        const refused: { index: number; why: string }[] = [];
        const passing: WorkerClaim[] = [];
        claims.forEach((c, index) => {
          const problems = claimProblems({
            kind: c.kind,
            origin: "worker",
            about_id: c.aboutId ?? null,
            to_id: c.toId ?? null,
            relation: c.relation ?? null,
            passage_id: c.passageId ?? null,
            record_id: c.recordId ?? null,
            true_from: c.trueFrom ?? null,
            true_to: null,
            seen_by: "us",
            quote: c.quote ?? null,
          });
          if (!writes.includes(c.kind)) problems.unshift(`the card does not write a ${c.kind}`);
          if (!free.includes(c.kind) && !c.passageId) problems.push("no passage");
          if (c.passageId && !c.quote) problems.push("no exact quote");
          // A placeholder still in a fact after the put-back was never ours to send: refused.
          if ([c.body, c.short, c.quote].some((t) => t && new RegExp(PII_PLACEHOLDER).test(t))) {
            problems.push("placeholder");
          }
          if (problems.length > 0) refused.push({ index, why: problems.join(" ") });
          else passing.push(c);
        });
        const said = refused.length > 0 ? `${refused.length} refused` : null;
        if (task.dryRun) {
          const step = await track(
            data.writeStep(
              stepOf({
                kind: "action",
                verb: "wrote",
                state: "skipped",
                error: `dry run: ${passing.length} claims passed the checks and were not written${said ? `; ${said}` : ""}`,
              }),
            ),
          );
          return { ids: [], passed: passing.length, refused, step };
        }
        const done = await track(
          data.writeClaims(
            brainId(),
            { taskId, worker, version, attempts: own.attempts },
            passing,
            stepOf({ kind: "action", verb: "wrote", error: said }),
          ),
        );
        return { ids: done.ids, passed: passing.length, refused, step: done.step };
      },
      answers: {
        async find(view, search) {
          await ready();
          if (job !== "answer") throw new Error(`the card of ${worker} is not an answer card`);
          // A fact is never sent to the model (answerer.ts); its area is still theirs only.
          return data.findFacts(brainId(), await fenced(view), {
            mix: searchConfig.facts,
            ...search,
          });
        },
        async findPassages(view, search) {
          await ready();
          if (job !== "answer") throw new Error(`the card of ${worker} is not an answer card`);
          const found = await data.findPassages(brainId(), await fenced(view), {
            mix: searchConfig.passages,
            ...search,
            ...(search.owner
              ? { owner: { question: search.owner.question, b: searchConfig.ownerLift } }
              : {}),
            ...timeArgOf(search.time, searchConfig.timeLift),
          });
          const passages = await notOurs(found.passages, (p) => ({ records: [p.recordId] }));
          return passages === found.passages ? found : { ...found, passages };
        },
        async meaningOf(texts) {
          // Any card may ask: the Answerer for an answer, the measurer for a test question. It is one step at price 0.
          await ready();
          if (!meaning) return { why: "off" };
          const got = await meaning.embed({
            task: { id: taskId, brainId: brainId(), worker },
            target: "meaning:question",
            texts: (Array.isArray(texts) ? texts : [texts]).map((t) => t.slice(0, 4000)),
            onRefusal: "carry_on",
          });
          if (!got.ok) return { why: `${got.why}: ${got.reason}` };
          const vectors = got.vectors.map(vectorText);
          return { vector: vectors[0] ?? "", vectors };
        },
        async factsOfPassages(passageIds) {
          await ready();
          if (job !== "answer") throw new Error(`the card of ${worker} is not an answer card`);
          return data.factsOfPassages(brainId(), passageIds, (await guestAsker())?.link ?? null);
        },
        async retiredQuotes(passageIds, endDates) {
          await ready();
          if (job !== "answer") throw new Error(`the card of ${worker} is not an answer card`);
          // Contract line F5.7: not narrowed here. The ids come from the fenced packet only (the passages the readers
          // above gave for this view, link and all), and the quotes are compared in code, never sent or stored.
          return data.retiredQuotes(brainId(), passageIds, endDates === true);
        },
        async replacedFacts(view, passageIds) {
          await ready();
          if (job !== "answer") throw new Error(`the card of ${worker} is not an answer card`);
          const pairs = await data.replacedFacts(brainId(), await fenced(view), passageIds);
          return notOurs(pairs, (r) => ({ passages: [r.oldPassageId, r.newPassageId] }));
        },
        async tablePieces(view, passageIds, cap) {
          await ready();
          if (job !== "answer") throw new Error(`the card of ${worker} is not an answer card`);
          const pieces = await data.tablePieces(brainId(), await fenced(view), passageIds, cap);
          return notOurs(pieces, (p) => ({ records: [p.recordId] }));
        },
        async neighbours(view, passageIds) {
          await ready();
          if (job !== "answer") throw new Error(`the card of ${worker} is not an answer card`);
          const next = await data.passageNeighbours(brainId(), await fenced(view), passageIds);
          return notOurs(next, (n) => ({ records: [n.passage.recordId] }));
        },
        async ownerTagOfPassages(passageIds) {
          await ready();
          if (job !== "answer") throw new Error(`the card of ${worker} is not an answer card`);
          // Contract line F5.7: a tag reads the record's issuer and the Brain's own names; a guest's answer has none.
          if ((await guestAsker()) !== null) return new Map();
          return data.ownerTags(brainId(), passageIds);
        },
        async headerOfPassages(passageIds) {
          await ready();
          if (job !== "answer") throw new Error(`the card of ${worker} is not an answer card`);
          // Contract line F5.7: not narrowed here. The ids come from the fenced packet only, and a header is the
          // passage's own heading (its context), which the guest account may read of those passages.
          const rows = await data.passagesForLine(brainId(), {
            after: null,
            limit: passageIds.length,
            recordIds: null,
            ids: passageIds,
          });
          return new Map(
            rows.map((r) => [r.id, r.context ? (r.context.split(" > ").at(-1) ?? null) : null]),
          );
        },
        async lineOfPassages(passageIds) {
          await ready();
          if (job !== "answer") throw new Error(`the card of ${worker} is not an answer card`);
          // Contract line F5.7: the ids come from the fenced packet only. The line may take its title from the
          // record's first passage, which a guest may not read: a guest's line is made from the passage's own title and
          // headings only.
          const guest = (await guestAsker()) !== null;
          const rows = await data.passagesForLine(brainId(), {
            after: null,
            limit: passageIds.length,
            recordIds: null,
            ids: passageIds,
          });
          return new Map(
            rows.map((r) => [
              r.id,
              passageLine({
                title: r.title,
                context: r.context,
                firstBody: guest ? null : r.firstBody,
                docDate: r.docDate,
                dateBasis: r.dateBasis,
              }),
            ]),
          );
        },
        async linksSeenBy(view, recordIds) {
          await ready();
          if (job !== "answer") throw new Error(`the card of ${worker} is not an answer card`);
          const links = await data.linksSeenBy(brainId(), await fenced(view), recordIds);
          return notOurs(links, (l) => ({
            records: [l.oldRecordId, l.newRecordId],
            passages: [l.proofPassageId],
          }));
        },
        async extraPassages(view, by) {
          await ready();
          if (job !== "answer") throw new Error(`the card of ${worker} is not an answer card`);
          const extras = await data.extraPassages(brainId(), await fenced(view), by);
          return notOurs(extras, (p) => ({ records: [p.recordId] }));
        },
        async question(answerId) {
          await ready();
          if (job !== "answer") throw new Error(`the card of ${worker} is not an answer card`);
          const q = await data.questionOf(brainId(), taskId, answerId);
          if (q === null) throw new Error("the task's answer row is not there");
          return q;
        },
        async earlier(answerId, asked, view) {
          await ready();
          if (job !== "answer") throw new Error(`the card of ${worker} is not an answer card`);
          const seen = await fenced(view);
          // Contract line F5.7: a guest's question is one turn alone (earlierTurnOf answers null for a link too).
          if (seen.link) return null;
          return data.earlierTurnOf(brainId(), taskId, answerId, asked, seen);
        },
        async write(answerId, said, given) {
          await ready();
          if (job !== "answer") throw new Error(`the card of ${worker} is not an answer card`);
          // Contract line F5.7: a guest's question writes no gap into the Brain, and keeps only the Known sentences that
          // name a fact the link reads (factsOfPassages above is fenced to share_claims_of). A sentence that names none
          // rests on passage text alone, which the share page never shows: it is dropped before it is stored, and the
          // rest are numbered again. share_answer() checks the same again when the guest reads it.
          const guest = (await guestAsker()) !== null;
          const { answer, packet } = guest
            ? guestOnly(said, given)
            : { answer: said, packet: given };
          const gap = packet.gap !== null;
          if (gap && !writes.includes("gap")) {
            throw new Error(`the card of ${worker} does not write a gap`);
          }
          const done = await track(
            data.writeAnswer(
              brainId(),
              { taskId, worker, version, attempts: own.attempts, answerId },
              answer,
              task.dryRun ? { ...packet, gap: null } : packet,
              stepOf({
                kind: "action",
                verb: "answered",
                state: "ok",
                error: task.dryRun && gap ? "dry run: the gap was not written" : null,
              }),
            ),
          );
          return done;
        },
      },
      async drafts(recordId) {
        await ready();
        if (job !== "check") throw new Error(`the card of ${worker} is not a check card`);
        return data.draftsOf(brainId(), recordId);
      },
      async writeVerdicts(verdicts) {
        await ready();
        if (job !== "check") throw new Error(`the card of ${worker} is not a check card`);
        if (task.dryRun) {
          await track(
            data.writeStep(
              stepOf({
                kind: "action",
                verb: "checked",
                state: "skipped",
                error: `dry run: ${verdicts.length} verdicts were not written`,
              }),
            ),
          );
          return [];
        }
        const done = await track(
          data.writeVerdicts(
            brainId(),
            { taskId, worker, version, attempts: own.attempts, at: clock.now() },
            verdicts,
            stepOf({ kind: "action", verb: "checked" }),
          ),
        );
        return done.results;
      },
      async checkedElsewhere(recordId, names, noThing) {
        await ready();
        if (job !== "check") throw new Error(`the card of ${worker} is not a check card`);
        return data.checkedElsewhere(brainId(), recordId, names, noThing);
      },
      async companyThings() {
        await ready();
        if (job !== "check") throw new Error(`the card of ${worker} is not a check card`);
        return data.companyThings(brainId());
      },
      async foldTwins(input) {
        await ready();
        if (job !== "check") throw new Error(`the card of ${worker} is not a check card`);
        if (input.repeats.length === 0 && input.moves.length === 0)
          return { moved: [], retired: [] };
        if (task.dryRun) {
          await track(
            data.writeStep(
              stepOf({
                kind: "action",
                verb: "twins_folded",
                state: "skipped",
                error: `dry run: ${input.moves.length} move(s) and ${input.repeats.length} repeat(s) were not written`,
              }),
            ),
          );
          return { moved: [], retired: [] };
        }
        const done = await track(
          data.foldTwins(
            brainId(),
            { taskId, attempts: own.attempts },
            input,
            stepOf({ kind: "action", verb: "twins_folded" }),
          ),
        );
        return done;
      },
      async writeEndDates(recordId) {
        await ready();
        if (job !== "check") throw new Error(`the card of ${worker} is not a check card`);
        if (task.dryRun) return { noted: 0, applied: 0 };
        const done = await track(
          data.writeEndDates(
            brainId(),
            { taskId, attempts: own.attempts },
            recordId,
            stepOf({ kind: "action", verb: "end_dates_applied" }),
          ),
        );
        return { noted: done.noted, applied: done.applied };
      },
    },
    stepsBefore: () => data.stepsOfTask(taskId),
    answers: () => data.jobs.answers(taskId),
    notes: () => notesOfRun(),
    failure: () => lastFailure,
  };

  /**
   * Task R2: the run waits for the model: one wait note, then queued again, each wait about twice the last, with a
   * spread (modelWaitSeconds). The count is the task's own notes, so it survives a restart. An error that is not
   * known is tried at most failure.tries times: then the task ends failed with "other" and the error's class name.
   */
  const waitForModel = async (handover: string, failure: CallFailure): Promise<RunEnd> => {
    const target = failure.tries === undefined ? MODEL_WAIT_TARGET : MODEL_RETRY_TARGET;
    const before = (await data.stepsOfTask(taskId)).filter(
      (st) => st.kind === "note" && st.target === target,
    ).length;
    if (failure.tries !== undefined && before + 1 >= failure.tries) {
      return await endFailed(
        handover,
        {
          reason: "other",
          why: `${failure.name ?? "an error that is not known"}: the call failed ${before + 1} times with an error that is not known`,
        },
        [],
        true,
      );
    }
    const seconds = modelWaitSeconds(before);
    if (!(await data.endLater(own, seconds, handover, "one"))) {
      return {
        state: "lost",
        why: "the task is no longer this runner's",
        task: taskId,
        followUps: [],
      };
    }
    try {
      // A wait note as the loop writes one (A3): the screen says "Sırada: model bekleniyor". Never "working".
      await data.writeStep({
        ...stepOf({ kind: "note", verb: "skipped", state: "skipped", target }),
        workerVersion: null,
        error: `${MODEL_WAIT_WORDS} (${failure.words}, in ${seconds} s)`,
        reason: failure.code === "held_back" ? "held_back" : "model_down",
      });
    } catch (cause) {
      log(`task ${taskId}: the wait note could not be written: ${String(cause)}`);
    }
    log(`task ${taskId}: waits ${seconds} s for the model (${failure.code}: ${failure.words})`);
    return {
      state: "done",
      why: handover,
      task: taskId,
      followUps: [],
      // A Brain's own level 3 switch is not the provider: it does not slow the loop.
      ...(failure.code === "held_back"
        ? {}
        : failure.ours
          ? { ownWait: failure.words }
          : { modelWait: failure.code }),
    };
  };
  /** Task R2: the run ends failed with its reason: the events first (what was done goes on), then the end. */
  const endFailed = async (
    handover: string,
    failed: { reason: ReasonCode; why: string },
    events: NonNullable<HandlerResult["raise"]>,
    lasting: boolean,
  ): Promise<RunEnd> => {
    const followUps =
      task.dryRun || events.length === 0 ? [] : await raise(deps, task, frozen(events));
    const why = `Failed: ${failed.why}. ${handover}`;
    await note("failed", "failed", failed.why, version, failed.reason, await fileOfTask());
    if (!(await data.endRun(own, "failed", why))) {
      return {
        state: "lost",
        why: "the task is no longer this runner's",
        task: taskId,
        followUps: [],
      };
    }
    await giveUp(why, null, lasting);
    return { state: "failed", why, task: taskId, followUps };
  };

  const beat = await startBeat({ data, worker: task.worker, taskId: task.id, target: null, log });
  let result: HandlerResult | null = null;
  let thrown: unknown = null;
  try {
    const ran = handler(frozen(task), frozen(card), Object.freeze({ ...tools }));
    ran.catch(() => {}); // a handler that throws after a stop is not an unhandled rejection
    const first = await Promise.race([ran.then((r) => ({ r })), stopping.then((s) => ({ s }))]);
    if ("r" in first) result = first.r;
  } catch (cause) {
    thrown = cause;
  } finally {
    clearTimeout(timer);
    deps.stopping?.removeEventListener("abort", onStopping);
  }

  try {
    // Calls on their way write their steps before the run ends, so their holds go the usual way.
    if (onWay.size > 0) {
      let late: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        Promise.allSettled([...onWay]),
        new Promise((done) => {
          late = setTimeout(done, deps.settleMs ?? SETTLE_MS);
        }),
      ]);
      clearTimeout(late);
    }
    const s = stop as StopRun | null;
    if (s?.why === "lost" || (thrown instanceof StopRun && thrown.why === "lost")) {
      log(`task ${task.id}: ${s?.message ?? "lost"}; nothing more is written`);
      return { state: "lost", why: s?.message ?? "lost", task: task.id, followUps: [] };
    }
    // Held back by the Brain's switch: the task waits, queued again, untouched otherwise. The held step is written.
    if (s?.why === "held") {
      if (await data.endLater(own, HELD_WAIT_SECONDS, HELD_HANDOVER)) {
        log(`task ${task.id}: waits, its Brain holds level 3 text back`);
        return { state: "done", why: HELD_HANDOVER, task: task.id, followUps: [] };
      }
      return {
        state: "lost",
        why: "the task is no longer this runner's",
        task: task.id,
        followUps: [],
      };
    }
    // Review L1, finding 2: the loop process stopped. The calls on their way have written their steps above (their
    // holds settled as for any stop); the task is queued again at once, with no lease, and this take given back, so a
    // host that stops the process burns no attempt (MAX_TAKES).
    if (s?.why === "stopping") {
      // Second look at L1, finding 1: the stop cut every call on its way (ModelDeps.signal). Each has written its
      // step, at its hold when it was sent, before the task is given back: never past the settle above.
      await model.ended();
      if (await data.endLater(own, 0, STOPPING_HANDOVER, "one")) {
        log(`task ${task.id}: given back, the loop is stopping`);
        return { state: "done", why: STOPPING_HANDOVER, task: task.id, followUps: [] };
      }
      return {
        state: "lost",
        why: "the task is no longer this runner's",
        task: task.id,
        followUps: [],
      };
    }
    // Task R2: a task the loop took, stopped by errors in a row or failed by its code right after a model call that
    // failed for a reason that can pass (the provider down, a rate limit, a timeout, no key): it waits for the
    // model and is taken again, never stopped for good. Every task can run twice safely.
    const last = tools.failure();
    if (
      waitWhenHeld &&
      last?.passing === true &&
      (s?.why === "errors" || (s === null && thrown !== null))
    ) {
      return await waitForModel(`Waiting: ${last.words}. The loop takes it again.`, last);
    }
    // A1.1: a cap a person can raise put the step to wait for them (data/money.ts, refuse). Nothing more stops: the
    // round's other tasks go on or wait on the same card, and nothing is given up. A worker that holds other work for
    // its result (a giveUp: the grader, the Reader, the Düzeltici) stops as before, so nothing stays held for days.
    if (s?.why === "budget") {
      const holdsWork = typeof (handler as Handler & { giveUp?: GiveUp }).giveUp === "function";
      const handover = `Waiting for a person: ${s.message}.`;
      const end = await data.endCapRun(own, handover, holdsWork);
      if (end === "person") {
        log(`task ${task.id}: waits for a person to raise the cap`);
        return { state: "person", why: handover, task: task.id, followUps: [] };
      }
      if (end === "lost") {
        log(`task ${task.id}: answered at once and back in line; this run writes nothing more`);
        return {
          state: "lost",
          why: "the task is no longer this runner's",
          task: task.id,
          followUps: [],
        };
      }
    }
    if (s) {
      const why = `Stopped: ${s.message}.`;
      await note(
        "stopped",
        "skipped",
        s.message,
        card.version,
        s.why === "errors" ? (last?.code ?? "tool_errors") : null,
      );
      const ended = await data.endRun(own, "stopped", why);
      // A round's root that hit a cap: the tasks it queued that have not begun are stopped too, and
      // the reason names the cap that stopped it, not always the round's own.
      if (ended && s.why === "budget") {
        try {
          await data.stopRoundQueued(taskId, `${CAP_WORDS[s.cap ?? ""] ?? "a cap"} was reached`);
        } catch (cause) {
          log(`task ${task.id}: the round's queued tasks could not be stopped: ${String(cause)}`);
        }
      }
      if (!ended)
        return {
          state: "lost",
          why: "the task is no longer this runner's",
          task: task.id,
          followUps: [],
        };
      // For good: out of time, or errors in a row unless the last call failed for a reason that can pass.
      await giveUp(
        why,
        s.why,
        s.why === "seconds" || (s.why === "errors" && last?.passing !== true),
      );
      return { state: "stopped", why, task: task.id, followUps: [] };
    }
    if (thrown !== null || result === null) {
      // Only an Error's own class name leads the text: anything else thrown is "NonError" (pnpm loop:status reads the lead).
      const text =
        thrown instanceof Error
          ? `${thrown.name}: ${thrown.message}`
          : `NonError: ${String(thrown)}`;
      const why = `The worker's code failed: ${text}`;
      // Thread J (10 Dec 2026): the end carries the reason "other", so Geçmiş and Sorunlar say "beklenmeyen bir
      // hata" and not only "olmadı". The text stays in the step's error, which pnpm loop:status sorts into a code.
      await note("failed", "failed", why, card.version, "other", await fileOfTask());
      await data.endRun(own, "failed", why);
      // A named run whose last call failed for a reason that can pass leaves its work as it was.
      await giveUp(why, null, last?.passing !== true);
      return { state: "failed", why, task: task.id, followUps: [] };
    }
    const handover = result.handover;
    // Task R2: work left undone because calls failed. A task the loop took waits for the model; a named task (a
    // command that waits for its answer) ends failed with the reason, and can be asked again.
    if (result.later?.wait !== undefined) {
      const failure = result.later.failure ??
        last ?? {
          passing: true,
          code: "model_down" as const,
          words: "the model did not answer",
        };
      if (waitWhenHeld) return await waitForModel(handover, failure);
      // A named run (a command): failed now, and its file left as it was, to be asked again.
      return await endFailed(handover, { reason: failure.code, why: failure.words }, [], false);
    }
    if (result.failed !== undefined) {
      // A3.1: a runner step's events start nothing, ended done or failed.
      return await endFailed(
        handover,
        result.failed,
        place !== null ? [] : (result.raise ?? []),
        true,
      );
    }
    // A1.1: the step asks a person and waits. Its events first, so no follow-up is lost.
    if (result.wait !== undefined) {
      const shape = askShape(result.wait);
      if (shape !== null) {
        const why = `The worker's code failed: it asked a person in a shape the HQ does not take: ${shape}`;
        await note("failed", "failed", why, card.version, "other");
        await data.endRun(own, "failed", why);
        return { state: "failed", why, task: task.id, followUps: [] };
      }
      const followUps =
        task.dryRun || place !== null ? [] : await raise(deps, task, frozen(result.raise ?? []));
      const asked = await data.jobs.ask({
        taskId,
        attempts: own.attempts,
        ask: frozen(result.wait),
      });
      if (asked === null) {
        return {
          state: "lost",
          why: "the task is no longer this runner's",
          task: task.id,
          followUps: [],
        };
      }
      await note("waits", "ok", null, card.version, null, `queue_item:${asked}`);
      return { state: "person", why: handover, task: task.id, followUps };
    }
    // A run that comes back later is queued again; it raises no event (no follow-up is made).
    if (result.later !== undefined) {
      const seconds = result.later.seconds;
      if (
        !Number.isInteger(seconds) ||
        seconds < LATER_SECONDS.min ||
        seconds > LATER_SECONDS.max
      ) {
        const why = `The worker's code failed: it asked to come back in ${seconds} seconds, and a run may ask for ${LATER_SECONDS.min} to ${LATER_SECONDS.max}`;
        await note("failed", "failed", why, card.version);
        await data.endRun(own, "failed", why);
        return { state: "failed", why, task: task.id, followUps: [] };
      }
      if (await data.endLater(own, seconds, handover)) {
        return { state: "done", why: handover, task: task.id, followUps: [] };
      }
      // Not running any more: the wrapper stopped it in this run (it stays stopped), or it is lost.
      if (!(await data.endRun(own, "done", handover))) {
        return {
          state: "lost",
          why: "the task is no longer this runner's",
          task: task.id,
          followUps: [],
        };
      }
      return { state: "done", why: handover, task: task.id, followUps: [] };
    }
    // A3.1: a step of a runner team goes on by its team's file; its events start nothing.
    if (place !== null) {
      if ((result.raise ?? []).length > 0) {
        log(
          `task ${task.id}: a step of team ${place.team.key} goes on by its file; its events start nothing`,
        );
      }
      const end = await afterTeamStep(deps, task, own, card, place, result, task.dryRun);
      if (end.state === "lost") return { state: "lost", why: end.why, task: taskId, followUps: [] };
      return { ...end, state: end.state, task: taskId };
    }
    const followUps = task.dryRun ? [] : await raise(deps, task, frozen(result.raise ?? []));
    if (!(await data.endRun(own, "done", handover))) {
      return {
        state: "lost",
        why: "the task is no longer this runner's",
        task: task.id,
        followUps: [],
      };
    }
    return { state: "done", why: handover, task: task.id, followUps };
  } finally {
    try {
      await beat.stop();
    } catch (cause) {
      log(
        `the beat of ${task.worker} for task ${task.id} could not be taken away: ${String(cause)}`,
      );
    }
  }
}

/** A1.1: what is wrong with a step's ask, in a few words, or null when the HQ takes it (questionPayload, R10). */
/**
 * Contract line F5.7: the Known sentences a guest's answer may keep: those that name at least one fact (the facts are
 * already fenced to what the link reads). The rest are dropped, the kept ones numbered again from 0, and `used`
 * follows the new numbers. Nothing kept means nothing found. Exported for its own test.
 */
export function guestOnly(
  answer: AnswerWrite,
  packet: AnswerPacket,
): { answer: AnswerWrite; packet: AnswerPacket } {
  const factsOf = (k: unknown): unknown[] => {
    const f = (k as { facts?: unknown } | null)?.facts;
    return Array.isArray(f) ? f : [];
  };
  const renumber = new Map<number, number>();
  const known: unknown[] = [];
  answer.known.forEach((k, i) => {
    if (factsOf(k).length === 0) return;
    const n = (k as { n?: unknown }).n;
    renumber.set(typeof n === "number" ? n : i, known.length);
    known.push({ ...(k as object), n: known.length });
  });
  return {
    answer: { ...answer, known, found: answer.found && known.length > 0 },
    packet: {
      ...packet,
      gap: null,
      used: packet.used.flatMap((u) => {
        const to = renumber.get(u.sentence);
        return to === undefined ? [] : [{ ...u, sentence: to }];
      }),
    },
  };
}

function askShape(ask: PersonAsk): string | null {
  if (ask.reason === "question") {
    const q = questionPayload.safeParse(ask.question);
    return q.success ? null : q.error.issues.map((i) => i.message).join("; ");
  }
  if (ask.reason === "approve") {
    const ok =
      typeof ask.title === "string" &&
      ask.title.trim() !== "" &&
      typeof ask.what === "string" &&
      ask.what.trim() !== "";
    return ok ? null : "an approval needs a title and what it is";
  }
  return "a step asks only a question or an approval";
}

/** Step 7's follow-up tasks. A dry run raises none (call). Answers the new tasks' ids. */
async function raise(deps: LoopDeps, task: LoopTask, events: NonNullable<HandlerResult["raise"]>) {
  const ids: string[] = [];
  for (const e of events) {
    if (!EVENT_NAME.test(e.event) || NOT_RAISED_HERE.has(e.event)) {
      deps.log(`task ${task.id}: "${e.event}" is not an event this loop raises; no task started`);
      continue;
    }
    if (!Object.values(e.input).every((v) => typeof v === "string" && ID.test(v))) {
      deps.log(`task ${task.id}: a follow-up's input holds ids only; no task started`);
      continue;
    }
    const round = await deps.data.startFollowUps({
      parent: { id: task.id, brainId: task.brainId, worker: task.worker, kind: task.kind },
      event: e.event,
      taskInput: e.input,
      month: monthWindow(deps.clock.now()),
      lockWaitMs: deps.lockWaitMs ?? MONTH_LOCK_WAIT_MS,
    });
    if ("kind" in round) {
      deps.log(
        round.kind === "busy"
          ? `task ${task.id}: the month's lock was busy; no follow-up for ${e.event}`
          : `task ${task.id}: no follow-up for ${e.event}: ${round.why}`,
      );
      continue;
    }
    for (const s of round.started) ids.push(s.task);
    for (const n of round.notStarted) {
      deps.log(`task ${task.id}: no follow-up for ${n.worker} (${n.why})`);
    }
  }
  return ids;
}

/** The one line a command says when it stopped taking questions. The command exits 1. */
export const stopLine = (why: string, answered: number, of: number) =>
  why === RUN_CLOSED_WHY
    ? `stopped, the run was closed: ${answered} of ${of} answered`
    : `stopped at the run's cap: ${answered} of ${of} answered`;

/** A1.2: the words that head a job's notes in a model call. */
export const NOTES_HEAD =
  "Notes a person wrote on this job, oldest first, one a line. Follow them where they apply to this step:";
/** A1.2: at most this many characters of notes go on top of a call; the newest are kept. */
export const NOTES_CHARS_MAX = 8_000;

/**
 * A1.2: the job's notes on top of a call's input: one text block before the first message's own content, one note a
 * line (its own line breaks made spaces, so a note never reads as two, or as the head), numbered, oldest first. When
 * they are longer than NOTES_CHARS_MAX together, the oldest are left out and one line says how many. With no notes,
 * the messages as they were. A first message that is not the person's gets a message of its own before it.
 */
export function withNotes(messages: ModelMessage[], notes: readonly string[]): ModelMessage[] {
  if (notes.length === 0) return messages;
  const lines = notes.map((n, i) => `${i + 1}. ${n.replace(/\s+/g, " ").trim()}`);
  let kept = lines.length;
  let chars = 0;
  while (kept > 0 && chars + (lines[kept - 1] as string).length <= NOTES_CHARS_MAX) {
    chars += (lines[kept - 1] as string).length + 1;
    kept -= 1;
  }
  const left = kept;
  const shown = lines.slice(left);
  const text = [
    NOTES_HEAD,
    ...(left > 0 ? [`(${left} older notes are left out.)`] : []),
    ...shown,
  ].join("\n");
  const head = { type: "text" as const, text };
  const [first, ...rest] = messages;
  if (!first || first.role !== "user") return [{ role: "user", content: [head] }, ...messages];
  const content =
    typeof first.content === "string"
      ? [head, { type: "text" as const, text: first.content }]
      : [head, ...first.content];
  return [{ ...first, content }, ...rest];
}
