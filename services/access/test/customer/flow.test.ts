// Which state follows from a score (src/customer/flow.ts). Pure. The team is the invented supplier team.

import { describe, expect, it } from "vitest";
import { cardEnds, type Now, nextState, ownerOf, plusDays } from "../../src/customer/flow.js";
import type { Scored } from "../../src/customer/score.js";
import { version } from "./sample.js";

const scored = (outcome: Scored["outcome"], more: Partial<Scored> = {}): Scored => ({
  answers: [],
  proven: 0,
  possible: 100,
  line: 60,
  outcome,
  asks: outcome === "one_answer" ? "our_share" : null,
  stop: outcome === "stopped" ? { rule: "bankrupt", claim: "a" } : null,
  test: false,
  ...more,
});
const now = (state: string, more: Partial<Now> = {}): Now => ({
  state,
  because: "opened",
  asks: null,
  stop: null,
  ...more,
});
const next = (
  stage: "card" | "file",
  s: Scored,
  from: Now,
  more: { mode?: string; unchecked?: number; newWork?: boolean; atWork?: boolean } = {},
) =>
  nextState({
    team: version().team,
    mode: more.mode ?? "list",
    stage,
    scored: s,
    now: from,
    unchecked: more.unchecked ?? 0,
    newWork: more.newWork ?? false,
    atWork: more.atWork ?? false,
  });

describe("where the quick score ends the work", () => {
  it("is what leads to no state in which somebody works, in this mode", () => {
    const { team } = version();
    expect(cardEnds(team, "list")).toEqual(["one_answer", "under_line"]);
    const one = team.flow.modes.one ?? {};
    team.flow.modes.one = { ...one, card: { one_answer: "reading", under_line: "reading" } };
    expect(cardEnds(team, "one")).toEqual([]);
    expect(cardEnds(team, "list")).toEqual(["one_answer", "under_line"]);
  });
});

describe("after the quick score", () => {
  it.each([
    ["passed", "reading"],
    ["one_answer", "need_answer"],
    ["under_line", "later"],
  ] as const)("%s leads to %s", (outcome, state) => {
    expect(next("card", scored(outcome), now("new"))).toEqual({
      move: { state, because: outcome, result: null, stop: null },
    });
  });

  it("a stop rule closes the case with the file's result, the rule and its claim", () => {
    expect(next("card", scored("stopped"), now("new"))).toEqual({
      move: {
        state: "closed",
        because: "stopped",
        result: "stopped",
        stop: { rule: "bankrupt", claim: "a" },
      },
    });
  });

  it("does not wait for the checker", () => {
    expect(next("card", scored("passed"), now("new"), { unchecked: 3 })).toMatchObject({
      move: { state: "reading" },
    });
  });
});

describe("while a run is still at work on the file", () => {
  it("no score moves the case but one that stops it", () => {
    const at = (s: Scored, stage: "card" | "file" = "file") =>
      next(stage, s, now("reading"), { atWork: true, newWork: true });
    for (const outcome of ["passed", "one_answer", "under_line"] as const)
      expect(at(scored(outcome))).toEqual({ stays: "at_work" });
    expect(at(scored("stopped"))).toMatchObject({ move: { state: "closed" } });
    // The quick look only asks whether the work goes on at all.
    expect(at(scored("under_line"), "card")).toMatchObject({ move: { state: "later" } });
  });
});

describe("after the finished file", () => {
  it("stays where it is until every claim behind the score is checked", () => {
    expect(next("file", scored("passed"), now("reading"), { unchecked: 1 })).toEqual({
      stays: "unchecked",
    });
    expect(next("file", scored("passed"), now("reading"))).toMatchObject({
      move: { state: "to_decide" },
    });
  });

  it("a mode may lead elsewhere, line by line", () => {
    expect(next("file", scored("under_line"), now("reading"))).toMatchObject({
      move: { state: "later" },
    });
    expect(next("file", scored("under_line"), now("reading"), { mode: "one" })).toMatchObject({
      move: { state: "to_decide", because: "under_line" },
    });
    expect(next("file", scored("one_answer"), now("reading"), { mode: "one" })).toMatchObject({
      move: { state: "need_answer" },
    });
  });
});

describe("a score never moves a case a person has in hand", () => {
  it.each(["to_decide", "with_supplier"])("%s stays", (state) => {
    expect(next("file", scored("under_line"), now(state))).toEqual({ stays: "in_hand" });
  });

  it("a case a person closed stays closed, a case a rule closed opens when the rule no longer holds", () => {
    expect(next("card", scored("passed"), now("closed", { because: "person" }))).toEqual({
      stays: "in_hand",
    });
    expect(next("card", scored("passed"), now("closed", { because: "stopped" }))).toMatchObject({
      move: { state: "reading" },
    });
  });
});

describe("the same place twice", () => {
  it("makes no new stay after a check or an answer", () => {
    expect(next("card", scored("under_line"), now("later", { because: "under_line" }))).toEqual({
      stays: "same",
    });
  });

  it("starts again after new work, so it gets a new day", () => {
    const from = now("later", { because: "under_line" });
    expect(next("card", scored("under_line"), from, { newWork: true })).toEqual({
      move: { state: "later", because: "under_line", result: null, stop: null },
    });
  });

  it("a stopped case names the claim that stands when the one before it fell", () => {
    const from = now("closed", { because: "stopped", stop: { rule: "bankrupt", claim: "a" } });
    expect(next("card", scored("stopped"), from)).toEqual({ stays: "same" });
    const stop = { rule: "bankrupt", claim: "b" };
    expect(next("card", scored("stopped", { stop }), from)).toMatchObject({
      move: { state: "closed", stop },
    });
  });

  it("but another question to the customer does", () => {
    const from = now("need_answer", { because: "one_answer", asks: "our_share" });
    expect(next("card", scored("one_answer"), from)).toEqual({ stays: "same" });
    expect(next("card", scored("one_answer", { asks: "bankrupt" }), from)).toMatchObject({
      move: { state: "need_answer" },
    });
  });
});

describe("who takes the next step", () => {
  const people = [
    { side: "ours", topic: "daily", who: "ours:1", deputy: null },
    { side: "theirs", topic: "direction", who: "theirs:2", deputy: "theirs:3" },
  ] as const;

  it("an agent, or the person who answers for the topic", () => {
    expect(ownerOf({ agent: "researcher" }, people)).toBe("agent:researcher");
    expect(ownerOf({ theirs: "direction" }, people)).toBe("theirs:2");
  });

  it("the deputy when the person is gone, and ours when nobody on their side answers for it", () => {
    const gone = people.map((p) => (p.topic === "direction" ? { ...p, who: null } : p));
    expect(ownerOf({ theirs: "direction" }, gone)).toBe("theirs:3");
    expect(ownerOf({ theirs: "daily" }, people)).toBe("ours:1");
    expect(ownerOf({ ours: "contract" }, people)).toBe("ours:1");
  });

  it("nobody at all is a fault, never a guess", () => {
    expect(() => ownerOf({ theirs: "daily" }, [])).toThrow(/daily/);
  });
});

describe("the day of the next step", () => {
  it("counts days over the end of a month and a year", () => {
    expect(plusDays("2026-12-25", 7)).toBe("2027-01-01");
    expect(plusDays("2026-12-25", 0)).toBe("2026-12-25");
  });
});
