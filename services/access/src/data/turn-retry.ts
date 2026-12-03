// A clash on a turn's number (answer_turn, migration 0013): POST ask and the tap round both read it as "a newer
// turn exists" and try once more.

/** The unique rule that gives each turn of a conversation its own number (migration 0013). */
const TURN_RULE = "answer_turn";

/** True for the database's refusal of a second answer with the same turn number. */
export function isTurnTaken(cause: unknown): boolean {
  const e = cause as { code?: unknown; constraint?: unknown } | null;
  return e !== null && typeof e === "object" && e.code === "23505" && e.constraint === TURN_RULE;
}

/**
 * A turn's piece of work, tried once more when another turn of the same conversation took its
 * number at the same moment. A second clash answers "turn_taken", never a 500. (queueTurn also
 * waits on a lock per conversation, so this is the fallback the lines note names.)
 */
export async function withTurnRetry<T>(run: () => Promise<T>): Promise<T | "turn_taken"> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await run();
    } catch (cause) {
      if (!isTurnTaken(cause)) throw cause;
    }
  }
  return "turn_taken";
}
