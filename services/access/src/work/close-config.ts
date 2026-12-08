// config/close.yaml: the close of a research round (brief W6). Node code (it reads a file), never part of
// src/app.ts. An unknown key is refused, as research-config.ts refuses one in config/research.yaml.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { CARD_GROUPS } from "@hq/contracts";
import { CORE_SCHEMA, load } from "js-yaml";
import { z } from "zod";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");
export const CLOSE_FILE = join(REPO_ROOT, "config", "close.yaml");

const labels = z.array(z.string().trim().min(1).max(40)).min(1).max(20);

const shape = z
  .object({
    facts_per_area: z.number().int().min(1).max(100),
    areas: z.number().int().min(1).max(30),
    fact_chars: z.number().int().min(50).max(2000),
    max_tokens: z.number().int().min(500).max(16000),
    value_chars: z.number().int().min(20).max(1000),
    tags_max: z.number().int().min(0).max(20),
    card_min_facts: z.number().int().min(1).max(1000),
    wait_seconds: z.number().int().min(60).max(3600),
    wait_max_minutes: z.number().int().min(1).max(240),
    report_min_facts: z.number().int().min(1).max(10000),
    report_tries: z.number().int().min(1).max(5),
    report_wait_minutes: z.number().int().min(1).max(240),
    web_label: z.string().trim().min(1).max(40),
    shared_hosts: z
      .array(
        z
          .string()
          .trim()
          .toLowerCase()
          .regex(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/),
      )
      .max(100),
    labels: z.object({ who: labels, shape: labels, what: labels, run: labels }).strict(),
  })
  .strict();

export type CardGroupKey = (typeof CARD_GROUPS)[number];

export type CloseConfig = {
  factsPerArea: number;
  areas: number;
  factChars: number;
  maxTokens: number;
  valueChars: number;
  tagsMax: number;
  cardMinFacts: number;
  waitSeconds: number;
  waitMaxMinutes: number;
  reportMinFacts: number;
  reportTries: number;
  reportWaitMinutes: number;
  labels: Record<CardGroupKey, string[]>;
  /** The who label that holds the company's web address (site-rules.ts givenHost). */
  webLabel: string;
  /** Platforms where many companies have a page: a given address there is matched by host and path (site-rules.ts). */
  sharedHosts: string[];
};

export function parseCloseConfig(text: string, name = "config/close.yaml"): CloseConfig {
  const parsed = shape.safeParse(load(text, { schema: CORE_SCHEMA }));
  if (!parsed.success) throw new Error(`${name} is not valid:\n${z.prettifyError(parsed.error)}`);
  const c = parsed.data;
  const all = Object.values(c.labels)
    .flat()
    .map((l) => l.toLocaleLowerCase("tr-TR"));
  if (new Set(all).size !== all.length) throw new Error(`${name}: a label stands in two groups`);
  if (!c.labels.who.includes(c.web_label))
    throw new Error(`${name}: web_label must be one of labels.who`);
  return {
    factsPerArea: c.facts_per_area,
    areas: c.areas,
    factChars: c.fact_chars,
    maxTokens: c.max_tokens,
    valueChars: c.value_chars,
    tagsMax: c.tags_max,
    cardMinFacts: c.card_min_facts,
    waitSeconds: c.wait_seconds,
    waitMaxMinutes: c.wait_max_minutes,
    reportMinFacts: c.report_min_facts,
    reportTries: c.report_tries,
    reportWaitMinutes: c.report_wait_minutes,
    labels: c.labels,
    webLabel: c.web_label,
    sharedHosts: c.shared_hosts,
  };
}

export function readCloseConfig(file = CLOSE_FILE): CloseConfig {
  return parseCloseConfig(readFileSync(file, "utf8"), file);
}
