// What the Ask screen holds. The shapes are the contract's (packages/contracts, migration 0013):
// an answer has the shape of answerReply, its steps the shape of stepsReply.
// Nothing here is a new shape of the service. The few things the contract does not give yet
// sit in Turn and Recording, and the report names each one.

import type {
  answerReply,
  askStep,
  conversationLine,
  FLAG_REASONS,
  starter,
  turnLine,
} from "@hq/contracts";
import type { z } from "zod";

export type Answer = z.infer<typeof answerReply>["answer"];
export type AnswerSource = Answer["sources"][number];
export type Step = z.infer<typeof askStep>;
export type Conversation = z.infer<typeof conversationLine>;
export type TurnLine = z.infer<typeof turnLine>;
export type Starter = z.infer<typeof starter>;
export type FlagReason = (typeof FLAG_REASONS)[number];

/** One turn of a conversation: its answer and the steps of its task. */
export type Turn = {
  answer: Answer;
  steps: Step[];
  /**
   * Not in the contract. State 8, "no access": C2 gives the screen no field for it (the route
   * answers 403 not_allowed on the call), so a recording says it here.
   */
  refusal?: "no_access";
  /** Not in the contract. State 9: the question itself was not stored. */
  unsaved?: "question";
  /**
   * Not in the contract. A production build stopped waiting for this answer (POLL_LIMIT_MS) while
   * it was still working: the screen offers "Tekrar dene" instead of waiting for ever.
   */
  waitEnded?: true;
  /**
   * Not in the contract. Following this answer was refused (401, 403 or 404): the turn ends with a plain line, and
   * the field is free. Set together with waitEnded.
   */
  lost?: Lost;
};

/** Why following an answer stopped for good: the failure codes of GET answers/:id. */
export type Lost = "not_signed_in" | "not_allowed" | "not_found";

/** Asking may be paused: the model is down (state 6) or the month's budget is reached (state 7). */
export type Asking = "ok" | "model_down" | "budget_reached";

/** A recording: what the screen shows when it reads recorded data instead of the live engine. */
export type Recording = {
  name: string;
  /** "Today" for the day labels, so a recording never goes stale. */
  today: string;
  asking: Asking;
  /** The Brain holds nothing yet (state 1, last line). */
  brainEmpty: boolean;
  /** State 2: the field and the history show, the turns have not come. */
  loading: boolean;
  /** State 9: a keep or a flag is not stored. */
  markFails: boolean;
  conversations: Conversation[];
  currentId: string | null;
  /** The turns of every conversation the recording knows, oldest first. */
  turns: Record<string, Turn[]>;
  /** The turns of a long conversation that are not loaded yet, by conversation, oldest first. */
  older: Record<string, Turn[]>;
  starters: Starter[];
};

/** The refusal string is a constant (ask.md section 8). */
export const NOT_KNOWN = "Bu Beyin'de henüz yok";
