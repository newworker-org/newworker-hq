// The question file and the results file of task Q1. YAML. They hold real company text (the
// quotes), so they are only ever written under a folder the load never takes
// (config/exam-folders.yaml: "exam", and now "eval"), and never go into the repository or a Brain.

import { existsSync, readFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join, sep } from "node:path";
import { CORE_SCHEMA, dump, load } from "js-yaml";
import { z } from "zod";
import { readNeverLoad, realPath, underNeverLoad } from "../exam/folders.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");

const Asker = z.object({
  level: z.number().int().min(1).max(4),
  sections: z.array(z.string().min(1)).min(1),
});
export type Asker = z.infer<typeof Asker>;

export const QuestionFile = z.object({
  seed: z.number().int(),
  brain: z.string().min(1),
  asker: Asker,
  count_asked: z.number().int(),
  per_file: z.number().int(),
  drawn: z.number().int(),
  skipped: z.record(z.string(), z.number().int()),
  cost_usd: z.string(),
  questions: z.array(
    z.object({
      id: z.string().min(1),
      question: z.string().min(1),
      mode: z.enum(["own_words", "reworded"]),
      fact: z.string().min(1),
      record: z.string().min(1),
      file: z.string().min(1),
      file_hash: z.string().nullable(),
      quote: z.string().min(1),
      seed: z.number().int(),
    }),
  ),
});
export type QuestionFile = z.infer<typeof QuestionFile>;
export type Question = QuestionFile["questions"][number];

/** The list of folders a result may be written under, as the load reads it. Null: this path is fine. */
export function refusedPath(path: string): string | null {
  const real = realPath(path);
  const root = realPath(REPO_ROOT);
  if (real === root || real.startsWith(root + sep)) {
    return `${path} is inside the repository. The file holds real company text and must never be committed, so nothing was written.`;
  }
  return underNeverLoad(path, readNeverLoad()) === null
    ? `${path} is not under a folder on the never-load list (config/exam-folders.yaml), for example one named "exam". The file holds real company text, so nothing was written.`
    : null;
}

export const resultsPathOf = (questions: string) =>
  questions.replace(/\.ya?ml$/i, "") + ".results.yaml";

export function readQuestions(path: string): QuestionFile {
  return QuestionFile.parse(load(readFileSync(path, "utf8"), { schema: CORE_SCHEMA }));
}

export const readResults = (path: string): Record<string, unknown> =>
  existsSync(path)
    ? ((load(readFileSync(path, "utf8"), { schema: CORE_SCHEMA }) as Record<string, unknown>) ?? {})
    : {};

export const writeYaml = (path: string, value: unknown) =>
  writeFile(path, dump(value, { lineWidth: -1, noRefs: true }), { mode: 0o600 });
