// One test model call through the money wrapper, inside a task for our own Brain, so the step
// shows on Live with its cost (phase 1's gate: "one test model call logged with its cost").
// "pnpm model:try" runs it with the real provider (src/cli/model-try.ts). Tests run it with a
// fake one.

import type { Data } from "../data/index.js";
import type { Cards, Clock, ModelProvider } from "../platform/types.js";
import { startBeat } from "../work/beat.js";
import { anthropicProvider } from "./anthropic.js";
import { createModel } from "./index.js";

/** The worker name the test call's task and step carry. Its card is workers/model-try.yaml. */
export const TRY_WORKER = "model-try";
export const TRY_PROMPT = "Say hello in Turkish in three words.";
export const TRY_MAX_TOKENS = 256;

/**
 * The test call. The real provider is made here, from the key, so the command line never holds
 * one: it only hands in the key. Tests hand in a fake provider instead.
 */
export async function tryModel(
  deps: {
    data: Data;
    cards: Cards;
    clock: Clock;
    log: (line: string) => void;
  } & ({ apiKey: string } | { provider: ModelProvider }),
): Promise<{ ok: boolean; lines: string[] }> {
  const { data, cards, clock, log } = deps;
  const provider = "provider" in deps ? deps.provider : anthropicProvider({ apiKey: deps.apiKey });
  const brainId = await data.ownBrainId();
  if (!brainId) {
    return { ok: false, lines: ["There is no own Brain yet. Run pnpm db:seed first."] };
  }
  // The card is the one source of the cap: the task gets the card's budget.
  const card = await cards.get(TRY_WORKER);
  if (!card?.budgetUsd) {
    return { ok: false, lines: [`There is no card with a budget for ${TRY_WORKER} in workers/.`] };
  }
  const taskId = await data.startTask({
    brainId,
    worker: TRY_WORKER,
    kind: "test",
    trigger: "hand",
    askedBy: null,
    budgetUsd: card.budgetUsd,
    dryRun: true,
  });
  const beat = await startBeat({ data, worker: TRY_WORKER, taskId, target: "model:try", log });
  const model = createModel({ data, provider, cards, clock, log });
  try {
    const answer = await model.ask({
      job: "read",
      task: { id: taskId, brainId, worker: TRY_WORKER },
      target: "model:try",
      messages: [{ role: "user", content: TRY_PROMPT }],
      maxTokens: TRY_MAX_TOKENS,
      effort: "low",
    });
    if (answer.ok) {
      await data.endTask(taskId, "done", null);
      const text = answer.message.content
        .flatMap((block) => (block.type === "text" ? [block.text] : []))
        .join(" ")
        .trim();
      const u = answer.message.usage;
      return {
        ok: true,
        lines: [
          `${answer.message.model} answered: ${text || "(no text)"}`,
          `tokens: ${u.input_tokens} in, ${u.output_tokens} out`,
          `cost: $${answer.costUsd}, step ${answer.step.n} of task ${taskId}, seq ${answer.step.seq}`,
          "It shows on Live: GET /api/live",
        ],
      };
    }
    await data.endTask(taskId, "failed", answer.reason.slice(0, 200));
    const where = answer.step ? `, step seq ${answer.step.seq}` : "";
    return { ok: false, lines: [`No answer (${answer.why}): ${answer.reason}${where}`] };
  } catch (cause) {
    try {
      await data.endTask(taskId, "failed", null);
    } catch (also) {
      log(`task ${taskId} could not be ended: ${String(also)}`);
    }
    throw cause;
  } finally {
    // A beat that cannot be taken away must not hide the answer, or the error, above. The
    // row then ages out: no beat for 60 seconds reads as stuck, which it is not, but it is said.
    try {
      await beat.stop();
    } catch (cause) {
      log(`the beat of ${TRY_WORKER} for task ${taskId} could not be taken away: ${String(cause)}`);
    }
  }
}
