// How answers become points (src/customer/score.ts). Pure. The team is the invented supplier team: safe 60 (steady 40,
// half 20; backup_plant 20), urgency 40 (recent_change 25, half 10; our_share 15, which only the customer knows). Line 60.

import { describe, expect, it } from "vitest";
import type { VersionFile } from "../../src/customer/forms.js";
import type { Brand } from "../../src/customer/listed.js";
import { type ClaimFact, type Said, score } from "../../src/customer/score.js";
import { version } from "./sample.js";

const DAY = "2026-12-25";
const claim = (id: string, more: Partial<ClaimFact> = {}): ClaimFact => ({
  id,
  question: "trouble",
  mark: "sourced",
  event: null,
  happenedOn: null,
  readOn: DAY,
  who: "agent:researcher",
  test: false,
  erased: false,
  value: null,
  verdict: null,
  place: "stands",
  ...more,
});
const signal = (key: string, said: Said["said"], claims: string[] = []): Said => ({
  kind: "signal",
  key,
  said,
  claims,
  why: null,
});
const rule = (key: string, said: Said["said"], claims: string[] = []): Said => ({
  ...signal(key, said, claims),
  kind: "rule",
});
const run = (
  said: Said[],
  claims: ClaimFact[],
  more: { mode?: string; version?: VersionFile; brand?: Brand } = {},
) =>
  score({
    ...{ version: more.version ?? version(), mode: more.mode ?? "list", day: DAY, claims, said },
    ...{ brand: more.brand ?? { names: ["Örnek Ambalaj"], address: null }, versionDay: DAY },
  });
const lineOf = (s: ReturnType<typeof run>, key: string) => {
  const found = s.answers.find((a) => a.key === key);
  if (!found) throw new Error(`no line for ${key}`);
  return found;
};

describe("a signal's points", () => {
  it("full, half and none give the file's points, in both numbers", () => {
    const s = run(
      [
        signal("steady", "half", ["a"]),
        signal("backup_plant", "full", ["a"]),
        signal("recent_change", "none", ["a"]),
      ],
      [claim("a")],
    );
    expect(lineOf(s, "steady")).toMatchObject({ answer: "half", proven: 20, possible: 20 });
    expect(lineOf(s, "backup_plant")).toMatchObject({ answer: "full", proven: 20, possible: 20 });
    expect(lineOf(s, "recent_change")).toMatchObject({ answer: "none", proven: 0, possible: 0 });
  });

  it("unknown proves nothing and stays possible, and so does a signal nobody answered", () => {
    const s = run([signal("steady", "unknown", ["a"])], [claim("a", { mark: "unknown" })]);
    expect(lineOf(s, "steady")).toMatchObject({
      said: "unknown",
      heldBack: null,
      proven: 0,
      possible: 40,
    });
    expect(lineOf(s, "backup_plant")).toMatchObject({ said: "unknown", proven: 0, possible: 20 });
    expect([s.proven, s.possible]).toEqual([0, 100]);
  });

  it("the parts add up to the score", () => {
    const s = run(
      [signal("steady", "full", ["a"]), signal("backup_plant", "none", ["a"])],
      [claim("a")],
    );
    expect(s.proven).toBe(s.answers.reduce((n, a) => n + a.proven, 0));
    expect(s.possible).toBe(s.answers.reduce((n, a) => n + a.possible, 0));
    expect([s.proven, s.possible, s.line]).toEqual([40, 80, 60]);
  });

  it("every signal of the file has one line, in the file's order", () => {
    expect(
      run([], [])
        .answers.filter((a) => a.kind === "signal")
        .map((a) => [a.part, a.key]),
    ).toEqual([
      ["safe", "steady"],
      ["safe", "backup_plant"],
      ["urgency", "recent_change"],
      ["urgency", "our_share"],
    ]);
  });
});

describe("an answer is held back to unknown", () => {
  const held = (claims: ClaimFact[], said: Said["said"] = "full", key = "steady") =>
    lineOf(
      run(
        [
          signal(
            key,
            said,
            claims.map((c) => c.id),
          ),
        ],
        claims,
      ),
      key,
    );

  it.each<[string, ClaimFact[], string]>([
    ["it names no claim", [], "no_claim"],
    ["its claims only say unknown", [claim("a", { mark: "unknown" })], "no_claim"],
    ["it rests on a guess", [claim("a", { mark: "guess" })], "guess"],
    [
      "it rests on a guess that held in its check",
      [claim("a", { mark: "guess", verdict: "holds" })],
      "guess",
    ],
    [
      "the checker says the claim does not hold",
      [claim("a", { verdict: "does_not_hold" })],
      "failed_check",
    ],
    [
      "one of two claims does not hold",
      [claim("a", { verdict: "holds" }), claim("b", { verdict: "does_not_hold" })],
      "failed_check",
    ],
    ["nobody could open the page again", [claim("a", { verdict: "cannot_open" })], "cannot_open"],
    ["it was read too long ago", [claim("a", { readOn: "2026-11-24" })], "too_old"],
    ["the claim's words were erased", [claim("a", { erased: true })], "no_claim"],
    ["a later claim took its place", [claim("a", { place: "gone" })], "replaced"],
    [
      "a later claim took the place of one of two",
      [claim("a", { verdict: "holds" }), claim("b", { place: "gone" })],
      "replaced",
    ],
  ])("when %s", (_, claims, why) => {
    expect(held(claims)).toMatchObject({
      said: "full",
      answer: "unknown",
      heldBack: why,
      proven: 0,
      possible: 40,
    });
  });

  it("a no is held back like a yes: none without a claim is unknown", () => {
    expect(held([], "none")).toMatchObject({
      answer: "unknown",
      heldBack: "no_claim",
      possible: 40,
    });
  });

  it("one claim that stands is enough beside a guess or a page that did not open", () => {
    const stands = claim("a", { verdict: "holds" });
    expect(held([stands, claim("b", { mark: "guess" })]).answer).toBe("full");
    expect(held([stands, claim("b", { verdict: "cannot_open" })]).answer).toBe("full");
  });

  it("the last day a page counts is the question's fresh days", () => {
    expect(held([claim("a", { readOn: "2026-11-25" })]).answer).toBe("full");
  });

  it("a question whose answer never gets old takes an old page", () => {
    const v = version();
    for (const q of v.team.questions) q.fresh_days = "always";
    const s = run([signal("steady", "full", ["a"])], [claim("a", { readOn: "2020-01-01" })], {
      version: v,
    });
    expect(lineOf(s, "steady").answer).toBe("full");
  });
});

describe("a signal about events counts only while the event is fresh", () => {
  const change = (more: Partial<ClaimFact>, said: Said["said"] = "full") =>
    lineOf(
      run([signal("recent_change", said, ["a"])], [claim("a", { question: "changed", ...more })]),
      "recent_change",
    );

  it.each([
    ["on its last fresh day", "price_rise", "2026-10-26", "full", null],
    ["one day later", "price_rise", "2026-10-25", "unknown", "too_old"],
    ["another kind stays fresh longer", "new_owner", "2026-10-25", "full", null],
    ["today", "price_rise", DAY, "full", null],
    ["tomorrow", "price_rise", "2026-12-26", "unknown", "not_yet"],
  ])("%s", (_, event, happenedOn, answer, heldBack) => {
    expect(change({ event, happenedOn })).toMatchObject({ answer, heldBack });
  });

  it("a claim without an event, or with one the signal does not take, proves no change", () => {
    expect(change({})).toMatchObject({ answer: "unknown", heldBack: "no_claim" });
    const v = version();
    for (const p of v.team.score)
      for (const s of p.signals) if (s.key === "recent_change") s.events = ["new_owner"];
    const s = run(
      [signal("recent_change", "full", ["a"])],
      [claim("a", { question: "changed", event: "price_rise", happenedOn: DAY })],
      { version: v },
    );
    expect(lineOf(s, "recent_change").answer).toBe("unknown");
  });

  it("no change is an answer that needs no event", () => {
    expect(change({}, "none")).toMatchObject({ answer: "none", heldBack: null, possible: 0 });
  });
});

describe("what a score leads to", () => {
  const fact = claim("a");
  const change = claim("e", { question: "changed", event: "price_rise", happenedOn: "2026-12-01" });

  it("at the line: passed", () => {
    const s = run([signal("steady", "full", ["a"]), signal("backup_plant", "full", ["a"])], [fact]);
    expect(s).toMatchObject({ proven: 60, outcome: "passed", asks: null });
  });

  it("one answer from the customer can bring it there: it asks for that one", () => {
    const s = run(
      [
        signal("steady", "half", ["a"]),
        signal("backup_plant", "none", ["a"]),
        signal("recent_change", "full", ["e"]),
      ],
      [fact, change],
    );
    expect(s).toMatchObject({ proven: 45, outcome: "one_answer", asks: "our_share" });
  });

  it("under the line, also when only our own search is the gap", () => {
    const s = run([signal("steady", "full", ["a"])], [fact]);
    expect(s).toMatchObject({ proven: 40, possible: 100, outcome: "under_line", asks: null });
  });

  it("of several open questions it asks the one with the most points", () => {
    const v = version();
    for (const p of v.team.score)
      for (const s of p.signals)
        if (s.key === "backup_plant") s.customer_question = "Kaç tesis var?";
    const s = run([signal("steady", "full", ["a"])], [fact], { version: v });
    expect(s).toMatchObject({ outcome: "one_answer", asks: "backup_plant" });
  });

  it("a customer who does not know is not asked again", () => {
    const s = run(
      [
        signal("steady", "half", ["a"]),
        signal("recent_change", "full", ["e"]),
        signal("our_share", "unknown", ["c"]),
      ],
      [fact, change, claim("c", { question: "our_share", who: "theirs:1" })],
    );
    expect(s).toMatchObject({ outcome: "under_line", asks: null });
  });
});

describe("a half where only a person knows the rest", () => {
  /** "steady" (half 20 of 40) and "recent_change" (half 10 of 25) get a question to the customer too. */
  const asking = version();
  for (const s of asking.team.score.flatMap((p) => p.signals))
    if (["steady", "recent_change"].includes(s.key)) s.customer_question = `Örnek soru ${s.key}?`;
  const claims = [claim("a")];
  const with_ = (said: Said[], more: ClaimFact[] = []) =>
    run(said, [...claims, ...more], { version: asking });

  it("an agent's half proves its points and leaves the rest open", () => {
    const s = with_([signal("steady", "half", ["a"])]);
    expect(lineOf(s, "steady")).toMatchObject({ answer: "half", proven: 20, possible: 40 });
    expect([s.proven, s.possible]).toEqual([20, 100]);
  });

  it("a person's half closes it, and so does an agent's full or none", () => {
    const told = claim("p", { who: "theirs:x", question: "steady", value: "half" });
    expect(lineOf(with_([signal("steady", "half", ["p"])], [told]), "steady")).toMatchObject({
      ...{ proven: 20, possible: 20 },
    });
    expect(lineOf(with_([signal("steady", "full", ["a"])]), "steady").possible).toBe(40);
    expect(lineOf(with_([signal("steady", "none", ["a"])]), "steady").possible).toBe(0);
  });

  it("asks for the one that can bring the most, while all of them together reach the line", () => {
    // 20 + 20 proven. Open: 20 of steady, 25 of recent_change, 15 of our_share.
    const s = with_([signal("steady", "half", ["a"]), signal("backup_plant", "full", ["a"])]);
    expect(s).toMatchObject({ proven: 40, outcome: "one_answer", asks: "recent_change" });
    // 20 proven, and 20 + 15 can still come: 55, under the line of 60.
    const short = with_([
      signal("steady", "half", ["a"]),
      signal("backup_plant", "none", ["a"]),
      signal("recent_change", "none", ["a"]),
    ]);
    expect(short).toMatchObject({ proven: 20, outcome: "under_line", asks: null });
  });

  it("a person who does not know leaves the half as it is, and is not asked again", () => {
    const none = claim("q", { who: "theirs:x", question: "steady", value: "unknown" });
    const said = [signal("steady", "half", ["a"])];
    const all = [
      ...[signal("backup_plant", "full", ["a"]), signal("recent_change", "none", ["a"])],
      signal("our_share", "none", ["a"]),
    ];
    expect(with_([...said, ...all]).asks).toBe("steady");
    const after = [...said, ...all, signal("steady", "unknown", ["q"])];
    expect(with_(after, [none])).toMatchObject({
      ...{ proven: 40, possible: 60, outcome: "under_line", asks: null },
    });
  });
});

describe("stop rules", () => {
  const all: Said[] = [signal("steady", "full", ["a"]), signal("backup_plant", "full", ["a"])];
  const broke = rule("bankrupt", "yes", ["a"]);

  it("a rule that says stop beats the points, and names its claim", () => {
    const s = run([...all, broke], [claim("a")], { mode: "list" });
    expect(s).toMatchObject({
      proven: 60,
      outcome: "stopped",
      stop: { rule: "bankrupt", claim: "a" },
    });
  });

  it("the same rule only asks in a mode that says so", () => {
    const s = run([...all, broke], [claim("a")], { mode: "one" });
    expect(s).toMatchObject({ outcome: "one_answer", asks: "bankrupt", stop: null });
  });

  it("a person's yes stops the case also where the rule asks, and a person's no lets it go on", () => {
    const theirs = claim("p", { question: "bankrupt", who: "theirs:1" });
    const yes = run([...all, rule("bankrupt", "yes", ["p"])], [claim("a"), theirs], {
      mode: "one",
    });
    expect(yes).toMatchObject({ outcome: "stopped", stop: { rule: "bankrupt", claim: "p" } });
    const no = run([...all, rule("bankrupt", "no", ["p"])], [claim("a"), theirs], { mode: "one" });
    expect(no.outcome).toBe("passed");
  });

  it("a rule never stops a case on a guess or a claim that failed its check", () => {
    for (const bad of [{ mark: "guess" }, { verdict: "does_not_hold" }] as Partial<ClaimFact>[]) {
      const s = run([...all, rule("bankrupt", "yes", ["b"])], [claim("a"), claim("b", bad)]);
      expect(s.outcome).toBe("passed");
      expect(lineOf(s, "bankrupt")).toMatchObject({ said: "yes", answer: "unknown", possible: 0 });
    }
  });

  it("a yes still stops the case while one sourced claim behind it stands, and names that one", () => {
    const two = [...all, rule("bankrupt", "yes", ["b", "c"])];
    const s = run(two, [claim("a"), claim("b", { verdict: "does_not_hold" }), claim("c")]);
    expect(s).toMatchObject({ outcome: "stopped", stop: { rule: "bankrupt", claim: "c" } });
    expect(lineOf(s, "bankrupt")).toMatchObject({ answer: "yes", heldBack: null });

    const none = run(two, [
      claim("a"),
      claim("b", { verdict: "does_not_hold" }),
      claim("c", { verdict: "does_not_hold" }),
    ]);
    expect(none).toMatchObject({ outcome: "passed", stop: null });
    expect(lineOf(none, "bankrupt")).toMatchObject({ answer: "unknown", heldBack: "failed_check" });
    const guess = run(two, [
      claim("a"),
      claim("b", { verdict: "does_not_hold" }),
      claim("c", { mark: "guess" }),
    ]);
    expect(lineOf(guess, "bankrupt")).toMatchObject({
      answer: "unknown",
      heldBack: "failed_check",
    });
  });

  it("a claim whose place a later one took holds no yes, and the yes stays on the other", () => {
    const old = claim("a", { place: "gone" });
    const s = run([rule("bankrupt", "yes", ["a"])], [old]);
    expect(lineOf(s, "bankrupt")).toMatchObject({ answer: "unknown", heldBack: "replaced" });
    expect(run([rule("bankrupt", "yes", ["a", "b"])], [old, claim("b")]).stop).toEqual({
      rule: "bankrupt",
      claim: "b",
    });
  });

  it("a no to a rule falls with one failed claim, like points do", () => {
    const s = run(
      [...all, rule("bankrupt", "no", ["b", "c"])],
      [claim("a"), claim("b", { verdict: "does_not_hold" }), claim("c")],
    );
    expect(lineOf(s, "bankrupt")).toMatchObject({ answer: "unknown", heldBack: "failed_check" });
  });

  it("a rule that is off, or has no word for this mode, has no line and stops nothing", () => {
    const off = run([...all, rule("too_small", "yes", ["a"])], [claim("a")]);
    expect(off.outcome).toBe("passed");
    expect(off.answers.some((a) => a.key === "too_small")).toBe(false);
    const elsewhere = run([...all, rule("nothing_new", "yes", ["a"])], [claim("a")], {
      mode: "list",
    });
    expect(elsewhere.outcome).toBe("passed");
    expect(elsewhere.answers.some((a) => a.key === "nothing_new")).toBe(false);
  });
});

describe("a stop rule that only warns", () => {
  const warns = (events?: string[]) => {
    const v = version();
    for (const r of v.team.stop_rules)
      if (r.key === "bankrupt") Object.assign(r, { events, modes: { ...r.modes, list: "warn" } });
    return v;
  };
  const high = [signal("steady", "full", ["a"]), signal("backup_plant", "full", ["a"])];
  const yes = rule("bankrupt", "yes", ["b"]);
  const owner = (more: Partial<ClaimFact> = {}) =>
    claim("b", { event: "new_owner", happenedOn: "2026-12-01", ...more });

  it("stops nothing, asks nobody and brings no points, and its yes stands there", () => {
    const s = run([...high, yes], [claim("a"), claim("b")], { version: warns() });
    expect(s).toMatchObject({ outcome: "passed", proven: 60, stop: null, asks: null });
    expect(lineOf(s, "bankrupt")).toMatchObject({ answer: "yes", proven: 0, possible: 0 });
    const low = run([yes], [claim("b")], { version: warns() });
    expect(low).toMatchObject({ outcome: "under_line", stop: null });
    expect(run([yes], [claim("b")]).outcome).toBe("stopped");
  });

  it("not even when a person says yes", () => {
    const s = run([...high, yes], [claim("a"), claim("b", { who: "theirs:x" })], {
      version: warns(),
    });
    expect(s).toMatchObject({ outcome: "passed", stop: null });
  });

  it("another rule that asks still asks", () => {
    const v = warns();
    for (const r of v.team.stop_rules) if (r.key === "nothing_new") r.modes = { list: "ask" };
    const s = run([...high, yes, rule("nothing_new", "yes", ["a"])], [claim("a"), claim("b")], {
      version: v,
    });
    expect(s).toMatchObject({ outcome: "one_answer", asks: "nothing_new" });
  });

  it("with events its yes needs one of them, on a day that still counts", () => {
    const answer = (c: ClaimFact, said = yes) =>
      lineOf(run([said], [c], { version: warns(["new_owner"]) }), "bankrupt");
    expect(answer(owner())).toMatchObject({ answer: "yes", heldBack: null });
    expect(answer(claim("b"))).toMatchObject({ answer: "unknown", heldBack: "no_claim" });
    expect(answer(owner({ event: "price_rise" }))).toMatchObject({ heldBack: "no_claim" });
    expect(answer(owner({ happenedOn: "2026-01-01" }))).toMatchObject({ heldBack: "too_old" });
    expect(answer(claim("b"), rule("bankrupt", "no", ["b"]))).toMatchObject({ answer: "no" });
  });
});

describe("a test answer", () => {
  it("marks the score it stands behind, and no other", () => {
    const tested = claim("t", { question: "our_share", who: "ours:1", test: true });
    expect(run([signal("our_share", "full", ["t"])], [tested]).test).toBe(true);
    expect(run([signal("steady", "full", ["a"])], [claim("a"), tested]).test).toBe(false);
  });
});

describe("which of the answers that were handed in counts", () => {
  const theirs = (id: string) => claim(id, { who: `theirs:${id}` });
  const points = (said: Said[], claims: ClaimFact[]) => {
    const { answer, proven, claims: on } = lineOf(run(said, claims), "steady");
    return [answer, proven, on.join()];
  };

  it("the agent's newest, for that signal alone", () => {
    const said = [
      ...[signal("steady", "half", ["a"]), signal("backup_plant", "full", ["a"])],
      signal("steady", "full", ["b"]),
    ];
    expect(points(said, [claim("a"), claim("b")])).toEqual(["full", 40, "b"]);
    expect(lineOf(run(said, [claim("a"), claim("b")]), "backup_plant").proven).toBe(20);
  });

  it("a person's, over every agent's, and the newest of them", () => {
    const [none, full] = [signal("steady", "none", ["p"]), signal("steady", "full", ["a"])];
    const claims = [claim("a"), theirs("p"), theirs("q")];
    expect(points([none, full], claims)).toEqual(["none", 0, "p"]);
    expect(points([full, none], claims)).toEqual(["none", 0, "p"]);
    expect(points([none, signal("steady", "half", ["q"])], claims)).toEqual(["half", 20, "q"]);
  });

  it("never “I don't know”, whoever said it and whichever came first", () => {
    const full = signal("steady", "full", ["a"]);
    const claims = [claim("a"), claim("u", { mark: "unknown" }), theirs("p"), theirs("q")];
    for (const id of ["p", "u"]) {
      const unknown = signal("steady", "unknown", [id]);
      expect(points([full, unknown], claims)).toEqual(["full", 40, "a"]);
      expect(points([unknown, full], claims)).toEqual(["full", 40, "a"]);
      expect(points([signal("steady", "half", ["q"]), unknown], claims)[0]).toBe("half");
    }
  });

  it("the one before it, with its points, when the newest falls in its check, and not while that is open", () => {
    const said = [signal("steady", "full", ["a"]), signal("steady", "none", ["x"])];
    const after = (verdict: ClaimFact["verdict"], place: ClaimFact["place"]) =>
      points(said, [claim("a", { place }), claim("x", { verdict })]);
    expect(after("does_not_hold", "stands")).toEqual(["full", 40, "a"]);
    expect(after(null, "in_doubt")).toEqual(["none", 0, "x"]);
    expect(after("cannot_open", "in_doubt")).toEqual(["unknown", 0, "x"]);
    expect(after("holds", "gone")).toEqual(["none", 0, "x"]);
  });

  it("when none of them stands, an agent's newer “unknown” says why it is open, not the old answer", () => {
    const old = signal("steady", "full", ["a"]);
    const open = signal("steady", "unknown", ["u"]);
    const claims = [claim("a", { place: "gone" }), claim("u", { mark: "unknown" }), theirs("p")];
    expect(points([old, open], claims)).toEqual(["unknown", 0, "u"]);
    // What a person doesn't know says nothing about the question itself.
    expect(points([old, open, signal("steady", "unknown", ["p"])], claims)[2]).toBe("u");
    expect(points([signal("steady", "unknown", ["p"])], claims)).toEqual(["unknown", 0, "p"]);
  });
});

describe("a stop rule somebody proved", () => {
  const strong = [signal("steady", "full", ["a"]), signal("backup_plant", "full", ["a"])];
  const yes = rule("bankrupt", "yes", ["b"]);
  const doesNotKnow = rule("bankrupt", "unknown", ["p"]);
  const claims = [claim("a"), claim("b", { verdict: "holds" }), claim("p", { who: "theirs:1" })];

  it("waits on when the person who was asked doesn't know, whichever came first", () => {
    for (const said of [
      [yes, doesNotKnow],
      [doesNotKnow, yes],
    ]) {
      const s = run([...strong, ...said], claims, { mode: "one" });
      expect(s).toMatchObject({ proven: 60, outcome: "one_answer", asks: "bankrupt" });
      expect(lineOf(s, "bankrupt")).toMatchObject({ answer: "yes", claims: ["b"] });
      expect(run([...strong, ...said], claims).stop).toEqual({ rule: "bankrupt", claim: "b" });
    }
    // Somebody else knows.
    const no = [...strong, yes, doesNotKnow, rule("bankrupt", "no", ["q"])];
    const s = run(no, [...claims, claim("q", { who: "theirs:2" })], { mode: "one" });
    expect(s.outcome).toBe("passed");
  });

  it("is lifted by an agent's no only once that no holds in its check", () => {
    const said = [...strong, yes, rule("bankrupt", "no", ["x"])];
    const after = (verdict: ClaimFact["verdict"], place: ClaimFact["place"]) =>
      run(said, [...[claim("a"), claim("b", { verdict: "holds", place }), claim("x", { verdict })]])
        .outcome;
    expect(after(null, "in_doubt")).toBe("stopped");
    expect(after("cannot_open", "in_doubt")).toBe("stopped");
    expect(after("does_not_hold", "stands")).toBe("stopped");
    expect(after("holds", "gone")).toBe("passed");
  });

  it("counts while a correction of its claim is open, and is gone when that holds", () => {
    const after = (place: ClaimFact["place"]) =>
      run([...strong, yes], [claim("a"), claim("b", { place })]);
    expect(after("in_doubt").outcome).toBe("stopped");
    expect(after("gone").outcome).toBe("passed");
    // Points are not on the safe side while that is open: they bring none.
    const open = run([signal("steady", "full", ["a"])], [claim("a", { place: "in_doubt" })]);
    expect(lineOf(open, "steady")).toMatchObject({ answer: "unknown", heldBack: "replaced" });
  });
});

describe("a stop rule that code answers from the customer's list", () => {
  // The invented profile has one name on it: Örnek Teneke.
  const KEY = "never_contact";
  const brand = (...names: string[]) => ({ brand: { names, address: null } });
  const person = claim("p", { question: KEY, who: "theirs:x" });

  it("not on it: a plain no without a claim, whatever an agent said before", () => {
    const s = run([rule(KEY, "yes", ["a"])], [claim("a")]);
    expect(lineOf(s, KEY)).toMatchObject({ said: "no", answer: "no", heldBack: null, claims: [] });
    expect(lineOf(s, KEY).why).toMatch(/25\.12\.2026.*bu ad yok/);
    expect(s.outcome).toBe("under_line");
  });

  it("the same name stops the case, and the stop stands on no claim", () => {
    const s = run([], [], brand("Örnek Teneke"));
    expect(lineOf(s, KEY)).toMatchObject({ answer: "yes" });
    expect(s).toMatchObject({ outcome: "stopped", stop: { rule: KEY, claim: null } });
  });

  it("the list is the customer's own word: where it stops, an answer about this one case does not lift it", () => {
    const s = run([rule(KEY, "no", ["p"])], [person], brand("Örnek Teneke"));
    expect(s.outcome).toBe("stopped");
  });

  it("where the rule only asks, the same name asks, and a person's no lets it go on", () => {
    const one = { mode: "one", ...brand("Örnek Teneke") };
    expect(run([], [], one)).toMatchObject({ outcome: "one_answer", asks: KEY });
    const s = run([rule(KEY, "no", ["p"])], [person], one);
    expect(s.outcome).toBe("under_line");
    expect(lineOf(s, KEY)).toMatchObject({ answer: "no", claims: ["p"] });
  });

  it("a similar name asks a person, also where the rule would stop", () => {
    const near = brand("Örnek Teneke Sanayi A.Ş.");
    const asked = brand("Örnek Teneke");
    const s = run([], [], near);
    expect(s).toMatchObject({ outcome: "one_answer", asks: KEY, stop: null });
    expect(lineOf(s, KEY)).toMatchObject({ said: "unknown", answer: "unknown" });
    expect(lineOf(s, KEY).why).toContain("Örnek Teneke");
    expect(run([rule(KEY, "no", ["p"])], [person], near).outcome).toBe("under_line");
    expect(run([rule(KEY, "yes", ["p"])], [person], near)).toMatchObject({
      outcome: "stopped",
      stop: { rule: KEY, claim: "p" },
    });
    // They do not know either: that opens nothing. The case waits for somebody who does, and says which name it is.
    for (const brand of [near, { mode: "one", ...asked }]) {
      const unknown = run([rule(KEY, "unknown", ["p"])], [person], brand);
      expect(unknown).toMatchObject({ outcome: "one_answer", asks: KEY });
      expect(lineOf(unknown, KEY).why).toContain("Örnek Teneke");
    }
  });

  it("another rule that stops comes before the question about a similar name", () => {
    const s = run(
      [rule("bankrupt", "yes", ["a"])],
      [claim("a")],
      brand("Örnek Teneke Sanayi A.Ş."),
    );
    expect(s).toMatchObject({ outcome: "stopped", stop: { rule: "bankrupt", claim: "a" } });
  });

  it("the names research found count too: the values of the questions the rule names", () => {
    const owner = (more: Partial<ClaimFact> = {}) =>
      run([], [claim("a", { question: "owner", value: "Örnek Teneke", ...more })]);
    expect(owner().stop).toEqual({ rule: KEY, claim: null });
    expect(owner({ question: "changed" }).stop).toBeNull();
    expect(owner({ verdict: "does_not_hold" }).stop).toBeNull();
    expect(owner({ place: "gone" })).toMatchObject({ stop: null, asks: null });
    // While its correction is open, both names are looked for.
    expect(owner({ place: "in_doubt" }).stop).toEqual({ rule: KEY, claim: null });
    // A guess is no name to stop on, but enough to ask.
    expect(owner({ mark: "guess" })).toMatchObject({ outcome: "one_answer", asks: KEY });
  });
});

describe("an answer that falls with another", () => {
  // The change brings its 25 points only while the supplier's price is still open, and somebody of theirs knows that.
  const falls = () => {
    const v = version();
    for (const s of v.team.score.flatMap((p) => p.signals))
      if (s.key === "recent_change") s.falls_with = "our_share";
    return v;
  };
  const rise = (id: string, more: Partial<ClaimFact> = {}) =>
    claim(id, { question: "changed", event: "price_rise", happenedOn: "2026-12-01", ...more });
  const theirs = (value: Said["said"]) =>
    claim("told", { question: "our_share", who: "theirs:a-person", value });
  const after = (
    about: string[],
    value: Said["said"],
    claims: ClaimFact[],
    ...later: Said[]
  ): ReturnType<typeof run> =>
    run(
      [
        signal("recent_change", "full", ["a"]),
        signal("our_share", "unknown", about),
        signal("our_share", value, ["told"]),
        ...later,
      ],
      [rise("a"), theirs(value), ...claims],
      { version: falls() },
    );
  const change = (s: ReturnType<typeof run>) => {
    const { answer, heldBack, proven, possible } = lineOf(s, "recent_change");
    return { answer, heldBack, proven, possible };
  };
  const STANDS = { answer: "full", heldBack: null, proven: 25, possible: 25 };
  const FELL = { answer: "unknown", heldBack: "fell_with", proven: 0, possible: 25 };

  it("a person's none takes it along, when both speak of the same event", () => {
    const s = after(["a"], "none", []);
    expect(change(s)).toEqual(FELL);
    expect(lineOf(s, "recent_change")).toMatchObject({ said: "full", claims: ["a"] });
    expect(lineOf(s, "our_share")).toMatchObject({ answer: "none", proven: 0, possible: 0 });
  });

  it("any other answer of theirs leaves it", () => {
    expect(change(after(["a"], "full", []))).toEqual(STANDS);
    expect(change(after(["a"], "unknown", []))).toEqual(STANDS);
  });

  it("a none about another event leaves it", () => {
    const other = rise("b", { event: "new_owner", happenedOn: "2026-12-10" });
    expect(change(after(["b"], "none", [other]))).toEqual(STANDS);
    // The same kind of event on another day is another one, and an answer that names no event speaks of none.
    expect(change(after(["b"], "none", [rise("b", { happenedOn: "2026-12-10" })]))).toEqual(STANDS);
    expect(change(after(["b"], "none", [claim("b")]))).toEqual(STANDS);
    expect(change(after([], "none", []))).toEqual(STANDS);
  });

  it("the same event from another page, or with its day put right, is the same", () => {
    expect(change(after(["b"], "none", [rise("b")]))).toEqual(FELL);
    const wrongDay = rise("b", { happenedOn: "2026-11-28", place: "gone" });
    const right = run(
      [
        signal("our_share", "unknown", ["b"]),
        signal("our_share", "none", ["told"]),
        signal("recent_change", "full", ["a"]),
      ],
      [wrongDay, theirs("none"), rise("a", { corrects: ["b"] })],
      { version: falls() },
    );
    expect(change(right)).toEqual(FELL);
  });

  it("an agent answers again with another event, and that one counts. Code picks none itself", () => {
    const owner = rise("b", { event: "new_owner", happenedOn: "2026-12-10" });
    expect(change(after(["a"], "none", [owner]))).toEqual(FELL);
    expect(change(after(["a"], "none", [owner], signal("recent_change", "half", ["b"])))).toEqual({
      ...{ answer: "half", heldBack: null, proven: 10, possible: 10 },
    });
    // With the same event again nothing changes, and what an agent later says about the other question takes nothing back.
    expect(change(after(["a"], "none", [], signal("recent_change", "full", ["a"])))).toEqual(FELL);
    expect(change(after(["a"], "none", [owner], signal("our_share", "unknown", ["b"])))).toEqual(
      FELL,
    );
  });

  it("an agent's none takes it along too, while its page holds", () => {
    const shown = (verdict: ClaimFact["verdict"]) =>
      run(
        [signal("recent_change", "full", ["a"]), signal("our_share", "none", ["a", "b"])],
        [rise("a"), claim("b", { verdict })],
        { version: falls() },
      );
    expect(change(shown("holds"))).toEqual(FELL);
    expect(change(shown("does_not_hold"))).toEqual(STANDS);
  });

  it("a none to it stays a none", () => {
    const s = run(
      [
        signal("recent_change", "none", ["a"]),
        signal("our_share", "unknown", ["a"]),
        signal("our_share", "none", ["told"]),
      ],
      [rise("a"), theirs("none")],
      { version: falls() },
    );
    expect(change(s)).toEqual({ answer: "none", heldBack: null, proven: 0, possible: 0 });
  });
});
