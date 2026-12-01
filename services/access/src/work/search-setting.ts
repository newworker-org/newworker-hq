// The shape of the search setting (config/search.yaml, read in ./search-config.ts). No file access here, so the
// worker loop can use it anywhere.

import { DEFAULT_MIX, type Mix } from "../data/fuse.js";

export type SearchConfig = {
  meaning: boolean;
  /** Three rewrites of each question by the small model, each searched by meaning. */
  rewrites: boolean;
  /** Each rewrite is also searched by its words (one more word list each). */
  rewriteWords: boolean;
  /** Task S3: the block's title is the line of context (load/line.ts) instead of the record title and date. */
  passageLine: boolean;
  facts: Mix;
  passages: Mix;
};

/** What a run uses when no setting is handed to it: no rewrites, equal weights (as before task S2). */
export const PLAIN_SEARCH: SearchConfig = {
  meaning: true,
  rewrites: false,
  rewriteWords: false,
  passageLine: false,
  facts: DEFAULT_MIX,
  passages: DEFAULT_MIX,
};
