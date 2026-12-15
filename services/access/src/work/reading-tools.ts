// The Reader's extra tools (task E2): what it may read of its task's Brain beyond passages, and
// the one thing it may make. Like every tool here, each is bound to the task's Brain.

import type { AllowedType, Data, KeptClaim, RecordInfo } from "../data/index.js";
import type { LinkOfRecord, RelationWord } from "../data/relations.js";

export type ReadingTools = {
  record(recordId: string): Promise<RecordInfo | null>;
  /** The area codes of the task's Brain, with the Brain's own names and definitions where it wrote them (S3-04). */
  sections(): Promise<{ code: string; name: string; definition: string | null }[]>;
  /** The questions the task's Brain tries to answer (the question table of its kind), in the screen's order. */
  questions(): Promise<{ code: string; body: string }[]>;
  /** What the Reader already wrote for this record. */
  kept(recordId: string): Promise<KeptClaim[]>;
  /** A thing by its name (folded, T8-3) and kind, or null. Writes nothing. */
  findThing(name: string, kind: string | string[]): Promise<string | null>;
  /** The types a thing of the task's Brain may carry (task B5). */
  types(): Promise<AllowedType[]>;
  /**
   * The thing by its exact name, or a new one. In a dry run: only a look, null when none. With `typeKey`
   * (one of types()) and `typeKind` (its kind) the thing gets that type.
   */
  thing(input: {
    name: string;
    kind: string;
    section: string;
    typeKey?: string | null;
    typeKind?: string;
    /** Other kinds the thing may stand under already. */
    alsoKinds?: string[];
  }): Promise<string | null>;
  /**
   * Task R2: the record's end: "read" (every batch read) or "failed" (left for a reason that cannot pass). A dry run
   * moves nothing. Held to the task: a run that is no longer this runner's moves nothing.
   */
  finish(recordId: string, state: "read" | "failed"): Promise<void>;
  /** The group the Reader guessed for a thing it found no type for, in its sealed place. A dry run writes nothing. */
  groupHint(input: { thingId: string; label: string; plural: string | null }): Promise<void>;
  /**
   * Thread L: findThing, thing and groupHint for one batch in one piece of work: one lease check and one transaction
   * in place of two each per fact (each a trip to the database). `names` are every name `run` may make. `run` may be
   * run again from its start (a deadlock), so it changes nothing outside the database: it returns what it found.
   * Answers as the three tools above would, one after another. A dry run looks and writes nothing.
   */
  things<T>(names: string[], run: (t: BatchThings) => Promise<T>): Promise<T>;
  /** T8-3: the link words the task's Brain may use: core's, its pack's, its own (relation_kind, 0055). */
  relationWords(): Promise<RelationWord[]>;
  /** T8-3: the links the link step wrote for this source before, in any state. */
  linksOf(recordId: string): Promise<LinkOfRecord[]>;
  /** T8-3: a plain link word that fits no key, kept as the Brain's own; answers its key. A dry run writes nothing. */
  teach(word: string, worker: string): Promise<string>;
};

/** The three tools of a batch, inside ReadingTools.things. */
export type BatchThings = Pick<ReadingTools, "findThing" | "thing" | "groupHint">;

export function readingTools(args: {
  data: Data;
  brainId: () => string;
  own: { id: string; attempts: number };
  dryRun: boolean;
  ready: () => Promise<void>;
  track: <T>(p: Promise<T>) => Promise<T>;
}): ReadingTools {
  const { data, own, dryRun, ready, track } = args;
  return {
    async record(recordId) {
      await ready();
      return data.recordInfo(args.brainId(), recordId);
    },
    async sections() {
      await ready();
      return data.sectionsOfBrain(args.brainId());
    },
    async questions() {
      await ready();
      return data.questionsOfBrain(args.brainId());
    },
    async kept(recordId) {
      await ready();
      return data.keptOfRecord(args.brainId(), recordId);
    },
    async findThing(name, kind) {
      await ready();
      return data.findThing(args.brainId(), name, kind);
    },
    async types() {
      await ready();
      return data.allowedTypes(args.brainId());
    },
    async thing(input) {
      await ready();
      if (dryRun)
        return data.findThing(args.brainId(), input.name, [
          ...new Set([...(input.alsoKinds ?? []), input.kind]),
        ]);
      return track(
        data.findOrMakeThing(args.brainId(), { taskId: own.id, attempts: own.attempts }, input),
      );
    },
    async finish(recordId, state) {
      await ready();
      if (dryRun) return;
      await track(data.endReading(args.brainId(), recordId, state));
    },
    async groupHint(input) {
      await ready();
      if (dryRun) return;
      await track(
        data.writeGroupHint(args.brainId(), { taskId: own.id, attempts: own.attempts }, input),
      );
    },
    async things(names, run) {
      await ready();
      const brainId = args.brainId();
      if (dryRun) {
        return run({
          findThing: (name, kind) => data.findThing(brainId, name, kind),
          thing: (input) =>
            data.findThing(brainId, input.name, [
              ...new Set([...(input.alsoKinds ?? []), input.kind]),
            ]),
          groupHint: async () => {},
        });
      }
      return track(
        data.thingsInOne(brainId, { taskId: own.id, attempts: own.attempts }, names, (t) =>
          run({ findThing: t.find, thing: t.make, groupHint: t.hint }),
        ),
      );
    },
    async relationWords() {
      await ready();
      return data.relationWords(args.brainId());
    },
    async linksOf(recordId) {
      await ready();
      return data.linksOfRecord(args.brainId(), recordId);
    },
    async teach(word, worker) {
      await ready();
      if (dryRun) return word;
      return track(
        data.teachRelation(
          args.brainId(),
          { taskId: own.id, attempts: own.attempts },
          { word, worker },
        ),
      );
    },
  };
}
