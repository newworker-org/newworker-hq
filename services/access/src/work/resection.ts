// The preview of a re-sort (plan 6, S3.1 "Önizle"; workers/resection.yaml; migration 0073). Not work/resort.ts,
// which is search.
//
// A founder wrote new definitions for one or more sections as a draft, and saw its price (data/resection.ts). This run
// reads every live fact of the Brain once, FACTS_PER_CALL a call through the money wrapper (tools.ask, job `read`),
// with the draft's definitions in place of the Brain's, and asks the section each fact belongs in. A fact whose answer
// differs from its section now is one move. At the end one piece of work writes the whole set and the draft `ready`.
// Nothing live moves: no fact's section, no brain_section row, no sections_version. S3.2 applies exactly this set.
//
// One level a call. A call the Brain holds back (level 3 while brain.hold_level3 is on) leaves its facts where they
// are, counted as skipped. Each finished call's answers are kept on the draft (resection.answers), so a run that
// comes back later (a failure that can pass) or is taken again sends only the calls not yet made. Any other failure
// ends the draft `failed`. Steps and the handover hold counts and codes only, never a fact's words or a definition.

import type { Data } from "../data/index.js";
import { BAD_REPLY } from "./fail.js";
import { newFence } from "./grader-rules.js";
import { askForText } from "./reply.js";
import {
  callsOf,
  fenceIn,
  HELD,
  maxTokensFor,
  readPlaces,
  resectionRequest,
} from "./resection-rules.js";
import type { GiveUp, Handler, HandlerResult } from "./run.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** One more ask after a reply not in the form, then the facts of that call stay where they are. */
const NOT_IN_FORM =
  "Your last answer was not one JSON object of refs and codes. Answer again with the JSON object only.";

export function resectionHandler(data: Data): Handler & { giveUp: GiveUp } {
  const handler: Handler = async (task, card, tools): Promise<HandlerResult> => {
    if (!task.brainId) throw new Error("a resection task needs a Brain");
    const brainId = task.brainId;
    const id = task.input.resection_id;
    if (typeof id !== "string" || !UUID.test(id)) throw new Error("the task names no draft");
    const run = await data.resections.run(brainId, id);
    if (run?.state !== "running" || run.taskId !== task.id) {
      return { handover: "The draft is not waiting for this run: nothing read." };
    }
    const facts = await data.resections.facts(brainId);
    if (task.dryRun) return { handover: `Dry run: ${facts.length} live facts, nothing read.` };

    const codes = new Set(run.areas.map((a) => a.code));
    const before: Record<string, number> = {};
    for (const f of facts) before[f.section] = (before[f.section] ?? 0) + 1;
    const placed = new Map<string, string>();
    let skipped = 0;
    let unread = 0;

    // What earlier attempts of this run kept: those facts are not sent again (a retry pays only for what is left).
    const toSend: typeof facts = [];
    for (const f of facts) {
      const kept = run.answers[f.id];
      if (kept === HELD) skipped += 1;
      else if (kept !== undefined && codes.has(kept)) placed.set(f.id, kept);
      else toSend.push(f);
    }
    const calls = callsOf(toSend);
    const gone = { handover: "The draft moved on while the run read: nothing written." };
    for (const [i, batch] of calls.entries()) {
      const target = `resection:${id}:${i + 1}/${calls.length}`;
      let fence = newFence();
      while (fenceIn(batch, fence)) fence = newFence();
      const text = resectionRequest(run.areas, batch, fence);
      const level = Math.max(...batch.map((f) => f.level)) as 1 | 2 | 3 | 4;
      let places: Map<number, string> | null = null;
      let held = false;
      for (let again = 0; again < 2 && places === null; again += 1) {
        const got = await askForText(
          tools,
          {
            target,
            system: card.instructions,
            messages: [{ role: "user", content: again === 0 ? text : `${text}\n\n${NOT_IN_FORM}` }],
            maxTokens: maxTokensFor(batch.length),
            level,
          },
          { target },
        );
        if (!got.ok) {
          if (got.why !== "refused") break; // cut twice or empty: these facts stay, counted as not read
          if (got.failure.code === "held_back") {
            held = true;
            break;
          }
          if (got.failure.passing) {
            return {
              handover: `Call ${i + 1} of ${calls.length} could not be made now; the run comes back and starts again.`,
              later: { seconds: 60, wait: "model_down", failure: got.failure },
            };
          }
          await data.resections.fail(brainId, id, task.id);
          return {
            handover: `Call ${i + 1} of ${calls.length} failed: no set was written.`,
            failed: { reason: got.failure.code, why: got.failure.words },
          };
        }
        places = readPlaces(got.text, batch.length, codes);
        if (places === null) {
          await tools.step({
            kind: "action",
            verb: "failed",
            target,
            state: "failed",
            error: "the answer was not in the fixed form",
          });
        }
      }
      if (held) {
        skipped += batch.length;
        if (
          !(await data.resections.keep(
            brainId,
            id,
            task.id,
            Object.fromEntries(batch.map((f) => [f.id, HELD])),
          ))
        )
          return gone;
        continue;
      }
      if (places === null) {
        unread += batch.length;
        continue;
      }
      const answers: Record<string, string> = {};
      for (const [at, f] of batch.entries()) {
        const code = places.get(at);
        if (code === undefined) {
          unread += 1;
          continue;
        }
        placed.set(f.id, code);
        answers[f.id] = code;
      }
      if (!(await data.resections.keep(brainId, id, task.id, answers))) return gone;
    }

    // A run that could read nothing it sent tells nothing: no set.
    if (facts.length > 0 && unread === facts.length) {
      await data.resections.fail(brainId, id, task.id);
      return {
        handover: "No answer could be read: no set was written.",
        failed: { reason: BAD_REPLY.code, why: BAD_REPLY.words },
      };
    }

    // The moves in the order the run read the facts: n is that place, from 1.
    const moves = facts.flatMap((f, at) => {
      const to = placed.get(f.id);
      return to !== undefined && to !== f.section
        ? [{ claimId: f.id, n: at + 1, from: f.section, to }]
        : [];
    });
    const done = await data.resections.finish(brainId, id, task.id, {
      seen: placed.size,
      skipped: skipped + unread,
      before,
      moves,
    });
    if (done === "gone")
      return { handover: "The draft moved on while the run read: nothing written." };
    return {
      handover: `Read ${placed.size} of ${facts.length} live facts, ${calls.length} calls in this attempt: ${moves.length} would move, ${skipped + unread} not read.`,
    };
  };

  const giveUp: GiveUp = async (task, _why, end) => {
    const id = task.input.resection_id;
    if (!task.brainId || typeof id !== "string" || !UUID.test(id) || task.dryRun) return;
    await end.data.resections.fail(task.brainId, id, task.id);
  };

  return Object.assign(handler, { giveUp });
}
