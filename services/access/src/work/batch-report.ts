// The reporter's handler for the scope `batch` (job B2b; workers/reporter.yaml): what the Brain learned
// from one drop, in three to five sentences, written as a map then a reduce (a sum for each area, then a sum
// of the sums). Written from the drop's facts, never from file names or the drop's hint.
//
// Fixed cost: at most `map_areas` map calls and one reduce, whatever the drop's size. The facts reach the
// model as refs between data lines that carry a random word (repository rule 7: text from files is data).
// The reply names refs; code drops a ref it did not give, a sentence with no fact left, and writes nothing
// when fewer than the minimum remain. It never fills a gap with text of its own.
//
// B6 adds the other three scopes (brain, group, thing) to this card and this handler.

import type { Data } from "../data/index.js";
import { newFence } from "./grader-rules.js";
import { readReply } from "./reply.js";
import { type ReportConfig, readReportConfig } from "./report-config.js";
import type { ReviewConfig } from "./review-config.js";
import {
  type AreaSum,
  areaLines,
  areaRequest,
  bodyOf,
  enough,
  fenceFor,
  linksOf,
  type MapCall,
  mapCalls,
  pruneEdition,
  readKey,
  readSentences,
  reduceRequest,
  refsOf,
  type SampleFact,
  startPoint,
  sumLines,
} from "./review-rules.js";
import type { Handler, Tools } from "./run.js";
import { scopeReport } from "./scope-report.js";
import { sheetReport } from "./sheet-report.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** One model call and its text. Null when the reply is cut or empty (a failed step says so); a refusal throws. */
export async function askOnce(
  tools: Pick<Tools, "ask" | "step">,
  system: string,
  content: string,
  maxTokens: number,
  target: string,
  level?: 1 | 2 | 3 | 4,
): Promise<string | null> {
  const answer = await tools.ask({
    target,
    system,
    messages: [{ role: "user", content }],
    maxTokens,
    ...(level === undefined ? {} : { level }),
    effort: "low",
  });
  // The wrapper wrote its own step. A refusal (a cap, the month) would refuse the next call too.
  if (!answer.ok) throw new Error("a call of the summary was refused or failed");
  const read = readReply(answer.message);
  if (read.kind === "text") return read.text;
  await tools.step({
    verb: "failed",
    kind: "action",
    state: "failed",
    target,
    error:
      read.kind === "cut"
        ? `cut at its cap: ${read.tokens} output tokens`
        : "the reply had no text",
  });
  return null;
}

const REASON = {
  frozen: "the drop is frozen",
  again: "an earlier take wrote it",
  newer: "a newer edition was written meanwhile",
  changed: "the sample changed while the calls ran; the next edition takes it",
} as const;

export function reporterHandler(
  data: Data,
  config: ReviewConfig,
  reports: ReportConfig = readReportConfig(),
): Handler {
  const scoped = scopeReport(data, reports);
  const sheet = sheetReport(data, reports);
  return async (task, card, tools) => {
    if (!task.brainId) throw new Error("a reporter task needs a Brain");
    const brainId = task.brainId;
    // R4: a task with a topic writes a sheet of that topic (work/sheet-report.ts); one without runs as before.
    if (task.input.topic !== undefined) return sheet(task, card, tools);
    if (task.input.scope !== "batch") return scoped(task, card, tools);
    const batchId = task.input.batch_id;
    if (typeof batchId !== "string" || !UUID.test(batchId)) {
      throw new Error("the task names no drop (input.batch_id)");
    }
    const target = `batch:${batchId}`;

    const state = await data.review.taskState(brainId, batchId, task.id);
    if (!state.batch) throw new Error("there is no such drop in this Brain");
    // A take after the drop was frozen, or after this task wrote: nothing to ask, nothing to write.
    if (state.frozen) return { handover: "the drop's edition is frozen; nothing written" };
    if (state.mine) return { handover: "edition already written by an earlier take" };

    const key = readKey(state.dedupe);
    const final = key?.final ?? false;
    // A running edition that a newer edition or a last one has overtaken is not asked for: it would repeat it.
    if (!final && (state.newer || state.finalMade)) {
      return { handover: "a newer or the last edition exists; nothing written" };
    }
    const start = startPoint(batchId, key?.tag ?? "hand");

    // The sample: files by key, then their facts. Level 3 or lower (a dropped file's facts are level 3 until it is
    // sorted; the wrapper masks identifiers), nothing proposed, no removed file. A Brain that holds level 3 back
    // (events.md, "Hold back level 3") leaves level 3 out in the read, so the run goes on with what it may send.
    const maxLevel = state.hold ? 2 : 3;
    const files = await data.review.sampleFiles(brainId, batchId, start, config.sampleFiles);
    const rows = await data.review.factsOfFiles(brainId, files, config.factsPerFile, maxLevel);
    // The true highest level of what is sent: the wrapper refuses a call that states 3 in a held Brain.
    const level = rows.some((r) => r.sensitivity >= 3) ? 3 : 2;
    const facts: SampleFact[] = rows.map((r) => ({
      id: r.id,
      fileId: r.file_id,
      area: r.area,
      areaName: r.area_name,
      text: r.body,
    }));
    if (facts.length === 0) {
      // Held, nothing it may send is left: a plain end, not a fault (the switch is the Brain's own choice).
      if (state.hold)
        return { handover: "this Brain holds level 3 back; no fact it may send was left" };
      // The Sorter has not given the facts a change kind yet (or the files were removed). A running edition
      // has nothing to say and ends well; the last edition is a real failure.
      if (!final) return { handover: "no sorted fact yet; nothing written" };
      throw new Error("the drop has no facts to write a summary from yet");
    }
    const updates = config.listsInBody
      ? await data.review.topUpdates(
          brainId,
          batchId,
          config.updates,
          config.updatesPerFile,
          maxLevel,
        )
      : [];

    // Map: one call for each area (the smallest joined past the limit).
    const calls: MapCall[] = mapCalls(facts, config);
    const sums: AreaSum[] = [];
    for (const call of calls) {
      const lines = areaLines(call, config.factChars);
      const fence = fenceFor(lines, newFence);
      const text = await askOnce(
        tools,
        card.instructions,
        areaRequest(call, lines, fence),
        config.mapTokens,
        target,
        level,
      );
      const given = new Set(call.items.map((i) => i.ref));
      const sentences = text === null ? null : readSentences(text, given);
      if (sentences === null) {
        if (text !== null) {
          await tools.step({
            kind: "note",
            verb: "skipped",
            state: "skipped",
            target,
            error: "an area's answer was not in the fixed form; the area is left out",
          });
        }
        continue;
      }
      // Two sentences on what the area's facts say.
      if (sentences.length > 0) sums.push({ label: call.label, sentences: sentences.slice(0, 2) });
    }
    if (sums.length === 0) throw new Error("no area gave a sentence with a fact behind it");

    // Reduce: one call on the area sums; it may name only the refs the sums named.
    const lines = sumLines(sums);
    const fence = fenceFor(lines, newFence);
    const text = await askOnce(
      tools,
      card.instructions,
      reduceRequest(lines, fence),
      config.reduceTokens,
      target,
      level,
    );
    const read = text === null ? null : readSentences(text, refsOf(sums));
    const sentences = read === null ? null : enough(read, config);
    if (sentences === null) {
      throw new Error(
        `fewer than ${config.sentences.min} sentences with a fact behind them were left; no edition was written`,
      );
    }

    const idOf = new Map(calls.flatMap((c) => c.items.map((i) => [i.ref, i.fact.id] as const)));
    const changed = updates.map((u) => ({ text: u.short, claims: [u.id] }));
    const body = bodyOf(sentences, idOf, changed);
    const seen = [...idOf.values(), ...updates.map((u) => u.id)];
    const counts = { calls: calls.length + 1, facts: idOf.size, updates: updates.length };

    if (task.dryRun) {
      await tools.step({
        kind: "note",
        verb: "skipped",
        state: "skipped",
        target,
        error: `dry run: an edition of ${sentences.length} sentences was not written`,
        message: counts,
      });
      return { handover: `dry run: ${sentences.length} sentences, nothing written` };
    }

    const written = await data.review.write(brainId, {
      batchId,
      taskId: task.id,
      final,
      body,
      links: linksOf(seen, body),
      rebuild: (live) => pruneEdition(body, linksOf(seen, body), live, config.sentences.min),
    });
    if (written.kind === "skipped") {
      return {
        handover: `nothing written: ${REASON[written.why]}`,
      };
    }
    await tools.step({
      kind: "action",
      verb: "wrote",
      target: `report:${written.reportId}`,
      message: { ...counts, edition: written.edition, frozen: written.frozen },
    });
    return {
      handover: `edition ${written.edition} written (report ${written.reportId})${written.frozen ? ", frozen" : ""}`,
    };
  };
}
