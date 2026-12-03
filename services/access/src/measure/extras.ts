// `pnpm engine:measure extras` (task S20): for each question, the product's three rewrites (the same call the Answerer
// makes) and the made-up answer (m1), written to a cache file beside the questions file:
//   <questions>.extras.<label>.yaml  { results: { <question id>: { rewrites: [3 or none], madeup: text or null } } }
// The free measure (`found --no-rewrites --extras-from <file> --use rewrites|madeup|both`) then searches them. The text is
// company text: it is never printed and never goes into the repository (the file must sit under an exam folder).
// Money: an estimate first; calls only with --go, inside an open run (pnpm engine:run start ...) and the command's own cap.

import { readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { CORE_SCHEMA, dump, load } from "js-yaml";
import type { MeasureJob } from "../work/measurer.js";
import type { LoopDeps } from "../work/run.js";
import { readMadeUpPrompt } from "../work/search-config.js";
import { REWRITE_INSTRUCTIONS } from "../work/search-prep.js";
import { readQuestions, refusedPath } from "./file.js";
import { labelOf } from "./ranks.js";
import { estimateOf, sortPrice, wouldPassCap } from "./resort.js";
import { capStop, type Parts, start } from "./run.js";

type Say = (line: string) => void;

export type Use = "rewrites" | "madeup" | "both";
export type ExtrasSource = Map<string, { rewrites: string[]; madeup: string | null }>;

export const isUse = (x: string | undefined): x is Use =>
  x === "rewrites" || x === "madeup" || x === "both";

/** The cache file of extras, read: question id to its rewrites and made-up answer. Nothing is printed. */
export function readExtras(path: string): ExtrasSource {
  const raw = load(readFileSync(path, "utf8"), { schema: CORE_SCHEMA }) as {
    results?: Record<string, { rewrites?: unknown; madeup?: unknown }>;
  } | null;
  const out: ExtrasSource = new Map();
  for (const [id, v] of Object.entries(raw?.results ?? {})) {
    const rw = Array.isArray(v?.rewrites) ? v.rewrites : [];
    if (!rw.every((t) => typeof t === "string" && t !== ""))
      throw new Error(`${path}: the rewrites of ${id} must be texts.`);
    if (v?.madeup != null && typeof v.madeup !== "string")
      throw new Error(`${path}: the made-up answer of ${id} must be a text.`);
    out.set(id, {
      rewrites: rw as string[],
      madeup: (v?.madeup as string | null | undefined) ?? null,
    });
  }
  return out;
}

/** The extra texts of one question that a run searches, in the order rewrites then made-up answer. None for an unknown id. */
export function extrasTexts(source: ExtrasSource, id: string, use: Use): string[] {
  const e = source.get(id);
  if (!e) return [];
  return [
    ...(use === "madeup" ? [] : e.rewrites),
    ...(use === "rewrites" || !e.madeup ? [] : [e.madeup]),
  ];
}

export const extrasPathOf = (questions: string, label: string) =>
  `${questions.replace(/\.ya?ml$/i, "")}.extras.${label}.yaml`;

/** Tokens a reply holds a call: a low-effort think and three short lines or two sentences (the resort's measured figure is 550). */
const OUT_TOKENS_EACH = 450;

export type ExtrasInput = {
  slug: string;
  file: string;
  cap: number;
  go: boolean;
  label?: string;
};

const quant = (xs: number[]) => {
  const v = [...xs].sort((a, b) => a - b);
  const at = (q: number) =>
    v[Math.min(v.length - 1, Math.max(0, Math.ceil(q * v.length) - 1))] ?? 0;
  return { middle: at(0.5), p95: at(0.95) };
};

export async function extras(
  parts: Parts,
  loop: LoopDeps,
  input: ExtrasInput,
  say: Say,
): Promise<number> {
  const label = labelOf(input.label);
  const out = extrasPathOf(input.file, label);
  const refused = refusedPath(out);
  if (refused) {
    say(refused);
    return 1;
  }
  const file = readQuestions(input.file);
  const prompt = readMadeUpPrompt();
  const price = sortPrice();
  // Estimate before any call: two calls a question, each with its instructions and the question.
  const chars = file.questions.flatMap((q) => [
    REWRITE_INSTRUCTIONS.length + q.question.length,
    prompt.length + q.question.length,
  ]);
  const base = estimateOf(chars, price);
  const tokensOut = chars.length * OUT_TOKENS_EACH;
  const est = {
    calls: chars.length,
    tokensIn: base.tokensIn,
    tokensOut,
    usd: (base.tokensIn * price.usdIn + tokensOut * price.usdOut) / 1e6,
  };
  say(
    `Extras, Brain ${input.slug}: ${file.questions.length} questions, two calls each (the three rewrites as the Answerer makes them, and the made-up answer).`,
  );
  say(
    `Estimate (before any call): about ${est.tokensIn} tokens in, ${est.tokensOut} out, ${price.model} at $${price.usdIn} / $${price.usdOut} per million (config/models.yaml, from ${price.valid_from}): about $${est.usd.toFixed(3)}, $${(est.usd / Math.max(1, file.questions.length)).toFixed(5)} a question. Own cap $${input.cap}.`,
  );
  if (est.usd > input.cap) {
    say(`The estimate is over the cap of $${input.cap}. Nothing was called.`);
    return 1;
  }
  if (!input.go) {
    say(
      "No call was made. Add --go to make them (it needs an open run: pnpm engine:run start <name>).",
    );
    return 0;
  }
  const ctx = await start(parts, { ...loop, meaning: null }, input.slug, say);
  if (!ctx) return 1;
  const results: Record<string, { rewrites: string[]; madeup: string | null }> = {};
  const secs = { rewrites: [] as number[], madeup: [] as number[] };
  let spentRewrites = 0;
  let spentMadeUp = 0;
  let spent = 0;
  let stopped: string | null = null;
  let answered = 0;
  for (const q of file.questions) {
    const next = estimateOf(
      [REWRITE_INSTRUCTIONS.length + q.question.length, prompt.length + q.question.length],
      price,
    ).usd;
    if (wouldPassCap(spent, next, input.cap)) {
      stopped = `own cap of $${input.cap} reached (spent $${spent.toFixed(4)}, the next question about $${next.toFixed(4)})`;
      break;
    }
    const a = await ctx.run({ kind: "rewrites", question: q.question } satisfies MeasureJob);
    if (!a.result || a.result.kind !== "rewrites") {
      stopped = a.why;
      break;
    }
    const afterA = Number(await ctx.cost());
    const b = await ctx.run({ kind: "madeup", question: q.question, prompt } satisfies MeasureJob);
    if (!b.result || b.result.kind !== "madeup") {
      stopped = b.why;
      break;
    }
    const afterB = Number(await ctx.cost());
    spentRewrites += afterA - spent;
    spentMadeUp += afterB - afterA;
    spent = afterB;
    secs.rewrites.push(a.result.ms / 1000);
    secs.madeup.push(b.result.ms / 1000);
    results[q.id] = { rewrites: a.result.rewrites, madeup: b.result.text };
    answered += 1;
  }
  const dollars = Number(await ctx.cost());
  const n = Math.max(1, answered);
  const summary = {
    questions: answered,
    rewrites_read: Object.values(results).filter((r) => r.rewrites.length === 3).length,
    madeup_read: Object.values(results).filter((r) => r.madeup !== null).length,
    dollars,
    dollars_rewrites_a_question: spentRewrites / n,
    dollars_madeup_a_question: spentMadeUp / n,
    seconds_rewrites: quant(secs.rewrites),
    seconds_madeup: quant(secs.madeup),
  };
  await mkdir(dirname(out), { recursive: true });
  await writeFile(
    out,
    dump(
      {
        label,
        brain: input.slug,
        questions_file: input.file,
        model: price.model,
        price,
        estimate: est,
        ...summary,
        stopped,
        results,
      },
      { lineWidth: -1, noRefs: true },
    ),
    { mode: 0o600, flag: "wx" },
  );
  say(`Extras: ${JSON.stringify(summary)}`);
  say(`Results kept in ${out}`);
  if (stopped) return capStop(say, stopped, answered, file.questions.length);
  return 0;
}
