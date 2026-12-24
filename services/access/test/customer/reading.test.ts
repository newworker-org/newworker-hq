// What the writer says about a case (src/customer/reading.ts): what its file must hold, and which claims may carry it.
// Pure. The case is the invented supplier's: 1 owner, 2 the rise, 3 no bankruptcy, 4 unknown, 5 a guess about a person.

import { describe, expect, it } from "vitest";
import { currentIds } from "../../src/customer/current.js";
import {
  type ReadingFile,
  readForm,
  readingFile,
  type VersionFile,
} from "../../src/customer/forms.js";
import { type Carrier, readingFaults } from "../../src/customer/reading.js";
import { json, version } from "./sample.js";

const carrier = (no: number, question: string, change: Partial<Carrier> = {}): Carrier => ({
  ...{ no, question, mark: "sourced", who: "agent:researcher", verdict: "holds" },
  ...{ erased: false, current: true, value: null, aboutPerson: null, words: "" },
  ...change,
});
const claims = () => [
  carrier(1, "owner", { value: "Örnek Holding" }),
  carrier(2, "changed"),
  carrier(3, "trouble", { value: "no" }),
  carrier(4, "second_plant", { mark: "unknown", verdict: null }),
  carrier(5, "buyer", { mark: "guess", verdict: null, aboutPerson: "p1" }),
];
const check = (
  change: (f: ReadingFile) => void = () => {},
  there: Carrier[] = claims(),
  v: VersionFile = version(),
) => {
  const read = readForm(readingFile, json("reading.json"));
  if (!read.ok) return read.faults;
  change(read.value);
  const again = readForm(readingFile, read.value);
  return again.ok ? readingFaults(again.value, v, there) : again.faults;
};
const line = (f: ReadingFile, i = 0) => f.lines[i] as ReadingFile["lines"][number];

describe("a writer's file", () => {
  it("the example is right", () => expect(check()).toEqual([]));

  it("times are moments, whatever their zone", () => {
    const ended = check((f) => {
      f.work.ended_at = "2026-12-25T07:34:00Z";
    });
    expect(ended).toEqual([]);
  });

  it.each<[string, (f: ReadingFile) => void, RegExp]>([
    ["an agent the team has not", (f) => (f.by.agent = "x"), /no agent "x"/],
    [
      "work that ended before it began",
      (f) => (f.work.ended_at = "2026-12-25T09:00:00+03:00"),
      /ended before/,
    ],
    [
      "work that ended before it began, in two time zones",
      (f) => (f.work.ended_at = "2026-12-25T11:00:00+04:00"),
      /ended before/,
    ],
    ["a line about nothing we show", (f) => (line(f).about = "x"), /"x" is no opening line and no/],
    ["two lines about one thing", (f) => (line(f, 1).about = "idea"), /"idea" stands twice/],
    ["a line that rests on nothing", (f) => (line(f).claims = []), /claims/],
    ["a line without its reason", (f) => (line(f).because = " "), /because/],
    ["a line nobody reads to its end", (f) => (line(f).text = "x".repeat(241)), /text/],
    [
      "a line of the profile that is not there",
      (f) => (line(f).profile = ["x"]),
      /idea: profile.yaml has no line "x"/,
    ],
    ["a claim that is not there", (f) => (line(f).claims = [9]), /idea: there is no claim 9/],
    [
      "a line about a part that rests on other parts only",
      (f) => (line(f, 2).claims = [3]),
      /who: none of its claims belongs to this part/,
    ],
    ["a line on guesses alone", (f) => (line(f).claims = [5]), /idea: it rests on guesses alone/],
  ])("%s", (_, change, fault) => expect(check(change).join("\n")).toMatch(fault));

  it.each<[string, Partial<Carrier>, RegExp]>([
    [
      "fell in its check",
      { verdict: "does_not_hold" },
      /claim 2 does not stand: it fell in its check/,
    ],
    [
      "is a guess that fell in its check",
      { mark: "guess", verdict: "does_not_hold" },
      /claim 2 does not stand: it fell in its check/,
    ],
    ["the checker could not open", { verdict: "cannot_open" }, /claim 2 .*could not open/],
    ["nobody has checked", { verdict: null }, /claim 2 .*nobody has checked/],
    ["was erased", { erased: true }, /claim 2 .*erased/],
    ["a later look replaced", { current: false }, /claim 2 .*a later claim took its place/],
    ["is the writer's own", { question: "reading_who", mark: "guess" }, /claim 2 .*writer's own/],
  ])("a claim that %s carries no line", (_, change, fault) => {
    const there = claims().map((c) => (c.no === 2 ? { ...c, ...change } : c));
    expect(check(undefined, there).join("\n")).toMatch(fault);
  });

  it("what a person said, and what we could not find out, may carry one", () => {
    const there = [...claims(), carrier(6, "our_share", { who: "theirs:x", verdict: null })];
    expect(check((f) => (line(f).claims = [4, 6]), there)).toEqual([]);
  });

  it("a number that none of its claims says is refused, wherever it comes from", () => {
    const there = claims().map((c) =>
      c.no === 2 ? { ...c, words: "Yüzde 12 zam, 1.500 bayide. 2026-12-01" } : c,
    );
    const says = (text: string, more = {}) =>
      check((f) => Object.assign(line(f), { text, ...more }), there).join("\n");
    expect(says("01.12.2026'daki yüzde 12 zam 1500 bayide duyuldu.")).toBe("");
    expect(says("Yüzde 13 zam yaptı.")).toMatch(/idea: 13 stands in none of what it names/);
    expect(says("Beklemek daha iyi.", { because: "3 ay sonra yine bakarız." })).toMatch(/idea: 3 /);
    // What we know about the customer counts when the line names it.
    const v = version();
    const [known] = v.profile.lines;
    if (known) known.says = "Yılda 40 ton alıyor.";
    const f = (profile: string[]) => (file: ReadingFile) =>
      Object.assign(line(file), { text: "40 ton için konuşalım.", profile });
    expect(check(f([known?.key ?? ""]), there, v)).toEqual([]);
    expect(check(f([]), there, v).join()).toMatch(/idea: 40 stands in none/);
  });

  it("a person's name is refused also when the claim answers a question for something else", () => {
    const there = claims();
    there[4] = carrier(5, "owner", { value: "Örnek Kişi, Satış Müdürü", aboutPerson: "p1" });
    const said = (text: string) => check((f) => (line(f).text = text), there).join("\n");
    expect(said("Önce Örnek Kişi’yi arayalım.")).toMatch(
      /a person's name stands in it \(claim 5\)/,
    );
    expect(said("Önce satış müdürünü arayalım.")).toBe("");
  });

  it("a person's name in it is refused, however it is written, and the fault does not say it", () => {
    const there = claims();
    there[4] = carrier(5, "buyer", { value: "Örnek Kişi", aboutPerson: "p1" });
    for (const text of ["Önce Örnek Kişi’yi arayalım.", "ORNEK  KİŞİ ile konuşalım."]) {
      const said = check((f) => (line(f).text = text), there).join("\n");
      expect(said).toMatch(/idea: a person's name stands in it \(claim 5\)/);
      expect(said).not.toMatch(/ki[sş]i/i);
    }
    expect(check((f) => (line(f).text = "Örnek bir kişiyle konuşalım."), there)).toEqual([]);
    // The label also stands on a claim whose page names somebody. Its value is no name then.
    there[0] = carrier(1, "owner", { value: "holding", aboutPerson: "p1" });
    expect(check(undefined, there)).toEqual([]);
  });
});

describe("which claims are the current ones", () => {
  const c = (id: string, question: string, at: string) => ({ id, question, at });
  const tie = (from_claim: string, to_claim: string, kind = "corrects") => ({
    ...{ from_claim, to_claim, kind },
  });
  const [first, second] = ["2026-12-25T08:00:00.1+00:00", "2026-12-26T08:00:00+00:00"];
  const all = [c("a", "owner", first), c("b", "owner", first), c("x", "owner", second)];

  it("a later look answers its question again, and a correction takes the place of one claim", () => {
    expect([...currentIds(all, [], [first, second])]).toEqual(["x"]);
    expect([...currentIds(all, [tie("x", "a")], [first, second])]).toEqual(["b", "x"]);
    expect([...currentIds(all, [tie("x", "a", "confirms")], [first, second])]).toEqual(["x"]);
  });
});
