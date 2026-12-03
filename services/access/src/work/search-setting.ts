// The shape of the search setting (config/search.yaml, read in ./search-config.ts). No file access here, so the
// worker loop can use it anywhere.

import { DEFAULT_MIX, type Mix } from "../data/fuse.js";

/** The second sorting after the mix (task S4, src/work/resort.ts). "off": never runs. "small": the small model sorts. */
export type ResortSetting = {
  mode: "off" | "small";
  /** How many of the mix's best go to the sorter. */
  depth: number;
  /** Each passage cut to this many characters for the sorter (0 = whole). */
  cutChars: number;
};

export type SearchConfig = {
  meaning: boolean;
  /** Three rewrites of each question by the small model, each searched by meaning. */
  rewrites: boolean;
  /** Each rewrite is also searched by its words (one more word list each). */
  rewriteWords: boolean;
  /** Task S3: the block's title is the line of context (load/line.ts) instead of the record title and date. */
  passageLine: boolean;
  /** Task P10: a table piece's block title carries the table's header, whatever `passageLine` says. */
  tableHeader: boolean;
  /** Task P10: when a table piece is sent, up to this many sibling pieces of the same table are added (0 = none). */
  tablePieces: number;
  /** Task P10: a count passes when it equals the table rows the sentence cites; the answer prompt gets one more line. */
  countRule: boolean;
  /** Task O1: the lift of papers by whose they are (load/owner.ts). 0 = off. */
  ownerLift: number;
  /** Task R19b: the date lift of passages whose stated date is in the window the question's time words name. 0 = off. */
  timeLift: number;
  /** Task O1: each block title carries the issuer tag and the prompt one more sentence. Judged only in the exam run. */
  ownerTag: boolean;
  /**
   * Task P11: a question the small model sorts as "across" is split into 2 or 3 parts, each part searched on its own,
   * and the 20 sent are 8 from the whole question and the rest split evenly (work/join-split.ts). Off as shipped.
   */
  questionSplit: boolean;
  /**
   * Task R19a: the Reader may write an end date (`true_to`) and "this replaces fact N" for a fact, from the same call.
   * The Checker's step writes them, only for facts it holds. Off as shipped: the card and every write are as before.
   */
  readerEndDates: boolean;
  facts: Mix;
  passages: Mix;
  /** The second sorting. Off in the file today. */
  secondSort: ResortSetting;
};

/** What a run uses when no setting is handed to it: no rewrites, equal weights (as before task S2). */
export const PLAIN_SEARCH: SearchConfig = {
  meaning: true,
  rewrites: false,
  rewriteWords: false,
  passageLine: false,
  tableHeader: false,
  tablePieces: 0,
  countRule: false,
  ownerLift: 0,
  timeLift: 0,
  ownerTag: false,
  questionSplit: false,
  readerEndDates: false,
  facts: DEFAULT_MIX,
  passages: DEFAULT_MIX,
  secondSort: { mode: "off", depth: 100, cutChars: 0 },
};
