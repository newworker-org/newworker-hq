// config/case-run.yaml, and the set-ups of config/models.yaml: how a customer's run asks its models and searches. Node only
// (it reads files). An unknown key is refused.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CORE_SCHEMA, load } from "js-yaml";
import { z } from "zod";
import type { RunOffer } from "../customer/run-order.js";
import { MAX_TOKENS_LIMIT } from "../model/index.js";
import { readPagesConfig } from "../pages/config.js";

export const CONFIG = join(import.meta.dirname, "..", "..", "..", "..", "config");

/** The key of the search service. The value in .env.example is no key, so a copied file calls nothing. */
const PARALLEL_KEY = "PARALLEL_API_KEY";
export const EXAMPLE_PARALLEL_KEY = "ornek-parallel-key-not-real";
export function readParallelKey(env: Readonly<Record<string, string | undefined>>) {
  const key = env[PARALLEL_KEY]?.trim();
  const none = (why: string) => ({ key: null, missing: `${PARALLEL_KEY} ${why}.` });
  if (!key) return none("is not set");
  if (key === EXAMPLE_PARALLEL_KEY) return none("is still the fake value from .env.example");
  // Anything else could break a header, and an error about it may carry the key into a log.
  if (!/^[!-~]+$/.test(key)) return none("holds a space or a sign that is not printable ASCII");
  return { key, missing: null };
}

const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
const parts = <T extends z.ZodType>(value: T) =>
  z.strictObject({ gather: value, check: value, write: value });
/** Those who think beside the findings. In a set-up one may be left out: then the writer's model does it. */
const views = <T extends z.ZodType>(value: T) =>
  z.strictObject({ sceptic: value, ideas: value, attack: value });

/** Which model does which part. Also read by scripts/lib/config.ts, so a wrong one never reaches a database. */
export const caseSetups = z.record(
  z.string().regex(/^[a-z][a-z0-9_]*$/),
  parts(z.string().min(1))
    .extend(views(z.string().min(1).optional()).shape)
    .refine((s) => s.check !== s.gather, {
      message: "the model that checks may not be the one that gathers",
    })
    .refine((s) => s.check !== (s.sceptic ?? s.write), {
      message: "the model that checks may not be the one that argues against",
    }),
);
export type SetupModels = z.infer<typeof caseSetups>[string];

const tokens = z.number().int().min(1000).max(MAX_TOKENS_LIMIT);
const shape = z
  .strictObject({
    effort: parts(z.enum(EFFORTS)).extend(views(z.enum(EFFORTS)).shape),
    ideas: z.number().int().min(4).max(12),
    ideas_kept: z.number().int().min(1).max(3),
    answer_tokens: tokens,
    answer_tokens_cut: tokens,
    links_elsewhere: z.number().int().min(0).max(120),
    page_chars: z.number().int().min(1000).max(100_000),
    menu_elsewhere: z.number().int().min(0).max(200),
    turns_over_lookups: z.number().int().min(5).max(200),
    absent_needs_chars: z.number().int().min(0).max(10_000),
    check_claims: z.number().int().min(1).max(50),
    check_lookups: z.number().int().min(1).max(200),
    repair_lookups: z.number().int().min(0).max(100),
    wait_hours: z.number().int().min(1).max(72),
    runs_at_once: z.number().int().min(1).max(10),
    limit_usd_most: z.number().positive().max(100),
    terms: z.strictObject({
      effort: z.enum(EFFORTS),
      chars_most: z.number().int().min(10_000).max(400_000),
      days: z.number().int().min(1).max(365),
      sites_most: z.number().int().min(1).max(100),
    }),
    search: z.strictObject({
      url: z.url({ protocol: /^https$/ }),
      mode: z.enum(["turbo", "fast", "basic", "advanced"]),
      results: z.number().int().min(1).max(10),
      chars: z.number().int().min(1000).max(50_000),
      country: z.string().regex(/^[a-z]{2}$/),
      timeout_ms: z.number().int().min(1000).max(120_000),
      usd_per_search: z.number().min(0.0001).max(1),
      valid_from: z.iso.date(),
      source: z.url(),
    }),
  })
  .refine((c) => c.answer_tokens < c.answer_tokens_cut, {
    message: "the second answer must be longer than the first",
    path: ["answer_tokens_cut"],
  })
  .transform((c) => ({
    ...{ effort: c.effort, answerTokens: c.answer_tokens, answerTokensCut: c.answer_tokens_cut },
    ...{
      pageChars: c.page_chars,
      menuElsewhere: c.menu_elsewhere,
      linksElsewhere: c.links_elsewhere,
      turnsOverLookups: c.turns_over_lookups,
      absentNeedsChars: c.absent_needs_chars,
      checkClaims: c.check_claims,
      checkLookups: c.check_lookups,
      repairLookups: c.repair_lookups,
      waitHours: c.wait_hours,
      runsAtOnce: c.runs_at_once,
      limitUsdMost: c.limit_usd_most,
      ...{ ideas: c.ideas, ideasKept: c.ideas_kept },
    },
    terms: {
      ...{ effort: c.terms.effort, charsMost: c.terms.chars_most },
      ...{ days: c.terms.days, sitesMost: c.terms.sites_most },
    },
    search: {
      ...{ url: c.search.url, mode: c.search.mode, results: c.search.results },
      ...{ chars: c.search.chars, country: c.search.country, timeoutMs: c.search.timeout_ms },
      usd: String(c.search.usd_per_search),
      ...{ validFrom: c.search.valid_from, source: c.search.source },
    },
  }));
const models = z.object({
  case_setups: caseSetups,
  case_terms: z.string().min(1),
  prices: z.array(z.object({ model: z.string() })),
});

type Shape = z.output<typeof shape>;
export type CaseRunConfig = Omit<Shape, "terms"> & {
  setups: Record<string, SetupModels>;
  /** How the terms of a site are read, and by which model. */
  terms: Shape["terms"] & { model: string };
};
export type SearchConfig = CaseRunConfig["search"];

export function readCaseRunConfig(dir = CONFIG): CaseRunConfig {
  const read = <T extends z.ZodType>(name: string, as: T): z.output<T> => {
    const file = as.safeParse(load(readFileSync(join(dir, name), "utf8"), { schema: CORE_SCHEMA }));
    if (file.success) return file.data;
    const what = file.error.issues.map((i) => `${i.path.join(".") || "the file"}: ${i.message}`);
    throw new Error(`config/${name}: ${what.join("; ")}`);
  };
  const { case_setups: setups, case_terms: model, prices } = read("models.yaml", models);
  if (!prices.some((p) => p.model === model))
    throw new Error(`config/models.yaml: case_terms: there is no price for ${model}`);
  for (const [name, setup] of Object.entries(setups))
    for (const model of Object.values(setup))
      if (model !== undefined && !prices.some((p) => p.model === model))
        throw new Error(`config/models.yaml: case_setups.${name}: there is no price for ${model}`);
  const run = read("case-run.yaml", shape);
  return { ...run, setups, terms: { ...run.terms, model } };
}

/** What an order may ask for here. */
export function readRunOffer(dir = CONFIG): RunOffer {
  const { setups, search, limitUsdMost } = readCaseRunConfig(dir);
  const { wordsDays } = readPagesConfig(join(dir, "pages.yaml"));
  return { setups, searchPriced: search.validFrom, limitUsdMost, wordsDays };
}
