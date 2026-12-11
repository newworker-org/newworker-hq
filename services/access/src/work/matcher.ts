// The Matcher's handler: code only, no model call (docs/contracts/worker.md, the Matcher's row).
// One run looks at one Brain. Each pair it looks at is a step the log shows: "merged" and
// "flagged" are actions, "skipped" a note. All steps cost 0. The steps are written in the same
// piece of work as the matches, so a merge is never missing from the log, and a log line never
// stands for a match that was not written.

import type { Data, NewStep } from "../data/index.js";
import { type MatchAction, planMatches } from "./match.js";
import type { Handler } from "./run.js";

export function matcherHandler(
  data: Data,
  sharedLocalParts: ReadonlySet<string>,
  /** The subgroup line by a Brain's slug (config/things.yaml). Left out: every thing is a subgroup. */
  subgroupAt?: (slug: string) => number,
): Handler {
  return async (task, card, tools) => {
    if (!task.brainId) throw new Error("a Matcher task needs a Brain");
    let decided: MatchAction[] = [];
    const step = (
      kind: "action" | "note",
      verb: string,
      target: string,
      state: NewStep["state"] = "ok",
      error: string | null = null,
    ): NewStep => ({
      taskId: task.id,
      worker: task.worker,
      workerVersion: card.version,
      kind,
      verb,
      target,
      state,
      model: null,
      tokensIn: null,
      tokensOut: null,
      tokensCacheRead: null,
      tokensCacheWrite: null,
      tokensCacheWrite1h: null,
      costUsd: "0",
      ms: null,
      error,
      message: null,
      at: new Date(),
    });
    await data.matchBrain(
      task.brainId,
      { taskId: task.id, worker: task.worker, attempts: task.attempts },
      sharedLocalParts,
      (loaded) => {
        decided = planMatches(loaded);
        return task.dryRun ? [] : decided; // a dry run decides and writes nothing
      },
      (input) => {
        const dry = task.dryRun ? "dry run: nothing written" : null;
        const out = [
          step(
            "note",
            "read",
            `${input.things.length} things, ${input.keys.length} keys, ${input.existing.length} matches`,
          ),
        ];
        for (const action of decided) {
          if (action.kind === "merge") {
            out.push(
              step(
                "action",
                "merged",
                `${action.merged} into ${action.survivor}`,
                dry ? "skipped" : "ok",
                dry,
              ),
            );
          } else if (action.kind === "suggest") {
            out.push(
              step("action", "flagged", `${action.a} and ${action.b}`, dry ? "skipped" : "ok", dry),
            );
          } else {
            out.push(step("note", "skipped", `${action.a} and ${action.b}`, "skipped", action.why));
          }
        }
        return out;
      },
      subgroupAt,
    );
    const count = (kind: MatchAction["kind"]) => decided.filter((a) => a.kind === kind).length;
    // Task B5: new groups for a person, from the Reader's hints. A dry run proposes nothing.
    const groups =
      task.dryRun || !tools.search.groupProposals
        ? []
        : await data.proposeGroups(task.brainId, {
            taskId: task.id,
            worker: task.worker,
            attempts: task.attempts,
          });
    return {
      handover: `${task.dryRun ? "Dry run. " : ""}Merged ${count("merge")}, suggested ${count("suggest")}, kept apart ${count("apart")}.${groups.length > 0 ? ` Proposed ${groups.length} groups.` : ""}`,
    };
  };
}
