// The tap round (task A3, docs/contracts/api.md: "what follows a tap is the engine's"). A tap on a question back is
// stored by the route and nothing else. This round finds a tapped question back that is still the newest turn of
// its conversation and adds the next turn: the same question, the Answerer's task with the exam's input. The tapped
// row is the to-do mark, so no contract changes.
//
// Behind the switch tap_next_turn (config/ask.yaml), off: then the round returns before it asks the database
// anything. It never runs when tick takes one named task (the exam's way): see work/run.ts.
// Money: the task is queued with the card's budget, like any Answerer task. The money wrapper stops it at a spent
// cap, and a run with no key fails as any run does; the screen shows either as a failure with "Tekrar dene".

import type { Data } from "../data/index.js";
import { withTurnRetry } from "../data/turn-retry.js";
import { readLoopCard } from "./card.js";

const ANSWERER = "answerer";

export type TapDeps = {
  data: Pick<Data, "currentCard" | "brainsForDrift" | "tappedConversations" | "addTappedTurn">;
  log: (line: string) => void;
  /** The switch. Left out or false: the round does nothing. */
  tapNextTurn?: boolean;
};

/** A turn the round added: its task is queued. */
export type TapAdded = { brainId: string; taskId: string; answerId: string; turn: number };

/**
 * One round. "scope" names one tapped answer (a nudge right after the tap): only its conversation is looked at.
 * Without it every Brain is scanned (the local loop). One piece of work for each conversation. A clash on the turn
 * number is tried once more, then left for the next round. Safe to run again at any time, also from two loops.
 */
export async function tapRound(
  deps: TapDeps,
  scope?: { brainId: string; answerId: string },
): Promise<TapAdded[]> {
  if (deps.tapNextTurn !== true) return [];
  const added: TapAdded[] = [];
  try {
    const row = await deps.data.currentCard(ANSWERER);
    if (!row) return [];
    const budgetUsd = String(readLoopCard(ANSWERER, row.card, row.n).budgetUsd ?? "0");
    const brainIds = scope ? [scope.brainId] : (await deps.data.brainsForDrift()).map((b) => b.id);
    for (const brainId of brainIds) {
      const conversations = await deps.data.tappedConversations(brainId, scope?.answerId ?? null);
      for (const conversationId of conversations) {
        const made = await withTurnRetry(() =>
          deps.data.addTappedTurn(brainId, conversationId, budgetUsd),
        );
        if (made === "turn_taken") {
          deps.log(
            `tap round: a newer turn took the number in ${conversationId}; the next round looks again`,
          );
          continue;
        }
        if (made.kind === "added") {
          added.push({ brainId, taskId: made.task_id, answerId: made.answer_id, turn: made.turn });
          deps.log(`tap round: turn ${made.turn} of ${conversationId} added, task ${made.task_id}`);
        }
      }
    }
  } catch (cause) {
    deps.log(
      `tap round failed, the next one tries again: ${cause instanceof Error ? cause.message : String(cause)}`,
    );
  }
  return added;
}

const last = new WeakMap<object, number>();
/** A tick's own look at every Brain, at most this often. */
export const TAP_EVERY_MS = 10_000;

/** The round as tick runs it: the whole scan, at most every TAP_EVERY_MS for one data module. */
export async function tapRoundInTick(deps: TapDeps, now: number): Promise<TapAdded[]> {
  if (deps.tapNextTurn !== true) return [];
  if (now - (last.get(deps.data) ?? Number.NEGATIVE_INFINITY) < TAP_EVERY_MS) return [];
  last.set(deps.data, now);
  return tapRound(deps);
}
