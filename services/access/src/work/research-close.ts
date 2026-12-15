// The close of a research round (brief W6, part A; docs/contracts/worker.md, the research-close row). Handler name
// "research-close", card workers/research-close.yaml. Queued by code when a round's root ends done (data/close.ts,
// queueClose), one task a round, outside the round's cap.
//
// Each take goes on from the first thing not done, read from its own steps:
//   state  the Brain and the root. An archived Brain or one that is not a company's: nothing is closed.
//   wait   while the root or any task of its round is open, and fewer than wait_max_minutes have passed: later.
//   card   one CLOSE call fills the card's found fields and picks the pack; code keeps what its facts hold
//          (close-rules.ts) and writes card, pack and step in one piece of work ("wrote close card").
//   groups the Brain's untyped things that share a hint become proposals for a person ("ran close groups").
//   report (W6B) the next whole-Brain edition is asked of the reporter ("queued close report"), unless the Brain
//          holds fewer than report_min_facts live facts.
//   wait   while a try of that edition is open and fewer than report_wait_minutes have passed: later. Every try ended
//          and fewer than report_tries made: the next try is asked (no second step), later.
//   grade  the edition is graded against this card's rubric ("queued close grade"). An ordinary edition is frozen when
//          written (B6B), so it needs no approval.
// Facts, the Brain's name and the card's values reach the model only between the fence lines. Steps, input and
// handover hold ids and numbers only.

import { companyCard } from "@hq/contracts";
import {
  CLOSE_CARD_TARGET,
  CLOSE_GRADE_TARGET,
  CLOSE_GROUPS_TARGET,
  CLOSE_REPORT_TARGET,
  CLOSE_ROOM_ITEM_TARGET,
  CLOSE_ROOM_REPORT_TARGET,
  CLOSE_ROOM_TARGET,
  CLOSE_WORKER,
} from "../data/close.js";
import type { Data } from "../data/index.js";
import type { NewStep } from "../data/money.js";
import { askOnce } from "./batch-report.js";
import type { CloseConfig } from "./close-config.js";
import {
  AGAIN,
  closeFacts,
  closeHandover,
  closeLevel,
  closeRequest,
  mergeFound,
  readClose,
} from "./close-rules.js";
import { newFence } from "./grader-rules.js";
import type { Handler, HandlerResult } from "./run.js";
import { givenSite } from "./site-rules.js";
import { readSorterConfig, type SorterConfig } from "./sorter-config.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const OPEN = new Set(["queued", "running", "waiting"]);
const CALL_TARGET = "close:card";

const counted = (message: unknown, key: string): number => {
  const v = (message as Record<string, unknown> | null)?.[key];
  return typeof v === "number" ? v : 0;
};

export function researchClose(
  data: Data,
  config: CloseConfig,
  guardedAreas: SorterConfig["guardedAreas"] = readSorterConfig().guardedAreas,
): Handler {
  // The money and people areas of every kind of Brain, as "kind:code" (line E3): the room mark skips them unless confirmed.
  const guarded = Object.entries(guardedAreas).flatMap(([kind, a]) =>
    [...a.money, ...a.people].map((code) => `${kind}:${code}`),
  );
  return async (task, card, tools): Promise<HandlerResult> => {
    if (task.dryRun) return { handover: "A dry run: nothing was closed." };
    if (!task.brainId) throw new Error("a close needs a Brain");
    const brainId = task.brainId;
    const rootId = task.input.round_task_id;
    if (typeof rootId !== "string" || !UUID.test(rootId)) {
      throw new Error("the task names no round (input.round_task_id)");
    }

    const state = await data.close.state(brainId, rootId, task.id);
    if (state.brain?.life === "paused") {
      // 0037: a paused Brain's close waits for the resume; the loop takes it again only then.
      return { handover: "the Brain is paused", later: { seconds: config.waitSeconds } };
    }
    if (!state.brain || state.brain.life !== "active" || state.brain.kind !== "company") {
      return { handover: "the Brain is archived or not a company Brain; nothing was closed" };
    }
    if (state.root === null) throw new Error("the round's root is not in this Brain");

    // Wait for the round to come to rest: its running readers go on to their end, and the card should see their facts.
    const busy = OPEN.has(state.root) || state.open > 0;
    const since = state.madeAt ? tools.now().getTime() - state.madeAt.getTime() : 0;
    if (busy && since < config.waitMaxMinutes * 60_000) {
      return {
        handover: "waiting for the round to come to rest",
        later: { seconds: config.waitSeconds },
      };
    }
    // A root that threw or was stopped after it queued the close (research-plan.ts, done()) did not end done: the
    // close closes only a round that ended done (brief W6, Question 10). A root still open past the wait goes on.
    if (state.root !== "done" && !OPEN.has(state.root)) {
      return { handover: "the round did not end done; nothing was closed" };
    }

    const steps = await tools.stepsBefore();
    const has = (verb: string, target: string) =>
      steps.find((s) => s.verb === verb && s.target === target) ?? null;
    let fields = 0;
    let packSet = false;

    // ---------- the card and the pack: one call ----------
    const wrote = has("wrote", CLOSE_CARD_TARGET);
    if (wrote) {
      fields = counted(wrote.message, "fields");
      packSet = (wrote.message as { pack_set?: unknown } | null)?.pack_set === true;
    } else if (!has("skipped", CLOSE_CARD_TARGET)) {
      const rows = await data.close.sample(brainId, {
        perArea: config.factsPerArea,
        areas: config.areas,
      });
      if (rows.length < config.cardMinFacts) {
        await tools.step({
          kind: "note",
          verb: "skipped",
          state: "skipped",
          target: CLOSE_CARD_TARGET,
          message: { facts: rows.length },
        });
      } else {
        const packs = await data.close.packs();
        const brain = await data.brainForRound(brainId);
        const stored = companyCard.safeParse(brain?.card ?? null);
        const storedCard = stored.success ? stored.data : null;
        const sources = await data.close.sources(
          brainId,
          rows.flatMap((r) => (r.record_id === null ? [] : [r.record_id])),
        );
        const confirmed = await data.close.confirmed(
          brainId,
          rows.map((r) => r.id),
        );
        const facts = closeFacts(
          rows,
          config.factChars,
          sources,
          givenSite(storedCard, config),
          new Set(confirmed),
          brain?.since ?? null,
        );
        const request = closeRequest({
          brainName: brain?.name ?? "",
          card: storedCard,
          facts,
          packs,
          config,
          draw: newFence,
        });
        const level = closeLevel(facts, storedCard);
        const names = packs.map((p) => p.pack);
        const ask = async (content: string) => {
          const text = await askOnce(
            tools,
            card.instructions,
            content,
            config.maxTokens,
            CALL_TARGET,
            level,
          );
          return text === null ? null : readClose(text, facts, names, config, storedCard);
        };
        const kept = (await ask(request)) ?? (await ask(`${request}\n\n${AGAIN}`));
        if (kept === null) {
          await tools.step({
            kind: "note",
            verb: "skipped",
            state: "skipped",
            target: CLOSE_CARD_TARGET,
            reason: "bad_reply",
            message: { facts: facts.length },
          });
        } else {
          const step: NewStep = {
            taskId: task.id,
            worker: CLOSE_WORKER,
            workerVersion: card.version,
            kind: "action",
            verb: "wrote",
            target: CLOSE_CARD_TARGET,
            state: "ok",
            model: null,
            tokensIn: null,
            tokensOut: null,
            tokensCacheRead: null,
            tokensCacheWrite: null,
            tokensCacheWrite1h: null,
            costUsd: "0",
            ms: null,
            error: null,
            message: null,
            at: tools.now(),
          };
          const written = await data.close.writeCard(
            brainId,
            { taskId: task.id, attempts: task.attempts },
            kept,
            (stored) => mergeFound(stored, kept, config.tagsMax),
            step,
          );
          if (written === null)
            throw new Error("the task is no longer this runner's: no card was written");
          if (written.kind === "written") {
            fields = written.fields;
            packSet = written.packSet;
          } else {
            const again = (await tools.stepsBefore()).find(
              (s) => s.verb === "wrote" && s.target === CLOSE_CARD_TARGET,
            );
            fields = counted(again?.message ?? null, "fields");
            packSet = (again?.message as { pack_set?: unknown } | null)?.pack_set === true;
          }
        }
      }
    }

    // ---------- groups: proposals for a person ----------
    let proposed = 0;
    const ran = has("ran", CLOSE_GROUPS_TARGET);
    if (ran) proposed = counted(ran.message, "proposed");
    else {
      if (tools.search.groupProposals) {
        proposed = (
          await data.proposeGroups(brainId, {
            taskId: task.id,
            worker: CLOSE_WORKER,
            attempts: task.attempts,
          })
        ).length;
      }
      await tools.step({
        kind: "note",
        verb: "ran",
        target: CLOSE_GROUPS_TARGET,
        message: { proposed },
      });
    }

    // ---------- W6B: the next whole-Brain edition, then its grade ----------
    const action = (verb: string, target: string): NewStep => ({
      taskId: task.id,
      worker: CLOSE_WORKER,
      workerVersion: card.version,
      kind: "action",
      verb,
      target,
      state: "ok",
      model: null,
      tokensIn: null,
      tokensOut: null,
      tokensCacheRead: null,
      tokensCacheWrite: null,
      tokensCacheWrite1h: null,
      costUsd: "0",
      ms: null,
      error: null,
      message: null,
      at: tools.now(),
    });
    const lost = (what: string) =>
      new Error(`the task is no longer this runner's: ${what} was not queued`);
    const report = { edition: 0, asked: false, graded: false };
    const pack = packSet ? "set" : state.brain.pack !== null ? "kept" : "none";
    const end = () => ({ handover: closeHandover(fields, pack, proposed, report) });

    /**
     * W6 need 6 (data.md rule 5): the room-safe facts are marked for the room, the reporter is asked for the room
     * edition (room = true, written from those facts only, never frozen by its writer), and once it is written the
     * draft Brain's approval waits in Bekleyen (kind approve, payload report_id). Null: done (or skipped); else wait.
     */
    const roomPart = async (): Promise<HandlerResult | null> => {
      const by = { taskId: task.id, attempts: task.attempts };
      if (has("wrote", CLOSE_ROOM_ITEM_TARGET) || has("skipped", CLOSE_ROOM_REPORT_TARGET))
        return null;
      const marked = has("marked", CLOSE_ROOM_TARGET);
      let roomFacts = counted(marked?.message ?? null, "room");
      if (!marked) {
        const done = await data.close.markRoom(
          brainId,
          by,
          action("marked", CLOSE_ROOM_TARGET),
          guarded,
        );
        if (done === null) throw lost("the room mark");
        roomFacts = done.room;
      }
      const roomAsked = has("queued", CLOSE_ROOM_REPORT_TARGET);
      let roomEdition = counted(roomAsked?.message ?? null, "edition");
      if (!roomAsked) {
        if (roomFacts < config.reportMinFacts) {
          await tools.step({
            kind: "note",
            verb: "skipped",
            state: "skipped",
            target: CLOSE_ROOM_REPORT_TARGET,
            message: { facts: roomFacts },
          });
          return null;
        }
        const made = await data.close.queueReport(
          brainId,
          by,
          { rootId, tries: config.reportTries, room: true },
          action("queued", CLOSE_ROOM_REPORT_TARGET),
        );
        if (made === null) throw lost("the room edition");
        roomEdition = made.edition;
      }
      const written = await data.close.edition(brainId, roomEdition, config.reportTries, true);
      if (written.kind !== "written") {
        const askedAt = roomAsked?.at.getTime() ?? tools.now().getTime();
        const waiting = tools.now().getTime() - askedAt < config.reportWaitMinutes * 60_000;
        if (written.kind === "open" && waiting) {
          return {
            handover: "waiting for the room edition",
            later: { seconds: config.waitSeconds },
          };
        }
        if (waiting) {
          const again = await data.close.askReportAgain(brainId, by, {
            rootId,
            edition: roomEdition,
            tries: config.reportTries,
            room: true,
          });
          if (again === null) throw lost("the next try of the room edition");
          if (again.created) {
            return {
              handover: "waiting for the room edition",
              later: { seconds: config.waitSeconds },
            };
          }
        }
        await tools.step({
          kind: "note",
          verb: "skipped",
          state: "skipped",
          target: CLOSE_ROOM_REPORT_TARGET,
          message: { edition: roomEdition },
        });
        return null;
      }
      const item = await data.close.writeRoomItem(
        brainId,
        by,
        { reportId: written.reportId, closeTaskId: task.id },
        action("wrote", CLOSE_ROOM_ITEM_TARGET),
      );
      if (item === null) throw lost("the approval item");
      return null;
    };

    // The ordinary edition and its grade. Null: done with it (written, graded or skipped); else wait and come again.
    const ordinary = async (): Promise<HandlerResult | null> => {
      const graded = has("queued", CLOSE_GRADE_TARGET);
      const asked = has("queued", CLOSE_REPORT_TARGET);
      if (asked) {
        report.edition = counted(asked.message, "edition");
        report.asked = true;
      }
      if (graded) {
        report.graded = true;
        return null;
      }
      if (has("skipped", CLOSE_REPORT_TARGET)) return null;

      if (!asked) {
        const facts = await data.close.liveFacts(brainId);
        if (facts < config.reportMinFacts) {
          await tools.step({
            kind: "note",
            verb: "skipped",
            state: "skipped",
            target: CLOSE_REPORT_TARGET,
            message: { facts },
          });
          return null;
        }
        const made = await data.close.queueReport(
          brainId,
          { taskId: task.id, attempts: task.attempts },
          { rootId, tries: config.reportTries },
          action("queued", CLOSE_REPORT_TARGET),
        );
        if (made === null) throw lost("the edition");
        report.edition = made.edition;
        report.asked = true;
      }

      const edition = await data.close.edition(brainId, report.edition, config.reportTries);
      if (edition.kind !== "written") {
        const askedAt = asked?.at.getTime() ?? tools.now().getTime();
        const waited = tools.now().getTime() - askedAt;
        const waiting = waited < config.reportWaitMinutes * 60_000;
        if (edition.kind === "open" && waiting) {
          return { handover: "waiting for the edition", later: { seconds: config.waitSeconds } };
        }
        if (waiting) {
          // Every try ended and none wrote the edition: the next try while report_tries are left. No second step.
          const again = await data.close.askReportAgain(
            brainId,
            { taskId: task.id, attempts: task.attempts },
            { rootId, edition: report.edition, tries: config.reportTries },
          );
          if (again === null) throw lost("the next try");
          if (again.created) {
            return { handover: "waiting for the edition", later: { seconds: config.waitSeconds } };
          }
        }
        await tools.step({
          kind: "note",
          verb: "skipped",
          state: "skipped",
          target: CLOSE_REPORT_TARGET,
          message: { edition: report.edition },
        });
        return null;
      }

      const grade = await data.close.queueGrade(
        brainId,
        { taskId: task.id, attempts: task.attempts },
        { closeTaskId: task.id, cardN: card.version, reportId: edition.reportId },
        action("queued", CLOSE_GRADE_TARGET),
      );
      if (grade === null) throw lost("the grade");
      report.graded = true;
      return null;
    };
    const first = await ordinary();
    if (first !== null) return first;

    // ---------- W6 need 6: the room, its edition and the draft Brain's approval ----------
    const room = await roomPart();
    return room ?? end();
  };
}
