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

const question = z
  .object({
    question: z.string().trim().min(1),
    kind: z.enum(EXAM_KINDS),
    true_answer: z.string().trim().min(1),
    level,
    asked_as: z
      .object({
        level,
        sections: z.array(z.string().trim().min(1)),
      })
      .strict(),
  })
  .strict();

/** The names an exam may have. The table allows only these. */
export const EXAM_NAMES = ["brain", "team", "system"] as const;

const file = z
  .object({
    exam: z.enum(EXAM_NAMES).default("brain"),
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
