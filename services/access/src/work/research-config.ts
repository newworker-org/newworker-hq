// config/research.yaml: how deep a research round goes, and when it stops. Node code (it reads a
// file), never part of src/app.ts. An unknown key is refused, like config/web-search.yaml.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { RESEARCH_DEPTHS } from "@hq/contracts";
import { CORE_SCHEMA, load } from "js-yaml";
import { z } from "zod";
import type { ListConfig } from "./list-reader.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");
export const RESEARCH_FILE = join(REPO_ROOT, "config", "research.yaml");

const depth = z
  .object({
    passes: z.number().int().min(1).max(10),
    queries_per_question: z.number().int().min(1).max(10),
    reads_per_question: z.number().int().min(1).max(10),
  })
  .strict();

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
    list_reader: z
      .object({
        on: z.boolean(),
        lists: z.number().int().min(1).max(10),
        pages: z.number().int().min(1).max(200),
        waves: z.number().int().min(1).max(20),
        page_kb: z.number().int().min(16).max(8192),
      })
      .strict(),
  })
  .strict();

export type DepthSetting = { passes: number; queriesPerQuestion: number; readsPerQuestion: number };

export type ResearchConfig = {
  depths: Record<(typeof RESEARCH_DEPTHS)[number], DepthSetting>;
  candidatesPerQuestion: number;
  gapMaxLevel: number;
  settleCheckSeconds: number;
  settleMaxMinutes: number;
  stopAtPercent: number;
  searchesAtOnce: number;
  noteMaxChars: number;
  /** Task R1.1: the list step before the first pass. */
  lists: ListConfig;
};

export function parseResearchConfig(text: string, name = "config/research.yaml"): ResearchConfig {
  const parsed = shape.safeParse(load(text, { schema: CORE_SCHEMA }));
  if (!parsed.success) throw new Error(`${name} is not valid:\n${z.prettifyError(parsed.error)}`);
  const c = parsed.data;
  const of = (d: z.infer<typeof depth>): DepthSetting => ({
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
    lists: {
      on: c.list_reader.on,
      lists: c.list_reader.lists,
      pages: c.list_reader.pages,
      waves: c.list_reader.waves,
      pageBytes: c.list_reader.page_kb * 1024,
    },
  };
}

export function readResearchConfig(file = RESEARCH_FILE): ResearchConfig {
  return parseResearchConfig(readFileSync(file, "utf8"), file);
}
