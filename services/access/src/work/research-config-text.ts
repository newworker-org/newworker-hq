// config/research.yaml's shape and its reading from text: pure, so the Worker reads the bundled file with it too
// (GET /api/research/plan). ./research-config.ts reads the file on Node.

import { RESEARCH_DEPTHS } from "@hq/contracts";
import { CORE_SCHEMA, load } from "js-yaml";
import { z } from "zod";
import type { ListConfig } from "./list-reader.js";

const depth = z
  .object({
    questions: z.number().int().min(1).max(100),
    passes: z.number().int().min(1).max(10),
    queries_per_question: z.number().int().min(1).max(10),
    reads_per_question: z.number().int().min(1).max(10),
  })
  .strict();

const depthName = z.enum(RESEARCH_DEPTHS);

const shape = z
  .object({
    depths: z.object({ light: depth, standard: depth, deep: depth }).strict(),
    candidates_per_question: z.number().int().min(1).max(10),
    gap_max_level: z.number().int().min(1).max(4),
    settle_check_seconds: z.number().int().min(60).max(3600),
    settle_max_minutes: z.number().int().min(1).max(240),
    stop_at_percent: z.number().int().min(1).max(100),
    searches_at_once: z.number().int().min(1).max(10),
    note_max_chars: z.number().int().min(100).max(20000),
    question_windows: z.record(
      z.string().regex(/^[A-Z][0-9]{1,2}$/),
      z.number().int().min(1).max(50),
    ),
    list_reader: z
      .object({
        on: z.boolean(),
        lists: z.number().int().min(1).max(10),
        pages: z.number().int().min(1).max(200),
        waves: z.number().int().min(1).max(20),
        page_kb: z.number().int().min(16).max(8192),
      })
      .strict(),
    suggestions: z
      .object({
        lines: z.number().int().min(1).max(10),
        quiet_days: z.number().int().min(1).max(365),
        round_depth: depthName,
        deep_from: z.number().int().min(1).max(1000),
        deep_depth: depthName,
        card_depth: depthName,
        read_days: z.number().int().min(1).max(365),
        read_workers: z.array(z.string().min(1)).min(1).max(10),
      })
      .strict(),
  })
  .strict();

/** Contract list 7, line 2 (Önerilen): its numbers, so they change without code. */
export type SuggestionSettings = {
  lines: number;
  quietDays: number;
  roundDepth: (typeof RESEARCH_DEPTHS)[number];
  deepFrom: number;
  deepDepth: (typeof RESEARCH_DEPTHS)[number];
  cardDepth: (typeof RESEARCH_DEPTHS)[number];
  readDays: number;
  readWorkers: string[];
};

export type DepthSetting = {
  questions: number;
  passes: number;
  queriesPerQuestion: number;
  readsPerQuestion: number;
};

export type ResearchConfig = {
  depths: Record<(typeof RESEARCH_DEPTHS)[number], DepthSetting>;
  candidatesPerQuestion: number;
  gapMaxLevel: number;
  settleCheckSeconds: number;
  settleMaxMinutes: number;
  stopAtPercent: number;
  searchesAtOnce: number;
  noteMaxChars: number;
  /** R4.1: a question's time window, code to years. A fact dated before it does not answer the question. */
  questionWindows: Readonly<Record<string, number>>;
  /** Task R1.1: the list step before the first pass. */
  lists: ListConfig;
  suggestions: SuggestionSettings;
};

export function parseResearchConfig(text: string, name = "config/research.yaml"): ResearchConfig {
  const parsed = shape.safeParse(load(text, { schema: CORE_SCHEMA }));
  if (!parsed.success) throw new Error(`${name} is not valid:\n${z.prettifyError(parsed.error)}`);
  const c = parsed.data;
  const of = (d: z.infer<typeof depth>): DepthSetting => ({
    questions: d.questions,
    passes: d.passes,
    queriesPerQuestion: d.queries_per_question,
    readsPerQuestion: d.reads_per_question,
  });
  return {
    depths: { light: of(c.depths.light), standard: of(c.depths.standard), deep: of(c.depths.deep) },
    candidatesPerQuestion: c.candidates_per_question,
    gapMaxLevel: c.gap_max_level,
    settleCheckSeconds: c.settle_check_seconds,
    settleMaxMinutes: c.settle_max_minutes,
    stopAtPercent: c.stop_at_percent,
    searchesAtOnce: c.searches_at_once,
    noteMaxChars: c.note_max_chars,
    questionWindows: c.question_windows,
    lists: {
      on: c.list_reader.on,
      lists: c.list_reader.lists,
      pages: c.list_reader.pages,
      waves: c.list_reader.waves,
      pageBytes: c.list_reader.page_kb * 1024,
    },
    suggestions: {
      lines: c.suggestions.lines,
      quietDays: c.suggestions.quiet_days,
      roundDepth: c.suggestions.round_depth,
      deepFrom: c.suggestions.deep_from,
      deepDepth: c.suggestions.deep_depth,
      cardDepth: c.suggestions.card_depth,
      readDays: c.suggestions.read_days,
      readWorkers: c.suggestions.read_workers,
    },
  };
}
