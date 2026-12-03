// The working sign reads only what the task reports. These rows are the Answerer's real verbs, in
// the order it writes them (services/access/src/work/answerer.ts), and the recorded mode's.

import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Step } from "./types.js";
import { foldLine, phaseOf, Working } from "./Working.js";

const step = (
  n: number,
  verb: string,
  target: string | null,
  state: Step["state"] = "ok",
): Step => ({
  n,
  verb,
  target,
  state,
  model: null,
  ms: 10,
  cost_usd: 0,
  error: null,
  at: "2026-12-03T09:00:00.000Z",
});

const ENGINE: [string, string][] = [
  ["asked", "question"],
  ["ran", "meaning:question"],
  ["sent", "passages"],
  ["asked", "question"],
  ["read", "answer"],
  ["timed", "answer"],
];
const engine = (k: number) => ENGINE.slice(0, k).map(([v, t], i) => step(i + 1, v, t));

describe("which step is lit comes from the real steps", () => {
  it("the Answerer: sort and search are Ara, the answer call is Oku and Yaz, the citation check is Denetle", () => {
    expect(phaseOf([]).on).toEqual([0]);
    expect(phaseOf(engine(1)).on).toEqual([0]);
    expect(phaseOf(engine(2)).on).toEqual([0]);
    expect(phaseOf(engine(3))).toMatchObject({ on: [1, 2], done: [0] });
    expect(phaseOf(engine(4))).toMatchObject({ on: [3], done: [0, 1, 2] });
    expect(phaseOf(engine(5))).toMatchObject({ on: [], done: [0, 1, 2, 3] });
    expect(phaseOf(engine(6)).sentence).toBe("Bitiriyor");
  });

  it("the recorded mode: found, read, checked", () => {
    expect(phaseOf([step(1, "found", "40 kaynak")])).toMatchObject({ on: [1, 2] });
    expect(phaseOf([step(1, "found", "x"), step(2, "read", "6 pasaj")]).on).toEqual([3]);
    expect(
      phaseOf([step(1, "found", "x"), step(2, "read", "6"), step(3, "checked", "2")]).on,
    ).toEqual([]);
  });

  it("a verb that says nothing about the step, or a step that did not end ok, moves nothing", () => {
    const quiet = [step(1, "skipped", "split", "skipped"), step(2, "flagged", null)];
    expect(phaseOf(quiet).on).toEqual([0]);
    expect(phaseOf([step(1, "sent", "passages", "failed")]).on).toEqual([0]);
  });

  it("folds to the steps that really ran, found or not", () => {
    const a = { found: true } as Parameters<typeof foldLine>[0];
    expect(foldLine(a, engine(6), "6,8")).toBe("4 adımda buldu · 6,8 sn");
    expect(foldLine({ ...a, found: false }, engine(3), "4,5")).toBe("1 adımda baktı · 4,5 sn");
    expect(foldLine(a, [], "")).toBe("Buldu");
  });
});

describe("the sign", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("lights the current step names and has seven points", () => {
    const { container, getByText } = render(<Working steps={engine(3)} />);
    expect(container.querySelectorAll("circle")).toHaveLength(7);
    expect(getByText("Oku").getAttribute("data-on")).toBe("true");
    expect(getByText("Yaz").getAttribute("data-on")).toBe("true");
    expect(getByText("Ara").className).toContain("text-grey-6");
    expect(getByText("Denetle").getAttribute("data-on")).toBeNull();
  });

  it("stands still under prefers-reduced-motion: a still frame, no timer", () => {
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("reduce") }));
    const interval = vi.spyOn(globalThis, "setInterval");
    const { container } = render(<Working steps={engine(4)} />);
    expect(interval).not.toHaveBeenCalled();
    // Denetle's still frame: the kept points linked, all firm.
    expect(container.querySelectorAll("line").length).toBeGreaterThan(0);
    interval.mockRestore();
  });
});
