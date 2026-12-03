// The Replacer's one call, through the money wrapper (src/model/, CLAUDE.md rule 4). Job from
// config/replace.yaml ("check"); the model comes from config/models.yaml by job, as for every call.
// A cut or empty reply is no reply: the pass counts it "bad_reply" through the parser (call: no
// second try, a missing mark costs one stale fact).

import type { RoutingJob } from "@hq/contracts";
import type { Model } from "../model/index.js";
import { readReply } from "../work/reply.js";
import type { AskResult } from "./pass.js";
import type { FactRow } from "./types.js";

export const REPLACER = "replacer";
/** Room for thinking at low effort, then four short lines (call; the Checker's floor). */
export const REPLACE_MAX_TOKENS = 2000;

export function replaceAsk(
  model: Pick<Model, "ask">,
  task: { id: string; brainId: string },
  instructions: string,
  job: RoutingJob,
): (newer: FactRow, prompt: string) => Promise<AskResult> {
  return async (newer, prompt) => {
    const answer = await model.ask({
      job,
      task: { id: task.id, brainId: task.brainId, worker: REPLACER },
      target: newer.id,
      system: instructions,
      messages: [{ role: "user", content: prompt }],
      maxTokens: REPLACE_MAX_TOKENS,
      effort: "low",
    });
    if (!answer.ok) {
      // Refused before sending (a cap, no route, no price, busy, the task stopped): no more calls.
      const stop = answer.why !== "failed" && answer.why !== "not_counted";
      return { ok: false, why: stop ? "cap" : "failed", costUsd: 0 };
    }
    const got = readReply(answer.message);
    return { ok: true, text: got.kind === "text" ? got.text : "", costUsd: Number(answer.costUsd) };
  };
}
