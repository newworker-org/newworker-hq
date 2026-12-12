// What the round's handler (research-plan.ts) reads and writes beyond the model and the searcher:
// the round's questions, what is closed, its tasks and its money. Like every tool here, each is
// bound to the task's Brain, and to the round the task is the root of.

import type { Data } from "../data/index.js";
import type {
  Candidate,
  KeptLookup,
  ListedRow,
  PlannedQueries,
  RoundCheck,
  RoundCounts,
  RoundQuestion,
} from "../data/rounds.js";

export type RoundTools = {
  /** The Brain's name and stored card, as stored (the handler reads its shape). */
  brain(): Promise<{ name: string; card: unknown } | null>;
  /** The text of a record of this Brain, as its passages hold it (the note), in order. Empty when there is none. */
  textOf(recordId: string): Promise<string>;
  candidates(input: {
    limit: number;
    gapMaxLevel: number;
    windows?: Readonly<Record<string, number>>;
  }): Promise<Candidate[]>;
  /** The gaps the round's own Readers wrote and nothing closes. */
  ownGaps(input: { limit: number; gapMaxLevel: number }): Promise<Candidate[]>;
  /**
   * The keys, among these questions, that are closed now: by a fact the second reader passed, inside the question's
   * time window when it has one (R4.1; code to years).
   */
  closed(
    questions: RoundQuestion[],
    windows?: Readonly<Record<string, number>>,
  ): Promise<Set<string>>;
  /** Keeps a pass's planned queries in the Brain (once a pass) and returns what is kept. */
  keepPlan(pass: number, queries: PlannedQueries): Promise<{ id: string; queries: PlannedQueries }>;
  /** The queries of a pass's plan record. */
  readPlan(recordId: string): Promise<PlannedQueries>;
  /** The kept lookups of these queries. */
  lookups(titles: string[]): Promise<KeptLookup[]>;
  /**
   * The questions of the newest pass of the round this task belongs to, with their texts: keys,
   * kinds, the hole's code or the gap's claim id. Empty when the task is in no round.
   */
  questions(): Promise<(RoundQuestion & { text: string })[]>;
  /** Titles and states of records of this Brain by id: the queries run and the pages queued. */
  records(ids: string[]): Promise<
    {
      id: string;
      title: string;
      state: string;
      origin: string;
      url: string | null;
      final_url: string | null;
    }[]
  >;
  /** Task R1.1: writes a list page's rows as listed things (migration 0050); how many were new. */
  keepListed(listRecordId: string, rows: ListedRow[]): Promise<number>;
  /** The text of each of these questions, as the Brain keeps it. */
  texts(questions: RoundQuestion[]): Promise<{ key: string; text: string }[]>;
  /** Tasks of the round, besides the root, that are queued, running or waiting. */
  openTasks(): Promise<number>;
  /** The round's still queued tasks are stopped, with a reason. */
  stopQueued(why: string): Promise<number>;
  counts(recordIds: string[], windows?: Readonly<Record<string, number>>): Promise<RoundCounts>;
  /** R4.2: writes the round's open questions as looked (none) or blocked, each with the pages read for it. */
  looked(open: { question: string; pages: string[] }[]): Promise<number>;
  /** R4.1: what the second reader did to the facts of these page records, and what the round's checks cost. */
  check(recordIds: string[]): Promise<RoundCheck>;
  /** The round's cap and what its tasks have spent or hold. */
  money(): Promise<{ capUsd: string; spentUsd: string }>;
  /** Queues the round's close (brief W6): one a round. Null when no close card is current. */
  queueClose(): Promise<string | null>;
};

export function roundTools(args: {
  data: Data;
  taskId: string;
  brainId: () => string;
  ready: () => Promise<void>;
}): RoundTools {
  const { data, taskId, ready } = args;
  return {
    async brain() {
      await ready();
      return data.brainForRound(args.brainId());
    },
    async textOf(recordId) {
      await ready();
      const passages = await data.passagesOf(args.brainId(), recordId);
      return passages.map((p) => p.body).join("\n");
    },
    async candidates(input) {
      await ready();
      return data.roundCandidates(args.brainId(), input);
    },
    async ownGaps(input) {
      await ready();
      return data.roundOwnGaps(args.brainId(), taskId, input);
    },
    async closed(questions, windows) {
      await ready();
      return data.roundClosed(args.brainId(), questions, windows);
    },
    async keepPlan(pass, queries) {
      await ready();
      return data.roundPlanKeep(args.brainId(), taskId, pass, queries);
    },
    async readPlan(recordId) {
      await ready();
      return data.roundPlanRead(args.brainId(), recordId);
    },
    async lookups(titles) {
      await ready();
      return data.roundLookups(args.brainId(), titles);
    },
    async questions() {
      await ready();
      const found = await data.roundQuestionsOfTask(taskId);
      // A round of another Brain is never read: the task's own Brain is the only one named.
      if (found === null || found.brainId !== args.brainId() || found.questions.length === 0)
        return [];
      const texts = new Map(
        (await data.roundQuestionTexts(found.brainId, found.questions)).map((t) => [t.key, t.text]),
      );
      return found.questions.flatMap((q) => {
        const text = texts.get(q.key);
        return text === undefined ? [] : [{ ...q, text }];
      });
    },
    async records(ids) {
      await ready();
      return data.roundRecords(args.brainId(), ids);
    },
    async keepListed(listRecordId, rows) {
      await ready();
      return data.roundKeepListed(args.brainId(), listRecordId, rows);
    },
    async texts(questions) {
      await ready();
      return data.roundQuestionTexts(args.brainId(), questions);
    },
    async openTasks() {
      await ready();
      return data.roundOpenTasks(taskId);
    },
    async stopQueued(why) {
      await ready();
      return data.stopRoundQueued(taskId, why);
    },
    async counts(recordIds, windows) {
      await ready();
      return data.roundCounts(args.brainId(), taskId, recordIds, windows);
    },
    async looked(open) {
      await ready();
      return data.roundLooked(args.brainId(), taskId, open);
    },
    async check(recordIds) {
      await ready();
      return data.roundCheck(args.brainId(), taskId, recordIds);
    },
    async money() {
      await ready();
      const root = await data.roundOf(taskId);
      if (root === null) throw new Error("the task is not the root of a round");
      return { capUsd: root.capUsd, spentUsd: await data.roundSpend(root.id) };
    },
    async queueClose() {
      await ready();
      return data.close.queue(args.brainId(), taskId);
    },
  };
}
