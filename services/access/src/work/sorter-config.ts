// config/sorter.yaml, read and checked (job B3, the Sorter). Node code: read by the loop and the
// command line, passed into the handler, and never part of src/app.ts (a Worker has no file system).
// A file that is not the right shape throws, so a broken rule never reads as "no rule".

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CHECK_VERDICTS, CLAIM_DATE_BASES } from "@hq/contracts";
import { CORE_SCHEMA, load } from "js-yaml";
import { z } from "zod";
import { plainQuestion } from "../data/ask.js";
import type { RiskyAreas } from "./risky-areas-text.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");
export const SORTER_CONFIG = join(REPO_ROOT, "config", "sorter.yaml");
const SECTIONS_FILE = join(REPO_ROOT, "config", "sections.yaml");

const BRAIN_KINDS = ["company", "own", "sector"] as const;
export type BrainKind = (typeof BRAIN_KINDS)[number];

const areas = z
  .object({ people: z.array(z.string().min(1)), money: z.array(z.string().min(1)) })
  .strict();
const count = (max: number) => z.number().int().min(1).max(max);

const shape = z
  .object({
    risky_areas: z.object({ company: areas, own: areas, sector: areas }).strict(),
    guarded_areas: z.object({ company: areas, own: areas, sector: areas }).strict(),
    low_confidence: z
      .object({
        verdicts: z.array(z.enum(CHECK_VERDICTS)),
        date_bases: z.array(z.enum(CLAIM_DATE_BASES)),
      })
      .strict(),
    compare: z
      .object({
        read_per_fact: count(200),
        overlap_min: z.number().min(0).max(1),
        max_candidates: count(20),
        facts_per_call: count(100),
      })
      .strict(),
    spot_check: z
      .object({
        one_in: count(1000),
        per_batch: z.number().int().min(0).max(1000),
        per_record: count(1000),
      })
      .strict(),
    page: count(5000),
    file_level: z
      .object({
        people_words: z.array(z.string().min(1)).min(1),
        first_chars: count(20000),
        cut_after: z.iso.datetime({ offset: true }),
      })
      .strict(),
  })
  .strict();

export type AreaSets = { people: ReadonlySet<string>; money: ReadonlySet<string> };

export type SorterConfig = {
  riskyAreas: Record<BrainKind, AreaSets>;
  /** The money and people areas by kind of Brain. They hold no fact in the Sorter; the research close reads them. */
  guardedAreas: Record<BrainKind, AreaSets>;
  lowConfidence: { verdicts: ReadonlySet<string>; dateBases: ReadonlySet<string> };
  compare: {
    readPerFact: number;
    overlapMin: number;
    maxCandidates: number;
    factsPerCall: number;
  };
  spotCheck: { oneIn: number; perBatch: number; perRecord: number };
  page: number;
  /** Task SL1a: a dropped file's level (work/file-level.ts). Each people word is a list of folded words. */
  fileLevel: {
    peopleWords: readonly (readonly string[])[];
    firstChars: number;
    /** A file that came in before this time stays 3 and unsorted: its passages were cut by the older finders. */
    cutAfter: string;
  };
};

/**
 * Whole words, folded the Turkish way (plainQuestion, never lower()): split on anything not a letter or a digit,
 * where a letter meets a digit, so "Bordro2026.xlsx" holds "bordro", and where a small letter meets a capital
 * (before folding), so "MüşteriListesi" holds "musteri" and "listesi".
 */
export const wordsOf = (text: string): string[] =>
  plainQuestion(text.replace(/(?<=\p{Ll})(?=\p{Lu})/gu, " "))
    .split(/[^\p{L}\p{N}]+|(?<=\p{L})(?=\p{N})|(?<=\p{N})(?=\p{L})/u)
    .filter((w) => w !== "");

/** The codes of config/sections.yaml, by kind of Brain. */
export function readSectionCodes(file = SECTIONS_FILE): Record<string, string[]> {
  const parsed = load(readFileSync(file, "utf8"), { schema: CORE_SCHEMA });
  const out: Record<string, string[]> = {};
  for (const [kind, list] of Object.entries(
    z.record(z.string(), z.array(z.object({ code: z.string() }).passthrough())).parse(parsed),
  )) {
    out[kind] = list.map((s) => s.code);
  }
  return out;
}

/**
 * The parsed file. Throws on a missing key, an unknown key, a wrong type, a number that is not a
 * whole number of at least 1, or an area code that config/sections.yaml does not have for that kind of Brain.
 */
export function parseSorterConfig(
  parsed: unknown,
  sections: Record<string, string[]> = readSectionCodes(),
): SorterConfig {
  const c = shape.parse(parsed);
  // An empty money list would let the research close mark money facts for the room: refuse it, never fail open.
  for (const kind of ["company", "own"] as const) {
    if (c.guarded_areas[kind].money.length === 0) {
      throw new Error(
        `config/sorter.yaml: guarded_areas.${kind}.money is empty; list the money area, or money facts could reach the room`,
      );
    }
  }
  const riskyAreas = {} as Record<BrainKind, AreaSets>;
  const guardedAreas = {} as Record<BrainKind, AreaSets>;
  for (const [key, into] of [
    ["risky_areas", riskyAreas],
    ["guarded_areas", guardedAreas],
  ] as const) {
    for (const kind of BRAIN_KINDS) {
      const known = new Set(sections[kind] ?? []);
      const entry = c[key][kind];
      for (const code of [...entry.people, ...entry.money]) {
        if (!known.has(code)) {
          throw new Error(
            `config/sorter.yaml: area "${code}" is not a section of a ${kind} Brain in config/sections.yaml`,
          );
        }
      }
      into[kind] = { people: new Set(entry.people), money: new Set(entry.money) };
    }
  }
  return {
    riskyAreas,
    guardedAreas,
    lowConfidence: {
      verdicts: new Set(c.low_confidence.verdicts),
      dateBases: new Set(c.low_confidence.date_bases),
    },
    compare: {
      readPerFact: c.compare.read_per_fact,
      overlapMin: c.compare.overlap_min,
      maxCandidates: c.compare.max_candidates,
      factsPerCall: c.compare.facts_per_call,
    },
    spotCheck: {
      oneIn: c.spot_check.one_in,
      perBatch: c.spot_check.per_batch,
      perRecord: c.spot_check.per_record,
    },
    page: c.page,
    fileLevel: {
      peopleWords: c.file_level.people_words.map((w) => wordsOf(w)),
      firstChars: c.file_level.first_chars,
      cutAfter: c.file_level.cut_after,
    },
  };
}

export function readSorterConfig(file = SORTER_CONFIG, sectionsFile = SECTIONS_FILE): SorterConfig {
  return parseSorterConfig(
    load(readFileSync(file, "utf8"), { schema: CORE_SCHEMA }),
    readSectionCodes(sectionsFile),
  );
}

/** The money and people areas of config/sorter.yaml, checked as the Sorter checks them, for the Map (B-S5). */
export function riskyAreasOf(config: SorterConfig = readSorterConfig()): RiskyAreas {
  const out = {} as Record<BrainKind, { people: string[]; money: string[] }>;
  for (const kind of BRAIN_KINDS) {
    const a = config.riskyAreas[kind];
    out[kind] = { people: [...a.people], money: [...a.money] };
  }
  return out;
}
