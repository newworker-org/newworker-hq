// What one answer of a person makes of a score that waits for it. The same sums as in score.ts, told before the answer is
// given. Pure.

import type { Outcome } from "./score.js";

export type After = {
  /** The points with this answer alone. */
  points: number;
  outcome: Exclude<Outcome, "stopped">;
  /** How many other questions have to come out well too, at least. 0 when the line is reached, or when they don't help. */
  needs: number;
  /** Nothing else we don't know yet would be enough either: false. */
  canReach: boolean;
};

export function afterAnswer(
  /**
   * The points this answer gives, those counted already for its question, and the most the question could give. "takes":
   * those of another question that fall with this answer.
   */
  { gives, has, could, takes = 0 }: Record<"gives" | "has" | "could", number> & { takes?: number },
  /** What the other questions a person can answer would add. */
  others: readonly number[],
  { proven, possible, line }: Record<"proven" | "possible" | "line", number>,
): After {
  const points = proven - has + gives - takes;
  const canReach = possible - could + gives >= line;
  if (points >= line) return { points, outcome: "passed", needs: 0, canReach };
  let [most, needs] = [points, 0];
  for (const brings of others.toSorted((a, b) => b - a)) {
    if (most >= line) break;
    most += brings;
    needs += 1;
  }
  if (most < line) return { points, outcome: "under_line", needs: 0, canReach };
  return { points, outcome: "one_answer", needs, canReach };
}
