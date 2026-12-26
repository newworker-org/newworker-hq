// One talk with one agent, from its order to the work it hands in.
//
// Each turn begins with the steps the database keeps (talk.ts), so this loop knows nothing that would be lost with the
// program: a run that goes on takes up its talk where the last whole step stands, and pays for no step twice. What a
// limit, a person or HQ's switch says is asked at every call, by the money wrapper and by every write.

import { type Customers, Refused, type RunEnd } from "../data/customer/index.js";
import { NOT_MINE, type RunPart, type RunStep, type StepSaid } from "../data/customer/runs.js";
import type { Model, ModelData } from "../model/index.js";
import { modelWaitSeconds } from "../work/fail.js";
import type { CaseRunConfig } from "./config.js";
import { type Call, readTalk, requestOf, type Said, type Talk } from "./talk.js";
import { siteTerms, TERMS_PART } from "./terms.js";
import { afterRefusal, type Next, type Speaker, type Tool, type Web, webTools } from "./tools.js";
import type { Work } from "./work.js";

/** What every talk of a runner shares. */
export type Runner = {
  db: Customers;
  /** The money wrapper with this program's provider, clock and log, for one talk's side of the money. */
  modelOf(data: ModelData, cut: AbortSignal): Model;
  config: CaseRunConfig;
  /** The program stops: no new step begins. A call on its way may end, because it is paid for either way. */
  stops: AbortSignal;
  /** The run was taken from it, or its time to stop is over: a call on its way is broken off and counts at its most. */
  cut: AbortSignal;
};
export type Talking = Speaker & {
  model: string;
  effort: CaseRunConfig["effort"]["gather"];
  /** The web, and how often this talk may search or open a page. Null: it has only what its order says. */
  web: Web | null;
  lookups: number;
  /** The site it is about: its terms are read before the talk begins. */
  about?: string | null;
  work: Work;
  /**
   * Written once, before the first call. "system" counts for the first order of a talk only. "knows": addresses the agent
   * may open from the start. "about": the claims of a check.
   */
  order(): { system: string; text: string; knows: readonly string[]; about?: readonly number[] };
};
/** "done": the work is in the case. "left": the run ended, waits, or belongs to somebody else. It was written down. */
export type TalkEnd = "done" | "left";

/** The talks beside the findings: worth no lost file. Each may ask its model so often, and then it is left out. */
const VIEWS = new Set<RunPart>(["sceptic", "ideas", "attack"]);
const VIEW_TURNS = 6;
const isGivenUp = (next: Exclude<Next, "on" | "left">, steps: readonly StepSaid[]) =>
  "fail" in next ||
  (next.tries !== undefined &&
    steps.length - steps.findLastIndex((s) => s.state === "ok") >= next.tries);

export async function converse(r: Runner, t: Talking): Promise<TalkEnd> {
  const { db, config, stops, cut } = r;
  const { run, part, talk: no, who, work } = t;
  const model = r.modelOf(db.moneyOf(run, { part, talk: no, who, model: t.model }), cut);
  const write = async (kind: RunStep["kind"], message: Said) => {
    await db.addStep(run, { part, talk: no, kind, who, message });
    return "on" as const;
  };
  const terms = t.web
    ? siteTerms({
        ...{ run, db, config, cut, web: t.web },
        model: r.modelOf(db.moneyOf(run, { ...TERMS_PART, model: config.terms.model }), cut),
      })
    : null;
  const tools: Record<string, Tool> = {
    ...(t.web && terms
      ? webTools({ ...t, ...r, web: t.web, model, terms, still: (talk) => work.still(talk) })
      : {}),
    hand_in: { tool: work.tool, run: handIn },
  };

  async function handIn(call: Call, talk: Talk): Promise<Next> {
    const { said, file } = await work.take(call.input, talk);
    const answer = (more: Said): Said => ({ tool: call.id, ...said, ...more });
    if (file === undefined) {
      const took = [...talk.took, ...(said.took === undefined ? [] : [said.took])];
      return write("hand_in", answer({ text: `${said.text}\n${work.still({ ...talk, took })}` }));
    }
    if (file === null) return write("hand_in", answer({ done: true }));
    const step: RunStep = { part, talk: no, kind: "hand_in", message: answer({ done: true }) };
    try {
      return (await db.handIn(run, file, step)) === null ? "left" : "on";
    } catch (cause) {
      if (!(cause instanceof Refused)) throw cause;
      if (talk.refused.includes("file")) return { fail: "refused_twice" };
      const text = ["The work was not taken:", ...cause.lines.map((l) => `- ${l}`)].join("\n");
      const refused = [...(said.refused ?? []), "file"];
      return write("hand_in", answer({ text, refused, failed: true }));
    }
  }

  async function ask(talk: Talk): Promise<Next> {
    const answer = await model.ask({
      task: { id: run.id, brainId: null, worker: who },
      ...requestOf(talk),
      ...{ maxTokens: talk.cut ? config.answerTokensCut : config.answerTokens, effort: t.effort },
      keep: (reply): Said => ({ reply: JSON.stringify(reply.content), stop: reply.stop_reason }),
    });
    if (!answer.ok) return afterRefusal(answer, cut);
    switch (answer.message.stop_reason) {
      case "tool_use":
      case "end_turn":
        return "on";
      case "max_tokens":
        return talk.cut ? { fail: "cut_twice" } : "on";
      case "refusal":
        return { fail: "declined" };
      default:
        return { fail: "stopped_short" };
    }
  }
  /** How it ends or waits, written on the run. A run that is not ours any more stays as it is. */
  async function over(next: Exclude<Next, "on">, steps: readonly StepSaid[]): Promise<TalkEnd> {
    // What only stands beside the findings never costs a paid run: it is left out, and a step says so.
    if (VIEWS.has(part) && next !== "left" && isGivenUp(next, steps)) {
      await db.addStep(run, {
        ...{ part, talk: no, kind: "note", state: "skipped", who },
        message: {
          done: true,
          no: "left_out",
          text: `Left out: ${"fail" in next ? next.fail : "no answer"}`,
        },
      });
      return "done";
    }
    if (next === "left") {
      // HQ's switch, or this program stops: another take goes on. One that has ended is not moved by this.
      await db.giveBackRun(run, { seconds: 0 });
    } else if ("wait" in next) {
      const before = steps.length - 1 - steps.findLastIndex((s) => s.state === "ok");
      if (next.tries !== undefined && before + 1 >= next.tries)
        await db.endRun(run, { state: "failed", reason: "broken", detail: "other" });
      else if (next.wait === null) await db.giveBackRun(run, { seconds: modelWaitSeconds(0) });
      else
        await db.waitRun(run, {
          ...{ reason: next.wait, seconds: modelWaitSeconds(before) },
          ...{ again: before > 0, hours: config.waitHours },
        });
    } else await db.endRun(run, endOf(next.fail));
    return "left";
  }

  let idle = 0;
  async function step(steps: readonly StepSaid[]): Promise<Next | "done"> {
    const mine = steps.filter((s) => s.talk === no);
    const talk = readTalk(mine);
    // A gate may send this part back once: then what was ordered before its note is done, and a new order is due.
    const back = steps.findLast((s) => (s.message as Said | null)?.again === part)?.n ?? 0;
    if (!mine.some((s) => s.kind === "order" && s.part === part && s.n > back)) {
      const next = t.about && terms ? await terms(t.about) : "on";
      if (next !== "on") return next;
      const { system, text, knows, about } = t.order();
      const first =
        talk.system === "" ? { system, tools: Object.values(tools).map((x) => x.tool) } : {};
      return write("order", {
        ...first,
        text,
        knows: Object.fromEntries(knows.map((a) => [a, a])),
        ...(about ? { about: [...about] } : {}),
      });
    }
    const [call] = talk.calls;
    if (call) {
      idle = 0;
      if (talk.done)
        return write("note", {
          ...{ tool: call.id, text: "The work is handed in already.", no: "handed_in" },
        });
      const tool = tools[call.name];
      if (tool) return tool.run(call, talk);
      return write("note", {
        tool: call.id,
        text: `There is no tool "${call.name}".`,
        ...{ no: "no_tool", failed: true },
      });
    }
    if (talk.done) return "done";
    if (talk.idle) {
      idle += 1;
      if (idle > 1) return { fail: "nothing_handed_in" };
      return write("note", {
        text: `Your work is not handed in yet. ${work.still(talk)} Hand in what you have with hand_in, and "done": true with the last piece.`,
        no: "idle",
      });
    }
    const most = VIEWS.has(part) ? VIEW_TURNS : t.lookups + config.turnsOverLookups;
    if (talk.turns >= most) return { fail: "too_many_turns" };
    return ask(talk);
  }

  for (;;) {
    const steps = await db.stepsSaid(run);
    let next: Next | "done";
    try {
      next = stops.aborted || cut.aborted ? "left" : await step(steps);
    } catch (cause) {
      if (!(cause instanceof Refused) || cause.lines[0] !== NOT_MINE) throw cause;
      return "left";
    }
    if (next === "done") return "done";
    if (next !== "on") return over(next, steps);
  }
}

function endOf(fail: string): RunEnd {
  if (fail === "declined" || fail === "refused_twice") return { state: "failed", reason: fail };
  return { state: "failed", reason: "broken", detail: fail };
}
