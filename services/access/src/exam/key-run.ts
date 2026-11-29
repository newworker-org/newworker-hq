// pnpm engine:exam key-mark --brain <slug> --exam <name> --file <questions.yaml> --out <dir>
// Marks the exam's latest answers by the file's answer keys (key.ts). The screen shows counts only.
// <out>/key-marks.json holds id, kind, set, mark and item numbers, no text. An error names the
// question id at most: never a question, key, answer or Thinking text.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { refusedPath } from "../measure/file.js";
import { keyLines, keyMarks } from "./key.js";
import { problemPlaces, readQuestionFile } from "./questions.js";
import type { ExamParts } from "./run.js";
import { sentenceText } from "./run.js";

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
    say(`this run was cut: ${cut.total - cut.cut} of ${cut.total} answered`);
  }
  const latest = new Map(newest.rows.map((r) => [r.body, r.known.map(sentenceText)]));
  const rows = keyMarks(read.file, (body) => latest.get(body) ?? null);
  const missing = rows.filter((_, i) => !latest.has(read.file.questions[i]?.question ?? ""));
  await mkdir(input.out, { recursive: true });
  await writeFile(
    join(input.out, "key-marks.json"),
    `${JSON.stringify({ exam: input.exam, marks: rows }, null, 2)}\n`,
  );
  for (const l of keyLines(rows)) say(l);
  if (missing.length > 0)
    say(`No answer found for ${missing.length} question(s); they count as empty.`);
  say(`Marks written to ${join(input.out, "key-marks.json")}.`);
  return 0;
}
