// What the counters read from a Brain. The access service fills it through its data module (createBrainLineData);
// a test fills it with a few made-up rows. The counters never print a row.

import type {
  LineThing,
  RecordPassage,
  WrittenLink,
} from "../../services/access/src/data/brain-line.js";

export type { LineThing, RecordPassage, WrittenLink };

export type LineSource = {
  /** The Brain's own name: the company the Brain is about. */
  ownName: string;
  things: () => Promise<LineThing[]>;
  writtenLinks: () => Promise<WrittenLink[]>;
  longestPassages: () => Promise<RecordPassage[]>;
};

/** A count the person can read: numbers only. */
export type Counts = Record<string, number>;
