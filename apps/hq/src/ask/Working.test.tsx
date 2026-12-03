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

  it("a cut answer asked once more is written again: never Denetle while it is rewritten", () => {
    const cut = (n: number, again: boolean): Step => ({
      ...step(n, "failed", "question", "failed"),
      error: `cut at its cap: 8000 output tokens${again ? "; asking once more with a cap of 16000" : ""}`,
    });
    const head = engine(4); // sort, search, sent, the answer call (its reply came back cut)
    const rewriting = phaseOf([...head, cut(5, true)]);
    expect(rewriting.on).toEqual([1, 2]);
    expect(rewriting.on).not.toContain(3);
    expect(rewriting.sentence).toBe("Cevap yarıda kesildi, yeniden yazıyor");
    // The second call answers whole: now it is checked.
    expect(phaseOf([...head, cut(5, true), step(6, "asked", "question")]).on).toEqual([3]);
    // Cut twice: nothing is checked, the task ends.
    const twice = phaseOf([...head, cut(5, true), step(6, "asked", "question"), cut(7, false)]);
    expect(twice).toMatchObject({ on: [], sentence: "Bitiriyor" });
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
    // Oku and Yaz are one model call: one step, one name, lit once.
    expect(getByText("Oku ve yaz").getAttribute("data-on")).toBe("true");
    expect(container.textContent).not.toMatch(/·\s*Oku\s*·|·\s*Yaz\s*·/);
    expect(getByText("Ara").className).toContain("text-grey-6");
    expect(getByText("Denetle").getAttribute("data-on")).toBeNull();
  });

  it("on a phone the step names are left out, so they never wrap under the sentence", () => {
    const { getByText } = render(<Working steps={engine(3)} />);
    expect(getByText("Ara").closest("span.ml-auto")?.className).toContain("max-[640px]:hidden");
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
