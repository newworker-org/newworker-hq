// Who runs an Ask's Answerer on a Node host (pnpm dev:access, src/server.ts): the worker loop, limited to the
// Answerer and to the one task POST ask queued. It is the exam's way of running a question (tick with that task's
// id, the same handler, the same card, config/search.yaml and the meaning server as engine:exam reads them), with
// two differences that no model request can see: only the Answerer's handler is in the map, so no Reader, Checker
// or Matcher task is taken; and the two rounds before step 1 are skipped, so a question gives no follow-up task
// its money and reads no file's owner. The measure guard (test/db/ask-guard.ts) holds the requests equal.
//
// Every model call goes through the money wrapper inside tick, as every call does: a cap reached ends the task
// "stopped". Nothing here calls a provider.

import { ASK_WORKER } from "../model/index.js";
import { readMonthZone } from "../model/month-zone.js";
import type { AskRunner } from "../platform/types.js";
import { readTotalNeeded } from "../settings.js";
import { answerer } from "./answerer.js";
import { readAskConfig } from "./ask-config.js";
import { type LoopDeps, stopIfNotTaken, tick } from "./run.js";
import { meaningFromEnv, readSearchConfig, type SearchConfig } from "./search-config.js";
import { tapRound } from "./tap-round.js";

export { ASK_WORKER };

/**
 * The runner as the server builds it: the search setting, the tap switch and (unless the caller names one) the
 * meaning server all come from the files and the environment, here and nowhere else. src/server.ts and the
 * measure guard (test/db/ask-engine.ts) both call this, so a change in the wiring is seen by the guard.
 * "parts" is what only the caller has: the data module, the provider, the clock, the log. A test also names its
 * own meaning server and its waits.
 */
export function askRunnerFromEnv(
  env: NodeJS.ProcessEnv,
  parts: Omit<LoopDeps, "handlers" | "search" | "tapNextTurn" | "meaning"> &
    Partial<Pick<LoopDeps, "meaning">>,
): AskRunner & { readonly search: SearchConfig } {
  const search = readSearchConfig();
  const runner = askRunner({
    ...parts,
    meaning: parts.meaning === undefined ? meaningFromEnv(env) : parts.meaning,
    search,
    tapNextTurn: readAskConfig().tapNextTurn,
    monthZone: parts.monthZone ?? readMonthZone(),
    totalNeeded: readTotalNeeded(env),
  });
  // "search" is the setting the runner holds, so the guard records what ran and not a second read of the file.
  return { ...runner, search };
}

/** The runner. "deps.handlers" is ignored: the map is the Answerer's alone. */
export function askRunner(deps: Omit<LoopDeps, "handlers">): AskRunner {
  const loop: LoopDeps = { ...deps, handlers: { [ASK_WORKER]: answerer } };
  const start = async (taskId: string) => {
    try {
      const done = await tick(loop, taskId, { rounds: false });
      // The open run's cap kept the loop from taking it: stopped, so it never runs later outside the cap.
      await stopIfNotTaken(deps.data, taskId, done);
      if (done.kind === "ran") deps.log(`ask ${taskId}: ${done.state}: ${done.why}`.slice(0, 300));
      else deps.log(`ask ${taskId}: not taken${done.why ? `: ${done.why}` : ""}`.slice(0, 300));
      return done;
    } catch (cause) {
      deps.log(`ask ${taskId} failed: ${cause instanceof Error ? cause.message : String(cause)}`);
      return null;
    }
  };
  return {
    start,
    // Only with the switch on (config/ask.yaml). The round looks at the tapped conversation alone, then each turn
    // it added runs like a typed question.
    ...(deps.tapNextTurn === true
      ? {
          tapped: async (brainId: string, answerId: string) => {
            const added = await tapRound(
              { data: deps.data, log: deps.log, tapNextTurn: true },
              { brainId, answerId },
            );
            return Promise.all(added.map((a) => start(a.taskId)));
          },
        }
      : {}),
  };
}
