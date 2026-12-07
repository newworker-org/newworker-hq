// The Düzeltici's handler (job B10B; workers/duzeltici.yaml). A person said what is wrong; this reads the facts the
// person's names and words reach and proposes one change set: lines with a before and after, the new facts `proposed`
// with their proof, and one open item in Bekleyen. Nothing is applied here: a person approves, and the applier moves
// the facts (work/change-apply.ts).
//
// The run: understand (call 1), candidates by key (code), judge a few facts a call (call 2), decide (code), then one
// last piece of work writes everything or nothing. Every model call goes through tools.ask. The person's words and
// the facts are data between a fence the text cannot close (work/duzeltici-rules.ts).
//
// Steps and the handover hold counts and codes only, never the person's words or a fact's words.

import type { AskerView } from "../data/answer.js";
import type { FixCandidate, FixFailure, ProposedLine } from "../data/changes.js";
import type { Data } from "../data/index.js";
import type { DuzelticiConfig } from "./duzeltici-config.js";
import {
  type Call,
  decideLines,
  type JudgedCounts,
  judgeRequest,
  maxTokensFor,
  NOT_IN_FORM,
  readJudged,
  readUnderstood,
  type Source,
  understandRequest,
} from "./duzeltici-rules.js";
import { BAD_REPLY } from "./fail.js";
import { askForText } from "./reply.js";
import { type Handler, type HandlerResult, type LoopTask, StopRun } from "./run.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const AREA = /^[A-Za-z0-9_]{1,8}$/;
/** The cap of the first call: room for thinking at low effort and a short JSON answer. */
const UNDERSTAND_TOKENS = 2000;

/** A handler that is told when its task ended failed or stopped (run.ts), so the set never waits for good. */
export type DuzelticiHandler = Handler & {
  giveUp: (task: LoopTask, why: string) => Promise<void>;
};

export type DuzelticiOptions = {
  /** The asker's view. Left out: what Ask uses (level 4, every area) until wave 5. */
  view?: (brainId: string) => Promise<AskerView>;
};

export function duzelticiHandler(
  data: Data,
  config: DuzelticiConfig,
  options: DuzelticiOptions = {},
): DuzelticiHandler {
  /** Tasks whose run was stopped by a money cap: their set ends `failed` with the code "cap". */
  const capped = new Set<string>();

  const handler: Handler = async (task, card, tools) => {
    if (!task.brainId) throw new Error("a Düzeltici task needs a Brain");
    const brainId = task.brainId;
    const setId = task.input.change_set_id;
    if (typeof setId !== "string" || !UUID.test(setId)) throw new Error("the task names no set");
    const area =
      typeof task.input.area === "string" && AREA.test(task.input.area) ? task.input.area : null;
    const target = `change_set:${setId}`;
    // The fact the request was made from (a fact's own sheet), when it was.
    const claimId =
      typeof task.input.claim_id === "string" && UUID.test(task.input.claim_id)
        ? task.input.claim_id
        : null;

    // 1. A run taken again finds the set decided: the work is done.
    const todo = await data.changes.fixToDo(brainId, setId);
    if (!todo) throw new Error("there is no such fix in this Brain");
    if (todo.state !== "proposed" || todo.lines !== 0) {
      return { handover: `Nothing to do: the set is ${todo.state} with ${todo.lines} lines.` };
    }
    const notes: Source[] = todo.instruction.passages.map((p) => ({
      id: p.id,
      recordId: todo.instruction.recordId,
      body: p.body,
    }));
    const instruction = notes
      .map((n) => n.body)
      .join("\n")
      .slice(0, 4000);
    const view = await (options.view ?? data.changes.fixView)(brainId);
    const fail = async (code: FixFailure, why: string) => {
      if (!task.dryRun)
        await data.changes.failFix(
          brainId,
          { taskId: task.id, attempts: task.attempts },
          setId,
          code,
        );
      return { handover: `${task.dryRun ? "Dry run. " : ""}The set failed: ${code}. ${why}` };
    };

    /**
     * Task R2: a call that gave no answer. For a reason that can pass the set stays proposed and the task waits and is
     * taken again (a run taken again starts over: nothing is written before the end). Otherwise the set fails, and
     * its handover says what happened (run 6, finding 6: it said "refused" for any failure).
     */
    const noAnswer = async (which: string): Promise<HandlerResult> => {
      const failure = tools.failure();
      if (failure?.passing) {
        return {
          handover: `Waiting for the model: ${failure.words}.`,
          later: { seconds: 60, wait: "model_down" },
        };
      }
      return await fail("error", `${which} gave no answer: ${(failure ?? BAD_REPLY).words}.`);
    };

    const kinds = card.writes;
    // The fact the request was made from is checked before any paid call (SW3 review 2, finding 6). Not reached any
    // more (out of the asker's view, its file removed, no longer live or waiting) or not of a kind this worker
    // writes: the set says so in its own code, never as words that reached nothing.
    const own =
      claimId === null ? null : await data.changes.targetCandidate(brainId, view, claimId);
    if (claimId !== null && (own === null || !kinds.includes(own.kind)))
      return await fail(
        "out_of_reach",
        own === null
          ? "The fact the request was made from is not reached."
          : `The fact the request was made from is a ${own.kind}, not a kind this worker writes.`,
      );

    try {
      // 2. Call 1, understand.
      let understood: ReturnType<typeof readUnderstood> = null;
      for (let again = 0; again < 2 && understood === null; again += 1) {
        const first = understandRequest(instruction, config);
        const got = await askForText(
          tools,
          {
            target,
            system: card.instructions,
            messages: [
              {
                role: "user",
                content: again === 0 ? first.text : `${first.text}\n\n${NOT_IN_FORM}`,
              },
            ],
            maxTokens: UNDERSTAND_TOKENS,
            effort: "low",
          },
          { target },
        );
        if (!got.ok) return await noAnswer("The first call");
        understood = readUnderstood(got.text, config);
        if (understood === null) {
          await tools.step({
            kind: "action",
            verb: "failed",
            target,
            state: "failed",
            error: "the first answer was not in the fixed form",
          });
        }
      }
      if (understood === null)
        return await fail("error", "The first answer was not in the fixed form twice.");
      if (
        understood.do === "unclear" ||
        (claimId === null && understood.names.length === 0 && understood.words.length === 0)
      ) {
        return await fail("unclear", "The words do not say what is wrong.");
      }
      const doWhat = understood.do;

      // 3. Candidates, by code: keyed by id, a page at a time, stopping past the most.
      const candidates: FixCandidate[] = [];
      if (area === null || view.sections.includes(area)) {
        let after: string | null = null;
        for (;;) {
          const page = await data.changes.candidates(brainId, view, {
            names: understood.names,
            words: understood.words,
            area,
            kinds,
            after,
          });
          candidates.push(...page.facts);
          if (candidates.length > config.candidatesMax) {
            return await fail("too_many", `More than ${config.candidatesMax} facts are reached.`);
          }
          if (!page.more) break;
          after = (page.facts[page.facts.length - 1] as FixCandidate).id;
        }
      }
      // A request made from a fact's own sheet always holds that fact, live or still waiting, whatever its words reach.
      if (own !== null && !candidates.some((c) => c.id === own.id)) candidates.unshift(own);
      if (candidates.length === 0) return await fail("no_match", "No fact is reached.");
      await tools.step({
        kind: "note",
        verb: "found",
        target,
        state: "ok",
        message: { candidates: candidates.length },
      });

      // 4. Call 2, judge a few facts a call. A call never mixes levels: a fact's words reach only calls that judge
      // facts of its own level. Code decides what each answer means. A reply not in the form is asked for once more;
      // twice and the whole set fails (`error`): never a set that looks whole and leaves facts unjudged.
      const lines: ProposedLine[] = [];
      const total: JudgedCounts & { noQuote: number; badLine: number; unanswered: number } = {
        unknown: 0,
        repeated: 0,
        bad: 0,
        noQuote: 0,
        badLine: 0,
        unanswered: 0,
      };
      let notInForm = 0;
      let judgeCalls = 0;
      const chunks: FixCandidate[][] = [];
      const levels = [...new Set(candidates.map((c) => c.level))].sort((x, y) => x - y);
      for (const level of levels) {
        const same = candidates.filter((c) => c.level === level);
        for (let from = 0; from < same.length; from += config.factsPerCall) {
          chunks.push(same.slice(from, from + config.factsPerCall));
        }
      }
      for (const chunk of chunks) {
        let call: Call = judgeRequest(instruction, doWhat, chunk, config);
        let read: ReturnType<typeof readJudged> = null;
        for (let again = 0; again < 2 && read === null; again += 1) {
          if (judgeCalls >= config.judgeCallsMax) {
            return await fail("too_many", `More than ${config.judgeCallsMax} judge calls.`);
          }
          judgeCalls += 1;
          call = judgeRequest(instruction, doWhat, chunk, config);
          const got = await askForText(
            tools,
            {
              target,
              system: card.instructions,
              messages: [
                {
                  role: "user",
                  content: again === 0 ? call.text : `${call.text}\n\n${NOT_IN_FORM}`,
                },
              ],
              maxTokens: maxTokensFor(chunk.length),
              effort: "low",
            },
            { target },
          );
          if (!got.ok) return await noAnswer("A judge call");
          read = readJudged(got.text, new Set(call.facts.keys()), doWhat);
          if (read === null) {
            notInForm += 1;
            await tools.step({
              kind: "action",
              verb: "failed",
              target,
              state: "failed",
              error: "the answer was not in the fixed form",
            });
          }
        }
        if (read === null) {
          return await fail("error", "A judge answer was not in the fixed form twice.");
        }
        total.unknown += read.counts.unknown;
        total.repeated += read.counts.repeated;
        total.bad += read.counts.bad;
        const ids = [
          ...new Set(
            [...read.verdicts.values()]
              .filter((v) => v.do === "replace")
              .flatMap((v) => {
                const c = call.facts.get(v.ref);
                return c?.passageId ? [c.passageId] : [];
              }),
          ),
        ];
        const passages = await data.changes.passageWords(brainId, view, ids);
        const decided = decideLines(read.verdicts, call.facts, notes, passages);
        lines.push(...decided.lines);
        total.noQuote += decided.noQuote;
        total.badLine += decided.bad;
        total.unanswered += [...call.facts.keys()].filter((r) => !read.verdicts.has(r)).length;
        if (lines.length > config.linesMax) {
          return await fail("too_many", `More than ${config.linesMax} lines.`);
        }
      }
      const counts =
        `candidates ${candidates.length}, lines ${lines.length}, dropped: no quote ${total.noQuote}, ` +
        `unknown ref ${total.unknown}, repeated ${total.repeated}, bad ${total.bad + total.badLine}, ` +
        `calls not in form ${notInForm}`;
      await tools.step({
        kind: "note",
        verb: "judged",
        target,
        state: "ok",
        message: {
          candidates: candidates.length,
          lines: lines.length,
          no_quote: total.noQuote,
          unknown_ref: total.unknown,
          repeated: total.repeated,
          bad: total.bad + total.badLine,
          not_in_form: notInForm,
        },
      });
      if (lines.length === 0) return await fail("no_match", `No line: ${counts}.`);

      // 5. The last piece of work: new facts, lines, count and the one item, all or none.
      if (task.dryRun) return { handover: `Dry run: nothing written. ${counts}.` };
      const written = await data.changes.propose(
        brainId,
        { taskId: task.id, attempts: task.attempts, workerVersion: card.version },
        setId,
        view,
        lines,
      );
      if (!written.written) {
        return {
          handover: `Nothing written: the set was decided meanwhile or no fact was left. ${counts}.`,
        };
      }
      return {
        handover: `Proposed ${written.lines} lines (${written.replaced} replace, ${written.retired} retire); ${counts}.`,
      };
    } catch (cause) {
      if (cause instanceof StopRun && cause.why === "budget") capped.add(task.id);
      throw cause;
    }
  };

  return Object.assign(handler, {
    /** The task ended failed or stopped: the set fails with a code (never half-written: it had no lines). */
    async giveUp(task: LoopTask, _why: string) {
      const setId = task.input.change_set_id;
      if (!task.brainId || typeof setId !== "string" || !UUID.test(setId) || task.dryRun) return;
      await data.changes.failFix(
        task.brainId,
        { taskId: task.id, attempts: task.attempts, ended: true },
        setId,
        capped.has(task.id) ? "cap" : "error",
      );
    },
  });
}
