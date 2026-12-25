// Which claims of a case count (src/customer/current.ts). Pure. A later claim takes the place of an earlier one when it
// holds, not when it is handed in.

import { describe, expect, it } from "vitest";
import { lostGround, placesOf } from "../../src/customer/current.js";

const [first, second, third] = [
  "2026-12-25T08:00:00.1+00:00",
  "2026-12-26T08:00:00+00:00",
  "2026-12-27T08:00:00+00:00",
];
type Verdict = "holds" | "does_not_hold" | "cannot_open" | null;
const c = (id: string, at: string, verdict: Verdict = null, more: object = {}) => ({
  ...{ id, question: "owner", at, verdict, mark: "sourced", who: "agent:researcher", value: null },
  ...more,
});
const tie = (from_claim: string, to_claim: string, kind = "corrects") => ({
  ...{ from_claim, to_claim, kind },
});
const places = (claims: ReturnType<typeof c>[], ties: ReturnType<typeof tie>[] = []) =>
  Object.fromEntries(placesOf(claims, ties, [first, second, third]));

describe("a later claim takes the place of an earlier one", () => {
  it.each<[Verdict, string]>([
    ["holds", "gone"],
    ["does_not_hold", "stands"],
    ["cannot_open", "in_doubt"],
    [null, "in_doubt"],
  ])("a correction the checker said %s to leaves the old one: %s", (verdict, place) => {
    const claims = [c("a", first, "holds"), c("b", first), c("x", second, verdict)];
    // A correction takes the place of one claim, a second look that of every earlier answer to its question.
    expect(places(claims, [tie("x", "a")])).toEqual({ a: place, b: "stands", x: "stands" });
    expect(places(claims)).toEqual({ a: place, b: place, x: "stands" });
    expect(places(claims, [tie("x", "a", "confirms")]).a).toBe(place);
  });

  it("one that holds is enough, and all of them have to fall before the old one stands again", () => {
    const look = (x: Verdict, y: Verdict) =>
      places([c("a", first), c("x", second, x), c("y", second, y)]).a;
    expect(look("does_not_hold", "holds")).toBe("gone");
    expect(look("does_not_hold", null)).toBe("in_doubt");
    expect(look("does_not_hold", "does_not_hold")).toBe("stands");
  });

  it("a correction of a correction reaches the first one too", () => {
    const chain = (x: Verdict, y: Verdict) =>
      places([c("a", first), c("x", second, x), c("y", third, y)], [tie("x", "a"), tie("y", "x")]);
    expect(chain("does_not_hold", "holds")).toMatchObject({ a: "gone", x: "gone", y: "stands" });
    expect(chain("holds", "does_not_hold")).toMatchObject({ a: "gone", x: "stands" });
    expect(chain("does_not_hold", "does_not_hold")).toMatchObject({ a: "stands", x: "stands" });
  });

  it("not knowing takes no place: a look that found nothing, or a person who doesn't know", () => {
    const unknown = c("x", second, null, { mark: "unknown" });
    expect(places([c("a", first, "holds"), unknown]).a).toBe("stands");
    const told = c("p", first, null, { who: "theirs:1", value: "yes" });
    const doesNotKnow = c("q", second, null, { who: "theirs:2", value: "unknown" });
    expect(places([told, doesNotKnow]).p).toBe("stands");
    // What was learned after the look that found nothing still counts.
    const learned = c("y", third, "holds");
    expect(places([c("a", first), unknown, learned], [tie("y", "x")]).a).toBe("gone");
  });

  it("one run is one look, however often it hands in: only a correction takes a place, and any answer that of an unknown", () => {
    const [mine, other] = [{ run: "r1" }, { run: "r2" }];
    const claims = [c("a", first, "holds", mine), c("x", second, "holds", mine)];
    expect(places(claims).a).toBe("stands");
    expect(places(claims, [tie("x", "a")]).a).toBe("gone");
    expect(places([c("a", first, "holds", mine), c("x", second, "holds", other)]).a).toBe("gone");
    expect(places([c("a", first, "holds"), c("x", second, "holds")]).a).toBe("gone");
    const notFound = c("a", first, null, { ...mine, mark: "unknown" });
    expect(places([notFound, c("x", second, "holds", mine)]).a).toBe("gone");
  });

  it("a person's word needs no check, and no agent takes its place", () => {
    const one = c("p", first, null, { who: "theirs:1", value: "yes" });
    expect(places([one, c("q", second, null, { who: "ours:2", value: "no" })]).p).toBe("gone");
    expect(places([one, c("x", second, "holds")]).p).toBe("stands");
  });
});

describe("what rests on other claims", () => {
  const on = (...pairs: [string, string][]) => pairs.map(([from, to]) => tie(from, to, "rests_on"));
  const lost = (
    changed: Record<string, object>,
    ties = on(["line", "guess"], ["guess", "fact"], ["other", "far"]),
  ) => {
    const claims = ["fact", "guess", "line", "far", "other"].map((id) => ({
      ...c(id, first, "holds", { question: id, erased: false, ...changed[id] }),
      erased: "erased" in (changed[id] ?? {}),
    }));
    return [...lostGround(claims, ties, placesOf(claims, [], [first]))].toSorted();
  };

  it("loses its ground when anything below it goes, however many steps down", () => {
    expect(lost({})).toEqual([]);
    expect(lost({ fact: { verdict: "does_not_hold" } })).toEqual(["guess", "line"]);
    expect(lost({ guess: { verdict: "does_not_hold" } })).toEqual(["line"]);
    expect(lost({ fact: { erased: true } })).toEqual(["guess", "line"]);
    // It was in the case, and an erase of everything took it.
    expect(lost({}, on(["line", "guess"], ["guess", "nobody"]))).toEqual(["guess", "line"]);
  });

  it("loses it when nobody saw that one below holds: its page didn't open, or no one has checked it", () => {
    expect(lost({ fact: { verdict: "cannot_open" } })).toEqual(["guess", "line"]);
    expect(lost({ fact: { verdict: null } })).toEqual(["guess", "line"]);
    // A guess, what nobody found and a person's word are taken without a check, here as right under a line.
    expect(lost({ guess: { verdict: null, mark: "guess" } })).toEqual([]);
    expect(lost({ fact: { verdict: null, mark: "unknown" } })).toEqual([]);
    expect(lost({ fact: { verdict: null, who: "theirs:1" } })).toEqual([]);
  });

  it("loses it when a later claim took, or may take, the place of one below", () => {
    const claims = [
      { ...c("a", first, "holds"), erased: false },
      { ...c("x", second), erased: false },
      ...["guess", "line"].map((id) => ({
        ...c(id, first, "holds", { question: id }),
        erased: false,
      })),
    ];
    const ties = on(["line", "guess"], ["guess", "a"]);
    const of = (verdict: Verdict) => {
      const now = claims.map((k) => (k.id === "x" ? { ...k, verdict } : k));
      return lostGround(now, ties, placesOf(now, [], [first, second])).size;
    };
    expect([of(null), of("holds"), of("does_not_hold")]).toEqual([2, 2, 0]);
  });

  it("two that rest on each other end the walk", () => {
    expect(lost({}, on(["line", "guess"], ["guess", "line"]))).toEqual([]);
    const fell = { fact: { verdict: "does_not_hold" } };
    const round = on(["line", "guess"], ["guess", "line"], ["guess", "fact"]);
    expect(lost(fell, round)).toEqual(["guess", "line"]);
  });
});
