// The access service's one data module. It is the only place with SQL in the service.
//
//   - It signs in as hq_access (ACCESS_DATABASE_URL), never as the owner of the tables.
//   - Each function below is one piece of work: one transaction, which steps into hq_app with
//     "set local role" and, for knowledge, names each Brain with set_config(…, true) (see tx.ts).
//   - SQL takes parameters only.
//
// Share links are not here. A request through a share link signs in as hq_guest (GUEST_DATABASE_URL), steps
// into hq_share and names the link with set_config('hq.share_token_sha256', $1, true). That is a second pool
// and a second "work" function of its own, in src/data/guest.ts, used only by src/routes/share.ts.

import type {
  BrainIdentity,
  BrainState,
  ClaimActBody,
  MemberRole,
  Person,
  PersonRole,
  Phase,
} from "@hq/contracts";
import { type BrainLife, isClosedLife, SHARE_LINK_MAX_SENSITIVITY } from "@hq/contracts";
import type { DbPool, FileStore } from "../platform/types.js";
import type { Mark } from "../replace/types.js";
import type { MatchAction, MatchInput } from "../work/match.js";
import type { AskerView } from "./answer.js";
import {
  answerOfTask,
  earlierTurnOf,
  factLists,
  findFacts,
  questionOf,
  queueAnswer,
  replacedFacts,
  retiredQuotes,
  writeAnswer,
} from "./answer.js";
import { factsOfPassages, notesOfTask } from "./answer-facts.js";
import { archiveBrain, type LifeMove, moveLife } from "./archive.js";
import {
  type AnswerFilter,
  addMark,
  addTappedTurn,
  answerOf,
  askedAsOf,
  askSteps,
  brainCounts,
  conversations,
  conversationTurns,
  customerAskerOf,
  findTurns,
  guestAskerOf,
  type MarkInput,
  ownBrain,
  pickChoice,
  queueTurn,
  starterPicks,
  stepsToday,
  tappedConversations,
  undoMark,
  type Viewer,
} from "./ask.js";
import { writeAudit } from "./audit.js";
import * as modelBatch from "./batch.js";
import {
  type BrainPage,
  brainCardOf,
  brainCards,
  brainMapOf,
  brainOfDomain,
  brainPage,
  cardFacts,
  makeBrain,
} from "./brains.js";
import { liftCapWaits } from "./cap-waits.js";
import * as cardEdits from "./card-edits.js";
import { currentCard, syncCards } from "./cards.js";
import * as changeSets from "./changes.js";
import {
  checkedElsewhere,
  checkSummary,
  companyThings,
  draftsOf,
  moveToParts,
  queueCheck,
  retireRepeats,
  writeVerdicts,
} from "./checks.js";
import * as claimActs from "./claim-acts.js";
import { claimRests } from "./claim-rests.js";
import {
  askCloseReportAgain,
  type CloseCardWritten,
  closeConfirmed,
  closeEdition,
  closeSample,
  closeSources,
  closeState,
  liveFacts,
  markRoom,
  packsOf,
  queueClose,
  queueCloseGrade,
  queueCloseReport,
  writeCloseCard,
  writeRoomItem,
} from "./close.js";
import { copiesOf, makeCopy } from "./copies.js";
import { forgetPages } from "./customer/pages.js";
import { anyRun } from "./customer/runs.js";
import {
  askDanger,
  cancelDanger,
  cancelDeleteWait,
  confirmDanger,
  dangerBrain,
  dangerDayCards,
  dangerRead,
  type WaitDays,
} from "./danger.js";
import {
  askCode,
  brainPeople,
  customerPlace,
  invitationState,
  invite,
  inviteAgain,
  type NewInvitation,
  ownerPlace,
  tryCode,
} from "./door.js";
import {
  applyEndDates,
  type EndRefusal,
  endCounts,
  linksWritten,
  notesOfRecord,
  reasonCounts,
  undoEndDates,
} from "./end-dates.js";
import { hiddenOf, madeByUs, memberPlace } from "./face.js";
import * as fileActions from "./file-actions.js";
import { readForLevel, writeLevel } from "./file-level.js";
import { staleFileRecords } from "./file-sync.js";
import { type FundRound, fundFollowUps } from "./follow-ups.js";
import {
  cardVersion,
  type GradesPage,
  giveUpGrade,
  gradeOfGrader,
  gradeOfTask,
  listGrades,
  queueGrade,
  readGradeInput,
  readMeeting,
  readReport,
  writeGrade,
} from "./grades.js";
import { type HistoryFilter, historyJobSteps, historyPage } from "./history.js";
import { dueWork, houseCheck, writeLoopBeat } from "./house.js";
import {
  addJobNote,
  answersOf,
  askPerson,
  endExpiredWaits,
  endJob,
  gateOfTask,
  jobStatsOfBrain,
  notesOfJob,
  notesOfStep,
  openJobs,
  openJobsOfBrain,
  queueJobs,
  queueWaits,
  readJob,
  readTaskTrace,
  retryJob,
  stuckJobs,
  teamJobsAll,
  teamJobsOfBrain,
  teamTakes,
  waitForPerson,
} from "./jobs.js";
import { passagesOf, type WorkerClaim, writeClaims } from "./knowledge.js";
import { extraPassages, linksSeenBy } from "./links.js";
import { replaceWordPassages, scanRecords } from "./links-scan.js";
import { type NewLink, writeLink } from "./links-write.js";
import { liveSteps } from "./live.js";
import { looksOf, noteLook } from "./looks.js";
import {
  chainOfTask,
  dueHeldTask,
  dueModelTask,
  endCapRun,
  endLater,
  endRun,
  type FollowUpRound,
  holdTask,
  keepLease,
  startFollowUps,
  stepsOfTask,
  stillOurs,
  takeTask,
  taskWorker,
} from "./loop.js";
import {
  type AppliedMatch,
  applyMatches,
  loadForMatch,
  mergeByList,
  mergeOfItem,
  queueMatchTask,
  readForCount,
  suggestFromList,
  undoMerge,
  undoMergeOfItem,
} from "./match.js";
import {
  type MeaningKind,
  meaningCounts,
  passagesForLine,
  passageTexts,
  rowsWithoutMeaning,
  writeMeanings,
} from "./meaning.js";
import {
  askReserveLeft,
  type BrainMonth,
  busyLock,
  type Hold,
  lockTimedOut,
  type MonthWindow,
  markUnrecorded,
  moneyPlan,
  monthMoney,
  monthSpend,
  type NewStep,
  priceOn,
  type Refusal,
  type Reserved,
  refuse,
  releaseDeadHolds,
  reserve,
  spentBetween,
  spentToday,
  writeStep,
} from "./money.js";
import { ownerRead, ownerTags, recordsForOwner, writeOwners } from "./owner.js";
import { addLift, type NewPackage, packageNow, setPackage, storageAllowance } from "./package.js";
import {
  countPassages,
  findPassages,
  ownerLifted,
  passageLists,
  passageNeighbours,
  tablePieces,
  timeLifted,
} from "./passages.js";
import {
  addMember,
  addPerson,
  endCustomerSession,
  endSession,
  lowerToEngineer,
  personByEmail,
  removeMember,
  sessionPerson,
  startSession,
  switchOffPerson,
} from "./people.js";
import { movePhase, type PhasePage, phaseView, systemTick, tickItem } from "./phases.js";
import { researchPlanRead } from "./plan.js";
import { setHoldLevel3 } from "./privacy.js";
import {
  proofAsks,
  proofBrainIds,
  proofFacts,
  proofFiles,
  proofHolds,
  proofRounds,
} from "./proof.js";
import {
  clashGroup,
  clashItems,
  decideGroup,
  decideItem,
  QueueRefusal,
  queueList,
} from "./queue.js";
import { decideFile, fileItems } from "./queue-files.js";
import {
  endReading,
  findOrMakeThing,
  findThing,
  foldName,
  keptOfRecord,
  lockThingNames,
  questionsOfBrain,
  queueReadTask,
  recordInfo,
  sectionsOfBrain,
  settleReadRecords,
  thingLockKey,
  thingsNamed,
  writeGroupHint,
} from "./reading.js";
import { batchFiles, brainBySlug, type KeptFile, keepFile, seenBefore } from "./records.js";
import { linksOfRecord, relationWords, teachRelation } from "./relations.js";
import { linkCounts, queueLinkTasks, sourcesToLink } from "./relink.js";
import {
  REPLACE_WORKER,
  replaceFacts,
  replaceOwnKeys,
  replacePassages,
  undoReplace,
  writeReplaceMarks,
} from "./replace.js";
import * as reports from "./reports.js";
import { listRounds, startRound } from "./research.js";
import {
  applyResection,
  checkApplyResection,
  draftResection,
  failResection,
  finishResection,
  keepResectionAnswers,
  listResections,
  previewResection,
  readResection,
  resectionFacts,
  resectionRun,
  SetChanged,
  undoResection,
} from "./resection.js";
import * as review from "./review.js";
import { liveRound } from "./round-live.js";
import {
  type ListedRow,
  type PlannedQueries,
  roundCandidates,
  roundCheck,
  roundClosed,
  roundCounts,
  roundKeepListed,
  roundLooked,
  roundLookups,
  roundOf,
  roundOpenTasks,
  roundOwnGaps,
  roundPage,
  roundPlanKeep,
  roundPlanRead,
  roundQuestionsOfTask,
  roundQuestionTexts,
  roundRecords,
  roundSpend,
  stopRoundQueued,
} from "./rounds.js";
import { ownRules, resetOwnRule, setOwnRule } from "./rules.js";
import {
  lastRunName,
  openRun,
  type RunChange,
  runReport,
  startRun,
  stopQueuedTask,
  stopRun,
} from "./runs.js";
import { type FetchAddress, keepLookup, type LookupRecord, queueFetches } from "./search.js";
import {
  brainSections,
  resetBrainSection,
  type SectionChange,
  setBrainSection,
} from "./sections.js";
import { brainsForDrift, seenDrift } from "./seen-drift.js";
import * as shareLinks from "./share-links.js";
import * as sheets from "./sheets.js";
import { sinceYesterday } from "./since-yesterday.js";
import {
  keepOrigin,
  lockSorterWrites,
  queueSort,
  sortCandidates,
  sortPage,
  sortPassages,
  writeSort,
} from "./sorting.js";
import { loopStatus } from "./status.js";
import { roomFor, storageUsed } from "./storage.js";
import * as subgroups from "./subgroups.js";
import { suggestions } from "./suggestions.js";
import { setPaused, workerKnown } from "./switches.js";
import { teamOutputsOfBrain } from "./team-outputs.js";
import { pausesOfBrain, pauseTeam, resumeTeam } from "./team-pause.js";
import { teamCounts, teamTasks } from "./teams.js";
import { recordsWithoutFact, writeTitleFacts } from "./title-facts.js";
import { asLogin, inBrain, POOL_WAIT_MS, PoolWaitEnded, type Tx, work, workAgain } from "./tx.js";
import { allowedTypes, proposeGroups } from "./types.js";
import * as up from "./uploads.js";
import { endBeat, endTask, type NewTask, ownBrainId, startTask, writeBeat } from "./work.js";

export type {
  AnswerPacket,
  AnswerView,
  AnswerWrite,
  AskerView,
  FactLists,
  FactSearch,
  FoundFacts,
  PacketFact,
  ReplacedFact,
} from "./answer.js";
export type { PassageFact } from "./answer-facts.js";
export type { AnswerFilter, MarkInput, PickResult, Viewer } from "./ask.js";
export type { BatchEnd, BatchRow, BatchStep } from "./batch.js";
export type { BrainPage } from "./brains.js";
export type { CardSync } from "./cards.js";
export type {
  CheckedFact,
  CheckSummary,
  DraftRow,
  DraftView,
  Verdict,
  VerdictResult,
} from "./checks.js";
export type { Funded, FundRound } from "./follow-ups.js";
export type { PassageRow, WorkerClaim } from "./knowledge.js";
export type { LiveRow } from "./live.js";
export type { FollowUpRound, StartedFollowUp, TakenTask } from "./loop.js";
export type { AppliedMatch } from "./match.js";
export type {
  BrainMonth,
  BusyLock,
  Hold,
  MoneyPlan,
  MonthWindow,
  NewStep,
  Refusal,
  ReleasedHold,
  Reserved,
  ReserveView,
  Spend,
  Warning,
  WrittenStep,
} from "./money.js";
export type {
  NeighbourPassage,
  PacketPassage,
  PassageCounts,
  PassageFound,
  PassageLists,
  PassageSearch,
} from "./passages.js";
export type { KeptClaim, RecordInfo } from "./reading.js";

/** Thread L: what the Reader may do with things inside one piece of work (Data.thingsInOne). */
export type ThingsInOne = {
  find(name: string, kind: string | string[]): Promise<string | null>;
  make(input: Parameters<typeof findOrMakeThing>[2]): Promise<string>;
  hint(hint: Parameters<typeof writeGroupHint>[3]): Promise<void>;
};
export type { DropBrain, KeepResult, KeptFile } from "./records.js";
export type { OpenRun, RunChange, RunReport } from "./runs.js";
export { POOL_WAIT_MS, PoolWaitEnded } from "./tx.js";
export type { AllowedType, Proposed } from "./types.js";
export type { NewTask } from "./work.js";

export type NewSession = {
  personId: string;
  tokenSha256: string;
  now: Date;
  expiresAt: Date;
  ip: string | null;
  agent: string | null;
};

export type NewBrainRow = {
  slug: string;
  name: string;
  kind: "company" | "sector";
  state: BrainState;
  sector: string | null;
  madeBy: string;
  /** 0051: the identity confirmed at "Bu mu?". */
  identity?: BrainIdentity;
};

/**
 * Names the Brain with this slug for "run", which gets its id. Null when there is no such Brain: the caller
 * answers 404 as for a Brain it may not see.
 */
async function inBrainOf<T>(
  tx: Tx,
  slug: string,
  run: (brainId: string) => Promise<T>,
): Promise<T | null> {
  const rows = await tx.query<{ id: string }>("select id::text from brain where slug = $1", [slug]);
  const id = rows[0]?.id;
  return id === undefined ? null : inBrain(tx, id, () => run(id));
}

/** A decision's refusal as a value (the work already rolled back); anything else passes on. */
async function refused<T>(
  run: Promise<T>,
): Promise<{ ok: T } | { refused: QueueRefusal["code"]; message?: string }> {
  try {
    return { ok: await run };
  } catch (cause) {
    if (cause instanceof QueueRefusal) return { refused: cause.code, message: cause.detail };
    throw cause;
  }
}

/**
 * "poolWaitMs": how long the money work that comes before a model call is sent waits for a free
 * connection (POOL_WAIT_MS unless a test says less). Everything else waits as long as it takes.
 */
/** A parameter list less its first two (the pool and the copy store). */
type Tail<T extends unknown[]> = T extends [unknown, unknown, ...infer R] ? R : never;

export function createData(pool: DbPool, options: { poolWaitMs?: number } = {}) {
  const before = options.poolWaitMs ?? POOL_WAIT_MS;
  return {
    /**
     * Refuses a database login that could do more than the access service may: a superuser, one
     * that skips row rules, the owner of the tables or a member of the owner's role, or one that
     * can step into hq_maint, hq_share or hq_ingest. It must be able to step into hq_app.
     * The service runs this before it takes requests.
     */
    /**
     * Review L1, finding 5, and its second look, finding 2: the room this login has for connections. "total": the
     * server's max_connections less those kept for superusers and for pg_use_reserved_connections (PostgreSQL 16 and
     * later), or the login's own limit when that is less. "free": the same less the connections in use now by every
     * other client (the access service, the record service, a second loop), this check's own left out. The loop
     * (pnpm work:run) refuses to start when its pool cannot fit in "total", and warns when it does not fit in "free".
     * Behind a pooler (PgBouncer, Supavisor) these are the server's numbers, not the pooler's: it cannot know.
     */
    connectionRoom: () =>
      asLogin(pool, async (tx) => {
        const rows = await tx.query<{ server: number; others: number; own: number; mine: number }>(
          `select current_setting('max_connections')::int
                    - current_setting('superuser_reserved_connections')::int
                    - coalesce(nullif(current_setting('reserved_connections', true), '')::int, 0) as server,
                  (select count(*)::int from pg_catalog.pg_stat_activity a
                    where a.backend_type = 'client backend' and a.pid <> pg_backend_pid()) as others,
                  r.rolconnlimit as own,
                  (select count(*)::int from pg_catalog.pg_stat_activity a
                    where a.backend_type = 'client backend' and a.pid <> pg_backend_pid()
                      and a.usename = session_user) as mine
             from pg_catalog.pg_roles r where r.rolname = session_user`,
        );
        const row = rows[0];
        if (!row) throw new Error("The database did not say who this login is.");
        const total = row.own >= 0 ? Math.min(row.server, row.own) : row.server;
        const free =
          row.own >= 0
            ? Math.min(row.server - row.others, row.own - row.mine)
            : row.server - row.others;
        return { total, free: Math.max(0, free) };
      }),
    checkLogin: async () => {
      const me = await asLogin(pool, async (tx) => {
        const rows = await tx.query<{
          login: string;
          superuser: boolean;
          owner: boolean;
          others: string[];
          app: boolean;
        }>(
          `select session_user::text as login, (r.rolsuper or r.rolbypassrls) as superuser,
                  pg_catalog.pg_has_role(session_user, c.relowner, 'MEMBER') as owner,
                  array(select g from unnest(array['hq_maint', 'hq_share', 'hq_ingest']) as g
                         where pg_catalog.pg_has_role(session_user, g, 'MEMBER')) as others,
                  pg_catalog.pg_has_role(session_user, 'hq_app', 'SET') as app
             from pg_catalog.pg_roles r, pg_catalog.pg_class c
            where r.rolname = session_user and c.oid = 'public.claim'::regclass`,
        );
        const row = rows[0];
        if (!row) throw new Error("The database did not say who this login is.");
        return row;
      });
      const use = "Use the hq_access login made by pnpm db:logins (ACCESS_DATABASE_URL).";
      if (me.superuser || me.owner) {
        throw new Error(
          `The access service signs in to the database as "${me.login}", which can skip the ` +
            `Brain seal (a superuser, or the owner of the tables or a member of its role). ${use}`,
        );
      }
      if (me.others.length > 0) {
        throw new Error(
          `The access service signs in to the database as "${me.login}", which can step into ` +
            `${me.others.join(", ")}. It may step into hq_app only. ${use}`,
        );
      }
      if (!me.app) {
        throw new Error(
          `The access service signs in to the database as "${me.login}", which cannot step ` +
            `into hq_app. ${use}`,
        );
      }
      // And once for real, the way every piece of work does.
      await work(pool, (tx) => tx.query("select 1"));
      return me.login;
    },

    personByEmail: (email: string): Promise<Person | null> =>
      work(pool, (tx) => personByEmail(tx, email)),
    lowerToEngineer: (email: string): Promise<string | null> =>
      work(pool, (tx) => lowerToEngineer(tx, email)),

    addPerson: (input: { email: string; name: string; role: PersonRole | null }) =>
      work(pool, async (tx) => {
        const result = await addPerson(tx, input);
        await writeAudit(
          tx,
          null,
          result.added ? "person.add" : "person.on",
          `person:${result.person.id}`,
        );
        return result;
      }),

    switchOffPerson: (email: string, now: Date) =>
      work(pool, async (tx) => {
        const result = await switchOffPerson(tx, email, now);
        if (result) {
          await writeAudit(tx, null, "person.off", `person:${result.person.id}`, {
            sessions_ended: result.sessionsEnded,
          });
        }
        return result;
      }),

    /** 0052: a customer's person joins one company Brain. Our side only; a customer's session is refused. */
    addMember: (input: {
      brainId: string;
      personId: string;
      role: MemberRole;
      addedBy: string | null;
      now: Date;
    }) =>
      work(pool, async (tx) => {
        const added = await addMember(tx, input);
        await writeAudit(tx, input.addedBy, "member.add", `member:${added.id}`, {
          brain_id: added.brain_id,
          role: added.role,
        });
        return added;
      }),

    /** 0052: a person leaves their Brain and loses every session at once. */
    removeMember: (input: { personId: string; removedBy: string; now: Date }) =>
      work(pool, async (tx) => {
        const removed = await removeMember(tx, input);
        if (removed) {
          await writeAudit(tx, input.removedBy, "member.remove", `member:${removed.id}`, {
            brain_id: removed.brain_id,
          });
        }
        return removed;
      }),

    // ---------- C2.2: the customer's door (migration 0063; data/door.ts) ----------
    /** What an invitation's link opens: by its token's hash, before any Brain is named. */
    invitationState: (tokenSha256: string) => work(pool, (tx) => invitationState(tx, tokenSha256)),
    /** A founder's invitation to the Brain of this slug. Null: no such Brain. */
    invite: (slug: string, input: Omit<NewInvitation, "brainId">) =>
      work(pool, (tx) => inBrainOf(tx, slug, (brainId) => invite(tx, { ...input, brainId }))),
    /**
     * The Sahip's invitation of an Üye, on data built on their session (memberPool): the Brain is the session's.
     * Null: they are not their Brain's Sahip.
     */
    inviteAsOwner: (input: Omit<NewInvitation, "brainId" | "role">) =>
      work(pool, async (tx) => {
        const place = await ownerPlace(tx, input.invitedBy);
        if (place === null) return null;
        const made = await invite(tx, { ...input, brainId: place.brainId, role: "member" });
        return { made, company: place.name };
      }),
    /** C2.3: a founder sends an open invitation again. Null: no such Brain, or no such open invitation. */
    inviteAgain: (
      slug: string,
      id: string,
      input: Omit<NewInvitation, "brainId" | "email" | "role">,
    ) => work(pool, (tx) => inBrainOf(tx, slug, (brainId) => inviteAgain(tx, brainId, id, input))),
    /** C2.3: a Brain's people and open invitations, for a founder. Null: no such Brain. */
    people: (slug: string, now: Date) =>
      work(pool, (tx) => inBrainOf(tx, slug, (brainId) => brainPeople(tx, brainId, now))),
    /** C2.3: their Brain's people, for its Sahip, on data built on their session. Null: not their Brain's Sahip. */
    peopleAsOwner: (personId: string, now: Date) =>
      work(pool, async (tx) => {
        const place = await ownerPlace(tx, personId);
        return place === null ? null : brainPeople(tx, place.brainId, now);
      }),
    /** The name of the Brain of this slug, for the invitation mail. */
    brainName: async (slug: string) =>
      (
        await work(pool, (tx) =>
          tx.query<{ name: string }>("select name from brain where slug = $1", [slug]),
        )
      )[0]?.name ?? null,
    askCode: (email: string, codeSha256: string, invitationSha256: string | null) =>
      work(pool, (tx) => askCode(tx, email, codeSha256, invitationSha256)),
    tryCode: (input: Parameters<typeof tryCode>[1]) => work(pool, (tx) => tryCode(tx, input)),
    /** Where a customer's person is signed in: the panel, the hub, or both. Null: nowhere. */
    customerPlace: (sessionId: string, personId: string) =>
      work(pool, (tx) => customerPlace(tx, sessionId, personId)),
    endCustomerSession: (tokenSha256: string, now: Date) =>
      work(pool, (tx) => endCustomerSession(tx, tokenSha256, now)),

    /** C1.2: the Brain and role of a customer's person, or null (data/face.ts). */
    memberPlace: (personId: string) => work(pool, (tx) => memberPlace(tx, personId)),

    /** C1.2: the areas, facts and things of a Brain only we see (data/face.ts). Null: no such Brain. */
    hiddenOf: (slug: string) => work(pool, (tx) => inBrainOf(tx, slug, (id) => hiddenOf(tx, id))),
    /**
     * P.3: of these facts, the ones at a share link's level or below; a guest edition's paper leaves out every line on
     * any other (a person's facts are level 3 or more). Asked this way round, a fact the asker cannot see counts as
     * above too, so the loop and a customer's own request name the same file. Null: no such Brain.
     */
    claimsAtGuestLevel: (slug: string, claimIds: string[]) =>
      work(pool, (tx) =>
        inBrainOf(tx, slug, async (id) =>
          (
            await tx.query<{ id: string }>(
              "select id::text from claim where brain_id = $1 and id = any($2::uuid[]) and sensitivity <= $3",
              [id, claimIds, SHARE_LINK_MAX_SENSITIVITY],
            )
          ).map((r) => r.id),
        ),
      ),

    /** C1.3: a read of ours in a customer's Brain writes its line first (data/looks.ts). Null: no such Brain. */
    noteLook: (slug: string, look: { personId: string; name: string; what: string; now: Date }) =>
      work(pool, (tx) => inBrainOf(tx, slug, (id) => noteLook(tx, id, look))),

    /** C1.3: a Brain's lines of our looks, newest first. Null: no such Brain. */
    looksOf: (slug: string) => work(pool, (tx) => inBrainOf(tx, slug, (id) => looksOf(tx, id))),

    startSession: (input: NewSession) => work(pool, (tx) => startSession(tx, input)),

    sessionPerson: (tokenSha256: string, now: Date) =>
      work(pool, (tx) => sessionPerson(tx, tokenSha256, now)),

    endSession: (tokenSha256: string, now: Date) =>
      work(pool, (tx) => endSession(tx, tokenSha256, now)),

    brainCards: (now?: Date) => work(pool, (tx) => brainCards(tx, now)),

    /** "hide": areas left out of the answer (C1.2, a customer's). */
    brainPage: (
      slug: string,
      hide: readonly string[] = [],
      now?: Date,
    ): Promise<BrainPage | null> => work(pool, (tx) => brainPage(tx, slug, hide, now)),

    makeBrain: (input: NewBrainRow) => work(pool, (tx) => makeBrain(tx, input)),
    brainOfDomain: (domain: string) => work(pool, (tx) => brainOfDomain(tx, domain)),

    // ---------- Phase 3: the Map and the frame (migration 0015) ----------
    brainMap: (
      slug: string,
      perArea: number,
      hide: readonly string[] = [],
      subgroupAt?: (slug: string) => number,
    ) => work(pool, (tx) => brainMapOf(tx, slug, perArea, hide, subgroupAt)),
    brainCompanyCard: (slug: string) => work(pool, (tx) => brainCardOf(tx, slug)),
    /** R4.2: the scope and day of the facts a card's numbers rest on. */
    cardFacts: (slug: string, ids: readonly string[]) =>
      work(pool, (tx) => cardFacts(tx, slug, ids)),
    // ---------- The sheets behind a dot, and the fix by hand (C3; data/sheets.ts). Null: not found ----------
    sheets: {
      thing: (slug: string, id: string, view: AskerView | null = null) =>
        work(pool, (tx) => sheets.thingSheet(tx, slug, id, view)),
      claim: (
        slug: string,
        id: string,
        view: AskerView | null = null,
        personId: string | null = null,
      ) => work(pool, (tx) => sheets.claimSheet(tx, slug, id, view, personId)),
      record: (slug: string, id: string, view: AskerView | null = null) =>
        work(pool, (tx) => sheets.recordSheet(tx, slug, id, view)),
      thingClaims: (
        slug: string,
        id: string,
        after: string | undefined,
        limit: number,
        view: AskerView | null = null,
      ) => work(pool, (tx) => sheets.thingClaims(tx, slug, id, view, after, limit)),
      mapFacts: (
        slug: string,
        id: string,
        after: string | undefined,
        limit: number,
        view: AskerView | null = null,
      ) => work(pool, (tx) => sheets.mapFacts(tx, slug, id, view, after, limit)),
      mapSearch: (slug: string, q: string, limit: number, view: AskerView | null = null) =>
        work(pool, (tx) => sheets.mapSearch(tx, slug, q, limit, view)),
      recordPages: (
        slug: string,
        id: string,
        after: string | undefined,
        limit: number,
        view: AskerView | null = null,
      ) => work(pool, (tx) => sheets.recordPages(tx, slug, id, view, after, limit)),
      replace: (
        slug: string,
        id: string,
        personId: string,
        input: sheets.Replace,
        view: AskerView | null = null,
      ) => work(pool, (tx) => sheets.replaceClaim(tx, slug, id, personId, input, view)),
      // Contract line C3: acts on a fact and their undo (data/claim-acts.ts). Again on a deadlock: a clash decision
      // locks the facts before its item, the act locks the items first (ties.ts).
      act: (
        slug: string,
        id: string,
        personId: string,
        sessionId: string | null,
        input: ClaimActBody,
        view: AskerView | null = null,
      ) =>
        workAgain(pool, (tx) =>
          claimActs.actOnClaim(tx, slug, id, personId, sessionId, input, view),
        ),
      undoAct: (
        slug: string,
        id: string,
        actId: string,
        personId: string,
        view: AskerView | null = null,
      ) => workAgain(pool, (tx) => claimActs.undoClaimAct(tx, slug, id, actId, personId, view)),
      acts: (slug: string, id: string, view: AskerView | null = null) =>
        work(pool, (tx) => claimActs.claimActs(tx, slug, id, view)),
      // Contract line C4: what rests on a fact and what a fix would touch (data/claim-rests.ts).
      rests: (slug: string, id: string, personId: string, view: AskerView | null = null) =>
        work(pool, (tx) => claimRests(tx, slug, id, personId, view)),
    },

    // ---------- Şirket kartı: a person's own edits and their history (contract line F5.8; data/card-edits.ts) ----------
    cardEdits: {
      edit: (slug: string, personId: string, edit: cardEdits.CardFieldEdit) =>
        cardEdits.editCardField(pool, slug, personId, edit),
      /** Contract line F7.5: a tag added or removed by hand (PUT card/tag). */
      tag: (slug: string, personId: string, edit: cardEdits.CardTagEdit) =>
        cardEdits.editCardTag(pool, slug, personId, edit),
      history: (slug: string, limit: number) => cardEdits.cardHistory(pool, slug, limit),
    },

    // ---------- Share links: making and extending (S4B; data/share-links.ts). The guest side is data/guest.ts ----------
    links: {
      make: (slug: string, input: shareLinks.MakeLink) => shareLinks.makeLink(pool, slug, input),
      extend: (id: string, personId: string) => shareLinks.extendLink(pool, id, personId),
      list: (slug: string) => shareLinks.listLinks(pool, slug),
      /** Contract line F5.6: the Brain's last five openings ("Kim ne gördü"). Null: no such Brain. */
      seen: (slug: string) => shareLinks.listSeen(pool, slug),
      /** Task F5.7: a Brain's caps for its share links. Null: no such Brain. */
      guestCaps: (slug: string) => shareLinks.guestCaps(pool, slug),
      setGuestCaps: (
        slug: string,
        caps: Parameters<typeof shareLinks.setGuestCaps>[2],
        personId: string,
      ) => shareLinks.setGuestCaps(pool, slug, caps, personId),
    },

    // ---------- Reports: the reads and the ask (C4; data/reports.ts). Null: not found ----------
    reports: {
      /** "bad": a scope with a key it cannot have (400). Null: no Brain, group or thing (404). */
      list: (slug: string, scope: string, key: string | undefined, view: AskerView | null = null) =>
        work(pool, async (tx) => {
          const brain = await reports.brainOfSlug(tx, slug);
          if (!brain) return null;
          const v = view ?? (await askedAsOf(tx, brain.id));
          const at = await reports.scopeOf(tx, brain.id, scope, key, v);
          if (at === "bad") return "bad" as const;
          if (at === "gone") return null;
          return reports.reportsOf(tx, brain.id, at, v);
        }),
      /** Raporlar (P.1): `view` is a customer's (no "Bizim görüşümüz"), null for us. Null: no Brain (404). */
      all: (slug: string, view: AskerView | null = null) =>
        work(pool, async (tx) => {
          const brain = await reports.brainOfSlug(tx, slug);
          if (!brain) return null;
          const v = view ?? (await askedAsOf(tx, brain.id));
          return reports.reportList(tx, brain.id, v, view !== null, slug);
        }),
      /** P.3 (0065): the worker loop kept this report's PDFs. */
      markPrinted: (brainId: string, id: string) =>
        work(pool, (tx) => reports.markPrinted(tx, brainId, id)),
      byId: (slug: string, id: string, view: AskerView | null = null) =>
        work(pool, async (tx) => {
          const brain = await reports.brainOfSlug(tx, slug);
          if (!brain) return null;
          const v = view ?? (await askedAsOf(tx, brain.id));
          const found = await reports.reportById(tx, brain.id, id, v, view !== null);
          return found === null ? null : { ...found, brainId: brain.id };
        }),
      ask: (slug: string, input: Parameters<typeof reports.askReport>[2]) =>
        workAgain(pool, (tx) => reports.askReport(tx, slug, input)),
      groups: (slug: string) =>
        work(pool, async (tx) => {
          const brain = await reports.brainOfSlug(tx, slug);
          return brain ? reports.groupsOf(tx, brain.id) : null;
        }),
      // ---- B6B: what the reporter reads and writes for the scopes brain, group and thing ----
      scopeState: (brainId: string, at: reports.ScopeKey, taskId: string | null = null) =>
        work(pool, (tx) => reports.scopeState(tx, brainId, at, taskId)),
      sample: (
        brainId: string,
        at: reports.ScopeKey,
        limits: { perGroup: number; groups: number },
      ) => work(pool, (tx) => reports.scopeSample(tx, brainId, at, limits)),
      changed: (
        brainId: string,
        at: reports.ScopeKey,
        since: Date,
        limits: { limit: number; perRecord: number; chars: number },
      ) => work(pool, (tx) => reports.scopeChanged(tx, brainId, at, since, limits)),
      gaps: (brainId: string, at: reports.ScopeKey, limits: { limit: number; chars: number }) =>
        work(pool, (tx) => reports.scopeGaps(tx, brainId, at, limits)),
      write: (brainId: string, edition: reports.ScopeEdition) =>
        workAgain(pool, (tx) => reports.writeScopeEdition(tx, brainId, edition)),
      round: (brainId: string, limit: number, autoLimit: number) =>
        work(pool, (tx) => reports.roundScopes(tx, brainId, limit, autoLimit)),
      newSince: (brainId: string, at: reports.ScopeKey, since: Date, limit: number) =>
        work(pool, (tx) => reports.newSince(tx, brainId, at, since, limit)),
      dedupeTaken: (dedupe: string) => work(pool, (tx) => reports.dedupeTaken(tx, dedupe)),
      release: (brainId: string, taskId: string) =>
        work(pool, (tx) => reports.releaseTry(tx, brainId, taskId)),
      monthRoom: (month: MonthWindow, lockWaitMs: number) =>
        workAgain(pool, (tx) => reports.monthRoom(tx, month, lockWaitMs)),
      queue: (brainId: string, input: Parameters<typeof reports.queueReport>[2]) =>
        workAgain(pool, (tx) => reports.queueReport(tx, brainId, input)),
    },

    // ---------- Phases (migration 0019; B1c) ----------
    phaseView: (slug: string, page?: PhasePage) => work(pool, (tx) => phaseView(tx, slug, page)),
    tickItem: (
      slug: string,
      personId: string,
      input: { item: string; on: boolean; note?: string | undefined },
    ) => work(pool, (tx) => tickItem(tx, slug, personId, input)),
    movePhase: (slug: string, personId: string, input: { to: Phase; note?: string | undefined }) =>
      work(pool, (tx) => movePhase(tx, slug, personId, input)),
    /** The one call later jobs make to tick an auto item. Nothing calls it yet. */
    systemTick: (brainId: string, item: string, source: { code: string; id: string }) =>
      work(pool, (tx) => systemTick(tx, brainId, item, source)),

    ownKeysOf: (brainId: string) =>
      work(pool, (tx) =>
        inBrain(tx, brainId, async () => [...(await ownerRead(tx, brainId, [])).own]),
      ),
    scanRecords: (brainId: string) => work(pool, (tx) => scanRecords(tx, brainId)),
    replaceWordPassages: (brainId: string, recordIds: string[] | null) =>
      work(pool, (tx) => replaceWordPassages(tx, brainId, recordIds)),
    writeLink: (brainId: string, link: NewLink) => work(pool, (tx) => writeLink(tx, brainId, link)),
    brainBySlug: (slug: string) => work(pool, (tx) => brainBySlug(tx, slug)),

    seenBefore: (brainId: string, sha256: string) =>
      work(pool, (tx) => seenBefore(tx, brainId, sha256)),

    keepFile: (file: KeptFile) => work(pool, (tx) => keepFile(tx, file)),
    /** keepFile under the Brain's storage lock: `full` when the file no longer fits (a file the Brain has is still `seen`). */
    keepFileWithin: (file: KeptFile, allowance: number) =>
      work(pool, async (tx) => {
        if (!(await roomFor(tx, file.brainId, file.bytes, allowance))) {
          if ((await seenBefore(tx, file.brainId, file.sha256)) === null)
            return { full: true as const };
        }
        return keepFile(tx, file);
      }),
    batchFiles: (brainId: string, batchId: string) =>
      work(pool, (tx) => batchFiles(tx, brainId, batchId)),
    // ---------- drops and uploads (api.md, "Drops and uploads") ----------
    makeBatch: (
      brainId: string,
      batch: Parameters<typeof up.makeBatch>[2],
      madeBy: string | null,
    ) => work(pool, (tx) => up.makeBatch(tx, brainId, batch, madeBy)),
    ensureBatch: (brainId: string, batchId: string, madeBy: string | null) =>
      work(pool, (tx) => up.ensureBatch(tx, brainId, batchId, madeBy)),
    listBatches: (brainId: string, before: Date | null, limit: number) =>
      work(pool, (tx) => up.listBatches(tx, brainId, before, limit)),
    uploadRateFacts: (days: number) => work(pool, (tx) => up.uploadRateFacts(tx, days)),
    recentBatches: (limit: number) => work(pool, (tx) => up.recentBatches(tx, limit)),
    readBatch: (brainId: string, batchId: string, view: AskerView | null = null) =>
      work(pool, (tx) => up.readBatch(tx, brainId, batchId, view)),
    seenHashes: (brainId: string, hashes: string[]) =>
      work(pool, (tx) => up.seenHashes(tx, brainId, hashes)),
    recordWithHash: (brainId: string, sha256: string) =>
      work(pool, (tx) => up.recordWithHash(tx, brainId, sha256)),
    endedUpload: (
      brainId: string,
      f: Parameters<typeof up.endedUpload>[2],
      end: Parameters<typeof up.endedUpload>[3],
    ) => work(pool, (tx) => up.endedUpload(tx, brainId, f, end)),
    startedUpload: (
      brainId: string,
      id: string,
      f: Parameters<typeof up.startedUpload>[3],
      where: Parameters<typeof up.startedUpload>[4],
    ) => work(pool, (tx) => up.startedUpload(tx, brainId, id, f, where)),
    readUpload: (brainId: string, uploadId: string) =>
      work(pool, (tx) => up.readUpload(tx, brainId, uploadId)),
    keepPart: (brainId: string, uploadId: string, n: number, bytes: number, etag: string) =>
      work(pool, (tx) => up.keepPart(tx, brainId, uploadId, n, bytes, etag)),
    seenAtFinish: (brainId: string, uploadId: string, recordId: string) =>
      work(pool, (tx) => up.seenAtFinish(tx, brainId, uploadId, recordId)),
    keepFinished: (brainId: string, uploadId: string, fileDate: Date | null) =>
      work(pool, (tx) => up.keepFinished(tx, brainId, uploadId, fileDate)),
    /** keepFinished under the Brain's storage lock: `full` when the file no longer fits; nothing is written then. */
    keepFinishedWithin: (
      brainId: string,
      uploadId: string,
      fileDate: Date | null,
      allowance: number,
    ) =>
      work(pool, async (tx) => {
        const own = await inBrain(tx, brainId, () =>
          tx.query<{ bytes: string; state: string }>(
            "select bytes::text, state from upload where brain_id = $1 and id = $2",
            [brainId, uploadId],
          ),
        );
        // Only an upload still sending is asked for room: a finish repeated after the file was kept
        // goes on to keepFinished, which answers `closed`, and the route answers as the first did.
        if (
          own[0] !== undefined &&
          own[0].state === "sending" &&
          !(await roomFor(tx, brainId, Number(own[0].bytes), allowance))
        )
          return { full: true as const };
        return up.keepFinished(tx, brainId, uploadId, fileDate);
      }),
    recordState: (brainId: string, recordId: string) =>
      work(pool, (tx) => up.recordState(tx, brainId, recordId)),
    abortUpload: (brainId: string, uploadId: string) =>
      work(pool, (tx) => up.abortUpload(tx, brainId, uploadId)),
    staleUploads: (brainId: string, days: number, limit: number) =>
      work(pool, (tx) => up.staleUploads(tx, brainId, days, limit)),
    tallyBacklog: (brainId: string) => work(pool, (tx) => up.tallyBacklog(tx, brainId)),
    tallyCompact: (brainId: string) => work(pool, (tx) => up.tallyCompact(tx, brainId)),
    batchThings: (brainId: string, batchId: string, hide: readonly string[] = [], cap?: number) =>
      work(pool, (tx) => up.batchThings(tx, brainId, batchId, hide, cap)),
    dropLines: (
      brainId: string,
      batchId: string,
      filter: up.FileFilter,
      after: [string, string] | null,
      limit: number,
      hide: readonly string[] = [],
    ) => work(pool, (tx) => up.dropLines(tx, brainId, batchId, filter, after, limit, hide)),
    keepLookup: (record: LookupRecord) => work(pool, (tx) => keepLookup(tx, record)),
    queueFetches: (input: {
      brainId: string;
      foundBy: string;
      rootId?: string | null;
      addresses: FetchAddress[];
    }) => work(pool, (tx) => queueFetches(tx, input)),

    // ---------- research rounds (src/data/research.ts, src/data/rounds.ts) ----------
    /** POST research: the note, the card fields and the round's root task. Null: no Brain with this slug. */
    startRound: (slug: string, input: Parameters<typeof startRound>[2]) =>
      work(pool, (tx) => startRound(tx, slug, input)),
    /** GET research: the Brain's newest rounds. Null: no Brain with this slug. */
    listRounds: (slug: string) => work(pool, (tx) => listRounds(tx, slug)),
    /** R2.1: one round of the Brain as it runs, with its events after the cursor (src/data/round-live.ts). */
    liveRound: (input: Parameters<typeof liveRound>[1]) => work(pool, (tx) => liveRound(tx, input)),
    /** The round a task belongs to (its root, its Brain, its cap), or null. */
    roundOf: (taskId: string) => work(pool, (tx) => roundOf(tx, taskId)),
    /** The round's money, spent plus held, over the root and every task below it. */
    roundSpend: (rootId: string) => work(pool, (tx) => roundSpend(tx, rootId)),
    /** R3.2: the plan line's caps and questions, for a Brain or for a company not made yet. */
    researchPlan: (slug: string | null, input: Parameters<typeof researchPlanRead>[2]) =>
      work(pool, (tx) => researchPlanRead(tx, slug, input)),
    /** Contract list 7, line 1 (Dünden beri): the Geçmiş lines since yesterday 00:00 Istanbul, per Brain. */
    sinceYesterday: (now: Date) => work(pool, (tx) => sinceYesterday(tx, now)),
    /** Contract list 7, line 2 (Önerilen): the next steps the HQ suggests, read only. */
    suggestions: (input: Parameters<typeof suggestions>[1]) =>
      work(pool, (tx) => suggestions(tx, input)),
    roundCandidates: (brainId: string, input: Parameters<typeof roundCandidates>[2]) =>
      work(pool, (tx) => roundCandidates(tx, brainId, input)),
    roundOwnGaps: (brainId: string, rootId: string, input: Parameters<typeof roundOwnGaps>[3]) =>
      work(pool, (tx) => roundOwnGaps(tx, brainId, rootId, input)),
    roundClosed: (
      brainId: string,
      questions: Parameters<typeof roundClosed>[2],
      windows?: Parameters<typeof roundClosed>[3],
    ) => work(pool, (tx) => roundClosed(tx, brainId, questions, windows)),
    roundLookups: (brainId: string, titles: string[]) =>
      work(pool, (tx) => roundLookups(tx, brainId, titles)),
    roundPlanKeep: (brainId: string, rootId: string, pass: number, queries: PlannedQueries) =>
      work(pool, (tx) => roundPlanKeep(tx, brainId, rootId, pass, queries)),
    roundPlanRead: (brainId: string, recordId: string) =>
      work(pool, (tx) => roundPlanRead(tx, brainId, recordId)),
    roundRecords: (brainId: string, ids: string[]) =>
      work(pool, (tx) => roundRecords(tx, brainId, ids)),
    roundPage: (brainId: string, id: string) => work(pool, (tx) => roundPage(tx, brainId, id)),
    roundKeepListed: (brainId: string, listRecordId: string, rows: ListedRow[]) =>
      work(pool, (tx) => roundKeepListed(tx, brainId, listRecordId, rows)),
    roundOpenTasks: (rootId: string) => work(pool, (tx) => roundOpenTasks(tx, rootId)),
    stopRoundQueued: (rootId: string, why: string) =>
      work(pool, (tx) => stopRoundQueued(tx, rootId, why)),
    roundCounts: (
      brainId: string,
      rootId: string,
      recordIds: string[],
      windows?: Readonly<Record<string, number>>,
    ) => work(pool, (tx) => roundCounts(tx, brainId, rootId, recordIds, windows)),
    /** R4.1: the Denetle line of a round's pass. */
    /** R4.2: the round's questions left open, written as looked (none) or blocked, with the hosts looked at. */
    roundLooked: (brainId: string, rootId: string, open: Parameters<typeof roundLooked>[3]) =>
      work(pool, (tx) => roundLooked(tx, brainId, rootId, open)),
    roundCheck: (brainId: string, rootId: string, recordIds: string[]) =>
      work(pool, (tx) => roundCheck(tx, brainId, rootId, recordIds)),
    roundQuestionTexts: (brainId: string, questions: Parameters<typeof roundQuestionTexts>[2]) =>
      work(pool, (tx) => roundQuestionTexts(tx, brainId, questions)),
    /** The Reader's: the questions of the newest pass of the round its task is in, or null. */
    roundQuestionsOfTask: (taskId: string) => work(pool, (tx) => roundQuestionsOfTask(tx, taskId)),
    /** The Brain's id, name and card, for the round's plan. Null: no such Brain. */
    brainForRound: (brainId: string) =>
      work(pool, async (tx) => {
        const rows = await tx.query<{ name: string; card: unknown; since: string | null }>(
          "select name, card, to_char(since, 'YYYY-MM-DD') as since from brain where id = $1",
          [brainId],
        );
        return rows[0] ?? null;
      }),

    /** One audit line for a whole drop: counts and the batch, never a file name. */
    noteDrop: (brainId: string, detail: Record<string, string | number | null>) =>
      work(pool, (tx) => writeAudit(tx, null, "files.keep", `brain:${brainId}`, detail)),

    // ---------- Geçmiş (src/data/history.ts, 0057). Null: no Brain with this slug ----------
    history: {
      /** Every Brain, one by one, and the house's lines, merged newest first. */
      ofHq: (f: HistoryFilter, page: number, perPage: number) =>
        work(pool, async (tx) => {
          const ids = await tx.query<{ id: string }>("select id::text from brain order by id");
          return historyPage(tx, { brainIds: ids.map((r) => r.id) }, f, page, perPage);
        }),
      ofBrain: (slug: string, f: HistoryFilter, page: number, perPage: number) =>
        work(pool, (tx) =>
          inBrainOf(tx, slug, (id) => historyPage(tx, { brainId: id }, f, page, perPage)),
        ),
      /** A job's steps; brain null: a house job. */
      jobSteps: (slug: string | null, jobId: string) =>
        work(pool, async (tx) =>
          slug === null
            ? historyJobSteps(tx, null, jobId)
            : inBrainOf(tx, slug, (id) => historyJobSteps(tx, id, jobId)),
        ),
    },

    // ---------- Live ----------
    liveSteps: (after: string | null) => work(pool, (tx) => liveSteps(tx, after)),
    /** "bugün N satır": the day in Europe/Istanbul at "now", and the steps written since it began. */
    stepsToday: (now: Date) => work(pool, (tx) => stepsToday(tx, now)),
    /** Our own Brain's slug and name, for Home, or null. */
    ownBrain: () => work(pool, (tx) => ownBrain(tx)),

    // ---------- Ask (src/data/ask.ts, migration 0013). Null: no Brain with this slug ----------
    /** B-S4: the viewer's own conversations only, whoever the viewer is. */
    conversations: (slug: string, viewer: Viewer, page: Parameters<typeof conversations>[3]) =>
      work(pool, (tx) => inBrainOf(tx, slug, (id) => conversations(tx, id, viewer, page))),
    conversationTurns: (
      slug: string,
      viewer: Viewer,
      conversationId: string,
      page: Parameters<typeof conversationTurns>[4],
    ) =>
      work(pool, (tx) =>
        inBrainOf(tx, slug, (id) => conversationTurns(tx, id, viewer, conversationId, page)),
      ),
    findTurns: (
      slug: string,
      viewer: Viewer,
      search: { q: string | null; filter: AnswerFilter | null; before: Date | null; limit: number },
    ) => work(pool, (tx) => inBrainOf(tx, slug, (id) => findTurns(tx, id, viewer, search))),
    addMark: (slug: string, personId: string, input: MarkInput) =>
      work(pool, (tx) => inBrainOf(tx, slug, (id) => addMark(tx, id, personId, input))),
    undoMark: (slug: string, viewer: Viewer, markId: string) =>
      work(pool, (tx) => inBrainOf(tx, slug, (id) => undoMark(tx, id, viewer, markId))),
    /** A tap on a question back: stores the choice, nothing else. */
    pickChoice: (slug: string, viewer: Viewer, answerId: string, n: number) =>
      work(pool, (tx) => inBrainOf(tx, slug, (id) => pickChoice(tx, id, viewer, answerId, n))),
    /**
     * POST ask: a turn and the Answerer's task (data/ask.ts, queueTurn). Null: no Brain with this slug.
     */
    queueTurn: (slug: string, input: Parameters<typeof queueTurn>[2]) =>
      work(pool, (tx) => inBrainOf(tx, slug, (id) => queueTurn(tx, id, input))),
    /** GET answers/:answer_id: one turn's answer with its sources. */
    answerOf: (slug: string, viewer: Viewer, answerId: string) =>
      work(pool, (tx) => inBrainOf(tx, slug, (id) => answerOf(tx, id, viewer, answerId))),
    /** GET tasks/:task_id/steps. Null inside: not the task of a turn of the viewer's own in this Brain. */
    askSteps: (slug: string, taskId: string, after: number, viewer: Viewer) =>
      work(pool, (tx) => inBrainOf(tx, slug, (id) => askSteps(tx, id, taskId, after, viewer))),
    /** The tap round (work/tap-round.ts): conversations whose newest turn is a tapped question back. */
    tappedConversations: (brainId: string, answerId: string | null) =>
      work(pool, (tx) => tappedConversations(tx, brainId, answerId)),
    /** The tap round: the next turn of one tapped question back, and its task. One piece of work. */
    addTappedTurn: (brainId: string, conversationId: string, budgetUsd: string) =>
      work(pool, (tx) => addTappedTurn(tx, brainId, conversationId, budgetUsd)),
    /** GET starters: the picks the starter questions are made from. */
    starterPicks: (slug: string, theirs: { sections: string[] } | null = null) =>
      work(pool, (tx) => inBrainOf(tx, slug, (id) => starterPicks(tx, id, theirs))),
    /**
     * C2.4: what is left of a Brain's Ask reserve this month (data/money.ts, askReserveLeft). Null inside: it has no
     * package in force. Null: no Brain with this slug. Ours only: a customer's POST ask is weighed on our side.
     */
    askReserveLeft: (slug: string, month: Parameters<typeof askReserveLeft>[2]) =>
      work(pool, (tx) => inBrainOf(tx, slug, (id) => askReserveLeft(tx, id, month))),
    /** The month's money as the caps count it (spent and held), and its cap: POST ask checks it first. */
    monthSpend: (month: MonthWindow) => work(pool, (tx) => monthSpend(tx, month)),
    /** The frame's count line. */
    brainCounts: (slug: string) =>
      work(pool, (tx) => inBrainOf(tx, slug, (id) => brainCounts(tx, id))),

    /** The bytes the Brain keeps, from the tally (data/storage.ts). Null: no such Brain. */
    storageUsed: (brainId: string) =>
      work(pool, (tx) => inBrain(tx, brainId, () => storageUsed(tx, brainId))),
    /** The storage in force: the open package's, or STORAGE_ALLOWANCE_BYTES (data/package.ts). */
    storageAllowance: (brainId: string) => work(pool, (tx) => storageAllowance(tx, brainId)),

    // ---------- a Brain's own rules, where it differs from Kurallar (migration 0058) ----------
    ownRules: (brainId: string) => work(pool, (tx) => ownRules(tx, brainId)),
    /** One own value set; one audit line with both values. */
    setOwnRule: (brainId: string, personId: string, key: string, value: number | string) =>
      work(pool, (tx) => setOwnRule(tx, brainId, personId, key, value)),
    /** One own value taken back to the house's. False when the Brain had none. */
    resetOwnRule: (brainId: string, personId: string, key: string) =>
      work(pool, (tx) => resetOwnRule(tx, brainId, personId, key)),

    // ---------- Alt gruplar in Alanlar (S6.1; data/subgroups.ts). Each act writes its one Geçmiş line ----------
    subgroups: {
      /** The line in force: the Brain's own, else the house's; and the count of each section at it. */
      counts: (brainId: string, house: number) =>
        work(pool, (tx) =>
          inBrain(tx, brainId, async () => {
            const own = await subgroups.ownLine(tx, brainId);
            const line = own ?? house;
            return { line, own, sections: await subgroups.subgroupCounts(tx, brainId, line) };
          }),
        ),
      section: (brainId: string, code: string, house: number) =>
        work(pool, (tx) =>
          inBrain(tx, brainId, async () =>
            subgroups.sectionSubgroups(
              tx,
              brainId,
              code,
              (await subgroups.ownLine(tx, brainId)) ?? house,
            ),
          ),
        ),
      rename: (brainId: string, personId: string, id: string, name: string) =>
        workAgain(pool, (tx) => subgroups.renameSubgroup(tx, brainId, personId, id, name)),
      merge: (brainId: string, personId: string, a: string, b: string, house: number) =>
        workAgain(pool, (tx) => subgroups.mergeSubgroups(tx, brainId, personId, a, b, house)),
      /** The Brain's own line, or null (it keeps the file's). */
      ownLine: (brainId: string) =>
        work(pool, (tx) => inBrain(tx, brainId, () => subgroups.ownLine(tx, brainId))),
      undoMerge: (brainId: string, personId: string, matchId: string) =>
        workAgain(pool, (tx) => subgroups.undoSubgroupMerge(tx, brainId, personId, matchId)),
      make: (brainId: string, personId: string, id: string) =>
        workAgain(pool, (tx) => subgroups.makeSubgroup(tx, brainId, personId, id)),
      setLine: (brainId: string, personId: string, value: number, house: number) =>
        work(pool, (tx) =>
          inBrain(tx, brainId, () => subgroups.setLine(tx, brainId, personId, value, house)),
        ),
    },

    // ---------- a Brain's package and its lifts (migration 0038) ----------
    /** GET package: the open package, the storage in force, this UTC month and its lifts. */
    packageNow: (brainId: string, now: Date, zone?: string) =>
      work(pool, (tx) => packageNow(tx, brainId, now, zone)),
    /** PUT package: a new open package; the old one closes in the same transaction. One audit line. */
    setPackage: (brainId: string, personId: string, next: NewPackage) =>
      work(pool, (tx) => setPackage(tx, brainId, personId, next)),
    /** POST package/lifts: a lift for this month of the Brain (zone: month_time_zone). One audit line. */
    addLift: (
      brainId: string,
      personId: string,
      lift: { amount_usd: number; reason: string },
      now: Date,
      zone?: string,
    ) => work(pool, (tx) => addLift(tx, brainId, personId, lift, now, zone)),

    // ---------- teams (C6) ----------
    /** GET /api/teams: each team's tasks working, waiting for a person and stopped (data/teams.ts). */
    teamCounts: (teams: Parameters<typeof teamCounts>[1]) =>
      work(pool, (tx) => teamCounts(tx, teams)),
    /** GET /api/teams/:team/tasks: one page of a team's tasks, newest first. */
    teamTasks: (workers: string[], page: Parameters<typeof teamTasks>[2]) =>
      work(pool, (tx) => teamTasks(tx, workers, page)),

    // ---------- the level 3 switch (src/data/privacy.ts) ----------
    /** POST /api/brains/:slug/privacy. "not_found" for no Brain; "brain_archived" for an archived one. */
    setHoldLevel3: (slug: string, personId: string, on: boolean) =>
      workAgain(pool, async (tx) => {
        const rows = await tx.query<{ id: string; life: BrainLife }>(
          "select id::text, life from brain where slug = $1",
          [slug],
        );
        const brain = rows[0];
        if (!brain) return "not_found" as const;
        if (isClosedLife(brain.life)) return "brain_archived" as const;
        return setHoldLevel3(tx, brain.id, personId, on);
      }),

    // ---------- a Brain's own sections (src/data/sections.ts; api.md, "A Brain's sections") ----------
    sections: {
      /** GET /api/brains/:slug/sections. Null: no such Brain. */
      list: (slug: string) =>
        work(pool, async (tx) => {
          const brain = await brainBySlug(tx, slug);
          return brain ? brainSections(tx, brain.id) : null;
        }),
      /** PATCH /api/brains/:slug/sections/:code: one write and one audit line. */
      set: (slug: string, code: string, change: SectionChange, personId: string) =>
        workAgain(pool, async (tx) => {
          const brain = await brainBySlug(tx, slug);
          if (!brain) return "not_found" as const;
          if (isClosedLife(brain.life)) return "brain_archived" as const;
          return setBrainSection(tx, brain.id, code, change, personId);
        }),
      /** POST /api/brains/:slug/sections/:code/reset: back to the kind's default, one audit line. */
      reset: (slug: string, code: string, personId: string) =>
        workAgain(pool, async (tx) => {
          const brain = await brainBySlug(tx, slug);
          if (!brain) return "not_found" as const;
          if (isClosedLife(brain.life)) return "brain_archived" as const;
          return resetBrainSection(tx, brain.id, code, personId);
        }),
    },

    // ---------- jobs (src/data/jobs.ts; api.md "Jobs", migration 0040) ----------
    jobs: {
      /** GET /api/jobs/:id: a job, its steps and its notes. Null: not the first task of a job. */
      read: (id: string) => work(pool, (tx) => readJob(tx, id)),
      /** POST /api/jobs/:id/notes. */
      note: (id: string, personId: string, body: string) =>
        workAgain(pool, (tx) => addJobNote(tx, id, personId, body)),
      /** POST /api/jobs/:id/end ("İşi bitir"). */
      end: (id: string, personId: string) => workAgain(pool, (tx) => endJob(tx, id, personId)),
      /** The loop puts a step it holds to wait for a person. */
      waitForPerson: (input: Parameters<typeof waitForPerson>[1]) =>
        work(pool, (tx) => waitForPerson(tx, input)),
      /** A1.1: a step the loop holds asks a person and waits on the item. Null: no longer the runner's. */
      ask: (input: Parameters<typeof askPerson>[1]) => work(pool, (tx) => askPerson(tx, input)),
      /** A1.1: the answers a step has had (its questions, approvals and caps), oldest first. */
      answers: (taskId: string) => work(pool, (tx) => answersOf(tx, taskId)),
      /** A3.1: the newest team gate a step asked at, answered or not. */
      gateOf: (taskId: string) => work(pool, (tx) => gateOfTask(tx, taskId)),
      /** The notes of a job, oldest first, for its next step. */
      notes: (rootId: string, brainId: string | null) =>
        work(pool, (tx) => notesOfJob(tx, rootId, brainId)),
      /** A1.2: the notes of the job a task belongs to, oldest first: the loop puts them on top of the step's input. */
      notesOfStep: (taskId: string, madeBefore = false) =>
        work(pool, (tx) => notesOfStep(tx, taskId, madeBefore)),
      /** GET /api/jobs: the person's open jobs and every job that waits for a person. */
      open: (personId: string) => work(pool, (tx) => openJobs(tx, personId)),
      /**
       * GET /api/queues: per worker, what waits and since when, in one Brain or all; and, when stuckMinutes is given,
       * how many open jobs are stuck (the rule "Tekrar dene" uses). Null: no Brain of that slug.
       */
      queues: (slug: string | null, stuckMinutes: number | null) =>
        work(pool, async (tx) => {
          let brainId: string | null = null;
          if (slug !== null) {
            const brain = await brainBySlug(tx, slug);
            if (!brain) return null;
            brainId = brain.id;
          }
          return {
            queues: await queueWaits(tx, brainId),
            jobs: await queueJobs(tx, brainId),
            stuck: stuckMinutes === null ? null : await stuckJobs(tx, brainId, stuckMinutes),
          };
        }),
      /** POST /api/jobs/:id/retry ("Tekrar dene"): a stuck job back in line. */
      retry: (id: string, personId: string, stuckMinutes: number) =>
        workAgain(pool, (tx) => retryJob(tx, id, personId, stuckMinutes)),
      /**
       * GET /api/brains/:slug/teams: the Brain (kind and slug, to pick its teams) and its open jobs by the worker of
       * their first task. Null: no Brain of that slug.
       */
      ofBrain: (slug: string) =>
        work(pool, async (tx) => {
          const brain = await brainBySlug(tx, slug);
          if (!brain) return null;
          return {
            brain: { slug: brain.slug, kind: brain.kind },
            open: await openJobsOfBrain(tx, brain.id),
            stats: await jobStatsOfBrain(tx, brain.id),
            paused: await pausesOfBrain(tx, brain.id),
          };
        }),
      /** F5.9: how long each team's jobs take, over every Brain (one statement). */
      takes: (pairs: { team: string; worker: string }[]) =>
        work(pool, (tx) => teamTakes(tx, pairs)),
      /** A2-R2: one team's jobs in one Brain, newest first. Null: no such Brain. */
      ofTeam: (
        slug: string,
        team: { workers: string[]; has: (brain: { slug: string; kind: string }) => boolean },
        page: { before: string | null; beforeId: string | null; limit: number },
      ) =>
        work(pool, async (tx) => {
          const brain = await brainBySlug(tx, slug);
          // A team this Brain does not have is no team here (teamOfBrain, as the team list judges it).
          if (!brain || !team.has({ slug: brain.slug, kind: brain.kind })) return null;
          return teamJobsOfBrain(tx, brain.id, team.workers, page);
        }),
      /** Contract line F3.5: one team's finished work and what became of it in one Brain. Null: no such Brain. */
      outputsOfTeam: (
        slug: string,
        team: { workers: string[]; has: (brain: { slug: string; kind: string }) => boolean },
        page: { days: number; before: string | null; beforeId: string | null; limit: number },
      ) =>
        work(pool, async (tx) => {
          const brain = await brainBySlug(tx, slug);
          if (!brain || !team.has({ slug: brain.slug, kind: brain.kind })) return null;
          return teamOutputsOfBrain(tx, brain.id, team.workers, page, reports.titleOf);
        }),
      /** Contract list 7, line 9: one team's jobs in every Brain the team has, newest first. */
      ofTeamAll: (
        workers: string[],
        brains: Parameters<typeof teamJobsAll>[2],
        page: { before: string | null; beforeId: string | null; limit: number },
      ) => work(pool, (tx) => teamJobsAll(tx, workers, brains, page)),
      /** GET /api/tasks/:id: one task and its log lines. Null: no such task. */
      trace: (id: string) => work(pool, (tx) => readTaskTrace(tx, id)),
      /** The loop's sweep of waits that ran out. */
      endExpiredWaits: () => work(pool, (tx) => endExpiredWaits(tx)),
      /** S2.2. The loop's new-month round: the steps that wait on a Brain's limit of a month before `monthFirst` go on. */
      liftForNewMonth: (monthFirst: string) =>
        work(pool, (tx) => liftCapWaits(tx, { brainId: null, why: "month", monthFirst })),
    },

    // ---------- the worker switch (src/data/switches.ts; api.md C6) ----------
    switches: {
      /** POST /api/workers/:worker/pause and /resume: one upsert and one audit line. */
      set: (worker: string, paused: boolean, personId: string) =>
        workAgain(pool, (tx) => setPaused(tx, worker, paused, personId)),
      /** True when the worker has a card. */
      known: (worker: string) => work(pool, (tx) => workerKnown(tx, worker)),
    },

    // ---------- Duraklat per team per Brain (src/data/team-pause.ts; A1.3, migration 0053) ----------
    teamPause: {
      /** POST /api/brains/:slug/teams/:team/pause. Null: no Brain of that slug. */
      pause: (
        slug: string,
        input: { team: string; firstWorker: string; reason: string; personId: string },
      ) =>
        workAgain(pool, async (tx) => {
          const brain = await brainBySlug(tx, slug);
          if (!brain) return null;
          return pauseTeam(tx, { ...input, brainId: brain.id });
        }),
      /** POST /api/brains/:slug/teams/:team/resume. Null: no Brain of that slug; false: it was not paused. */
      resume: (slug: string, input: { team: string; personId: string }) =>
        workAgain(pool, async (tx) => {
          const brain = await brainBySlug(tx, slug);
          if (!brain) return null;
          return resumeTeam(tx, { ...input, brainId: brain.id });
        }),
    },

    /** The words of the pages a customer's team read so many days ago or earlier, deleted. The loop's round. */
    forgetPages: (days: number, now: Date) => forgetPages(pool, days, now),

    // ---------- archive a Brain (src/data/archive.ts; api.md C12) ----------
    /** POST /api/brains/:slug/archive. "not_found", "own", or how many tasks it stopped. */
    archive: (slug: string, personId: string) =>
      workAgain(pool, (tx) => archiveBrain(tx, slug, personId)),
    /** POST /api/brains/:slug/pause, /resume, /unarchive (migration 0037). */
    moveLife: (slug: string, move: LifeMove, personId: string) =>
      workAgain(pool, (tx) => moveLife(tx, slug, move, personId)),

    // ---------- a Brain's copies (src/data/copies.ts; plan 3, task U2.1; 0064) ----------
    copies: {
      /** The Brain a copy call names: its id, kind and life. Null: no such Brain. */
      brain: (slug: string) =>
        work(pool, async (tx) => {
          const b = await brainBySlug(tx, slug);
          return b ? { id: b.id, kind: b.kind, life: b.life, name: b.name } : null;
        }),
      /** Makes one copy into the copy store (throws CopyFailed). */
      make: (store: FileStore, input: Parameters<typeof makeCopy>[2]) =>
        makeCopy(pool, store, input),
      /** The Brain's copies still kept, newest first. */
      list: (brainId: string, limit: number) =>
        work(pool, (tx) => inBrain(tx, brainId, () => copiesOf(tx, brainId, limit))),
    },

    // ---------- a re-sort's preview (src/data/resection.ts; plan 6, S3.1; 0073). Founders only: never in FACE ----------
    resections: {
      /** The Brain a re-sort call names: its id and life. Null: no such Brain. */
      brain: (slug: string) =>
        work(pool, async (tx) => {
          const b = await brainBySlug(tx, slug);
          return b ? { id: b.id, life: b.life } : null;
        }),
      /** POST /api/brains/:slug/resections: a draft, priced. Nothing live changes. */
      draft: (brainId: string, ...rest: Tail<Parameters<typeof draftResection>>) =>
        workAgain(pool, (tx) => draftResection(tx, brainId, ...rest)),
      /** POST /api/brains/:slug/resections/:id/preview ("Önizle"): queues the one run. */
      preview: (brainId: string, ...rest: Tail<Parameters<typeof previewResection>>) =>
        workAgain(pool, (tx) => previewResection(tx, brainId, ...rest)),
      /** GET /api/brains/:slug/resections/:id: the draft, its counts and its first ten moves. */
      read: (brainId: string, id: string) => work(pool, (tx) => readResection(tx, brainId, id)),
      /** GET /api/brains/:slug/resections: the newest drafts. */
      list: (brainId: string) => work(pool, (tx) => listResections(tx, brainId)),
      /** The run (work/resection.ts): the draft's areas, the live facts, its end. */
      run: (brainId: string, id: string) => work(pool, (tx) => resectionRun(tx, brainId, id)),
      facts: (brainId: string) => work(pool, (tx) => resectionFacts(tx, brainId)),
      finish: (brainId: string, ...rest: Tail<Parameters<typeof finishResection>>) =>
        workAgain(pool, (tx) => finishResection(tx, brainId, ...rest)),
      fail: (brainId: string, id: string, taskId: string) =>
        workAgain(pool, (tx) => failResection(tx, brainId, id, taskId)),
      /** One finished call's answers, kept so a run taken again does not send that call again. */
      keep: (brainId: string, ...rest: Tail<Parameters<typeof keepResectionAnswers>>) =>
        workAgain(pool, (tx) => keepResectionAnswers(tx, brainId, ...rest)),
      /**
       * POST /api/brains/:slug/resections/:id/apply ("Uygula", S3.2): the checks, then a copy of the Brain (U2.1, why
       * "resort"), then the apply in one piece of work (it checks again under the Brain's lock). No copy store, or a
       * copy that fails: copy_failed, and the act does not start.
       */
      apply: async (
        copies: FileStore | null,
        log: (line: string) => void,
        brainId: string,
        id: string,
        personId: string,
        now: Date,
        includeOutOfOurs = false,
      ) => {
        const ready = await work(pool, (tx) => checkApplyResection(tx, brainId, id));
        if (ready !== "ok") return ready;
        // The log gets ids and the error's kind only: never a Brain's name or text.
        if (copies === null) {
          log(`resection ${id}: no copy store, the apply did not start`);
          return "copy_failed" as const;
        }
        let copyId: string;
        try {
          copyId = (await makeCopy(pool, copies, { brainId, why: "resort", personId })).id;
        } catch (cause) {
          log(
            `resection ${id}: the copy failed (${cause instanceof Error ? cause.name : "error"}), the apply did not start`,
          );
          return "copy_failed" as const;
        }
        try {
          return await workAgain(pool, (tx) =>
            applyResection(tx, brainId, id, personId, now, copyId, includeOutOfOurs),
          );
        } catch (cause) {
          // The set moved under the apply: the piece of work rolled back, nothing changed.
          if (cause instanceof SetChanged) return "set_changed" as const;
          throw cause;
        }
      },
      /** POST /api/brains/:slug/resections/:id/undo ("Geri al", S3.2): for 30 days after the apply. */
      undo: (brainId: string, ...rest: Tail<Parameters<typeof undoResection>>) =>
        workAgain(pool, (tx) => undoResection(tx, brainId, ...rest)),
    },

    // ---------- the danger acts (src/data/danger.ts; plan 6, task S4.1). Only routes/danger.ts calls these. ----------
    danger: {
      brain: (slug: string) => work(pool, (tx) => dangerBrain(tx, slug)),
      /** 0072 (S4.1b): the loop's upkeep writes the day cards of Brains whose deletion day came (work/loop.ts). */
      dayCards: (today: string) => work(pool, (tx) => dangerDayCards(tx, today)),
      read: (brain: Parameters<typeof dangerRead>[1], waits: WaitDays | null) =>
        dangerRead(pool, brain, waits),
      ask: (copies: FileStore | null, ...rest: Tail<Parameters<typeof askDanger>>) =>
        askDanger(pool, copies, ...rest),
      confirm: (copies: FileStore | null, ...rest: Tail<Parameters<typeof confirmDanger>>) =>
        confirmDanger(pool, copies, ...rest),
      cancel: (
        ...rest: Parameters<typeof cancelDanger> extends [unknown, ...infer R] ? R : never
      ) => cancelDanger(pool, ...rest),
      cancelWait: (brain: Parameters<typeof cancelDeleteWait>[1], personId: string) =>
        cancelDeleteWait(pool, brain, { personId }),
    },

    // ---------- Bekleyen and the clash groups (src/data/queue.ts) ----------
    queue: {
      /** GET /api/queue. Null: no Brain with this slug. */
      list: (filter: Parameters<typeof queueList>[1]) => work(pool, (tx) => queueList(tx, filter)),
      /** POST /api/queue/:id/decide. A refusal comes back as { refused }, and nothing was written. */
      decide: (id: string, personId: string, body: Parameters<typeof decideItem>[3]) =>
        refused(workAgain(pool, (tx) => decideItem(tx, id, personId, body))),
      /** GET /api/queue/file/:record_id (line E4): the open questions of one file. Null: none. */
      fileItems: (recordId: string) => work(pool, (tx) => fileItems(tx, recordId)),
      /** POST /api/queue/file/:record_id/decide (line E4, "Hepsini onayla"): all of the file's items, in one piece of work. */
      decideFile: (recordId: string, personId: string) =>
        refused(workAgain(pool, (tx) => decideFile(tx, recordId, personId))),
      group: (slug: string, id: string) => work(pool, (tx) => clashGroup(tx, slug, id)),
      groupItems: (
        slug: string,
        id: string,
        after: Parameters<typeof clashItems>[3],
        limit: number,
      ) => work(pool, (tx) => clashItems(tx, slug, id, after, limit)),
      decideGroup: (
        slug: string,
        id: string,
        personId: string,
        body: Parameters<typeof decideGroup>[4],
      ) => refused(workAgain(pool, (tx) => decideGroup(tx, slug, id, personId, body))),
    },

    // ---------- change sets and Kaldır (B10A; src/data/changes.ts) ----------
    changes: {
      list: (slug: string, filter: Parameters<typeof changeSets.changeList>[2]) =>
        work(pool, (tx) => changeSets.changeList(tx, slug, filter)),
      read: (slug: string, id: string, examples: number) =>
        work(pool, (tx) => changeSets.changeRead(tx, slug, id, examples)),
      lines: (slug: string, id: string, after: number, limit: number) =>
        work(pool, (tx) => changeSets.changeLines(tx, slug, id, after, limit)),
      approve: (slug: string, id: string, personId: string) =>
        changeSets.refusedChange(
          workAgain(pool, (tx) => changeSets.approveChange(tx, slug, id, personId)),
        ),
      dismiss: (slug: string, id: string, personId: string) =>
        changeSets.refusedChange(
          workAgain(pool, (tx) => changeSets.dismissChange(tx, slug, id, personId)),
        ),
      undo: (slug: string, id: string, personId: string) =>
        changeSets.refusedChange(
          workAgain(pool, (tx) => changeSets.undoChange(tx, slug, id, personId)),
        ),
      remove: (slug: string, recordId: string, personId: string) =>
        changeSets.refusedChange(
          workAgain(pool, (tx) => changeSets.removeFile(tx, slug, recordId, personId)),
        ),
      /** One page of an apply or an undo: one piece of work, run again when the database ends it for a deadlock. */
      page: (brainId: string, setId: string, what: "apply" | "undo", by?: changeSets.PageBy) =>
        workAgain(pool, (tx) =>
          what === "apply"
            ? changeSets.applyPage(tx, brainId, setId, by)
            : changeSets.undoPage(tx, brainId, setId, by),
        ),
      brainOfSet: (setId: string) => work(pool, (tx) => changeSets.brainOfSet(tx, setId)),
      // ---------- the file actions (B10C; src/data/file-actions.ts) ----------
      /** Whether a record can be replaced by a new version (the upload asks before it stores a byte). */
      replacesOk: (brainId: string, oldId: string) =>
        work(pool, (tx) => inBrain(tx, brainId, () => fileActions.replacesOk(tx, brainId, oldId))),
      /** A Yeni sürüm that waits for its file: one look, run again on a deadlock. */
      fill: (brainId: string, setId: string, by?: fileActions.FillBy) =>
        workAgain(pool, (tx) => fileActions.fillReplace(tx, brainId, setId, by)),
      /** POST files/:id/resort. */
      resort: (slug: string, recordId: string, personId: string, hint: string) =>
        changeSets.refusedChange(
          workAgain(pool, async (tx) => {
            const brain = await tx.query<{ id: string; life: BrainLife }>(
              "select id::text, life from brain where slug = $1",
              [slug],
            );
            const b = brain[0];
            if (!b) throw new changeSets.ChangeRefusal("not_found");
            if (isClosedLife(b.life)) throw new changeSets.ChangeRefusal("brain_archived");
            const view = await askedAsOf(tx, b.id);
            return fileActions.resortFile(tx, b.id, recordId, personId, hint, view.level);
          }),
        ),
      // ---------- the Düzeltici (B10B) ----------
      /** POST changes: the person's words as a note, the set and the Düzeltici's task, in one piece of work. */
      start: (
        slug: string,
        personId: string,
        body: Parameters<typeof changeSets.startFix>[3],
        limits: changeSets.FixLimits,
        view?: Parameters<typeof changeSets.startFix>[5],
      ) =>
        changeSets.refusedChange(
          workAgain(pool, (tx) => changeSets.startFix(tx, slug, personId, body, limits, view)),
        ),
      fixToDo: (brainId: string, setId: string) =>
        work(pool, (tx) => changeSets.fixToDo(tx, brainId, setId)),
      fixView: (brainId: string) => work(pool, (tx) => changeSets.fixView(tx, brainId)),
      candidates: (
        brainId: string,
        view: Parameters<typeof changeSets.changeCandidates>[2],
        input: Parameters<typeof changeSets.changeCandidates>[3],
      ) => work(pool, (tx) => changeSets.changeCandidates(tx, brainId, view, input)),
      targetCandidate: (
        brainId: string,
        view: Parameters<typeof changeSets.targetCandidate>[2],
        claimId: string,
      ) => work(pool, (tx) => changeSets.targetCandidate(tx, brainId, view, claimId)),
      passageWords: (
        brainId: string,
        view: Parameters<typeof changeSets.passageWords>[2],
        ids: string[],
      ) => work(pool, (tx) => changeSets.passageWords(tx, brainId, view, ids)),
      /** The last piece of work of a run: new facts, lines and the open item, all or none. Run again on a deadlock. */
      propose: (
        brainId: string,
        by: Parameters<typeof changeSets.writeProposal>[2],
        setId: string,
        view: Parameters<typeof changeSets.writeProposal>[4],
        lines: Parameters<typeof changeSets.writeProposal>[5],
      ) => workAgain(pool, (tx) => changeSets.writeProposal(tx, brainId, by, setId, view, lines)),
      failFix: (
        brainId: string,
        by: Parameters<typeof changeSets.failFix>[2],
        setId: string,
        code: changeSets.FixFailure,
      ) => workAgain(pool, (tx) => changeSets.failFix(tx, brainId, by, setId, code)),
      /** A fresh task for a set left `applying` or `undoing`. Null: it is neither. */
      resume: (brainId: string, setId: string) =>
        workAgain(pool, (tx) => changeSets.resumeChange(tx, brainId, setId)),
    },

    // ---------- the upload review (src/data/review.ts; job B2b) ----------
    review: {
      roundBatches: (brainId: string, since: Date, limit: number) =>
        work(pool, (tx) => review.roundBatches(tx, brainId, since, limit)),
      counts: (brainId: string, batchId: string) =>
        work(pool, (tx) => review.batchCounts(tx, brainId, batchId)),
      tasksOpen: (brainId: string, batchId: string) =>
        work(pool, (tx) => review.tasksOpen(tx, brainId, batchId)),
      queue: (brainId: string, batchId: string, dedupe: string) =>
        work(pool, (tx) => review.queueReview(tx, brainId, batchId, dedupe)),
      taskState: (brainId: string, batchId: string, taskId: string) =>
        work(pool, (tx) => review.taskState(tx, brainId, batchId, taskId)),
      sampleFiles: (brainId: string, batchId: string, start: string, limit: number) =>
        work(pool, (tx) => review.sampleFiles(tx, brainId, batchId, start, limit)),
      factsOfFiles: (brainId: string, fileIds: string[], perFile: number, maxLevel: number) =>
        work(pool, (tx) => review.factsOfFiles(tx, brainId, fileIds, perFile, maxLevel)),
      topUpdates: (
        brainId: string,
        batchId: string,
        limit: number,
        perFile: number,
        maxLevel: number,
      ) => work(pool, (tx) => review.topUpdates(tx, brainId, batchId, limit, perFile, maxLevel)),
      /** One edition, all or none, under the drop's lock. */
      write: (brainId: string, edition: Parameters<typeof review.writeEdition>[2]) =>
        work(pool, (tx) => review.writeEdition(tx, brainId, edition)),
    },

    // ---------- the month's money, for the top bar ----------
    /** The month's steps' cost and its cap. "month" is the wrapper's own window (monthWindow). */
    monthMoney: (month: MonthWindow) => work(pool, (tx) => monthMoney(tx, month)),
    /** Contract list 7, line 3: today's spend, Istanbul day. */
    spentToday: (now: Date) => work(pool, (tx) => spentToday(tx, now)),

    // ---------- money: only the model wrapper (src/model/) calls these ----------
    // Work before a call is sent may give up: its wait for a connection ends after poolWaitMs
    // (PoolWaitEnded), and nothing was sent or held. Work after a call was sent (writeStep,
    // markUnrecorded, priceOn) waits for a connection as long as it takes: the call may have
    // been billed, and its step must be written.
    moneyPlan: (input: Parameters<typeof moneyPlan>[1]) =>
      work(pool, (tx) => moneyPlan(tx, input), before),
    priceOn: (model: string, day: string) => work(pool, (tx) => priceOn(tx, model, day)),
    /**
     * Checks the caps under the month's lock and the task's row, and holds the worst case, or
     * writes the refusal: in one piece of work, so two calls at once cannot both pass. "busy"
     * when a lock was not had within lockWaitMs: then nothing was held or written.
     */
    reserve: async (
      input: Parameters<typeof reserve>[1],
      decide: Parameters<typeof reserve>[2],
    ): Promise<Reserved> => {
      try {
        return await work(pool, (tx) => reserve(tx, input, decide), before);
      } catch (cause) {
        if (lockTimedOut(cause)) return { kind: "busy", lock: busyLock(cause) };
        throw cause;
      }
    },
    /**
     * One step, in its own short piece of work, so it is saved right after it got its number.
     * "hold" is what its call held, taken back as the real cost goes in, unless the sweep took
     * it already.
     */
    writeStep: (step: NewStep, hold?: Hold) => work(pool, (tx) => writeStep(tx, step, hold)),
    /** A step of a call that was not sent (a note), with no hold. It may give up, as above. */
    writeNote: (step: NewStep) => work(pool, (tx) => writeStep(tx, step), before),
    /** The refused step, the task stopped and the "spend" Queue item: all, or none. */
    refuseCall: (refusal: Refusal) => work(pool, (tx) => refuse(tx, refusal), before),
    /**
     * A billed call whose step could not be written: the task is failed, with a handover. When
     * the call's step is there after all (its COMMIT went through), nothing is changed and that
     * step is returned.
     */
    markUnrecorded: (taskId: string, handover: string, hold?: Hold, callId?: string) =>
      work(pool, (tx) => markUnrecorded(tx, taskId, handover, hold, callId)),
    /** The sweep of holds whose runner is gone. moneyPlan runs it too, at the start of each call. */
    releaseDeadHolds: () => work(pool, (tx) => releaseDeadHolds(tx)),
    /**
     * The batch door's rows (model_batch, 0048; src/data/batch.ts). Only the money wrapper calls these. Work after a
     * request was held or sent waits for its connection as long as it takes, as for a step.
     */
    modelBatch: {
      latestOf: (taskId: string, target: string) =>
        work(pool, (tx) => modelBatch.latestOf(tx, taskId, target)),
      addRequest: (row: Parameters<typeof modelBatch.addRequest>[1]) =>
        work(pool, (tx) => modelBatch.addRequest(tx, row)),
      markSending: (ids: string[], batchKey: string) =>
        work(pool, (tx) => modelBatch.markSending(tx, ids, batchKey)),
      markOpen: (batchKey: string, providerBatchId: string) =>
        work(pool, (tx) => modelBatch.markOpen(tx, batchKey, providerBatchId)),
      dueBatches: (everySeconds: number) =>
        work(pool, (tx) => modelBatch.dueBatches(tx, everySeconds)),
      openOf: (providerBatchId: string) =>
        work(pool, (tx) => modelBatch.openOf(tx, providerBatchId)),
      staleRequests: (staleSeconds: number, mine: string[]) =>
        work(pool, (tx) => modelBatch.staleRequests(tx, staleSeconds, mine)),
      settle: (id: string, end: modelBatch.BatchEnd, step: modelBatch.BatchStep) =>
        work(pool, (tx) => modelBatch.settle(tx, id, end, step)),
      markTold: (id: string) => work(pool, (tx) => modelBatch.markTold(tx, id)),
      anyFor: (taskId: string) => work(pool, (tx) => modelBatch.anyFor(tx, taskId)),
      gateOf: (taskId: string) => work(pool, (tx) => modelBatch.gateOf(tx, taskId)),
      brainIdsOf: (slugs: readonly string[]) =>
        work(pool, (tx) => modelBatch.brainIdsOf(tx, slugs)),
      stepOfRequest: (row: Pick<modelBatch.BatchRow, "id" | "task_id">) =>
        work(pool, (tx) => modelBatch.stepOfRequest(tx, row)),
    },
    spentBetween: (from: Date, to: Date) => work(pool, (tx) => spentBetween(tx, from, to)),

    // ---------- a named run with a cap of its own (src/data/runs.ts) ----------
    /** The run that is open now, with its money. Null when none is. */
    openRun: () => work(pool, (tx) => openRun(tx)),
    /** The last run of this name, open or closed; with no name, the run opened last. */
    runReport: async (name?: string) =>
      work(pool, async (tx) => {
        const which = name ?? (await lastRunName(tx));
        return which === null ? null : runReport(tx, which);
      }),
    /** Opens a run under the month's lock. "refused" with a reason, also when the lock was busy. */
    startRun: async (input: Parameters<typeof startRun>[1]): Promise<RunChange> => {
      try {
        return await work(pool, (tx) => startRun(tx, input));
      } catch (cause) {
        if (!lockTimedOut(cause)) throw cause;
        return { kind: "refused", why: "the month's money was in use by other work; try again" };
      }
    },
    /** Stops a task a command queued that the loop did not take: the run's cap was reached. */
    stopQueuedTask: (taskId: string, why: string) =>
      work(pool, (tx) => stopQueuedTask(tx, taskId, why)),
    /** Closes the open run under the month's lock. */
    stopRun: async (input: Parameters<typeof stopRun>[1]): Promise<RunChange> => {
      try {
        return await work(pool, (tx) => stopRun(tx, input));
      } catch (cause) {
        if (!lockTimedOut(cause)) throw cause;
        return { kind: "refused", why: "the month's money was in use by other work; try again" };
      }
    },

    // ---------- the worker loop ----------
    /**
     * Gives waiting follow-up tasks of the record service their card's budget and queues them,
     * inside the month's cap (src/data/follow-ups.ts). "busy" when the month's lock was not had
     * within lockWaitMs, or no connection was free in time: then nothing changed.
     */
    fundFollowUps: async (input: Parameters<typeof fundFollowUps>[1]): Promise<FundRound> => {
      try {
        return await work(pool, (tx) => fundFollowUps(tx, input), before);
      } catch (cause) {
        if (lockTimedOut(cause) || cause instanceof PoolWaitEnded) return { kind: "busy" };
        throw cause;
      }
    },

    // ---------- worker cards ----------
    /** Writes the cards of workers/ (pnpm workers:sync), all in one piece of work. */
    syncCards: (cards: Parameters<typeof syncCards>[1]) => work(pool, (tx) => syncCards(tx, cards)),
    currentCard: (worker: string) => work(pool, (tx) => currentCard(tx, worker)),

    // ---------- the worker loop: steps 1, 2 and 7 (src/work/run.ts) ----------
    takeTask: (input: Parameters<typeof takeTask>[1]) => work(pool, (tx) => takeTask(tx, input)),
    dueModelTask: (workers: string[]) => work(pool, (tx) => dueModelTask(tx, workers)),
    dueHeldTask: (workers: string[]) => work(pool, (tx) => dueHeldTask(tx, workers)),
    taskWorker: (id: string) => work(pool, (tx) => taskWorker(tx, id)),
    /**
     * Task T6: stops at most `limit` queued or waiting tasks of an archived Brain, the ones that landed there after
     * the archive (a run that ended "later", a follow-up). Running, done, failed and stopped tasks are not touched.
     */
    stopArchivedTasks: (limit: number) =>
      work(pool, async (tx) =>
        (
          await tx.query<{ id: string }>(
            `update task set state = 'stopped', handover = 'brain archived', lease_until = null, stop_reason = 'brain',
                             wait_reason = null, wait_since = null, wait_until = null, wait_item = null
              where id in (select t.id from task t join brain b on b.id = t.brain_id
                            where b.life in ('archived', 'to_be_deleted') and t.state in ('queued', 'waiting', 'person')
                            limit $1 for update of t skip locked)
              returning id::text`,
            [limit],
          )
        ).map((r) => r.id),
      ),
    /**
     * Task T6: for each paused worker (at most 50), its oldest due task, the one a "paused" note is written on
     * (src/work/loop.ts, pausedNotes). Reads only: nothing is taken. One statement for the switches, one a worker.
     */
    duePausedTasks: () =>
      work(pool, async (tx) => {
        const paused = await tx.query<{ worker: string }>(
          "select worker from worker_switch where paused order by worker limit 50",
        );
        const due: { id: string; worker: string; brainId: string }[] = [];
        for (const { worker } of paused) {
          const rows = await tx.query<{ id: string; brainId: string }>(
            `select id::text, brain_id::text as "brainId" from task
              where worker = $1 and state = 'queued' and wake_at <= now() and brain_id is not null
                and not exists (select 1 from brain b where b.id = task.brain_id and b.life <> 'active')
              order by wake_at limit 1`,
            [worker],
          );
          const r = rows[0];
          if (r) due.push({ id: r.id, worker, brainId: r.brainId });
        }
        // A1.3: for each team paused in a Brain (at most 50), its oldest due task there, so the screen can say
        // "Duraklatıldı" and a job's why reads "paused".
        const held = await tx.query<{ id: string; worker: string; brainId: string }>(
          `select x.id::text, x.worker, x.brain_id::text as "brainId"
             from (select b.id as brain_id, e.value ->> 'first' as first_worker
                     from brain b cross join lateral jsonb_each(b.team_pauses) e
                    where b.life = 'active' and b.team_pauses <> '{}'::jsonb
                    order by e.value ->> 'at' limit 50) p
             cross join lateral (
               select t.id, t.worker, t.brain_id from task t join task r on r.id = t.root_id
                where t.brain_id = p.brain_id and r.worker = p.first_worker
                  and t.state = 'queued' and t.wake_at <= now()
                order by t.wake_at limit 1) x`,
        );
        due.push(...held);
        return due;
      }),
    keepLease: (task: { id: string; attempts: number }, seconds: number) =>
      work(pool, (tx) => keepLease(tx, task, seconds)),
    stillOurs: (task: { id: string; attempts: number }) => work(pool, (tx) => stillOurs(tx, task)),
    endRun: (
      task: { id: string; attempts: number },
      state: "done" | "failed" | "stopped",
      handover: string,
    ) => work(pool, (tx) => endRun(tx, task, state, handover)),
    /** A1.1: ends a run the money wrapper stopped at a cap: it waits for a person, stops, or was lost. */
    endCapRun: (task: { id: string; attempts: number }, handover: string, stop: boolean) =>
      work(pool, (tx) => endCapRun(tx, task, handover, stop)),
    stepsOfTask: (taskId: string) => work(pool, (tx) => stepsOfTask(tx, taskId)),
    /** A3.1: the workers of the job's chain up to this task, its first task first. */
    chainOfTask: (taskId: string) => work(pool, (tx) => chainOfTask(tx, taskId)),
    /** Ends a run that comes back later: queued again with wake_at, its first take given back. False: not running any more. */
    endLater: (
      task: { id: string; attempts: number },
      seconds: number,
      handover: string,
      giveBack: "only" | "one" = "only",
    ) => work(pool, (tx) => endLater(tx, task, seconds, handover, giveBack)),
    /** Follow-up tasks for an event, given their budget under the month's lock. "busy": none. */
    startFollowUps: async (
      input: Parameters<typeof startFollowUps>[1],
    ): Promise<FollowUpRound | { kind: "busy" } | { kind: "bad_input"; why: string }> => {
      try {
        return await work(pool, (tx) => startFollowUps(tx, input));
      } catch (cause) {
        if (lockTimedOut(cause)) return { kind: "busy" };
        throw cause;
      }
    },

    // ---------- knowledge, always in one named Brain ----------
    passagesOf: (brainId: string, recordId: string) =>
      work(pool, (tx) => passagesOf(tx, brainId, recordId)),
    /** The claims and the step that says so, all or none. */
    writeClaims: (
      brainId: string,
      by: { taskId: string; worker: string; version: number; attempts: number },
      claims: WorkerClaim[],
      step: NewStep,
    ) =>
      work(pool, async (tx) => {
        // In the same piece of work: a runner that lost its lease writes nothing.
        if (!(await holdTask(tx, { id: by.taskId, attempts: by.attempts }))) {
          throw new Error("the task is no longer this runner's: no claim was written");
        }
        const ids = await writeClaims(tx, brainId, by, claims);
        const written = await writeStep(tx, { ...step, claims: ids.length });
        return { ids, step: written };
      }),

    // ---------- the Answerer (src/data/answer.ts) ----------
    findFacts: (
      brainId: string,
      view: Parameters<typeof findFacts>[2],
      search: Parameters<typeof findFacts>[3],
    ) => work(pool, (tx) => findFacts(tx, brainId, view, search)),
    /** The lists before they are mixed, for the measure (task S2). */
    factLists: (
      brainId: string,
      view: Parameters<typeof factLists>[2],
      search: Parameters<typeof factLists>[3],
    ) => work(pool, (tx) => factLists(tx, brainId, view, search)),
    passageLists: (
      brainId: string,
      view: Parameters<typeof passageLists>[2],
      search: Parameters<typeof passageLists>[3],
    ) => work(pool, (tx) => passageLists(tx, brainId, view, search)),
    // ---------- meaning (src/data/meaning.ts, migration 0009) ----------
    rowsWithoutMeaning: (
      brainId: string,
      kind: MeaningKind,
      options: Parameters<typeof rowsWithoutMeaning>[3],
    ) => work(pool, (tx) => rowsWithoutMeaning(tx, brainId, kind, options)),
    writeMeanings: (
      brainId: string,
      kind: MeaningKind,
      rows: { id: string; vector: string }[],
      line: string | null = null,
    ) => work(pool, (tx) => writeMeanings(tx, brainId, kind, rows, line)),
    meaningCounts: (brainId: string) => work(pool, (tx) => meaningCounts(tx, brainId)),
    recordsWithoutFact: (brainId: string, limit: number) =>
      work(pool, (tx) => recordsWithoutFact(tx, brainId, limit)),
    writeTitleFacts: (
      brainId: string,
      section: string,
      facts: Parameters<typeof writeTitleFacts>[3],
    ) => work(pool, (tx) => writeTitleFacts(tx, brainId, section, facts)),
    staleFileRecords: (brainId: string) => work(pool, (tx) => staleFileRecords(tx, brainId)),
    passagesForLine: (brainId: string, options: Parameters<typeof passagesForLine>[2]) =>
      work(pool, (tx) => passagesForLine(tx, brainId, options)),
    /** Task O1: the records whose owner is not found yet (or for another file), and the write of what was found. */
    recordsForOwner: (brainId: string, o: Parameters<typeof recordsForOwner>[2]) =>
      work(pool, (tx) => recordsForOwner(tx, brainId, o)),
    writeOwners: (brainId: string, rows: Parameters<typeof writeOwners>[2]) =>
      work(pool, (tx) => writeOwners(tx, brainId, rows)),
    ownerTags: (brainId: string, ids: string[]) => work(pool, (tx) => ownerTags(tx, brainId, ids)),
    /** Task O1, for the measure: a mixed list with the lift of whose paper it is. */
    ownerLifted: (
      brainId: string,
      fused: Parameters<typeof ownerLifted>[2],
      owner: Parameters<typeof ownerLifted>[3],
    ) => work(pool, (tx) => inBrain(tx, brainId, () => ownerLifted(tx, brainId, fused, owner))),
    /** Task R19b, for the measure: a mixed list with the date lift of a time word. */
    timeLifted: (
      brainId: string,
      fused: Parameters<typeof timeLifted>[2],
      time: Parameters<typeof timeLifted>[3],
    ) => work(pool, (tx) => inBrain(tx, brainId, () => timeLifted(tx, brainId, fused, time))),
    passageTexts: (brainId: string, ids: string[]) =>
      work(pool, (tx) => passageTexts(tx, brainId, ids)),
    /** Passages beside facts (task S1a). */
    findPassages: (
      brainId: string,
      view: Parameters<typeof findPassages>[2],
      search: Parameters<typeof findPassages>[3],
    ) => work(pool, (tx) => findPassages(tx, brainId, view, search)),
    /** Task P10: the other pieces of the tables these passages belong to, inside the asker's view. */
    tablePieces: (
      brainId: string,
      view: Parameters<typeof tablePieces>[2],
      ids: string[],
      cap: number,
    ) => work(pool, (tx) => tablePieces(tx, brainId, view, ids, cap)),
    /** Task S20 (m3): the passage before and after each of these, inside the asker's view. */
    passageNeighbours: (
      brainId: string,
      view: Parameters<typeof passageNeighbours>[2],
      ids: string[],
    ) => work(pool, (tx) => passageNeighbours(tx, brainId, view, ids)),
    countPassages: (brainId: string, view: Parameters<typeof countPassages>[2]) =>
      work(pool, (tx) => countPassages(tx, brainId, view)),
    /** The drift check of record_seen in one Brain (migration 0012): 0 and 0 when the stored rows hold the rule. */
    seenDrift: (brainId: string) => work(pool, (tx) => seenDrift(tx, brainId)),
    brainsForDrift: () => work(pool, (tx) => brainsForDrift(tx)),
    /** Counts and times of the worker loop and the queues (pnpm loop:status). No name, no text. */
    loopStatus: () => work(pool, (tx) => loopStatus(tx)),
    /** pnpm proof: numbers about the reading of files (data/proof.ts). */
    proofBrainIds: () => work(pool, (tx) => proofBrainIds(tx)),
    proofFiles: (brainId: string, select: Parameters<typeof proofFiles>[2]) =>
      work(pool, (tx) => proofFiles(tx, brainId, select)),
    proofAsks: (limit: number) => work(pool, (tx) => proofAsks(tx, limit)),
    proofRounds: (limit: number) => work(pool, (tx) => proofRounds(tx, limit)),
    proofHolds: (brainId: string) => work(pool, (tx) => proofHolds(tx, brainId)),
    proofFacts: (brainId: string, recordIds: string[]) =>
      work(pool, (tx) => proofFacts(tx, brainId, recordIds)),
    /** The loop's house beat (0036), on every tick. `took`: this tick took a task. */
    writeLoopBeat: (took: boolean) => work(pool, (tx) => writeLoopBeat(tx, took)),
    /** Alarm 1 by the database's clock, with the alarm log kept in step (GET /api/health). Codes only. */
    houseCheck: (judge: boolean) => work(pool, (tx) => houseCheck(tx, judge)),
    /** Whether the loop and the file reader have work due or running now (the wake timer, task G7E). */
    dueWork: async () => {
      const due = await work(pool, (tx) => dueWork(tx));
      return { ...due, loop: due.loop || (await anyRun(pool)) };
    },
    /** The answer, its facts and the gap, and the step that says so: all or none, once per task. */
    writeAnswer: (
      brainId: string,
      by: { taskId: string; worker: string; version: number; attempts: number; answerId: string },
      answer: Parameters<typeof writeAnswer>[3],
      packet: Parameters<typeof writeAnswer>[4],
      step: NewStep,
    ) =>
      work(pool, async (tx) => {
        if (!(await holdTask(tx, { id: by.taskId, attempts: by.attempts }))) {
          throw new Error("the task is no longer this runner's: no answer was written");
        }
        const done = await writeAnswer(tx, brainId, by, answer, packet);
        if (!done.already) await writeStep(tx, { ...step, claims: packet.gap ? 1 : 0 });
        return done;
      }),
    notesOfTask: (taskId: string) => work(pool, (tx) => notesOfTask(tx, taskId)),
    factsOfPassages: (brainId: string, passageIds: string[], link: string | null = null) =>
      work(pool, (tx) => factsOfPassages(tx, brainId, passageIds, link)),
    /** Contract line F5.7: whether a share link's guest asked this task's question, and its link (data/ask.ts). */
    guestAskerOf: (brainId: string, taskId: string) =>
      work(pool, (tx) => inBrain(tx, brainId, () => guestAskerOf(tx, brainId, taskId))),
    /** C2.4: whether a customer asked this task's question, and then the areas they see (data/ask.ts). */
    customerAskerOf: (brainId: string, taskId: string) =>
      work(pool, (tx) => inBrain(tx, brainId, () => customerAskerOf(tx, brainId, taskId))),
    /** C2.4: which of these sources and passages we made (data/face.ts): never read for a customer's question. */
    madeByUs: (brainId: string, by: Parameters<typeof madeByUs>[2]) =>
      work(pool, (tx) => inBrain(tx, brainId, () => madeByUs(tx, brainId, by))),
    linksSeenBy: (brainId: string, view: AskerView, recordIds: string[]) =>
      work(pool, (tx) => linksSeenBy(tx, brainId, view, recordIds)),
    extraPassages: (
      brainId: string,
      view: AskerView,
      by: { ids?: string[]; recordIds?: string[]; limitPerRecord?: number },
    ) => work(pool, (tx) => extraPassages(tx, brainId, view, by)),
    retiredQuotes: (brainId: string, passageIds: string[], endDates = false) =>
      work(pool, (tx) => retiredQuotes(tx, brainId, passageIds, endDates)),
    replacedFacts: (brainId: string, view: AskerView, passageIds: string[]) =>
      work(pool, (tx) => replacedFacts(tx, brainId, view, passageIds)),
    questionOf: (brainId: string, taskId: string, answerId: string) =>
      work(pool, (tx) => questionOf(tx, brainId, taskId, answerId)),
    earlierTurnOf: (
      brainId: string,
      taskId: string,
      answerId: string,
      asked: string,
      view: AskerView,
    ) => work(pool, (tx) => earlierTurnOf(tx, brainId, taskId, answerId, asked, view)),
    queueAnswer: (brainId: string, input: Parameters<typeof queueAnswer>[2], budgetUsd: string) =>
      work(pool, (tx) => queueAnswer(tx, brainId, input, budgetUsd)),
    answerOfTask: (brainId: string, taskId: string) =>
      work(pool, (tx) => answerOfTask(tx, brainId, taskId)),

    // ---------- the Checker (src/data/checks.ts) ----------
    draftsOf: (brainId: string, recordId: string) =>
      work(pool, (tx) => draftsOf(tx, brainId, recordId)),
    /** Task R1.3: facts held in other records, for the twin finder. Reads only. */
    checkedElsewhere: (brainId: string, recordId: string, names: string[], noThing: boolean) =>
      work(pool, (tx) => checkedElsewhere(tx, brainId, recordId, names, noThing)),
    /** Task R1.3: the Brain's name and the things that may be parts of it. Reads only. */
    companyThings: (brainId: string) => work(pool, (tx) => companyThings(tx, brainId)),
    /** Task R1.3: repeats retired and drafts moved to a part, before the check, with the step that says so. */
    foldTwins: (
      brainId: string,
      by: { taskId: string; attempts: number },
      input: {
        repeats: Parameters<typeof retireRepeats>[2];
        moves: Parameters<typeof moveToParts>[2];
      },
      step: NewStep,
    ) =>
      work(pool, async (tx) => {
        if (!(await holdTask(tx, { id: by.taskId, attempts: by.attempts }))) {
          throw new Error("the task is no longer this runner's: no twin was folded");
        }
        // The Sorter's lock before any row, as writeVerdicts and writeSort take it: never a ring of waits.
        await lockSorterWrites(tx, brainId);
        const moved = await moveToParts(tx, brainId, input.moves);
        // A repeat found under a part's name stands only if the move was written.
        const failed = new Set(
          input.moves.map((m) => m.claimId).filter((id) => !moved.includes(id)),
        );
        const repeats = input.repeats.filter((r) => !failed.has(r.id) && !failed.has(r.keptId));
        const retired = await retireRepeats(tx, brainId, repeats);
        await writeStep(tx, {
          ...step,
          claims: 0,
          message: { moved, retired },
          error:
            moved.length < input.moves.length || retired.length < input.repeats.length
              ? `${input.moves.length - moved.length} move(s) and ${input.repeats.length - retired.length} repeat(s) were not written: the fact changed meanwhile`
              : null,
        });
        return { moved, retired };
      }),
    /** The verdicts and the step that says so. Each verdict is its own savepoint. */
    writeVerdicts: (
      brainId: string,
      by: { taskId: string; worker: string; version: number; attempts: number; at: Date },
      verdicts: Parameters<typeof writeVerdicts>[3],
      step: NewStep,
    ) =>
      work(pool, async (tx) => {
        if (!(await holdTask(tx, { id: by.taskId, attempts: by.attempts }))) {
          throw new Error("the task is no longer this runner's: no verdict was written");
        }
        const results = await writeVerdicts(tx, brainId, by, verdicts);
        const refused = results.filter((r) => !r.ok).length;
        const written = await writeStep(tx, {
          ...step,
          claims: 0,
          error: refused > 0 ? `${refused} verdict(s) refused` : null,
        });
        return { results, step: written };
      }),
    /** Task R19a: after the Checker, writes the Reader's noted end dates for facts it holds, and the step that says so. */
    writeEndDates: (
      brainId: string,
      by: { taskId: string; attempts: number },
      recordId: string,
      step: NewStep,
    ) =>
      work(pool, async (tx) => {
        if (!(await holdTask(tx, { id: by.taskId, attempts: by.attempts }))) {
          throw new Error("the task is no longer this runner's: no end date was written");
        }
        const notes = await notesOfRecord(tx, brainId, recordId);
        const done = await applyEndDates(tx, brainId, notes);
        const refused: Partial<Record<EndRefusal, number>> = {};
        for (const [k, n] of Object.entries(done.refused)) if (n > 0) refused[k as EndRefusal] = n;
        if (done.applied.length > 0 || notes.length > 0) {
          await writeStep(tx, {
            ...step,
            verb: "end_dates_applied",
            claims: 0,
            message: { items: done.applied, refused },
          });
        }
        return { noted: notes.length, applied: done.applied.length, refused };
      }),
    undoEndDates: (brainId: string, taskId: string) =>
      work(pool, (tx) => undoEndDates(tx, brainId, taskId)),
    linksWritten: (brainId: string) => work(pool, (tx) => linksWritten(tx, brainId)),
    // ---------- Task R20b: step (c), the replaced-fact pass (src/data/replace.ts) ----------
    replaceFacts: (brainId: string) => work(pool, (tx) => replaceFacts(tx, brainId)),
    replacePassages: (brainId: string, recordId: string) =>
      work(pool, (tx) => replacePassages(tx, brainId, recordId)),
    replaceOwnKeys: (brainId: string) => work(pool, (tx) => replaceOwnKeys(tx, brainId)),
    /**
     * The task a replace run's note sits under: worker "replacer", by hand, started now. The model
     * wrapper caps a run's calls at the task's budget, so a run that calls the model passes its
     * dollar cap here (config/replace.yaml `usd_cap`); "0" only for a run with no call.
     */
    startReplaceTask: (brainId: string, budgetUsd = "0") =>
      work(pool, (tx) =>
        startTask(tx, {
          brainId,
          worker: REPLACE_WORKER,
          kind: "manual",
          trigger: "hand",
          askedBy: null,
          budgetUsd,
          dryRun: false,
        }),
      ),
    writeReplaceMarks: (
      brainId: string,
      taskId: string,
      marks: Mark[],
      counts: Record<string, number>,
    ) => work(pool, (tx) => writeReplaceMarks(tx, brainId, taskId, marks, counts)),
    undoReplace: (brainId: string, taskId: string) =>
      work(pool, (tx) => undoReplace(tx, brainId, taskId)),
    endCounts: (brainId: string) => work(pool, (tx) => endCounts(tx, brainId)),
    endReasons: (brainId: string) => work(pool, (tx) => reasonCounts(tx, brainId)),
    queueCheck: (brainId: string, recordId: string, budgetUsd: string) =>
      work(pool, (tx) => queueCheck(tx, brainId, recordId, budgetUsd)),
    checkSummary: (brainId: string, recordId: string) =>
      work(pool, (tx) => checkSummary(tx, brainId, recordId)),
    // ---------- the Reader's reads (src/data/reading.ts) ----------
    recordInfo: (brainId: string, recordId: string) =>
      work(pool, (tx) => recordInfo(tx, brainId, recordId)),
    /** The types a thing of this Brain may carry: its own approved ones, its pack, core (src/data/types.ts). */
    allowedTypes: (brainId: string) => work(pool, (tx) => allowedTypes(tx, brainId)),
    /** The new groups this Brain's untyped things call for: a proposal each, held to the task's lease. */
    proposeGroups: (brainId: string, by: { taskId: string; worker: string; attempts: number }) =>
      work(pool, async (tx) => {
        if (!(await holdTask(tx, { id: by.taskId, attempts: by.attempts }))) {
          throw new Error("the task is no longer this runner's: no group was proposed");
        }
        return proposeGroups(tx, brainId, by);
      }),
    sectionsOfBrain: (brainId: string) => work(pool, (tx) => sectionsOfBrain(tx, brainId)),
    questionsOfBrain: (brainId: string) => work(pool, (tx) => questionsOfBrain(tx, brainId)),
    keptOfRecord: (brainId: string, recordId: string) =>
      work(pool, (tx) => keptOfRecord(tx, brainId, recordId)),
    /** Task R2: the Reader's end for a record: "read" or "failed", from "parsed" or "sorted" only. */
    endReading: (brainId: string, recordId: string, state: "read" | "failed") =>
      work(pool, (tx) => endReading(tx, brainId, recordId, state)),
    /** Review R2, finding 5: records left "parsed" whose reading is finished move to "read" (engine:settle-read). */
    settleReadRecords: (brainId: string) => work(pool, (tx) => settleReadRecords(tx, brainId)),
    findThing: (brainId: string, name: string, kind: string | string[]) =>
      work(pool, (tx) => findThing(tx, brainId, name, kind)),
    /** T8-3: the link words this Brain may use (relation_kind, 0055). */
    relationWords: (brainId: string) => work(pool, (tx) => relationWords(tx, brainId)),
    /** T8-3: the links the link step wrote for a source before (any state). */
    linksOfRecord: (brainId: string, recordId: string) =>
      work(pool, (tx) => linksOfRecord(tx, brainId, recordId)),
    /** T8-3: a plain link word that fits no key, kept as the Brain's own, held to the task's lease. */
    teachRelation: (
      brainId: string,
      by: { taskId: string; attempts: number },
      input: { word: string; worker: string },
    ) =>
      work(pool, async (tx) => {
        if (!(await holdTask(tx, { id: by.taskId, attempts: by.attempts }))) {
          throw new Error("the task is no longer this runner's: no word was written");
        }
        return teachRelation(tx, brainId, input);
      }),
    /** A thing by its exact name, or a new one, held to the task's lease like writeClaims. */
    findOrMakeThing: (
      brainId: string,
      by: { taskId: string; attempts: number },
      input: Parameters<typeof findOrMakeThing>[2],
    ) =>
      work(pool, async (tx) => {
        if (!(await holdTask(tx, { id: by.taskId, attempts: by.attempts }))) {
          throw new Error("the task is no longer this runner's: no thing was written");
        }
        return findOrMakeThing(tx, brainId, { ...input, madeBy: by.taskId });
      }),

    /**
     * Thread L: the Reader's thing look-ups and writes for one batch in one piece of work, held to the task's lease
     * once: `names` are locked first, in a fixed order, so `run` may find and make any of them; then the task's row. Run again from its
     * start on a deadlock or a serialization failure (workAgain), so `run` must change nothing outside the database.
     */
    thingsInOne: <T>(
      brainId: string,
      by: { taskId: string; attempts: number },
      names: string[],
      run: (t: ThingsInOne) => Promise<T>,
    ) =>
      workAgain(pool, async (tx) => {
        // The names first: waiting for another Reader's names must not hold this task's row, which its own model
        // calls lock to take their holds.
        await lockThingNames(tx, brainId, names);
        if (!(await holdTask(tx, { id: by.taskId, attempts: by.attempts }))) {
          throw new Error("the task is no longer this runner's: no thing was written");
        }
        const lockedKeys = new Set(names.map((n) => thingLockKey(brainId, n)));
        // Thread M: the Brain named once for the whole batch, and every name already locked above, so a look-up
        // costs one statement and a new thing two.
        // Every name's things read once, here, while its lock is held: nothing else can change them now, so a
        // look-up is answered from this list, exactly as findThing would answer it. A name whose thing this work
        // made or gave a type is read again before its next look-up (a type can set the kind).
        return inBrain(tx, brainId, async () => {
          const named = await thingsNamed(
            tx,
            brainId,
            names.filter((n) => lockedKeys.has(thingLockKey(brainId, n))),
          );
          const look = async (name: string, kind: string | string[]) => {
            const kinds = Array.isArray(kind) ? kind : [kind];
            if (!lockedKeys.has(thingLockKey(brainId, name)))
              return findThing(tx, brainId, name, kinds);
            let list = named.get(name);
            if (!list) {
              list = (await thingsNamed(tx, brainId, [name])).get(name) ?? [];
              named.set(name, list);
            }
            return list.find((t) => kinds.includes(t.kind))?.id ?? null;
          };
          return run({
            find: look,
            make: async (input) => {
              const locked = lockedKeys.has(thingLockKey(brainId, input.name));
              const kinds = [...new Set([...(input.alsoKinds ?? []), input.kind])];
              const found = locked ? await look(input.name, kinds) : undefined;
              const id = await findOrMakeThing(tx, brainId, {
                ...input,
                locked,
                found,
                madeBy: by.taskId,
              });
              // A new thing, or a type given: read the name again before its next look-up.
              // T8-3: every spelling of the name that folds as it does.
              if (found === null || (found && input.typeKey)) {
                for (const n of [...named.keys()])
                  if (foldName(n) === foldName(input.name)) named.delete(n);
              }
              return id;
            },
            hint: async (hint) => {
              await writeGroupHint(tx, brainId, by.taskId, hint);
            },
          });
        });
      }),
    /** A group hint for a thing, held to the task's lease. */
    writeGroupHint: (
      brainId: string,
      by: { taskId: string; attempts: number },
      hint: Parameters<typeof writeGroupHint>[3],
    ) =>
      work(pool, async (tx) => {
        if (!(await holdTask(tx, { id: by.taskId, attempts: by.attempts }))) {
          throw new Error("the task is no longer this runner's: no hint was written");
        }
        return writeGroupHint(tx, brainId, by.taskId, hint);
      }),

    queueReadTask: (input: Parameters<typeof queueReadTask>[1]) =>
      work(pool, (tx) => queueReadTask(tx, input)),

    // ---------- S1.5: the link step for sources read before it was on (src/data/relink.ts) ----------
    /** The Brain's sources with passages and no link task that holds, with their pieces. Ids and counts only. */
    sourcesToLink: (brainId: string, piecesOf: Parameters<typeof sourcesToLink>[2]) =>
      work(pool, (tx) => sourcesToLink(tx, brainId, piecesOf)),
    /** One hand link task for each of these sources that still has none; null: no current card of the link step. */
    queueLinkTasks: (brainId: string, recordIds: string[]) =>
      work(pool, (tx) => queueLinkTasks(tx, brainId, recordIds)),
    /** The Brain's links (claims of kind relation) by state. */
    linkCounts: (brainId: string) => work(pool, (tx) => linkCounts(tx, brainId)),

    // ---------- the Matcher (src/data/match.ts) ----------
    /**
     * One Matcher run in one Brain, all or none: reads, asks "plan" what to do, writes it. A runner
     * that lost its lease writes nothing. "plan" is pure (src/work/match.ts); a test may pass its own.
     */
    matchBrain: (
      brainId: string,
      by: { taskId: string; worker: string; attempts: number },
      sharedLocalParts: ReadonlySet<string>,
      plan: (input: MatchInput) => MatchAction[] | Promise<MatchAction[]>,
      /** The steps of this run, written in the same piece of work: a merge is never missing from the log. */
      steps: (input: MatchInput, applied: AppliedMatch[]) => NewStep[],
      /** The subgroup line by the Brain's slug (config/things.yaml). Left out: every thing is a subgroup. */
      subgroupAt?: (slug: string) => number,
    ): Promise<{ input: MatchInput; applied: AppliedMatch[] }> =>
      work(pool, async (tx) => {
        if (!(await holdTask(tx, { id: by.taskId, attempts: by.attempts }))) {
          throw new Error("the task is no longer this runner's: no match was written");
        }
        const input = await loadForMatch(tx, brainId, sharedLocalParts, subgroupAt);
        const kinds = new Map(input.things.map((t) => [t.id, t.kind]));
        const applied = await applyMatches(
          tx,
          brainId,
          by,
          await plan(input),
          (id) => kinds.get(id) ?? "",
        );
        for (const step of steps(input, applied)) await writeStep(tx, step);
        return { input, applied };
      }),
    /** A person undoes a merge: both things as before, the pair refused for good. */
    undoMerge: (brainId: string, matchId: string, personId: string) =>
      work(pool, (tx) => undoMerge(tx, brainId, matchId, personId)),
    /** T8-5 (pnpm engine:things): what the count and the merge list read from one Brain. Read only. */
    readForCount: (brainId: string) => work(pool, (tx) => readForCount(tx, brainId)),
    /** T8-5: a person's yes to the merge list, all pairs or none; each undone exactly by undoMerge. */
    mergeByList: (brainId: string, pairs: { keep: string; into: string }[], personId: string) =>
      work(pool, (tx) => mergeByList(tx, brainId, pairs, personId)),
    /** GET merges/:item_id (T8-5c). */
    mergeOfItem: (slug: string, itemId: string) =>
      work(pool, (tx) => mergeOfItem(tx, slug, itemId)),
    /** POST merges/:item_id/undo (contract list 1, line 42; T8-5c). */
    undoMergeOfItem: (slug: string, itemId: string, personId: string) =>
      workAgain(pool, (tx) => undoMergeOfItem(tx, slug, itemId, personId)),
    suggestFromList: (brainId: string, pairs: { keep: string; into: string }[], limit: number) =>
      work(pool, (tx) => suggestFromList(tx, brainId, pairs, limit)),
    /** A Matcher task that waits to be taken, for pnpm engine:match. Answers its id. */
    queueMatchTask: (brainId: string) => work(pool, (tx) => queueMatchTask(tx, brainId)),
    brainIdOf: (slugOrId: string) =>
      work(pool, async (tx) => {
        const rows = await tx.query<{ id: string }>(
          "select id::text from brain where slug = $1 or id::text = $1",
          [slugOrId],
        );
        return rows[0]?.id ?? null;
      }),

    /** E5: a Brain's slug and kind, by slug or id (the brain table is not sealed). Null when there is none. */
    brainSlugKindOf: (slugOrId: string) =>
      work(pool, async (tx) => {
        const rows = await tx.query<{ slug: string; kind: string }>(
          "select slug, kind from brain where slug = $1 or id::text = $1",
          [slugOrId],
        );
        return rows[0] ?? null;
      }),

    // ---------- tasks and beats ----------
    ownBrainId: () => work(pool, (tx) => ownBrainId(tx)),
    startTask: (task: NewTask) => work(pool, (tx) => startTask(tx, task)),
    endTask: (taskId: string, state: "done" | "failed", handover: string | null) =>
      work(pool, (tx) => endTask(tx, taskId, state, handover)),
    writeBeat: (beat: Parameters<typeof writeBeat>[1]) => work(pool, (tx) => writeBeat(tx, beat)),
    endBeat: (worker: string, taskId: string) => work(pool, (tx) => endBeat(tx, worker, taskId)),

    // ---------- the Sorter (src/data/sorting.ts) ----------
    sorting: {
      /** Task R1.2: the passages of web pages, to tell whether two are one origin (read only). */
      passages: (brainId: string, recordIds: string[]) =>
        work(pool, (tx) => sortPassages(tx, brainId, recordIds)),
      /** Task R1.2: keeps that a page repeats the text of an origin's first page; whether it was written. */
      keepOrigin: (brainId: string, recordId: string, rootId: string) =>
        work(pool, (tx) => keepOrigin(tx, brainId, recordId, rootId)),
      /** One page of a record's new facts and the older facts to judge them against, in one piece of work. */
      read: (
        brainId: string,
        input: {
          recordId: string;
          parentTaskId: string | null;
          after: string | null;
          page: number;
          readPerFact: number;
        },
      ) =>
        work(pool, async (tx) => {
          const page = await sortPage(tx, brainId, input);
          const older = await sortCandidates(
            tx,
            brainId,
            input.recordId,
            page.facts,
            input.readPerFact,
          );
          return { ...page, older: older.rows, groups: older.groups };
        }),
      /** One page, all or none, under the record's lock (see writeSort). Run again when the database ends it for a deadlock. */
      write: (
        brainId: string,
        by: Parameters<typeof writeSort>[2],
        page: Parameters<typeof writeSort>[3],
        pick: Parameters<typeof writeSort>[4],
        limits: Parameters<typeof writeSort>[5],
      ) => workAgain(pool, (tx) => writeSort(tx, brainId, by, page, pick, limits)),
      /** A Sorter task that waits to be taken, for pnpm engine:sort. Answers its id. */
      queue: (brainId: string, recordId: string, budgetUsd: string) =>
        work(pool, (tx) => queueSort(tx, brainId, recordId, budgetUsd)),
    },

    // ---------- a dropped file's level (src/data/file-level.ts; task SL1a) ----------
    fileLevel: {
      /** The file, when it is an upload nobody has sorted: its name, path, kind, counts and first page. */
      read: (brainId: string, recordId: string, firstChars: number, cutAfter: string) =>
        work(pool, (tx) => readForLevel(tx, brainId, recordId, firstChars, cutAfter)),
      /** One piece of work under the record's lock, run again whole on 40P01 or 40001. True: a row changed. */
      write: (
        brainId: string,
        recordId: string,
        level: 2 | 3,
        by: "rule" | "model",
        conf: number | null,
      ) => workAgain(pool, (tx) => writeLevel(tx, brainId, recordId, level, by, conf)),
    },

    // ---------- grades (src/data/grades.ts; task T7) ----------
    grades: {
      /** A grader task for one graded output; the same output twice answers the first task's id. */
      queue: (brainId: string, input: Parameters<typeof queueGrade>[2]) =>
        work(pool, (tx) => queueGrade(tx, brainId, input)),
      /** The same, inside a piece of work the producer already has open (its output and its grade task are one). */
      queueIn: queueGrade,
      readInput: readGradeInput,
      cardVersion: (worker: string, n: number) => work(pool, (tx) => cardVersion(tx, worker, n)),
      readReport: (
        brainId: string,
        reportId: string,
        maxFacts: number,
        site: { webLabel: string; sharedHosts: readonly string[] },
      ) => work(pool, (tx) => readReport(tx, brainId, reportId, maxFacts, site)),
      readMeeting: (
        brainId: string,
        recordId: string,
        taskId: string,
        limits: Parameters<typeof readMeeting>[4],
      ) => work(pool, (tx) => readMeeting(tx, brainId, recordId, taskId, limits)),
      ofGrader: (brainId: string, graderTaskId: string) =>
        work(pool, (tx) => gradeOfGrader(tx, brainId, graderTaskId)),
      ofTask: (brainId: string, taskId: string) =>
        work(pool, (tx) => gradeOfTask(tx, brainId, taskId)),
      /** The grade, its note step and the producer's hook, in one piece of work. */
      write: (
        brainId: string,
        by: Parameters<typeof writeGrade>[2],
        grade: Parameters<typeof writeGrade>[3],
        release: Parameters<typeof writeGrade>[4],
      ) => work(pool, (tx) => writeGrade(tx, brainId, by, grade, release)),
      /** A grader task that ended with no grade: one "not graded" step and the producer's release with no grade. */
      giveUp: (
        brainId: string,
        by: Parameters<typeof giveUpGrade>[2],
        target: string,
        why: string,
        release: Parameters<typeof giveUpGrade>[5],
      ) => work(pool, (tx) => giveUpGrade(tx, brainId, by, target, why, release)),
      /** GET grades: newest first. Null: no Brain with this slug. */
      list: (slug: string, page: GradesPage) => work(pool, (tx) => listGrades(tx, slug, page)),
    },

    // ---------- the close of a research round (src/data/close.ts; brief W6) ----------
    close: {
      /** Queues the close of a round whose root ends done. Null: no close card is current. */
      queue: (brainId: string, rootId: string) =>
        work(pool, (tx) => queueClose(tx, brainId, rootId)),
      state: (brainId: string, rootId: string, closeId: string) =>
        work(pool, (tx) => closeState(tx, brainId, rootId, closeId)),
      sample: (brainId: string, limits: { perArea: number; areas: number }) =>
        work(pool, (tx) => closeSample(tx, brainId, limits)),
      /** The records the sample's facts stand on: id, origin, url (brief R4). */
      sources: (brainId: string, recordIds: readonly string[]) =>
        work(pool, (tx) => closeSources(tx, brainId, recordIds)),
      /** The sample's facts a person confirmed: their ids (review of R4, finding 6). */
      confirmed: (brainId: string, factIds: readonly string[]) =>
        work(pool, (tx) => closeConfirmed(tx, brainId, factIds)),
      packs: () => work(pool, (tx) => packsOf(tx)),
      /** The card, the pack and the step, held to the task's lease. Null: the task is no longer this runner's. */
      writeCard: (
        brainId: string,
        by: { taskId: string; attempts: number },
        kept: Parameters<typeof writeCloseCard>[2],
        merge: Parameters<typeof writeCloseCard>[3],
        step: Parameters<typeof writeCloseCard>[4],
      ) =>
        work(pool, async (tx): Promise<CloseCardWritten | null> => {
          if (!(await holdTask(tx, { id: by.taskId, attempts: by.attempts }))) return null;
          return writeCloseCard(tx, brainId, kept, merge, step);
        }),
      // W6B: the first report and its grade.
      liveFacts: (brainId: string) => work(pool, (tx) => liveFacts(tx, brainId)),
      /** Asks for the next whole-Brain edition, held to the task's lease. Null: the task is no longer this runner's. */
      queueReport: (
        brainId: string,
        by: { taskId: string; attempts: number },
        input: { rootId: string; tries: number; room?: boolean },
        step: NewStep,
      ) =>
        work(pool, async (tx) => {
          if (!(await holdTask(tx, { id: by.taskId, attempts: by.attempts }))) return null;
          return queueCloseReport(tx, brainId, input, step);
        }),
      /** Asks once more for the edition while tries are left, held to the task's lease. Null: no longer this runner's. */
      askReportAgain: (
        brainId: string,
        by: { taskId: string; attempts: number },
        input: { rootId: string; edition: number; tries: number; room?: boolean },
      ) =>
        work(pool, async (tx) => {
          if (!(await holdTask(tx, { id: by.taskId, attempts: by.attempts }))) return null;
          return askCloseReportAgain(tx, brainId, input);
        }),
      edition: (brainId: string, edition: number, tries: number, room = false) =>
        work(pool, (tx) => closeEdition(tx, brainId, edition, tries, room)),
      /** W6 need 6: marks the room-safe facts for the room, held to the task's lease. Null: no longer this runner's. */
      markRoom: (
        brainId: string,
        by: { taskId: string; attempts: number },
        step: NewStep,
        guarded: readonly string[],
      ) =>
        work(pool, async (tx) => {
          if (!(await holdTask(tx, { id: by.taskId, attempts: by.attempts }))) return null;
          return markRoom(tx, brainId, step, guarded);
        }),
      /** W6 need 6: the draft Brain's approval item, held to the task's lease. Null: no longer this runner's. */
      writeRoomItem: (
        brainId: string,
        by: { taskId: string; attempts: number },
        input: { reportId: string; closeTaskId: string },
        step: NewStep,
      ) =>
        work(pool, async (tx) => {
          if (!(await holdTask(tx, { id: by.taskId, attempts: by.attempts }))) return null;
          return writeRoomItem(tx, brainId, input, step);
        }),
      /** Queues the edition's grade, held to the task's lease. Null: the task is no longer this runner's. */
      queueGrade: (
        brainId: string,
        by: { taskId: string; attempts: number },
        input: { closeTaskId: string; cardN: number; reportId: string },
        step: NewStep,
      ) =>
        work(pool, async (tx) => {
          if (!(await holdTask(tx, { id: by.taskId, attempts: by.attempts }))) return null;
          return queueCloseGrade(tx, brainId, input, step);
        }),
    },
  };
}

export type Data = ReturnType<typeof createData>;
