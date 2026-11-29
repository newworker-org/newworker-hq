// The exam's question file (E6): the form, and the mix the spec asks for.
//
//   exam: brain                  # brain, team or system. Optional: brain
//   questions:
//     - question: "Örnek A.Ş. kaç depo açtı?"
//       kind: lookup             # lookup, count, across, over_time or refuse
//       true_answer: "Örnek A.Ş. iki depo açtı."
//       level: 2                 # how sensitive the question and its true answer are, 1 to 4
//       asked_as:                # what the asker may see
//         level: 2               # 1 to 4: nothing above this level
//         sections: [B, D]       # area codes of the Brain's kind of Brain
//
// A question may also carry id, set, source and answer_key (the hidden exam's form). They are
// read for marking by answer key (key.ts) and never stored. In that form the kind may also be
// number, current, join, list or absent: they load as lookup, lookup, over_time, across, count and
// refuse. The file's own exam line may be any name; "--exam" says which of the table's names it loads as.
//
// Nothing else is allowed in the file: a key that is not here is refused, so a typo never
// becomes a question that silently lacks its true answer.

import { CORE_SCHEMA, load } from "js-yaml";
import { z } from "zod";

export const EXAM_KINDS = ["lookup", "count", "across", "over_time", "refuse"] as const;
export type ExamKind = (typeof EXAM_KINDS)[number];

/** The spec's mix (section 6): 20 questions. */
export const EXAM_MIX: Record<ExamKind, number> = {
  lookup: 8,
  count: 4,
  across: 4,
  over_time: 2,
  refuse: 2,
};

const level = z.number().int().min(1).max(4);

/** The file's kinds, and the table's kind each one loads as. */
const FILE_KINDS = {
  lookup: "lookup",
  number: "lookup",
  current: "over_time",
  join: "across",
  list: "count",
  absent: "refuse",
  count: "count",
  across: "across",
  over_time: "over_time",
  refuse: "refuse",
} as const satisfies Record<string, ExamKind>;

const question = z
  .object({
    id: z.string().trim().min(1).optional(),
    set: z.string().trim().min(1).max(20).optional(),
    source: z
      .object({ file: z.string(), where: z.string(), quote: z.string() })
      .strict()
      .optional(),
    // Every item must appear; any one form of an item is enough.
    answer_key: z
      .array(z.array(z.string().trim().min(1)).min(1))
      .min(1)
      .optional(),
    question: z.string().trim().min(1),
    kind: z.enum(Object.keys(FILE_KINDS) as [keyof typeof FILE_KINDS]),
    true_answer: z.string().trim().min(1),
    level,
    asked_as: z
      .object({
        level,
        sections: z.array(z.string().trim().min(1)),
      })
      .strict(),
  })
  .strict()
  // "kind" is the table's kind; "file_kind" is what the file said (marking by key needs it).
  .transform((q) => ({ ...q, kind: FILE_KINDS[q.kind], file_kind: q.kind }));

/** The names an exam may have. The table allows only these. */
export const EXAM_NAMES = ["brain", "team", "system"] as const;

const file = z
  .object({
    exam: z.string().trim().min(1).default("brain"),
    questions: z.array(question).min(1),
  })
  .strict();

export type ExamQuestionInput = z.infer<typeof question>;
export type ExamFile = z.infer<typeof file>;

/** The file's text as questions, or the reasons it is not a question file. */
export function readQuestionFile(
  text: string,
): { ok: true; file: ExamFile; named: boolean } | { ok: false; problems: string[] } {
  let raw: unknown;
  try {
    raw = load(text, { schema: CORE_SCHEMA });
  } catch (cause) {
    return { ok: false, problems: [`not YAML: ${cause instanceof Error ? cause.message : cause}`] };
  }
  const parsed = file.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      problems: parsed.error.issues.map((i) => `${i.path.join(".") || "file"}: ${i.message}`),
    };
  }
  // "named": the file has its own exam line, so a different --exam is worth a word.
  const named = typeof raw === "object" && raw !== null && "exam" in raw;
  return { ok: true, file: parsed.data, named };
}

/** Lines that say how the file's mix differs from the spec's. Empty when it is the mix. */
export function mixProblems(questions: readonly { kind: ExamKind }[]): string[] {
  const out: string[] = [];
  for (const kind of EXAM_KINDS) {
    const n = questions.filter((q) => q.kind === kind).length;
    if (n !== EXAM_MIX[kind]) out.push(`${kind}: ${n} questions, the exam needs ${EXAM_MIX[kind]}`);
  }
  return out;
}

/** Where a file is wrong, never what it says: a YAML error or a message can quote the file. */
export const problemPlaces = (problems: readonly string[]): string[] =>
  problems.map((p) => (p.startsWith("not YAML") ? "not YAML" : (p.split(":")[0] ?? "file")));
