// config/search.yaml, and whether this run can search by meaning at all. Node code, never part of src/app.ts.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CORE_SCHEMA, load } from "js-yaml";
import { z } from "zod";
import type { Mix } from "../data/fuse.js";
import { OWNER_GRID } from "../load/owner.js";
import { TIME_GRID } from "../load/time-window.js";
import { httpMeaning, type MeaningProvider } from "../model/meaning.js";
import type { SearchConfig } from "./search-setting.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");

// A bad value is refused, not corrected: a word weight from 0 to 1 (0 = meaning order only), k a whole number
// from 1 to 1000. An unknown key is refused too, so a misspelt setting is not silently ignored.
const mix = z
  .object({
    word_weight: z.number().min(0).max(1),
    k: z.number().int().min(1).max(1000),
  })
  .strict();
const secondSort = z
  .object({
    mode: z.enum(["off", "small"]),
    depth: z.number().int().min(20).max(200),
    cut_chars: z.number().int().min(0).max(5000),
  })
  .strict();
const shape = z
  .object({
    meaning: z.boolean(),
    rewrites: z.boolean(),
    rewrite_words: z.boolean().default(false),
    passage_line: z.boolean().default(false),
    table_header: z.boolean().default(false),
    table_pieces: z.number().int().min(0).max(10).default(0),
    count_rule: z.boolean().default(false),
    quote_fallback: z.boolean().default(false),
    direct_answer: z.boolean().default(false),
    no_say_empty: z.boolean().default(false),
    answer_shape: z.boolean().default(false),
    owner_tag: z.boolean().default(false),
    question_split: z.boolean().default(false),
    reader_end_dates: z.boolean().default(false),
    group_proposals: z.boolean().default(false),
    // CA4: the batch door's drop size (null: never) and the Brains that may use it (empty as shipped: off).
    batch_lane_from_files: z.number().int().min(1).nullable().default(null),
    batch_brains: z
      .array(z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/))
      .nullable()
      .default([])
      .transform((v) => v ?? []),
    made_up_answer: z.boolean().default(false),
    neighbours: z.number().int().min(0).max(20).default(0),
    // Fixed, never tuned: a different number is refused (work/join-split.ts SPLIT_WHOLE).
    question_split_whole: z.literal(8).default(8),
    owner_lift: z
      .number()
      .default(0)
      .refine((x) => OWNER_GRID.some((g) => Math.abs(g - x) < 1e-9), {
        message:
          "owner_lift must be one of 0, 1/60, 1/40, 1/30 (0, 0.016666666666666666, 0.025, 0.03333333333333333)",
      }),
    time_lift: z
      .number()
      .default(0)
      .refine((x) => TIME_GRID.some((g) => Math.abs(g - x) < 1e-9), {
        message:
          "time_lift must be one of 0, 1/60, 1/40, 1/30 (0, 0.016666666666666666, 0.025, 0.03333333333333333)",
      }),
    facts: mix,
    passages: mix,
    second_sort: secondSort.default({ mode: "off", depth: 100, cut_chars: 0 }),
  })
  .strict();
const asMix = (m: z.infer<typeof mix>): Mix => ({ wordWeight: m.word_weight, k: m.k });

export { PLAIN_SEARCH, type SearchConfig } from "./search-setting.js";

/** The made-up answer's instructions (task S20). Read only while the switch is on; an empty file is refused. */
export function readMadeUpPrompt(file = join(REPO_ROOT, "config", "made-up-answer.txt")): string {
  const t = readFileSync(file, "utf8").trim();
  if (t === "") throw new Error(`${file} is empty: made_up_answer needs its instructions.`);
  return t;
}

/**
 * CA4: HQ_BATCH_LANE_FROM_FILES, when set and not empty, wins over the file: a whole number from 1, or "off" (never).
 */
export function batchLaneFromEnv(env: NodeJS.ProcessEnv, fromFile: number | null): number | null {
  const raw = env.HQ_BATCH_LANE_FROM_FILES?.trim();
  if (raw === undefined || raw === "") return fromFile;
  if (raw === "off") return null;
  if (!/^[1-9][0-9]{0,8}$/.test(raw)) {
    throw new Error(
      `HQ_BATCH_LANE_FROM_FILES must be a whole number from 1, or "off": not "${raw}"`,
    );
  }
  return Number(raw);
}

/**
 * CA4: HQ_BATCH_BRAINS, when set and not empty, wins over the file: Brain slugs split by commas, or "off" (none). A
 * paid run names its test Brain here; the file's list stays empty.
 */
export function batchBrainsFromEnv(env: NodeJS.ProcessEnv, fromFile: readonly string[]): string[] {
  const raw = env.HQ_BATCH_BRAINS?.trim();
  if (raw === undefined || raw === "") return [...fromFile];
  if (raw === "off") return [];
  const slugs = raw.split(",").map((x) => x.trim());
  for (const slug of slugs) {
    if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(slug)) {
      throw new Error(`HQ_BATCH_BRAINS holds "${slug}", which is not a Brain's slug`);
    }
  }
  return slugs;
}

export function readSearchConfig(
  file = join(REPO_ROOT, "config", "search.yaml"),
  env: NodeJS.ProcessEnv = process.env,
): SearchConfig {
  const c = shape.parse(load(readFileSync(file, "utf8"), { schema: CORE_SCHEMA }));
  return {
    meaning: c.meaning,
    rewrites: c.rewrites,
    rewriteWords: c.rewrite_words,
    passageLine: c.passage_line,
    tableHeader: c.table_header,
    tablePieces: c.table_pieces,
    countRule: c.count_rule,
    quoteFallback: c.quote_fallback,
    directAnswer: c.direct_answer,
    noSayEmpty: c.no_say_empty,
    answerShape: c.answer_shape,
    ownerLift: c.owner_lift,
    timeLift: c.time_lift,
    ownerTag: c.owner_tag,
    questionSplit: c.question_split,
    readerEndDates: c.reader_end_dates,
    groupProposals: c.group_proposals,
    batchLaneFromFiles: batchLaneFromEnv(env, c.batch_lane_from_files),
    batchBrains: batchBrainsFromEnv(env, c.batch_brains),
    madeUpAnswer: c.made_up_answer,
    ...(c.made_up_answer ? { madeUpPrompt: readMadeUpPrompt() } : {}),
    neighbours: c.neighbours,
    facts: asMix(c.facts),
    passages: asMix(c.passages),
    secondSort: {
      mode: c.second_sort.mode,
      depth: c.second_sort.depth,
      cutChars: c.second_sort.cut_chars,
    },
  };
}

/** The meaning server for this run, or null: switched off in config/search.yaml, or no HQ_MEANING_URL. */
export function meaningFromEnv(env: NodeJS.ProcessEnv): MeaningProvider | null {
  const url = env.HQ_MEANING_URL?.trim();
  return url && readSearchConfig().meaning ? httpMeaning(url) : null;
}
