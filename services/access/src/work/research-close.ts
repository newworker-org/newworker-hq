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
// Facts, the Brain's name and the card's values reach the model only between the fence lines. Steps, input and
// handover hold ids and numbers only.

import { companyCard } from "@hq/contracts";
import { CLOSE_CARD_TARGET, CLOSE_GROUPS_TARGET, CLOSE_WORKER } from "../data/close.js";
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

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const OPEN = new Set(["queued", "running", "waiting"]);
const CALL_TARGET = "close:card";

const counted = (message: unknown, key: string): number => {
  const v = (message as Record<string, unknown> | null)?.[key];
  return typeof v === "number" ? v : 0;
};

export function researchClose(data: Data, config: CloseConfig): Handler {
  return async (task, card, tools): Promise<HandlerResult> => {
    if (task.dryRun) return { handover: "A dry run: nothing was closed." };
    if (!task.brainId) throw new Error("a close needs a Brain");
    const brainId = task.brainId;
    const rootId = task.input.round_task_id;
    if (typeof rootId !== "string" || !UUID.test(rootId)) {
      throw new Error("the task names no round (input.round_task_id)");
    }

    const state = await data.close.state(brainId, rootId, task.id);
    if (!state.brain || state.brain.state === "archived" || state.brain.kind !== "company") {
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
        const facts = closeFacts(rows, config.factChars);
        const storedCard = stored.success ? stored.data : null;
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

    return { handover: closeHandover(fields, packSet, proposed) };
  };
}
