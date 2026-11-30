// `pnpm engine:measure time` (task P2): answers the first questions of a saved file end to end with the real
// Answerer and says only the time by part, middle and slowest. Nothing of a question, answer or source is printed
// or written. It makes real model calls (the sort, the rewrites and the answer: about $0.054 an answer), so it needs
// an open run and its cap: `pnpm engine:run start proof --cap 0.65` for ten answers.

import {
  type LoopDeps,
  refuseWhenRunFull,
  runCapReached,
  stopIfNotTaken,
  tick,
} from "../work/run.js";
import { readQuestions } from "./file.js";
import { askerOf, capStop, meaningStop, type Parts, start } from "./run.js";

type Say = (line: string) => void;

const middle = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] ?? 0;
};

export async function timeAnswers(
  parts: Parts,
  loop: LoopDeps,
  input: { slug: string; file: string; count: number; level?: number; sections?: string[] },
  say: Say,
): Promise<number> {
  const file = readQuestions(input.file);
  const s = await start(parts, loop, input.slug, say);
  if (!s) return 1;
  const asker =
    input.level !== undefined || input.sections
      ? await askerOf(parts, s.brain.id, input.level ?? file.asker.level, input.sections)
      : file.asker;
  const questions = file.questions.slice(0, input.count);
  const byPart = new Map<string, number[]>();
  const totals: number[] = [];
  for (const q of questions) {
    const reached = s.state.stopped ?? (await runCapReached(parts.data, s.startedUnder));
    if (reached !== null) {
      s.state.stopped = reached;
      break;
    }
    const queued = await parts.data.queueAnswer(
      s.brain.id,
      { question: q.question, asked_by: null, asked_as: asker },
      s.answerBudget,
    );
    s.tasks.push(queued.task);
    const done = await tick(s.deps, queued.task);
    await stopIfNotTaken(parts.data, queued.task, done);
    if (done.why?.includes("run cap reached")) s.state.stopped = done.why;
    if (s.deps.meaning) {
      const refusal = await parts.measure.meaningRefusal(queued.task);
      if (refusal !== null) {
        s.state.meaning = refusal;
        break;
      }
    }
    const timed = await parts.measure.timedOf(queued.task);
    if (!timed) continue;
    if (timed.ms !== null) totals.push(timed.ms);
    for (const [part, ms] of Object.entries(timed.parts)) {
      if (typeof ms === "number") byPart.set(part, [...(byPart.get(part) ?? []), ms]);
    }
  }
  const sec = (ms: number) => (ms / 1000).toFixed(2);
  say(`Answers timed: ${totals.length} of ${questions.length}. Seconds, middle / slowest:`);
  say(`  in all          ${sec(middle(totals))} / ${sec(Math.max(0, ...totals))}`);
  for (const [part, xs] of byPart) {
    say(`  ${part.padEnd(16)}${sec(middle(xs))} / ${sec(Math.max(...xs))}`);
  }
  say(`Money spent: $${await s.cost()}.`);
  if (s.state.meaning) return meaningStop(say, s.state.meaning, totals.length, questions.length);
  return s.state.stopped ? capStop(say, s.state.stopped, totals.length, questions.length) : 0;
}
