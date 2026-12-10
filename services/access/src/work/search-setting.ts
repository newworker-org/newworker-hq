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
  /**
   * Task A20f: a cited sentence refused only for a word beside a right number (near_word, hedge, scale_word, unit) gives
   * its good quotes, word for word, as Known instead. Off as shipped.
   */
  quoteFallback: boolean;
  /** Task A20j: the answer prompt gets one more line, DIRECT_ANSWER (work/cited-answer.ts). Off as shipped. */
  directAnswer: boolean;
  /** Task A20j: a reply whose first text block is uncited and says the files do not say it leaves Known empty. Off as shipped. */
  noSayEmpty: boolean;
  /**
   * Task A20r: the answer prompt gets ANSWER_SHAPE (work/cited-answer.ts) in place of DIRECT_ANSWER, and a sentence put
   * into Turkish from an English quote is checked on numbers and counted words, failing closed (answer-check.ts,
   * translatedProblem). Off as shipped.
   */
  answerShape: boolean;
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
  /**
   * Task B5: the Reader notes a new group for a thing with no type, and the Matcher proposes it to a person when three
   * things share one. Off as shipped: the hint has no sealed place in the contract yet (it would stand in run_step, which
   * is read across Brains). Do not turn it on before the contract has one.
   */
  groupProposals: boolean;
  /**
   * CA4: a drop of more files than this sends its Reader calls through the batch door, at half price, back within 24
   * hours, but only in a Brain on `batchBrains`. Null: never. config/search.yaml batch_lane_from_files, or
   * HQ_BATCH_LANE_FROM_FILES, which wins.
   */
  batchLaneFromFiles: number | null;
  /**
   * CA4 (Muhammed's ruling of 10 Dec: "Off; on per Brain by contract"): the slugs of the Brains that may use the batch
   * door, whose contract allows 29 days of storage at the provider (test Brains and our own may). Empty as shipped:
   * the off switch. A Brain not on it never batches, whatever its drop's size. config/search.yaml batch_brains, or
   * HQ_BATCH_BRAINS (slugs split by commas), which wins.
   */
  batchBrains: readonly string[];
  /**
   * Task S20 (m1, off): the small model (job "sort") writes a two-sentence made-up answer in Turkish; search treats it as one
   * more rewrite (one more meaning list, one more word list, same weights). Its instructions are `madeUpPrompt`, read from
   * config/made-up-answer.txt only while this is true. Needs `meaning`.
   */
  madeUpAnswer: boolean;
  madeUpPrompt?: string;
  /**
   * Task S20 (m3, 0 = off): the n best passages of the 20 each bring the passage just before and just after them in the same
   * record (by start_char), when the asker may see them and they are not already sent. By code. Added after the 20, logged apart.
   */
  neighbours: number;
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
  quoteFallback: false,
  directAnswer: false,
  noSayEmpty: false,
  answerShape: false,
  ownerLift: 0,
  timeLift: 0,
  ownerTag: false,
  questionSplit: false,
  readerEndDates: false,
  groupProposals: false,
  batchLaneFromFiles: null,
  batchBrains: [],
  madeUpAnswer: false,
  neighbours: 0,
  facts: DEFAULT_MIX,
  passages: DEFAULT_MIX,
  secondSort: { mode: "off", depth: 100, cutChars: 0 },
};

/**
 * CA4: whether a source's Reader calls go through the batch door: only when its Brain is on the list (its contract
 * allows 29 days of storage at the provider) and its drop has more files than the setting. A Brain not on the list,
 * a source with no drop, or a drop with no count goes the normal way.
 */
export function byBatchDoor(
  setting: Pick<SearchConfig, "batchLaneFromFiles" | "batchBrains">,
  source: { brainSlug: string | null | undefined; dropFiles: number | null | undefined },
): boolean {
  const { brainSlug, dropFiles } = source;
  if (brainSlug === null || brainSlug === undefined || !setting.batchBrains.includes(brainSlug))
    return false;
  if (setting.batchLaneFromFiles === null || dropFiles === null || dropFiles === undefined)
    return false;
  return dropFiles > setting.batchLaneFromFiles;
}
