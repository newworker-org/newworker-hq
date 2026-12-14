// The reporter's handler for the scopes `brain`, `group` and `thing` (job B6B; workers/reporter.yaml, config/reports.yaml).
// A report of the whole Brain, of one group (a type of thing) or of one thing, written as a map then a reduce: a sum for
// each group of facts, then a sum of the sums with the next steps. What changed since the last edition and the open gaps
// are written by code from the database, never by the model.
//
// Facts, thing names and the map's own sentences reach the model only between the fence lines. Code checks every citation
// against what the call was given: a ref it was not given, a sentence with no ref left, and a sentence that states a number
// none of its cited facts holds are dropped, and the write keeps only facts that are still live. Safe twice: a task taken
// again, or two tasks for one edition, write one edition.

import { companyCard } from "@hq/contracts";
import type { Data } from "../data/index.js";
import type { ReportScope, ScopeKey } from "../data/reports.js";
import { askOnce } from "./batch-report.js";
import { type CloseConfig, readCloseConfig } from "./close-config.js";
import { newFence } from "./grader-rules.js";
import type { ReportConfig } from "./report-config.js";
import {
  checkNumbers,
  fenceFor,
  type GroupSum,
  groupLines,
  groupRequest,
  type Line,
  linksOf,
  pruneScope,
  rawCount,
  readReport,
  refsOf,
  reportRequest,
  type Sentence,
  scopeBody,
  scopeCalls,
  sumLines,
} from "./report-rules.js";
import { readSentences } from "./review-rules.js";
import type { Handler } from "./run.js";
import { givenSite, standing } from "./site-rules.js";

const SCOPES = new Set(["brain", "group", "thing"]);
const DAY_NOTE = {
  gone: "the scope is no longer in this Brain",
  newer: "an edition was written meanwhile",
  again: "an earlier take wrote it",
  changed: "the facts changed while the calls ran; the next edition takes it",
} as const;

/**
 * Sentences with the ones whose cited facts all stand on a site nobody gave (brief R4, item 1) behind the others, so the
 * lead is never one of them: they stay, as notable. A fact a person confirmed counts as given. With no other sentence
 * the order stays (a report needs a lead) and `leadUnconfirmed` says so.
 */
export function leadOffNamesake(
  sentences: Sentence[],
  unconfirmed: (ref: string) => boolean,
): { sentences: Sentence[]; leadUnconfirmed: boolean } {
  const bad = (s: Sentence) => s.refs.length > 0 && s.refs.every(unconfirmed);
  const sure = sentences.filter((s) => !bad(s));
  if (sure.length === 0) return { sentences, leadUnconfirmed: sentences.length > 0 };
  return { sentences: [...sure, ...sentences.filter(bad)], leadUnconfirmed: false };
}

export function scopeReport(
  data: Data,
  config: ReportConfig,
  site: CloseConfig = readCloseConfig(),
): Handler {
  return async (task, card, tools) => {
    if (!task.brainId) throw new Error("a reporter task needs a Brain");
    const brainId = task.brainId;
    const scope = task.input.scope;
    const key = task.input.key;
    const edition = task.input.edition;
    if (typeof scope !== "string" || !SCOPES.has(scope)) throw new Error("the task names no scope");
    if (typeof key !== "string") throw new Error("the task names no key");
    if (typeof edition !== "number" || !Number.isInteger(edition) || edition < 1) {
      throw new Error("the task names no edition");
    }
    // W6 need 6: the room edition, asked by research-close for the whole Brain only (data.md rule 5).
    const room = task.input.room === true;
    if (room && scope !== "brain") throw new Error("only the whole Brain has a room edition");
    const at: ScopeKey = { scope: scope as ReportScope, key, ...(room ? { room: true } : {}) };
    const target = `report:${at.scope}:${at.key === "" ? "-" : at.key}${room ? ":room" : ""}`;

    // A try that ends done without writing gives its k back (data/reports.ts releaseTry).
    const nothing = async (handover: string) => {
      await data.reports.release(brainId, task.id);
      return { handover };
    };

    const state = await data.reports.scopeState(brainId, at, task.id);
    // Taken again after it wrote (its lease ran out before it was marked done): it keeps its k and its own handover,
    // before the "newer" check below can give both up (review B6B-2, finding 2).
    if (state.mine !== null) return { handover: state.mine };
    if (!state.exists) return nothing(DAY_NOTE.gone);
    if (state.newest >= edition) return nothing(DAY_NOTE.newer);

    const rows = await data.reports.sample(brainId, at, {
      perGroup: config.factsPerGroup,
      groups: config.groups,
    });
    if (rows.length === 0) return nothing("nothing to write yet");

    const calls = scopeCalls(
      rows.map((r) => ({
        id: r.id,
        recordId: r.record_id,
        grp: r.grp,
        label: r.label,
        body: r.body,
        sensitivity: r.sensitivity,
      })),
      config,
    );
    const textOf = new Map(calls.flatMap((c) => c.items.map((i) => [i.ref, i.fact.text] as const)));
    // The facts about people are a group of their own; when it is the scope's only group it goes to the reduce like any.
    const onlyPeople = calls.every((c) => c.people);

    let calledGroups = 0;
    let droppedRefs = 0;
    let droppedNumbers = 0;
    const sums: GroupSum[] = [];
    const people: Sentence[] = [];
    let sumLevel = 1;
    for (const call of calls) {
      const lines = groupLines(call, config.factChars);
      const fence = fenceFor(lines, newFence);
      const text = await askOnce(
        tools,
        card.instructions,
        groupRequest(lines, fence),
        config.mapTokens,
        target,
        call.level,
      );
      calledGroups += 1;
      if (text === null) continue;
      const given = new Set(call.items.map((i) => i.ref));
      const read = readSentences(text, given);
      if (read === null) {
        await tools.step({
          kind: "note",
          verb: "skipped",
          state: "skipped",
          target,
          error: "a group's answer was not in the fixed form; the group is left out",
        });
        continue;
      }
      droppedRefs += Math.max(0, rawCount(text) - read.length);
      const checked = checkNumbers(read.slice(0, 2), textOf);
      droppedNumbers += checked.dropped;
      if (checked.kept.length === 0) continue;
      if (call.people && !onlyPeople) {
        people.push(...checked.kept.slice(0, config.peopleMax));
        continue;
      }
      sums.push({ label: call.label, sentences: checked.kept });
      sumLevel = Math.max(sumLevel, call.level);
    }
    if (sums.length === 0) throw new Error("no group gave a sentence with a fact behind it");

    const lines = sumLines(sums);
    const fence = fenceFor(lines, newFence);
    const text = await askOnce(
      tools,
      card.instructions,
      reportRequest(lines, fence),
      config.reduceTokens,
      target,
      sumLevel as 1 | 2 | 3 | 4,
    );
    const given = refsOf(sums);
    const read = text === null ? null : readReport(text, given);
    let sentences: Sentence[] = [];
    let next: Sentence[] = [];
    if (read !== null && text !== null) {
      droppedRefs += Math.max(0, rawCount(text) - read.sentences.length);
      droppedRefs += Math.max(0, rawCount(text, "next") - read.next.length);
      const a = checkNumbers(read.sentences, textOf);
      const b = checkNumbers(read.next, textOf);
      droppedNumbers += a.dropped + b.dropped;
      sentences = a.kept.slice(0, config.sentences.max);
      next = b.kept.slice(0, config.nextMax);
    }
    if (sentences.length < config.sentences.min) {
      throw new Error(
        `fewer than ${config.sentences.min} sentences with a fact behind them were left; no edition was written`,
      );
    }

    let leadUnconfirmed = false;
    if (at.scope === "brain") {
      // The facts of a site nobody gave never lead the report (the Brain's own files and the given site decide).
      const recordOf = new Map(rows.map((r) => [r.id, r.record_id] as const));
      const idByRef = new Map(
        calls.flatMap((c) => c.items.map((i) => [i.ref, i.fact.id] as const)),
      );
      const sources = new Map(
        (
          await data.close.sources(
            brainId,
            rows.flatMap((r) => (r.record_id === null ? [] : [r.record_id])),
          )
        ).map((x) => [x.id, x] as const),
      );
      const brain = await data.brainForRound(brainId);
      const stored = companyCard.safeParse(brain?.card ?? null);
      const given = givenSite(stored.success ? stored.data : null, site);
      const confirmed = new Set(await data.close.confirmed(brainId, [...recordOf.keys()]));
      const unconfirmed = (ref: string): boolean => {
        const id = idByRef.get(ref);
        if (id === undefined) return false;
        const rec = recordOf.get(id) ?? null;
        if (rec === null) return false;
        const src = sources.get(rec);
        // A record missing from the sources is a guess, never the company's own (as in the close).
        const where = src ? standing(src.origin, src.url, given) : "unconfirmed";
        return where === "unconfirmed" && !confirmed.has(id);
      };
      const moved = leadOffNamesake(sentences, unconfirmed);
      sentences = moved.sentences;
      leadUnconfirmed = moved.leadUnconfirmed;
    }

    // The room edition is the prospect's: no "what changed" and no gaps (both name facts of ours), no people line.
    const changed: Line[] =
      state.previousAt === null || room
        ? []
        : (
            await data.reports.changed(brainId, at, state.previousAt, {
              limit: config.changed,
              perRecord: config.changedPerFile,
              chars: config.lineChars,
            })
          ).map((l) => ({ text: l.text, claims: [l.id] }));
    const gaps: Line[] = room
      ? []
      : (await data.reports.gaps(brainId, at, { limit: config.gaps, chars: config.lineChars })).map(
          (l) => ({ text: l.text, claims: [l.id] }),
        );

    const idOf = new Map(calls.flatMap((c) => c.items.map((i) => [i.ref, i.fact.id] as const)));
    const body = scopeBody({ sentences, people, next, changed, gaps }, idOf);
    const seen = [
      ...idOf.values(),
      ...changed.flatMap((l) => l.claims),
      ...gaps.flatMap((l) => l.claims),
    ];
    const links = linksOf(seen, body);
    const counts = {
      calls: calledGroups + 1,
      facts: idOf.size,
      dropped_refs: droppedRefs,
      dropped_numbers: droppedNumbers,
      ...(leadUnconfirmed ? { lead_unconfirmed: true } : {}),
    };

    if (task.dryRun) {
      await tools.step({
        kind: "note",
        verb: "skipped",
        state: "skipped",
        target,
        error: `dry run: an edition of ${sentences.length} sentences was not written`,
        message: counts,
      });
      return nothing(`dry run: ${sentences.length} sentences, nothing written`);
    }

    const written = await data.reports.write(brainId, {
      at,
      edition,
      taskId: task.id,
      body,
      links,
      rebuild: (live) => pruneScope(body, links, live, config.sentences.min),
    });
    if (written.kind === "skipped") {
      // "again": this very task wrote the edition on an earlier take (caught above as `mine`), so it keeps its k.
      if (written.why === "again") return { handover: `nothing written: ${DAY_NOTE.again}` };
      return nothing(`nothing written: ${DAY_NOTE[written.why]}`);
    }
    await tools.step({
      kind: "action",
      verb: "wrote",
      target: `report:${written.reportId}`,
      message: { ...counts, edition: written.edition },
    });
    return { handover: `edition ${written.edition} written (report ${written.reportId})` };
  };
}
