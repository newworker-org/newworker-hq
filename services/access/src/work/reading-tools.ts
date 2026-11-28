// The Reader's extra tools (task E2): what it may read of its task's Brain beyond passages, and
// the one thing it may make. Like every tool here, each is bound to the task's Brain.

import type { Data, KeptClaim, RecordInfo } from "../data/index.js";

export type ReadingTools = {
  record(recordId: string): Promise<RecordInfo | null>;
  /** The area codes of the task's Brain. */
  sections(): Promise<{ code: string; name: string }[]>;
  /** What the Reader already wrote for this record. */
  kept(recordId: string): Promise<KeptClaim[]>;
  /** A thing by its exact name and kind, or null. Writes nothing. */
  findThing(name: string, kind: string): Promise<string | null>;
  /** The thing by its exact name, or a new one. In a dry run: only a look, null when none. */
  thing(input: { name: string; kind: string; section: string }): Promise<string | null>;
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
    async thing(input) {
      await ready();
      if (dryRun) return data.findThing(args.brainId(), input.name, input.kind);
      return track(
        data.findOrMakeThing(args.brainId(), { taskId: own.id, attempts: own.attempts }, input),
      );
    },
  };
}
