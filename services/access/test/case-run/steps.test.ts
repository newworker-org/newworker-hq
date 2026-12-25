// What a run does next (src/case-run/steps.ts). Pure: it is worked out from the case and the steps so far, each time new.

import { describe, expect, it } from "vitest";
import { whatNext } from "../../src/case-run/steps.js";
import { claim, DOOR, did, guess, line, runCase, SITE, steps } from "./sample-run.js";

const next = (
  c: Parameters<typeof runCase>[0],
  done: Parameters<typeof steps>,
  goal: "card" | "file" = "file",
) => whatNext(goal, runCase(c), steps(...done), 3);
const NEW = { state: "new", kind: "new" } as const;
const held = (no: number) => claim(no, { verdict: "holds" });
const fell = (no: number) => claim(no, { verdict: "does_not_hold", saw: "Sayfada yok." });
const GATHERED = [DOOR, ...did("gather", 1)];

describe("the order of a run", () => {
  it("begins at the door", () => {
    expect(next(NEW, [])).toEqual({ do: "door" });
  });
  it("looks quickly at a new case, and goes straight to work on one that is in work", () => {
    expect(next(NEW, [DOOR])).toEqual({ do: "talk", part: "quick", talk: 1 });
    expect(next({}, [DOOR])).toEqual({ do: "talk", part: "gather", talk: 1 });
  });
  it("of the quick look alone ends after it, wherever the case went", () => {
    const quick = [DOOR, ...did("quick", 1)];
    expect(next({}, [DOOR], "card")).toEqual({ do: "talk", part: "quick", talk: 1 });
    expect(next({ state: "later", kind: "resting" }, quick, "card")).toEqual({ do: "finish" });
  });
  it("goes on after the quick look in the same talk", () => {
    expect(next({}, [DOOR, ...did("quick", 1)])).toEqual({ do: "talk", part: "gather", talk: 1 });
  });
  it("stops after a quick look that is under the line, or that needs an answer first", () => {
    const quick = [DOOR, ...did("quick", 1)];
    const at = (state: string, kind: "resting" | "waiting", asks: string | null) =>
      next({ state, kind, asks }, quick);
    const stopped = (reason: string, detail?: string) => ({
      do: "end",
      end: { state: "stopped", reason, ...(detail ? { detail } : {}) },
    });
    expect(at("later", "resting", null)).toEqual(stopped("below_line"));
    expect(at("need_answer", "waiting", "our_share")).toEqual(stopped("below_line", "one_answer"));
    expect(at("need_answer", "waiting", "never_contact")).toEqual(stopped("rule", "never_contact"));
  });
  it("takes up a talk where it was left, with the claims it is about", () => {
    const order = { part: "check", talk: 2, kind: "order", message: { about: [4, 5] } } as const;
    expect(next({ claims: [claim(4), claim(5), claim(6)] }, [...GATHERED, order])).toEqual({
      ...{ do: "talk", part: "check", talk: 2, about: [4, 5] },
    });
  });
});

describe("the check", () => {
  it("gives each group of claims a talk of its own, the claims of one page together", () => {
    const at = (no: number, page: string) => claim(no, { address: `${SITE}/${page}` });
    const claims = [at(1, "a"), at(2, "b"), at(3, "a#page=2"), at(4, "b"), at(5, "c")];
    // Two of page a, a file whose second page one of them names. The two of page b are one too many for three, and page c fits.
    expect(next({ claims }, GATHERED)).toEqual({
      ...{ do: "talk", part: "check", talk: 2, about: [1, 3, 5] },
    });
    const looked = claims.map((c) => ([1, 3, 5].includes(c.no) ? { ...c, verdict: "holds" } : c));
    expect(next({ claims: looked }, [...GATHERED, ...did("check", 2, [1, 3, 5])])).toEqual({
      ...{ do: "talk", part: "check", talk: 3, about: [2, 4] },
    });
  });
  it("leaves out what no checker can open or what doesn't count any more", () => {
    const claims = [
      claim(1, { mark: "unknown", address: null }),
      claim(2, { who: "theirs:1" }),
      claim(3, { erased: true }),
      claim(4, { place: "gone" }),
      claim(5, { question: "reading_idea" }),
      guess(6, []),
      guess(7, [2], { grounded: false }),
      claim(8),
    ];
    expect(next({ claims }, GATHERED)).toMatchObject({ about: [8] });
  });
  it("looks at a conclusion when what it rests on was checked, and once", () => {
    const claims = [held(1), guess(2, [1])];
    expect(next({ claims }, GATHERED)).toMatchObject({ part: "check", about: [2] });
    // The checker left it out. It gives no point, so nobody asks for it again.
    expect(next({ claims }, [...GATHERED, ...did("check", 2, [2])])).toMatchObject({
      part: "write",
    });
  });
});

describe("the repair", () => {
  const CHECKED = [...GATHERED, ...did("check", 2, [1, 2])];
  it("comes once, in the researcher's own talk, when a claim fell", () => {
    expect(next({ claims: [held(1), fell(2)] }, CHECKED)).toEqual({
      ...{ do: "talk", part: "repair", talk: 1 },
    });
    const repaired = [...CHECKED, ...did("repair", 1)];
    expect(next({ claims: [held(1), fell(2)] }, repaired)).toMatchObject({ part: "write" });
    expect(next({ claims: [held(1), fell(2), claim(3)] }, repaired)).toEqual({
      ...{ do: "talk", part: "recheck", talk: 3, about: [3] },
    });
  });
  it("is for a page the checker could not open only when an answer stands on it", () => {
    const claims = [held(1), claim(2, { verdict: "cannot_open", saw: "Açılmadı." })];
    const answers = (on: number[]) => [
      { kind: "signal", key: "steady", said: "full", claims: on } as const,
    ];
    expect(next({ claims, answers: answers([1]) }, CHECKED)).toMatchObject({ part: "write" });
    expect(next({ claims, answers: answers([2]) }, CHECKED)).toMatchObject({ part: "repair" });
  });
  it("is not made for a claim another one took the place of", () => {
    const claims = [held(1), { ...fell(2), place: "gone" as const }];
    expect(next({ claims }, CHECKED)).toMatchObject({ part: "write" });
  });
});

describe("the end", () => {
  it("is the writer's talk, the last one, then the run finishes", () => {
    const before = [...GATHERED, ...did("check", 2, [1])];
    expect(next({ claims: [held(1)] }, before)).toEqual({ do: "talk", part: "write", talk: 3 });
    expect(next({ claims: [held(1)] }, [...before, ...did("write", 3)])).toEqual({ do: "finish" });
  });
  const WRITTEN = [...GATHERED, ...did("check", 2, [1]), ...did("write", 3)];
  it("comes after the checker looked at the writer's lines, all of them in one talk", () => {
    const claims = [held(1), line(2, [1]), line(3, [1]), line(4, [1]), line(5, [1])];
    const about = [2, 3, 4, 5];
    expect(next({ claims }, WRITTEN)).toEqual({ do: "talk", part: "recheck", talk: 4, about });
    // Left out by the checker or not: nobody is asked for a line a second time.
    const looked = [...WRITTEN, ...did("recheck", 4, about)];
    expect(next({ claims }, looked)).toEqual({ do: "finish" });
  });
  it("sends no line back to the writer, and none to the checker that counts no more", () => {
    const at = (more: Parameters<typeof line>[2]) => ({ claims: [held(1), line(2, [1], more)] });
    const looked = [...WRITTEN, ...did("recheck", 4, [2])];
    expect(next(at({ verdict: "does_not_hold" }), looked)).toEqual({ do: "finish" });
    expect(next(at({ erased: true }), WRITTEN)).toEqual({ do: "finish" });
    expect(next(at({ grounded: false }), WRITTEN)).toEqual({ do: "finish" });
    // It was written before this run, and this run's writer says nothing in its place.
    expect(next(at({ mine: false }), WRITTEN)).toEqual({ do: "finish" });
  });
  it("comes without a writer's talk where the team has no writer", () => {
    const c = runCase({ claims: [held(1)] });
    c.version.team.agents = c.version.team.agents.filter((a) => a.job !== "case_write");
    expect(whatNext("file", c, steps(...GATHERED), 3)).toEqual({ do: "finish" });
  });
});
