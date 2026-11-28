// The Matcher's handler: code only, no model call (docs/contracts/worker.md, the Matcher's row).
// One run looks at one Brain. Each pair it looks at is a step the log shows: "merged" and
// "flagged" are actions, "skipped" a note. All steps cost 0.

import type { Data } from "../data/index.js";
import { type MatchAction, planMatches } from "./match.js";
import type { Handler } from "./run.js";

export function matcherHandler(data: Data, sharedLocalParts: ReadonlySet<string>): Handler {
  return async (task, _card, tools) => {
    if (!task.brainId) throw new Error("a Matcher task needs a Brain");
    let wouldDo: MatchAction[] = [];
    const { input, applied } = await data.matchBrain(
      task.brainId,
      { taskId: task.id, worker: task.worker, attempts: task.attempts },
      sharedLocalParts,
      (loaded) => {
        const actions = planMatches(loaded);
        if (!task.dryRun) return actions;
        wouldDo = actions; // a dry run decides and writes nothing
        return [];
      },
    );
    await tools.step({
      kind: "note",
      verb: "read",
      target: `${input.things.length} things, ${input.keys.length} keys, ${input.existing.length} matches`,
    });
    const done: { action: MatchAction }[] = task.dryRun
      ? wouldDo.map((action) => ({ action }))
      : applied;
    let merged = 0;
    let suggested = 0;
    let apart = 0;
    for (const { action } of done) {
      const dry = task.dryRun ? "dry run: nothing written" : null;
      if (action.kind === "merge") {
        merged += 1;
        await tools.step({
          kind: "action",
          verb: "merged",
          target: `${action.merged} into ${action.survivor}`,
          ...(dry ? { state: "skipped" as const, error: dry } : {}),
        });
      } else if (action.kind === "suggest") {
        suggested += 1;
        await tools.step({
          kind: "action",
          verb: "flagged",
          target: `${action.a} and ${action.b}`,
          ...(dry ? { state: "skipped" as const, error: dry } : {}),
        });
      } else {
        apart += 1;
        await tools.step({
          kind: "note",
          verb: "skipped",
          target: `${action.a} and ${action.b}`,
          state: "skipped",
          error: action.why,
        });
      }
    }
    return {
      handover: `${task.dryRun ? "Dry run. " : ""}Merged ${merged}, suggested ${suggested}, kept apart ${apart}.`,
    };
  };
}
