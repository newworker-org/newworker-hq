// The clock of useWait: it re-renders at the first moment the answer can change (A3B, finding 1).

import { liveStep } from "@hq/contracts";
import { act, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as sample from "../test/fixtures.js";
import type { LiveStep } from "./liveFeed.js";
import { useWait } from "./wait.js";

const T0 = new Date(2026, 10, 27, 14, 0, 0).getTime();
const at = (ms: number) => new Date(T0 + ms).toISOString();
const state: { steps: LiveStep[]; failed: unknown } = { steps: [], failed: null };
vi.mock("./liveFeed.js", () => ({ useLiveState: () => state }));

function Square() {
  const { running, reason } = useWait();
  return <i data-testid="sq" className={running ? "live-blink" : ""} data-reason={reason ?? ""} />;
}

afterEach(() => vi.useRealTimers());

describe("useWait's clock", () => {
  it("a note newer than the last working step does not keep the blink going past 15 s", () => {
    vi.useFakeTimers({ now: T0 + 10_000 });
    const worked = liveStep.parse({ ...sample.step(1), at: at(0) });
    const noted = liveStep.parse({
      ...sample.step(2),
      kind: "note",
      verb: "skipped",
      state: "skipped",
      target: null,
      reason: "model_down",
      at: at(10_000),
      error: "waiting: no model key",
    });
    state.steps = [noted, worked];
    const { container } = render(<Square />);
    const sq = () => container.querySelector("i") as HTMLElement;
    expect(sq().className).toContain("live-blink");
    act(() => {
      vi.advanceTimersByTime(6_000); // 16 s after the working step
    });
    expect(sq().className).not.toContain("live-blink");
    expect(sq().dataset.reason).toBe("model_down");
  });

  it("the reason goes ten minutes after its note, not after a later step", () => {
    vi.useFakeTimers({ now: T0 + 1_000 });
    const noted = liveStep.parse({
      ...sample.step(2),
      kind: "note",
      verb: "skipped",
      state: "skipped",
      target: null,
      reason: "cap",
      at: at(0),
      error: "waiting: the run's cap is reached",
    });
    const later = liveStep.parse({ ...sample.step(3), kind: "tool", at: at(500) });
    state.steps = [later, noted];
    const { container } = render(<Square />);
    const sq = () => container.querySelector("i") as HTMLElement;
    expect(sq().dataset.reason).toBe("cap");
    act(() => {
      vi.advanceTimersByTime(10 * 60_000);
    });
    expect(sq().dataset.reason).toBe("");
  });
});
