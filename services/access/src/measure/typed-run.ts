// `pnpm engine:measure typed` (task B1b, part c): the three typed question files beside a question
// file. The guard is the one of Q1: under a folder named exam or eval, never in the repository,
// mode 0600, never over a file that is there. Counts are printed, never a question.

import { existsSync, readFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { CORE_SCHEMA, dump, load } from "js-yaml";
import type { LoopDeps } from "../work/run.js";
import { type QuestionFile, readQuestions, refusedPath } from "./file.js";
import { type Parts, start } from "./run.js";
import { caps, folded, SHORT_SKIPS, TYPED, type Typed, withText } from "./typed.js";

type Say = (line: string) => void;

/** `<questions>.folded.yaml` beside `<questions>.yaml`. */
export const typedPathOf = (questions: string, kind: Typed) =>
  join(dirname(questions), `${basename(questions).replace(/\.ya?ml$/i, "")}.${kind}.yaml`);

/**
 * Writes a new file: mode 0600 and the flag "wx", so a file that is there is never touched, also
 * when two commands race. Returns false when it was there.
 */
async function writeNew(path: string, value: unknown): Promise<boolean> {
  try {
    await writeFile(path, dump(value, { lineWidth: -1, noRefs: true }), {
      mode: 0o600,
      flag: "wx",
    });
    return true;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "EEXIST") return false;
    throw e;
  }
}

/** The header of the source file, read as it is, so the new file keeps seed, Brain and asker. */
function headerOf(path: string): Record<string, unknown> {
  const raw = load(readFileSync(path, "utf8"), { schema: CORE_SCHEMA }) as Record<string, unknown>;
  const header = { ...raw };
  delete header.questions;
  return header;
}

const there = (say: Say, out: string) => {
  say(`${out} is already there. Nothing was written over it.`);
  return 1;
};

/** Folded and caps: by code, no model, no database. */
export async function typedByCode(questions: string, kinds: Typed[], say: Say): Promise<number> {
  const file = readQuestions(questions);
  const header = headerOf(questions);
  let status = 0;
  for (const kind of kinds.filter((k) => k !== "short")) {
    const out = typedPathOf(questions, kind);
    const refused = refusedPath(out);
    if (refused) {
      say(refused);
      status = 1;
      continue;
    }
    if (existsSync(out)) {
      status = there(say, out);
      continue;
    }
    const change = kind === "folded" ? folded : caps;
    const made = file.questions.map((q) => withText(q, change(q.question)));
    if (!(await writeNew(out, { ...header, typed: kind, questions: made }))) {
      status = there(say, out);
      continue;
    }
    const same = made.filter((q, i) => q.question === file.questions[i]?.question).length;
    say(`${kind}: ${made.length} questions written (${same} had nothing to change). File: ${out}`);
  }
  return status;
}

/** Short: the small model through the model door, with code refusing what drops every name or adds a value. */
export async function typedShort(
  parts: Parts,
  loop: LoopDeps,
  input: { slug: string; questions: string },
  say: Say,
): Promise<number> {
  const out = typedPathOf(input.questions, "short");
  const refused = refusedPath(out);
  if (refused) {
    say(refused);
    return 1;
  }
  if (existsSync(out)) return there(say, out);
  const file = readQuestions(input.questions);
  const header = headerOf(input.questions);
  const s = await start(parts, loop, input.slug, say);
  if (!s) return 1;
  const skipped: Record<string, number> = Object.fromEntries(
    [...SHORT_SKIPS, "not_run"].map((k) => [k, 0]),
  );
  const made: QuestionFile["questions"] = [];
  for (const [i, q] of file.questions.entries()) {
    if (s.state.stopped) break;
    const { result, why } = await s.run({ kind: "short", question: q.question });
    const w = result?.kind === "short" ? result.written : null;
    if (w?.ok) made.push(withText(q, w.question));
    else {
      const reason = w ? w.why : "not_run";
      skipped[reason] = (skipped[reason] ?? 0) + 1;
      if (!w) say(`  question ${i + 1} not run: ${why}`);
    }
    if ((i + 1) % 25 === 0) say(`  ${i + 1} of ${file.questions.length} done`);
  }
  const cost = await s.cost();
  const wrote = await writeNew(out, {
    ...header,
    typed: "short",
    short_skipped: skipped,
    short_cost_usd: cost,
    ...(s.state.stopped
      ? { stopped_at_cap: { answered: made.length, of: file.questions.length } }
      : {}),
    questions: made,
  });
  if (!wrote) return there(say, out);
  say(`short: ${made.length} of ${file.questions.length} questions made.`);
  say(
    `Skipped: ${Object.entries(skipped)
      .map(([k, v]) => `${k} ${v}`)
      .join(", ")}.`,
  );
  say(`Money spent: $${cost}. File: ${out}`);
  say("It holds real company text. Keep it out of the repository and out of any Brain.");
  return s.state.stopped ? 1 : 0;
}

/** The kinds asked for with --only (all three when absent). Null: a name that is not a kind. */
export const typedKinds = (only: string | undefined): Typed[] | null => {
  if (only === undefined) return [...TYPED];
  const list = only
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
  return list.length > 0 && list.every((k) => (TYPED as readonly string[]).includes(k))
    ? (list as Typed[])
    : null;
};
