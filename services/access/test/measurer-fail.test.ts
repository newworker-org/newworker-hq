// Review R2, finding 8: a measure item whose model call failed is never a measurement with a fallback in it.

import { describe, expect, it } from "vitest";
import type { Answer, Fault } from "../src/model/index.js";
import { measurer, newPlan } from "../src/work/measurer.js";
import type { LoopTask, Tools } from "../src/work/run.js";

const ITEM = "00000000-0000-4000-8000-000000000a01";

function failing(fault: Fault) {
  const steps: unknown[] = [];
  const tools = {
    ask: async (): Promise<Answer> =>
      ({ ok: false, why: "failed", reason: fault.message, step: {}, fault }) as unknown as Answer,
    step: async (input: unknown) => {
      steps.push(input);
      return {} as never;
    },
  } as unknown as Tools;
  return { tools, steps };
}

async function runResort(fault: Fault) {
  const plan = newPlan("Örnek");
  plan.jobs.set(ITEM, {
    kind: "resort",
    question: "Örnek soru?",
    passages: [],
    cutChars: 400,
  } as never);
  const { tools } = failing(fault);
  const task = { id: "t", input: { item: ITEM } } as unknown as LoopTask;
  const result = await measurer(plan)(task, { instructions: "" } as never, tools);
  return { plan, result };
}

const fault = (
  status: number | null,
  name: string,
  message: string,
  type: string | null = null,
) => ({
  status,
  type,
  code: null,
  name,
  message,
  under: null,
});

describe("the measurer when a call fails (R2 review 8)", () => {
  it("a failure that cannot pass ends the item failed, with no result", async () => {
    const { plan, result } = await runResort(
      fault(400, "BadRequestError", "400 invalid", "invalid_request_error"),
    );
    expect(result.failed?.reason).toBe("provider_refused");
    expect(plan.results.has(ITEM)).toBe(false);
  });

  it("a failure that can pass waits, with no result", async () => {
    const { plan, result } = await runResort(
      fault(529, "OverloadedError", "529 Overloaded", "overloaded_error"),
    );
    expect(result.later).toMatchObject({ wait: "model_down" });
    expect(result.failed).toBeUndefined();
    expect(plan.results.has(ITEM)).toBe(false);
  });
});
