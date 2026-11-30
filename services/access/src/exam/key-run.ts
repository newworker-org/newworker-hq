// pnpm engine:exam key-mark --brain <slug> --exam <name> --file <questions.yaml> --out <dir>
// Marks the exam's latest answers by the file's answer keys (key.ts). The screen shows counts only.
// <out>/key-marks.json holds id, kind, set, mark and item numbers, no text. An error names the
// question id at most: never a question, key, answer or Thinking text.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { refusedPath } from "../measure/file.js";
import { keyLines, keyMarks } from "./key.js";
import { type ExamFile, problemPlaces, readQuestionFile } from "./questions.js";
import type { ExamParts } from "./run.js";
import { sentenceText } from "./run.js";
import { type ScoreInput, scoreboard, scoreboardLines } from "./scoreboard.js";

export async function keyMarkCommand(
  parts: ExamParts,
  input: { slug: string; exam: string; file: string; out: string },
  say: (line: string) => void,
): Promise<number> {
  const refused = refusedPath(input.out);
  if (refused) {
    say(refused);
    return 1;
  }
  const read = readQuestionFile(await readFile(input.file, "utf8"));
  if (!read.ok) {
    // The reasons can quote the file, so only where it went wrong is shown (a place, not a text).
    say("The question file is not in the form. Places:");
    for (const p of problemPlaces(read.problems)) say(`  ${p}`);
    return 1;
  }
  const brain = await parts.data.brainBySlug(input.slug);
  if (!brain) {
    say(`There is no Brain "${input.slug}".`);
    return 1;
  }
  const newest = await parts.exam.latestKnown(brain.id, input.exam);
  if (!newest.run) {
    say(`Exam ${input.exam} of Brain ${brain.slug} has no run. Nothing was marked.`);
    return 1;
  }
  say(`Marking run ${newest.run.id}, started ${newest.run.started_at}. Only this run counts.`);
  const cut = await parts.exam.cutOfRun(brain.id, newest.run.id);
  if (cut.cut > 0) {
    say(`this run was cut: ${cut.answered} of ${cut.total} answered`);
  }
  const latest = new Map(newest.rows.map((r) => [r.body, r.known.map(sentenceText)]));
  const rows = keyMarks(read.file, (body) => latest.get(body) ?? null);
  const board = await scoreInputs(parts, brain.id, input.exam, newest.run.id, read.file, rows);
  const missing = rows.filter((_, i) => !latest.has(read.file.questions[i]?.question ?? ""));
  await mkdir(input.out, { recursive: true });
  await writeFile(
    join(input.out, "key-marks.json"),
    `${JSON.stringify({ exam: input.exam, marks: rows, scoreboard: board }, null, 2)}\n`,
  );
  for (const l of keyLines(rows)) say(l);
  for (const l of scoreboardLines(board)) say(l);
  if (missing.length > 0)
    say(`No answer found for ${missing.length} question(s); they count as empty.`);
  say(`Marks written to ${join(input.out, "key-marks.json")}.`);
  return 0;
}

/** The scoreboard of the run: what each answer cost, took and was sent (counts only leave). */
async function scoreInputs(
  parts: ExamParts,
  brainId: string,
  exam: string,
  runId: string,
  file: ExamFile,
  rows: ReturnType<typeof keyMarks>,
) {
  const answers = new Map(
    (await parts.exam.scoredAnswers(brainId, runId, exam)).map((a) => [a.body, a]),
  );
  const ids = [...new Set([...answers.values()].flatMap((a) => a.sentIds ?? []))];
  const passages = new Map((await parts.exam.passagesWithFile(brainId, ids)).map((p) => [p.id, p]));
  const inputs: ScoreInput[] = rows.map((row, i) => {
    const q = file.questions[i];
    const a = answers.get(q?.question ?? "");
    return {
      row,
      source: q?.source ? { file: q.source.file, quote: q.source.quote } : null,
      answer: a
        ? {
            ms: a.ms,
            cost: a.cost,
            sentCount: a.sentIds === null ? null : a.sentIds.length,
            asked: a.asked,
            sent:
              a.sentIds === null
                ? null
                : a.sentIds.flatMap((id) => {
                    const p = passages.get(id);
                    return p ? [p] : [];
                  }),
          }
        : null,
    };
  });
  return scoreboard(inputs);
}
