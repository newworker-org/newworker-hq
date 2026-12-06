// The applier: a worker done by code (no model). It moves a change set in pages of 500 lines, each page one piece of
// work, until no page is left or 500 seconds have passed; then the run comes back later. A task taken again goes on
// from the lines' states, never from the start (data/changes.ts). Task input: ids and a code, never words.

import type { Data } from "../data/index.js";
import type { Handler } from "./run.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The run ends later after this long, so a card's 600 seconds are never hit in the middle of a page. */
export const RUN_SECONDS = 500;
export const LATER_SECONDS = 60;

export function changeApplyHandler(data: Data, clock: () => number = Date.now): Handler {
  return async (task, card) => {
    if (!task.brainId) throw new Error("an applier task needs a Brain");
    const brainId = task.brainId;
    const setId = task.input.change_set_id;
    const what = task.input.do;
    if (typeof setId !== "string" || !UUID.test(setId)) throw new Error("the task names no set");
    if (what !== "apply" && what !== "undo" && what !== "fill")
      throw new Error("the task says neither apply, undo nor fill");
    if (task.dryRun) return { handover: "Dry run: nothing moved." };
    const by = {
      taskId: task.id,
      attempts: task.attempts,
      worker: task.worker,
      workerVersion: card.version,
    };
    if (what === "fill") {
      // A Yeni sürüm waits until its new file is at rest, then writes its lines and its one item (data/file-actions.ts).
      let filled: Awaited<ReturnType<Data["changes"]["fill"]>>;
      try {
        filled = await data.changes.fill(brainId, setId, by);
      } catch {
        return {
          handover: "The look at the new file stopped; the run comes back.",
          later: { seconds: LATER_SECONDS },
        };
      }
      if (filled.state === "waiting")
        return {
          handover: "The new file is not read yet.",
          later: { seconds: LATER_SECONDS },
        };
      return {
        handover: filled.failed
          ? "The new file gave no fact: the set failed."
          : `Proposed: ${filled.lines} lines.`,
      };
    }
    const started = clock();
    let applied = 0;
    let skipped = 0;
    let pages = 0;
    for (;;) {
      if (clock() - started > RUN_SECONDS * 1000) {
        return {
          handover: `${pages} pages so far: ${applied} moved, ${skipped} left alone.`,
          later: { seconds: LATER_SECONDS },
        };
      }
      let page: Awaited<ReturnType<Data["changes"]["page"]>>;
      try {
        page = await data.changes.page(brainId, setId, what, by);
      } catch {
        // A page that dies rolls back whole. Not a deadlock (those are run again inside): try again later.
        return {
          handover: `A page stopped after ${pages} pages; the run comes back.`,
          later: { seconds: LATER_SECONDS },
        };
      }
      pages += 1;
      applied += page.applied;
      skipped += page.skipped;
      if (page.done) break;
    }
    return {
      handover: `${what === "apply" ? "Applied" : "Undone"}: ${applied} moved, ${skipped} left alone, ${pages} pages.`,
    };
  };
}
