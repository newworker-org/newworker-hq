// The Reader's extra tools (task E2): what it may read of its task's Brain beyond passages, and
// the one thing it may make. Like every tool here, each is bound to the task's Brain.

import type { AllowedType, Data, KeptClaim, RecordInfo } from "../data/index.js";

export type ReadingTools = {
  record(recordId: string): Promise<RecordInfo | null>;
  /** The area codes of the task's Brain. */
  sections(): Promise<{ code: string; name: string }[]>;
  /** What the Reader already wrote for this record. */
  kept(recordId: string): Promise<KeptClaim[]>;
  /** A thing by its exact name and kind, or null. Writes nothing. */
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
};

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
  };
}
