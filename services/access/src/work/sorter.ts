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
import { BAD_REPLY } from "./fail.js";
import { levelFile } from "./file-level.js";
import { askForText } from "./reply.js";
import type { Handler, Tools } from "./run.js";
import { oneOriginRuns, runsOf, sameSite, twoOutlets } from "./same-text.js";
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
  RELATIONS,
  type Relation,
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

/** The note that keeps a call's answers (review R2, finding 7): ids and relation codes only. */
const JUDGED_VERB = "scored";
const JUDGED_TARGET = (recordId: string) => `record:${recordId} judged`;
type JudgedNote = { pairs: [string, string, Relation | null][] };

/** The answers the task's earlier runs kept, by "new fact id|old fact id": a call they hold is not paid again. */
function judgedBefore(
  steps: Awaited<ReturnType<Tools["stepsBefore"]>>,
  recordId: string,
): Map<string, Relation | null> {
  const out = new Map<string, Relation | null>();
  for (const s of steps) {
    if (s.verb !== JUDGED_VERB || s.state !== "ok" || s.target !== JUDGED_TARGET(recordId))
      continue;
    const pairs = (s.message as Partial<JudgedNote> | null)?.pairs;
    if (!Array.isArray(pairs)) continue;
    for (const p of pairs) {
      if (!Array.isArray(p) || typeof p[0] !== "string" || typeof p[1] !== "string") continue;
      out.set(
        `${p[0]}|${p[1]}`,
        (RELATIONS as readonly unknown[]).includes(p[2]) ? (p[2] as Relation) : null,
      );
    }
  }
  return out;
}

/**
 * Asks the model about one call. A reply not in the form answers nothing (the facts wait as low confidence). A call
 * whose pairs an earlier run of this task already had answered is not asked again (review R2, finding 7): its
 * answers are kept in a note. "failed": the call did not answer (the caller reads tools.failure()). "asked": the
 * model was asked in this run (false: the answers came from an earlier run's note).
 */
async function askCall(
  tools: Pick<Tools, "ask" | "step">,
  instructions: string,
  recordId: string,
  call: Call,
  before: Map<string, Relation | null>,
): Promise<{ judged: Map<string, Judged[]>; failed: boolean; asked: boolean }> {
  if (call.pairs.length > 0 && call.pairs.every((p) => before.has(`${p.fact.id}|${p.old.id}`))) {
    const out = new Map<string, Judged[]>();
    for (const p of call.pairs) {
      out.set(p.fact.id, [
        ...(out.get(p.fact.id) ?? []),
        { old: p.old, relation: before.get(`${p.fact.id}|${p.old.id}`) ?? null },
      ]);
    }
    return { judged: out, failed: false, asked: false };
  }
  const request = {
    target: `record:${recordId}`,
    // No cache mark (the lead's ruling on review SW6, 3): the instructions are about 2,000 characters, near the
    // model's cacheable minimum (cache_min_tokens in config/models.yaml), and nothing else stable comes before the data.
    system: instructions,
    messages: [{ role: "user" as const, content: call.text }],
    maxTokens: maxTokensFor(call.pairs.length),
    effort: "low" as const,
  };
  let got = await askForText(tools, request, { target: `record:${recordId}` });
  // Line E2: a call that cannot be judged (a failure that can never pass, a cut or empty reply) is asked once more,
  // with the same request, before its facts wait as not compared. A failure that can pass (the model is down), or that
  // stops the whole run, is never asked again here: the caller waits or ends the task. One retry at most.
  if (
    !got.ok &&
    (got.why !== "refused" || (!got.failure.passing && got.failure.code !== "other"))
  ) {
    got = await askForText(tools, request, { target: `record:${recordId}` });
  }
  if (!got.ok) return { judged: judgedOf(call, null), failed: true, asked: true }; // the wrapper wrote its step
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
  await keepJudged(tools, recordId, call, answers, before);
  return { judged: judgedOf(call, answers), failed: false, asked: true };
}

/**
 * Keeps a call's answers in a note, so a run taken again does not pay for it twice. "answers" null: none of its
 * pairs was judged (a reply not in the form, or a call that can never pass): its facts wait as low confidence.
 */
async function keepJudged(
  tools: Pick<Tools, "step">,
  recordId: string,
  call: Call,
  answers: Map<string, Relation> | null,
  before: Map<string, Relation | null>,
): Promise<void> {
  const pairs: JudgedNote["pairs"] = call.pairs.map((p) => [
    p.fact.id,
    p.old.id,
    answers?.get(`${p.n}|${p.o}`) ?? null,
  ]);
  for (const [fact, old, relation] of pairs) before.set(`${fact}|${old}`, relation);
  await tools.step({
    kind: "note",
    verb: JUDGED_VERB,
    state: "ok",
    target: JUDGED_TARGET(recordId),
    error: `${pairs.length} pairs judged`,
    message: { pairs } satisfies JudgedNote,
  });
}

/** What the Sorter knows of this page's origin while it runs (task R1.2): read once, kept across its pages. */
export type OriginState = {
  web: boolean;
  root: string;
  named: boolean;
  host: string | null;
  /** Pages already compared by text, by id: one origin with this page or not. */
  compared: Map<string, boolean>;
  /** This page's runs of words, read once (same-text.ts). */
  runs?: Set<string>;
};

/**
 * The records of older facts judged "the same" whose page is one origin with this record's page (task R1.2). One
 * already kept (record.same_text_as) is read from the page; otherwise two web pages' passages are compared by code
 * (same-text.ts) and, when `keep`, the first match is kept on this record, so later pages and later runs read it.
 * Notes, files and pages already known need no read at all.
 */
export async function originsOf(
  data: Pick<Data, "sorting">,
  brainId: string,
  recordId: string,
  state: OriginState,
  judged: Map<string, Judged[]>,
  keep: boolean,
): Promise<Set<string>> {
  const olds = new Map<string, OlderFact>();
  for (const list of judged.values()) {
    for (const j of list) {
      if (j.relation === "same" && j.old.recordId !== "" && j.old.recordId !== recordId) {
        olds.set(j.old.recordId, j.old);
      }
    }
  }
  const same = new Set<string>();
  const ask: OlderFact[] = [];
  for (const o of olds.values()) {
    // One site is one outlet: a page of the same site (another language, a copy) never confirms this one. Nothing is
    // kept for it, and no text is compared.
    if (o.recordRoot === state.root || sameSite(state.host, o.recordHost)) same.add(o.recordId);
    else if (
      state.web &&
      o.recordWeb &&
      twoOutlets(state.host, o.recordHost) &&
      !state.compared.has(o.recordId)
    )
      ask.push(o);
  }
  if (ask.length > 0) {
    const passages = await data.sorting.passages(brainId, [
      ...(state.runs ? [] : [recordId]),
      ...ask.map((o) => o.recordId),
    ]);
    state.runs ??= runsOf(passages.get(recordId) ?? []);
    for (const o of ask) {
      const one = oneOriginRuns(state.runs, runsOf(passages.get(o.recordId) ?? []));
      state.compared.set(o.recordId, one);
      // Kept once, and only when compared with the first page of its origin itself: the first page this one repeats,
      // unless it has an origin already or another page names it.
      if (one && keep && o.recordRoot === o.recordId && state.root === recordId && !state.named) {
        if (await data.sorting.keepOrigin(brainId, recordId, o.recordRoot))
          state.root = o.recordRoot;
      }
    }
  }
  for (const o of olds.values()) {
    if (
      state.compared.get(o.recordId) === true ||
      o.recordRoot === state.root ||
      sameSite(state.host, o.recordHost)
    )
      same.add(o.recordId);
  }
  return same;
}

/** Calls in a row that could never pass, before the task ends failed (third review R2, finding 4). */
export const NOT_JUDGED_IN_ROW = 3;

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
    const stepsBefore = await tools.stepsBefore();
    // Task SL1a: an uploaded file nobody has sorted gets its level first (work/file-level.ts). Never fails the task.
    await levelFile(data, config.fileLevel, tools, {
      brainId,
      recordId,
      dryRun: task.dryRun,
      stepsBefore,
    });
    const before = judgedBefore(stepsBefore, recordId);
    for (const s of stepsBefore) {
      const m = s.verb === "sorted" && s.state === "ok" ? STEP.exec(s.target ?? "") : null;
      if (m && m[1] === recordId) after = m[2] as string;
    }
    const run = newTally();
    let pages = 0;
    // Third review R2, finding 4: calls in a row that could never pass. A fault that repeats on every call (a
    // request-shape bug of ours the provider refuses, every reply cut) stops the task at NOT_JUDGED_IN_ROW, as three
    // errors in a row did before task R2. A call that answered resets it.
    let notJudgedInRow = 0;
    let origin: OriginState | undefined;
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
        const asked = await askCall(tools, card.instructions, recordId, call, before);
        for (const [id, list] of asked.judged) judged.set(id, list);
        if (!asked.failed) {
          if (asked.asked) notJudgedInRow = 0;
          continue;
        }
        // Task R2: a call that failed for a reason that can pass does not send this page's facts to a person:
        // nothing of the page is written, the task waits and is taken again from this page, and the calls that
        // answered are not paid again.
        const failure = tools.failure();
        if (failure?.passing) {
          return {
            handover: `Waiting for the model after ${run.live + run.waiting} facts: ${failure.words}.`,
            later: { seconds: 60, wait: "model_down" as const },
          };
        }
        // No route or no price: nothing of any page can be asked. The task ends failed and shows in Sorunlar.
        if (failure?.code === "other") {
          return {
            handover: `Sorted ${run.live + run.waiting} facts in ${pages - 1} pages; page ${pages} was not sorted.`,
            failed: { reason: failure.code, why: `a call failed: ${failure.words}` },
          };
        }
        // Second review R2, finding 1: this one call can never pass (too many personal values, a request the
        // provider refuses for its content, a reply cut at its cap or empty): asking again fails the same way. Its
        // facts wait for a person as low confidence, as before task R2, a failed step names the reason, and the
        // later calls and pages are sorted. The note keeps the call as judged, so a run taken again does not ask it.
        const why = failure ?? BAD_REPLY;
        await tools.step({
          kind: "note",
          verb: "not_judged",
          state: "failed",
          target: `record:${recordId}`,
          reason: why.code,
          error: `a call could not be judged (${why.words}): its ${call.pairs.length} pairs wait for a person as low confidence`,
        });
        notJudgedInRow += 1;
        if (notJudgedInRow >= NOT_JUDGED_IN_ROW) {
          return {
            handover: `Sorted ${run.live + run.waiting} facts in ${pages - 1} pages; page ${pages} was not sorted: ${NOT_JUDGED_IN_ROW} calls in a row could not be judged.`,
            failed: {
              reason: why.code,
              why: `${NOT_JUDGED_IN_ROW} calls in a row could not be judged: ${why.words}`,
            },
          };
        }
        await keepJudged(tools, recordId, call, null, before);
      }
      // Task R1.2: an older fact the model called "the same", on a page that repeats this page's text (one release
      // under two addresses), is one origin: it never confirms this one.
      origin ??= {
        web: page.record?.origin.web ?? false,
        root: page.record?.origin.root ?? recordId,
        named: page.record?.origin.named ?? false,
        host: page.record?.origin.host ?? null,
        compared: new Map(),
      };
      const sameOrigin = await originsOf(data, brainId, recordId, origin, judged, !task.dryRun);
      const decisions: Decision[] = page.facts.map((f) =>
        decideFact(f, judged.get(f.id) ?? [], config, areas, sameOrigin),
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
