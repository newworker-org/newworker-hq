// The trace in groups (T3): its steps by station, in the order each station first worked.

import type { traceStep } from "@hq/contracts";
import type { z } from "zod";

export type TraceStep = z.infer<typeof traceStep>;

export type Station = {
  station: string;
  steps: TraceStep[];
  /** The sum of the known times. */
  ms: number;
  /** Steps whose state is not ok. */
  stops: number;
  claims: number;
  /** The sum of what the steps cost, or null when any step's cost is not given. */
  cost: number | null;
};

export function stations(steps: readonly TraceStep[]): Station[] {
  const by = new Map<string, Station>();
  for (const step of steps) {
    let group = by.get(step.station);
    if (group === undefined) {
      group = { station: step.station, steps: [], ms: 0, stops: 0, claims: 0, cost: 0 };
      by.set(step.station, group);
    }
    group.steps.push(step);
    group.ms += step.ms ?? 0;
    if (step.state !== "ok") group.stops += 1;
    group.claims += step.claims;
    group.cost = group.cost === null || step.cost_usd === null ? null : group.cost + step.cost_usd;
  }
  return [...by.values()];
}

/** From the first step's moment to the last's, in ms. Zero with no steps. */
export function span(steps: readonly TraceStep[]): number {
  if (steps.length === 0) return 0;
  const times = steps.map((s) => Date.parse(s.at));
  return Math.max(...times) - Math.min(...times);
}

/** A uuid anywhere in the text: such a target is never shown. */
export function isRawId(text: string): boolean {
  return /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(text);
}
