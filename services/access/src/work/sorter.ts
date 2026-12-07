// The Sorter's handler (job B3; workers/sorter.yaml). After the Checker, it decides for each new fact
// of one source: live as onaysız, or waiting for a person in Bekleyen (state proposed and one Queue
// item). Code applies the rules (sorter-rules.ts); the model is asked one thing only, how a new fact
// stands to a few older facts about the same thing. It writes no fact.
//
// One page at a time, each read, decided and written on its own: the read is one piece of work, the
// model calls hold no transaction, the write is one piece of work under the record's lock. The step
// "sorted" of a page names the last fact it covered, so a run taken again after its lease ran out
// starts after it and asks the model nothing it already asked.
//
// No Brain words anywhere a step or a Queue item can show them: steps hold ids and counts only.

import { CLAIM_CHANGE_KINDS } from "@hq/contracts";
import type { Data } from "../data/index.js";
import type { OlderFact } from "../data/sorting.js";
import { askForText } from "./reply.js";
import type { Handler, Tools } from "./run.js";
import type { SorterConfig } from "./sorter-config.js";
import {
  buildCalls,
  type Call,
  type Decision,
  decideFact,
  type Judged,
  judgedOf,
  maxTokensFor,
  pickCandidates,
  pickSpots,
  poolsOf,
  REASONS,
  readRelations,
} from "./sorter-rules.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const STEP = /^record:([0-9a-f-]{36}) to:([0-9a-f-]{36})$/;

type Tally = {
  live: number;
  waiting: number;
  spots: number;
  ties: number;
  byReason: Record<string, number>;
  notCompared: number;
  kinds: Record<string, number>;
};

const newTally = (): Tally => ({
  live: 0,
  waiting: 0,
  spots: 0,
  ties: 0,
  byReason: Object.fromEntries(REASONS.map((r) => [r, 0])),
  notCompared: 0,
  kinds: Object.fromEntries(CLAIM_CHANGE_KINDS.map((k) => [k, 0])),
});

/** Counts only: "live 412, waiting 23 (clash 3, ...), spot checks 2; kinds: updated 4, ...". */
function countsText(t: Tally): string {
  const reasons = REASONS.map((r) => `${r} ${t.byReason[r]}`).join(", ");
  const kinds = CLAIM_CHANGE_KINDS.map((k) => `${k} ${t.kinds[k]}`).join(", ");
  return (
    `live ${t.live}, waiting ${t.waiting} (${reasons}), not compared ${t.notCompared}, ` +
    `ties ${t.ties}, spot checks ${t.spots}; kinds: ${kinds}`
  );
}

const add = (into: Tally, from: Tally) => {
  into.live += from.live;
  into.waiting += from.waiting;
  into.spots += from.spots;
  into.ties += from.ties;
  into.notCompared += from.notCompared;
  for (const k of Object.keys(from.byReason))
    into.byReason[k] = (into.byReason[k] ?? 0) + (from.byReason[k] ?? 0);
  for (const k of Object.keys(from.kinds))
    into.kinds[k] = (into.kinds[k] ?? 0) + (from.kinds[k] ?? 0);
};

/** Asks the model about one call. A refused or failed call, or a reply not in the form, answers nothing. */
async function askCall(
  tools: Pick<Tools, "ask" | "step">,
  instructions: string,
  recordId: string,
  call: Call,
): Promise<Map<string, Judged[]>> {
  const got = await askForText(
    tools,
    {
      target: `record:${recordId}`,
      system: instructions,
      messages: [{ role: "user", content: call.text }],
      maxTokens: maxTokensFor(call.pairs.length),
      effort: "low",
    },
    { target: `record:${recordId}` },
  );
  if (!got.ok) return judgedOf(call, null); // the wrapper wrote its step; every fact of this call waits
  const answers = readRelations(got.text, call);
  if (answers === null) {
    await tools.step({
      kind: "note",
      verb: "skipped",
      state: "skipped",
      target: `record:${recordId}`,
      error: "the answer was not in the fixed form: the facts of this call wait as low confidence",
    });
  }
  return judgedOf(call, answers);
}

export function sorterHandler(data: Data, config: SorterConfig): Handler {
  return async (task, card, tools) => {
    if (!task.brainId) throw new Error("a Sorter task needs a Brain");
    const brainId = task.brainId;
    const recordId = task.input.record_id;
    if (typeof recordId !== "string" || !UUID.test(recordId)) {
      throw new Error("the task names no record (input.record_id)");
    }
    // A run taken again after its lease ran out starts after the last page it stepped.
    let after: string | null = null;
    for (const s of await tools.stepsBefore()) {
      const m = s.verb === "sorted" && s.state === "ok" ? STEP.exec(s.target ?? "") : null;
      if (m && m[1] === recordId) after = m[2] as string;
    }
    const run = newTally();
    let pages = 0;
    for (;;) {
      const page = await data.sorting.read(brainId, {
        recordId,
        parentTaskId: task.parentId,
        after,
        page: config.page,
        readPerFact: config.compare.readPerFact,
      });
      if (page.facts.length === 0) break;
      pages += 1;
      // A kind of Brain with no rules is an error, never "no risky area".
      const areas = config.riskyAreas[page.brainKind as keyof SorterConfig["riskyAreas"]];
      if (!areas) throw new Error(`config/sorter.yaml has no rules for a ${page.brainKind} Brain`);

      // Decide: code first, the model only for the facts that have older facts to be judged against.
      const pools = poolsOf(page.facts, page.older, page.groups, config.compare.readPerFact);
      const judged = new Map<string, Judged[]>();
      const withCandidates: { fact: (typeof page.facts)[number]; candidates: OlderFact[] }[] = [];
      for (const fact of page.facts) {
        const candidates = pickCandidates(fact, pools.get(fact.id) ?? [], config.compare);
        if (candidates.length > 0) withCandidates.push({ fact, candidates });
      }
      for (const call of buildCalls(withCandidates, config.compare.factsPerCall, page.record)) {
        for (const [id, list] of await askCall(tools, card.instructions, recordId, call)) {
          judged.set(id, list);
        }
        // Task R2: a call that failed for a reason that can pass does not send this page's facts to a person as low
        // confidence: nothing of the page is written, the task waits and is taken again from this page.
        const failure = tools.failure();
        if (failure?.passing) {
          return {
            handover: `Waiting for the model after ${run.live + run.waiting} facts: ${failure.words}.`,
            later: { seconds: 60, wait: "model_down" as const },
          };
        }
      }
      const decisions: Decision[] = page.facts.map((f) =>
        decideFact(f, judged.get(f.id) ?? [], config, areas),
      );

      // Write: a dry run decides and writes nothing but its steps.
      const here = newTally();
      let moved: Set<string> | null = null;
      let kindWritten: Set<string> | null = null;
      const last = (page.facts[page.facts.length - 1] as { id: string }).id;
      if (task.dryRun) {
        for (const d of decisions) {
          if (d.reasons.length === 0) here.live += 1;
          else here.waiting += 1;
        }
      } else {
        const live = decisions
          .filter((d) => d.reasons.length === 0)
          .map((d) => ({ id: d.claimId, area: d.area, changeKind: d.changeKind }));
        const written = await data.sorting.write(
          brainId,
          { taskId: task.id, worker: task.worker, attempts: task.attempts },
          {
            recordId,
            batchId: page.record?.batchId ?? null,
            waiting: decisions
              .filter((d) => d.reasons.length > 0)
              .map((d) => ({
                claimId: d.claimId,
                kind: d.kind as "clash" | "approve",
                title: d.title as string,
                reasons: d.reasons,
                otherIds: d.others,
                area: d.area,
                clashesWith: d.clashesWith,
                changeKind: d.changeKind,
              })),
            live,
          },
          (existing) =>
            pickSpots({
              live,
              existing,
              recordId,
              spot: config.spotCheck,
              areaPos: page.areaOrder,
            }),
          { perBatch: config.spotCheck.perBatch },
        );
        here.live = live.length;
        here.waiting = written.moved;
        here.spots = written.spots;
        here.ties = written.ties;
        moved = new Set(written.movedIds);
        kindWritten = new Set(written.kindIds);
      }
      // Reasons and kinds count the facts that waited in this write: a run taken again counts none twice.
      for (const d of decisions) {
        if (d.reasons.length > 0 && moved && !moved.has(d.claimId)) continue;
        // A live fact counts its kind only if this write gave it (a rerun gives none).
        const counted = d.reasons.length > 0 || !kindWritten || kindWritten.has(d.claimId);
        const first = d.reasons[0];
        if (first !== undefined) here.byReason[first] = (here.byReason[first] ?? 0) + 1;
        if (d.reasons.includes("not_compared")) here.notCompared += 1;
        if (counted) here.kinds[d.changeKind] = (here.kinds[d.changeKind] ?? 0) + 1;
      }
      add(run, here);
      await tools.step({
        kind: "action",
        verb: "sorted",
        target: `record:${recordId} to:${last}`,
        state: task.dryRun ? "skipped" : "ok",
        error: `${task.dryRun ? "dry run: nothing written; " : ""}page ${pages}: ${countsText(here)}`,
      });
      after = last;
      if (!page.more) break;
    }
    return {
      handover: `${task.dryRun ? "Dry run. " : ""}Sorted ${run.live + run.waiting} facts in ${pages} pages: ${countsText(run)}`,
    };
  };
}
