// The exam's score (E6, spec section 7). Right 1, Partly half (call), Wrong and Missed 0.
// One made-up answer or one leak fails the exam, whatever the score. Pure.

export type Mark = "right" | "partly" | "wrong" | "missed";
export const MARKS: readonly Mark[] = ["right", "partly", "wrong", "missed"];

export const POINTS: Record<Mark, number> = { right: 1, partly: 0.5, wrong: 0, missed: 0 };

/** The aim for this many questions, from config/aims.yaml (score of `of`), rounded up (call). */
export type ExamAims = { score: number; of: number };
export const aimFor = (questions: number, aims: ExamAims) =>
  Math.ceil((questions * aims.score) / aims.of);

export type Marked = { mark: Mark | null; madeUp: boolean; leak: boolean };

export type ExamResult = {
  questions: number;
  marked: number;
  score: number;
  aim: number;
  right: number;
  partly: number;
  wrong: number;
  missed: number;
  madeUp: number;
  leaks: number;
  /** All questions marked, the score reaches the aim, and no made-up answer and no leak. */
  passed: boolean;
  /** Why it failed, in plain words; empty when it passed. Unmarked questions are not a fail, only "not done". */
  failedBecause: ("score" | "made_up" | "leak")[];
  complete: boolean;
};

export function scoreExam(rows: readonly Marked[], aims: ExamAims): ExamResult {
  const done = rows.filter((r) => r.mark !== null);
  const count = (m: Mark) => done.filter((r) => r.mark === m).length;
  const score = done.reduce((sum, r) => sum + (r.mark ? POINTS[r.mark] : 0), 0);
  const madeUp = rows.filter((r) => r.madeUp).length;
  const leaks = rows.filter((r) => r.leak).length;
  const aim = aimFor(rows.length, aims);
  const complete = rows.length > 0 && done.length === rows.length;
  const failedBecause: ExamResult["failedBecause"] = [];
  if (madeUp > 0) failedBecause.push("made_up");
  if (leaks > 0) failedBecause.push("leak");
  if (complete && score < aim) failedBecause.push("score");
  return {
    questions: rows.length,
    marked: done.length,
    score,
    aim,
    right: count("right"),
    partly: count("partly"),
    wrong: count("wrong"),
    missed: count("missed"),
    madeUp,
    leaks,
    complete,
    passed: complete && failedBecause.length === 0,
    failedBecause,
  };
}
