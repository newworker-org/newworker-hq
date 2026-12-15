// The reporter's handler for a task that carries `input.topic` (reports build R4; workers/reporter.yaml, section "Sheet").
// It writes one sheet edition of a topic for the task's scope, in five steps:
//   gather (code, data/report-gather.ts) -> pick (one model call) -> lay out the blocks (code) -> write (one model call)
//   -> check (code, after each call; there is no Checker step in this reporter today) -> write the edition with its topic.
// The edition is written unfrozen (R5 freezes, prints and builds the guest filter). A task without a topic never comes here:
// batch-report.ts sends it to the old handlers. All rules are in sheet-rules.ts (pure, tested without a model).
//
// Facts and every model text reach the model only between the fence lines; the model's JSON is read and checked by code:
// a ref it was not given, a number no cited fact holds and a word of value drop the line; a headline that fails is asked
// once more with the reason, and a second failure writes no edition. Safe twice: a task taken again, or two tasks for one
// edition, write one edition.

import { REPORT_BLOCK_MIN } from "@hq/contracts";
import type { Data } from "../data/index.js";
import type { ScopeKey } from "../data/reports.js";
import { askOnce } from "./batch-report.js";
import { newFence } from "./grader-rules.js";
import type { ReportConfig } from "./report-config.js";
import { fenceFor } from "./report-rules.js";
import { loadReportTopics, type ReportTopic } from "./report-topics.js";
import type { Handler } from "./run.js";
import {
  addDrops,
  assemble,
  batchFigures,
  batchShare,
  buildPool,
  type CheckedWrite,
  capKeyOf,
  checkPick,
  checkWritten,
  type Drops,
  factsByKind,
  type Line,
  layoutBlocks,
  needsPick,
  noDrops,
  pickLines,
  pickRequest,
  pruneSheet,
  readPick,
  readWritten,
  sheetLinks,
  viewAsked,
  wantOf,
  writeLines,
  writeRequest,
} from "./sheet-rules.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SCOPES = new Set(["brain", "group", "thing", "batch"]);
const DAY_NOTE = {
  gone: "the scope is no longer in this Brain",
  newer: "an edition was written meanwhile",
  again: "an earlier take wrote it",
  frozen: "the drop is frozen",
  changed: "the facts changed while the calls ran; the next edition takes it",
} as const;

/** The drops, as words for the handover: only the ones that happened. */
export function dropsNote(d: Drops): string {
  const parts = (Object.keys(d) as (keyof Drops)[]).flatMap((k) =>
    d[k] > 0 ? [`${k} ${d[k]}`] : [],
  );
  return parts.length === 0 ? "" : `; dropped ${parts.join(", ")}`;
}

const minOf = (topic: ReportTopic, kind: string): number =>
  Math.max(
    topic.blocks.find((b) => b.kind === kind)?.min ?? 0,
    REPORT_BLOCK_MIN[kind as keyof typeof REPORT_BLOCK_MIN] ?? 0,
  );

export function sheetReport(
  data: Data,
  config: ReportConfig,
  topics: () => ReportTopic[] = loadReportTopics,
): Handler {
  return async (task, card, tools) => {
    if (!task.brainId) throw new Error("a reporter task needs a Brain");
    const brainId = task.brainId;
    const topicKey = task.input.topic;
    if (typeof topicKey !== "string") throw new Error("the task names no topic");
    const topic = topics().find((t) => t.key === topicKey);
    if (!topic) throw new Error(`unknown topic "${topicKey}"`);
    const scope = task.input.scope;
    if (typeof scope !== "string" || !SCOPES.has(scope)) throw new Error("the task names no scope");
    const batch = scope === "batch";
    const room = task.input.room === true;
    const served =
      topic.scopes.includes(scope as ReportTopic["scopes"][number]) ||
      (scope === "brain" && topic.scopes.includes("area"));
    if (!served) throw new Error(`topic ${topic.key} does not serve scope ${scope}`);
    if (room && scope !== "brain") throw new Error("only the whole Brain has a guest edition");
    if (room && !topic.shareable) throw new Error(`topic ${topic.key} has no guest edition`);

    let key: string;
    let edition = 0;
    if (batch) {
      const id = task.input.batch_id;
      if (typeof id !== "string" || !UUID.test(id))
        throw new Error("the task names no drop (input.batch_id)");
      key = id;
    } else {
      key = task.input.key as string;
      if (typeof key !== "string") throw new Error("the task names no key");
      const e = task.input.edition;
      if (typeof e !== "number" || !Number.isInteger(e) || e < 1)
        throw new Error("the task names no edition");
      edition = e;
    }
    const at: ScopeKey = {
      scope: (batch ? "brain" : scope) as ScopeKey["scope"],
      key: batch ? "" : key,
      ...(room ? { room: true } : {}),
    };
    const target = `report:${scope}:${key === "" ? "-" : key}${room ? ":room" : ""}:${topic.key}`;
    const nothing = async (handover: string) => {
      await data.reports.release(brainId, task.id);
      return { handover };
    };

    // ---- before anything is asked ----
    let hold = false;
    let previousAt: Date | null = null;
    if (batch) {
      const state = await data.review.taskState(brainId, key, task.id);
      if (!state.batch) throw new Error("there is no such drop in this Brain");
      if (state.mine) return { handover: "edition already written by an earlier take" };
      if (state.frozen) return nothing(`nothing written: ${DAY_NOTE.frozen}`);
      hold = state.hold;
    } else {
      const state = await data.reports.scopeState(brainId, at, task.id, topic.key);
      if (state.mine !== null) return { handover: state.mine };
      if (!state.exists) return nothing(DAY_NOTE.gone);
      if (state.newest >= edition) return nothing(DAY_NOTE.newer);
      hold = state.hold;
      previousAt = state.previousAt;
    }
    const level = hold || room ? 2 : 3;

    // ---- 1. gather (code) ----
    const material = await data.reports.gather(brainId, {
      topic,
      scope: scope as "brain" | "group" | "thing" | "batch",
      key: batch ? key : at.key,
      ...(room ? { room: true } : {}),
    });
    const pool = buildPool(material, topic, room);
    const isBatch = batch && material.batch !== null;
    if (!isBatch && pool.total === 0) return nothing("nothing to write yet");

    const drops = noDrops();
    let calls = 0;

    // ---- 2. pick (model) ----
    const tiles = isBatch ? [] : topic.figures;
    const want = isBatch ? { share: false, ranked: false, quote: false } : wantOf(topic);
    let pick = null as ReturnType<typeof readPick>;
    if (!isBatch && needsPick(topic, tiles) && pool.facts.length + pool.quotes.length > 0) {
      const { lines, given } = pickLines(pool, want);
      const fence = fenceFor(lines, newFence);
      const text = await askOnce(
        tools,
        card.instructions,
        pickRequest(topic, tiles, want, lines, fence),
        config.pickTokens,
        target,
        level,
      );
      calls += 1;
      pick =
        text === null
          ? null
          : readPick(
              text,
              given,
              tiles.map((t) => t.key),
            );
      if (pick === null) {
        await tools.step({
          kind: "note",
          verb: "skipped",
          state: "skipped",
          target,
          error:
            "the pick's answer was not in the fixed form; the tiles, the share, the table and the quote are left out",
        });
      } else {
        addDrops(drops, pick.drops);
      }
    }

    // ---- 3. check the pick, lay out the blocks (code) ----
    const checked = checkPick(pick?.pick ?? null, pool, tiles, {
      share: minOf(topic, "share"),
      ranked: minOf(topic, "ranked"),
    });
    addDrops(drops, checked.drops);
    let figures = checked.figures;
    let steps: { label: string; count: number }[] | undefined;
    const figureRefs = new Map<string, string>();
    for (const f of pick?.pick.figures ?? []) {
      if (f.ref !== null && checked.figures.find((x) => x.key === f.key)?.value != null)
        figureRefs.set(f.key, f.ref);
    }
    let shareOverride: ReturnType<typeof batchShare> | undefined;
    if (isBatch && material.batch) {
      const b = batchFigures(topic, material.batch);
      figures = b.figures;
      steps = b.steps;
      for (const f of figures) {
        if (f.value !== null) figureRefs.set(f.key, pool.refs.add(`${f.label}: ${f.value}`, []));
      }
      shareOverride = batchShare(material, pool, "Eklenen bilgi");
    }
    const { laid, dropped } = layoutBlocks(topic, capKeyOf(topic, scope), pool, checked, {
      ...(shareOverride !== undefined ? { shareOverride } : {}),
    });
    drops.blocks += dropped;
    if (laid.length === 0 && figures.every((f) => f.value === null))
      return nothing("nothing to show yet");

    // ---- 4. write (model), the headline retried once ----
    let byKind: ReturnType<typeof factsByKind> | null = null;
    let kindOfClaim: Awaited<ReturnType<Data["reports"]["sourceKinds"]>> = {};
    if (topic.style === "profil" && pool.facts.length > 0) {
      const claims = pool.facts.flatMap((r) => pool.refs.entries.get(r)?.claims ?? []);
      kindOfClaim = await data.reports.sourceKinds(brainId, claims);
      byKind = factsByKind(pool, kindOfClaim);
      if (Object.keys(byKind).length < 2) byKind = null;
    }
    const view = viewAsked(topic, room);
    let result: CheckedWrite | null = null;
    let retry: string | null = null;
    for (let attempt = 0; attempt < 2 && result === null; attempt++) {
      const w = { topic, pool, laid, figures, figureRefs, byKind, view, retry };
      const { lines, given } = writeLines(w);
      const fence = fenceFor(lines, newFence);
      const text = await askOnce(
        tools,
        card.instructions,
        writeRequest(w, lines, fence),
        config.writeTokens,
        target,
        level,
      );
      calls += 1;
      const read = text === null ? null : readWritten(text, laid.length);
      if (read === null) {
        retry = "the answer was not JSON of the fixed form";
        continue;
      }
      const cw = checkWritten(read, pool, given, topic, {
        readings: byKind !== null,
        view,
        kindOfClaim,
      });
      addDrops(drops, cw.drops);
      if ("ok" in cw.headline) result = cw;
      else retry = cw.headline.reason;
    }
    if (result === null || !("ok" in result.headline)) {
      await tools.step({
        kind: "note",
        verb: "skipped",
        state: "skipped",
        target,
        error: `no edition: the headline failed twice (${retry ?? "no reason"})`,
        message: { calls, ...drops },
      });
      return nothing(
        `no edition written: the headline failed twice (${retry ?? "no reason"})${dropsNote(drops)}`,
      );
    }

    // ---- 5. what code builds, the body, the check ----
    const changed: Line[] =
      batch || previousAt === null || room
        ? []
        : (
            await data.reports.changed(brainId, at, previousAt, {
              limit: config.changed,
              perRecord: config.changedPerFile,
              chars: config.lineChars,
            })
          ).map((l) => ({ text: l.text, claims: [l.id] }));
    const made = assemble({
      topic,
      headline: result.headline.ok,
      under: result.under,
      figures,
      readings: result.readings,
      laid,
      titles: result.titles,
      changed,
      ...(steps ? { steps } : {}),
      view: result.view,
      sources: material.sources.map((s) => ({ kind: s.kind, count: s.count })),
    });
    drops.blocks += made.dropped;
    if (made.blocks === 0 && figures.every((f) => f.value === null)) {
      return nothing(`nothing to show: no block kept its title${dropsNote(drops)}`);
    }
    const seen = [...pool.refs.allClaims(), ...changed.flatMap((l) => l.claims)];
    const body = made.body;
    const links = sheetLinks(seen, body);
    const counts = { calls, facts: pool.facts.length, ...drops };

    if (task.dryRun) {
      await tools.step({
        kind: "note",
        verb: "skipped",
        state: "skipped",
        target,
        error: `dry run: a sheet of ${made.blocks} blocks was not written`,
        message: counts,
      });
      return nothing(`dry run: ${made.blocks} blocks, nothing written`);
    }

    const rebuild = (live: ReadonlySet<string>) => pruneSheet(body, seen, live);
    const written = batch
      ? await data.review.write(brainId, {
          batchId: key,
          taskId: task.id,
          final: false,
          topic: topic.key,
          body,
          links,
          rebuild,
        })
      : await data.reports.write(brainId, {
          at,
          edition,
          taskId: task.id,
          topic: topic.key,
          body,
          links,
          rebuild,
        });
    if (written.kind === "skipped") {
      if (written.why === "again") return { handover: `nothing written: ${DAY_NOTE.again}` };
      return nothing(`nothing written: ${DAY_NOTE[written.why as keyof typeof DAY_NOTE]}`);
    }
    await tools.step({
      kind: "action",
      verb: "wrote",
      target: `report:${written.reportId}`,
      message: { ...counts, edition: written.edition },
    });
    return {
      handover: `edition ${written.edition} written (report ${written.reportId})${dropsNote(drops)}`,
    };
  };
}
