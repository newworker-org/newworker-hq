// The grader's rules, as code: the request it is asked, how its reply is checked, and the total.
// The model scores each item 0, 1 or 2 with a reason; the sum is made here, never by the model
// (docs/contracts/worker.md, "The card"; method of HealthBench and MT-Bench, see the brief).

import { GRADE_WHY_MAX, gradeScores } from "@hq/contracts";
import type { z } from "zod";
import type { CardRubric } from "./card.js";

export type Scores = z.infer<typeof gradeScores>;

/** total = sum(weight x score) / (2 x sum(weight)), to 4 decimals. */
export function totalOf(rubric: CardRubric, scores: Scores): number {
  const score = new Map(scores.map((s) => [s.key, s.score]));
  let got = 0;
  let max = 0;
  for (const item of rubric.items) {
    got += item.weight * (score.get(item.key) ?? 0);
    max += 2 * item.weight;
  }
  return Math.round((got / max) * 10000) / 10000;
}

export const passedAt = (rubric: CardRubric, total: number): boolean => total >= rubric.pass;

/** The user message: the rubric, then the work between the DATA lines. */
export function gradeRequest(rubric: CardRubric, work: string): string {
  const items = rubric.items.map((i) => `${i.key} (weight ${i.weight}): ${i.says}`).join("\n");
  return `RUBRIC\n${items}\n\n=== DATA ===\n${work}\n=== END DATA ===`;
}

/**
 * The reply as scores in the rubric's order, or null when it is not the fixed form: one JSON object and
 * nothing else, with exactly the rubric's keys once each and a score of 0, 1 or 2. A "why" is cut to its limit.
 */
export function readGrades(text: string, rubric: CardRubric): Scores | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.trim());
  } catch {
    return null;
  }
  const items = (parsed as { items?: unknown } | null)?.items;
  if (!Array.isArray(items) || items.length !== rubric.items.length) return null;
  const by = new Map<string, { score: unknown; why: unknown }>();
  for (const raw of items) {
    const r = raw as { key?: unknown; why?: unknown; score?: unknown } | null;
    if (typeof r?.key !== "string" || by.has(r.key)) return null;
    by.set(r.key, { score: r.score, why: r.why });
  }
  const out: { key: string; score: unknown; why: string }[] = [];
  for (const item of rubric.items) {
    const got = by.get(item.key);
    if (!got || typeof got.why !== "string") return null;
    out.push({ key: item.key, score: got.score, why: got.why.slice(0, GRADE_WHY_MAX) });
  }
  const checked = gradeScores.safeParse(out);
  return checked.success ? checked.data : null;
}

export const NOT_IN_FORM =
  "Your last answer was not in the form. Answer with the JSON object only.";
