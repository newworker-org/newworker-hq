// A gate that has nothing to measure still stands there, and a view that can't be had costs no paid run.

import { expect, it } from "vitest";
import { converse, type Runner, type Talking } from "../../src/case-run/loop.js";
import { gateDue } from "../../src/case-run/steps.js";
import { defaultGates } from "../../src/customer/work/gates.js";
import type { RunCase, StepSaid } from "../../src/data/customer/index.js";

const step = (n: number, part: StepSaid["part"], more: object = {}): StepSaid => ({
  ...{ n, part, talk: 1, kind: "hand_in", state: "ok", pageId: null, at: "2026-12-26T10:00:00Z" },
  ...{ message: { done: true }, ...more },
});

it("the gate of the evidence is due also when nothing was found to check", () => {
  const limits = { line: 65, lookups: { quick: 1, standard: 1, deep: 1 } };
  const team = { limits, gates: defaultGates({ limits } as never) };
  const c = { version: { team }, passed: ["quick", "coverage"] } as unknown as RunCase;
  const steps = [step(1, "door"), step(2, "quick"), step(3, "gather")];
  const due = gateDue("file", c, steps, { do: "talk", part: "write", talk: 2 });
  expect(due?.gate.key).toBe("evidence");
});

const talkOf = (part: Talking["part"], stop: string) => {
  const steps: StepSaid[] = [];
  const ended: unknown[] = [];
  const db = {
    moneyOf: () => ({}),
    stepsSaid: async () => [...steps],
    addStep: async (_: unknown, s: object) => steps.push(step(steps.length + 1, part, s)),
    endRun: async (_: unknown, end: unknown) => ended.push(end),
  };
  const never = new AbortController().signal;
  const model = { ask: async () => ({ ok: true, message: { stop_reason: stop, content: [] } }) };
  const r = {
    db,
    modelOf: () => model,
    config: { turnsOverLookups: 30 },
    stops: never,
    cut: never,
  };
  const work = { tool: { name: "hand_in" }, take: async () => ({ said: {} }), still: () => "" };
  const t = {
    ...{ run: { id: "r" }, part, talk: 1, who: "agent:x", model: "m", effort: "low", web: null },
    ...{ lookups: 0, work, order: () => ({ system: "s", text: "t", knows: [] }) },
  };
  return { steps, ended, run: () => converse(r as unknown as Runner, t as unknown as Talking) };
};

it.each(["sceptic", "ideas", "attack"] as const)(
  "a refusal leaves %s out and the run goes on",
  async (part) => {
    const t = talkOf(part, "refusal");
    expect(await t.run()).toBe("done");
    expect(t.ended).toEqual([]);
    expect(t.steps.at(-1)).toMatchObject({
      kind: "note",
      state: "skipped",
      message: { done: true },
    });
  },
);

it("a refusal of the checker still ends the run", async () => {
  const t = talkOf("check", "refusal");
  expect(await t.run()).toBe("left");
  expect(t.ended).toEqual([{ state: "failed", reason: "declined" }]);
});
