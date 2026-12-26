// Every setting a person makes on the configuration page or for one start changes what a run does. Each is put into the
// demo's team as the workspace does it (patched), and then the engine is asked. All data is invented.

import { join } from "node:path";
import type { WorkPatch } from "@hq/contracts";
import { describe, expect, it } from "vitest";
import { ideasOrder, systemOf } from "../../src/case-run/orders.js";
import { gateDue, gateSays, whatNext } from "../../src/case-run/steps.js";
import { readTeam } from "../../src/customer/folder.js";
import { groundOf, isSameText, isWeak, settled } from "../../src/customer/grades.js";
import { type ClaimFact, score } from "../../src/customer/score.js";
import { judged, turnedDown } from "../../src/customer/views.js";
import { patched } from "../../src/customer/work/patch.js";
import type { RunCase, RunClaim, StepSaid } from "../../src/data/customer/index.js";

const read = readTeam(join(import.meta.dirname, "../../../../scripts/demo/team/2026-11-10-1"));
if (!read.ok) throw new Error(read.faults.join("; "));
const file = read.value.version;
const claim = (no: number, question: string, more: Partial<RunClaim> = {}): RunClaim => ({
  ...{ no, id: `c${no}`, question, mark: "sourced", who: "agent:arastirmaci", verdict: "holds" },
  ...{ saw: null, erased: false, place: "stands", current: true, grounded: true, value: null },
  ...{ aboutPerson: null, words: "", text: `Bulgu ${no}.`, absent: false, event: null },
  ...{ happenedOn: null, address: null, title: null, day: null, quote: null, basis: null },
  ...{ lookedAt: null, searched: null, restsOn: [], profileLines: [], mine: true, ...more },
});
const caseWith = (patch: WorkPatch, more: Partial<RunCase> = {}): RunCase => ({
  ...{ name: "Örnek Fırın", address: null, otherNames: [], fields: {}, mode: "one" },
  ...{ today: "2026-12-26", state: "arastirmada", kind: "working", asks: null },
  ...{ customer: { names: [], site: null }, version: patched(file, patch), answers: [] },
  claims: [claim(1, "olay")],
  ...more,
});
const told = (patch: WorkPatch, depth: "quick" | "standard" | "deep" = "standard") =>
  systemOf(caseWith(patch), "arastirmaci.md", depth, "gather");
const step = (n: number, part: string, message: object = { done: true }) =>
  ({ n, part, kind: "hand_in", state: "ok", talk: 1, message }) as unknown as StepSaid;
const DONE = ["door", "quick", "gather", "check"].map((p, i) => step(i + 1, p));
const next = (patch: WorkPatch, steps = DONE, more: Partial<RunCase> = {}) =>
  whatNext("file", caseWith(patch, more), steps, 10);

describe("a setting of the researcher", () => {
  it("questions, their depth, and the company's own", () => {
    expect(told({})).toContain("key: fiyat_yeri");
    expect(told({ questions: { fiyat_yeri: false } })).not.toContain("key: fiyat_yeri");
    expect(told({}, "quick")).not.toContain("compares: true");
    expect(told({}, "deep")).toContain("key: ihracat");
    const own = told({ ownQuestions: [{ key: "bizim", ask: "Kaç fırını kendisi işletiyor?" }] });
    expect(own).toContain("Kaç fırını kendisi işletiyor?");
    expect(told({})).toMatch(/fresh_days: 60/);
  });
  it("places, rules, assumptions and memory", () => {
    expect(told({})).toContain("ornek-sikayet.example");
    const off = told({ places: { sikayet: false }, rules: { odeme_durdu: false } });
    expect(off).not.toContain("ornek-sikayet.example");
    expect(off).not.toContain("key: odeme_durdu");
    expect(told({})).not.toContain("karsi_agir");
    const [line] = file.profile.lines;
    if (!line) throw new Error("the demo's profile has no line");
    expect(told({})).toContain(line.says.slice(0, 20));
    expect(told({ assumptions: { [line.key]: { state: "rejected" } } })).not.toContain(line.says);
    const c = caseWith({}, { memory: [{ kind: "rule", says: "Önce mağazalara bakın." }] });
    expect(systemOf(c, "arastirmaci.md", "standard", "gather")).toContain("Önce mağazalara bakın.");
    // Whoever argues against isn't told what the company prefers.
    expect(systemOf(c, "karsi.md", "standard", "sceptic")).not.toContain("Önce mağazalara bakın.");
  });
});

describe("a setting of the views and the outputs", () => {
  it("the parts run in their order, and an output that is off is not made", () => {
    expect(next({})).toMatchObject({ part: "sceptic" });
    const argued = [...DONE, step(9, "sceptic")];
    expect(next({}, argued)).toMatchObject({ part: "ideas" });
    const thought = [...argued, step(10, "ideas", { done: true, took: { ideas: [{}] } })];
    expect(next({}, thought)).toMatchObject({ part: "attack" });
    // Nothing to attack, nothing to propose, or nobody wants it.
    expect(next({}, [...argued, step(10, "ideas")])).toMatchObject({ part: "write" });
    expect(next({}, argued, { outcome: "under_line" })).toMatchObject({ part: "write" });
    expect(next({ outputs: { fikirler: false } }, argued)).toMatchObject({ part: "write" });
    expect(next({ outputs: { fikirler: false, rapor: false } }, argued)).toEqual({ do: "finish" });
  });
  it("a service that is off is neither offered nor taken", () => {
    const patch = { services: { ambalaj: false } };
    expect(ideasOrder(caseWith({}), 8)).toContain("key: ambalaj");
    expect(ideasOrder(caseWith(patch), 8)).not.toContain("key: ambalaj");
    const idea = { service: "ambalaj", text: "Bir çizgi.", because: "Bulgu.", claims: [1] };
    const claims = [claim(1, "olay")];
    expect(turnedDown(idea, claims, patched(file, patch).team)?.at).toBe("service_off");
    expect(turnedDown(idea, claims, file.team)).toBeNull();
    const four = [1, 2, 3, 4].map((no) => ({ ...idea, no }));
    const all = four.map(({ no }) => ({ idea: no, keep: true, place: 5 - no, why: "Kalır." }));
    const left = judged(four, all, { most: 3, claims, team: file.team });
    expect(left.map((i) => [i.no, i.place, i.fell])).toEqual([
      ...[
        [1, null, "weaker"],
        [2, 3, null],
      ],
      ...[
        [3, 2, null],
        [4, 1, null],
      ],
    ]);
  });
  it("a gate does what the setting says of it", () => {
    const c = caseWith({ gates: { coverage: { onFail: "repair" }, evidence: { onPass: "ask" } } });
    const at = gateDue("file", c, DONE.slice(0, 3), { do: "talk", part: "check", talk: 2 });
    const passed = [...DONE.slice(0, 3), step(4, "gather", { gate: "quick", gateSaid: "passed" })];
    expect(at?.gate.key).toBe("quick");
    const cover = gateDue("file", c, passed, { do: "talk", part: "check", talk: 2 });
    expect(cover).toMatchObject({ gate: { key: "coverage", on_fail: "repair" }, again: "gather" });
    expect(gateSays({ on_pass: "ask", on_fail: "repair" }, true, null)).toBe("ask");
    expect(gateSays({ on_pass: "continue", on_fail: "repair" }, false, "gather")).toBe("repair");
  });
});

describe("a setting of the score, and the grades", () => {
  const fact = (id: string, question: string, grades: ClaimFact["grades"]): ClaimFact => ({
    ...{ id, question, mark: "sourced", event: null, happenedOn: null, readOn: "2026-12-25" },
    ...{ who: "agent:arastirmaci", test: false, erased: false, value: null, verdict: "holds" },
    ...{ place: "stands", grades },
  });
  const counted = (patch: WorkPatch, grades: ClaimFact["grades"], more = {}) =>
    score({
      ...{ version: patched(file, patch), versionDay: "2026-12-01", mode: "one" },
      ...{ brand: { names: ["Örnek Fırın"], address: null }, day: "2026-12-26" },
      claims: [fact("a", "buyume", grades)],
      said: [{ kind: "signal", key: "buyuyor", said: "full", claims: ["a"], why: "Evet." }],
      ...more,
    });
  it("points and the line", () => {
    const sure = { source: "B", fact: 2 } as const;
    expect(counted({}, sure)).toMatchObject({ proven: 8, line: 65, outcome: "under_line" });
    const moved = counted({ points: { buyuyor: 10, olcek_uyumu: 6 }, line: 10 }, sure);
    expect(moved).toMatchObject({ proven: 10, line: 10, outcome: "passed" });
  });
  it("a point whose only ground is weak doesn't count, and stays possible", () => {
    const s = counted({}, { source: "C", fact: 3 });
    expect(s.proven).toBe(0);
    expect(s.possible).toBe(100);
    const line = s.answers.find((a) => a.key === "buyuyor");
    expect(line).toMatchObject({ answer: "unknown", heldBack: "weak_grade" });
    expect(groundOf({ source: "C", fact: 3 }, 0)).toBe("Bunu yalnız şirketin kendisi söylüyor.");
    // Nobody graded it: as before.
    expect(counted({}, null).proven).toBe(8);
  });
  it("a rule that stands on weak ground asks a person, and one that is off says nothing", () => {
    const said = [{ kind: "rule", key: "odeme_durdu", said: "yes", claims: ["a"], why: "Evet." }];
    expect(counted({}, { source: "A", fact: 2 }, { said }).outcome).toBe("stopped");
    expect(counted({}, { source: "D", fact: 3 }, { said })).toMatchObject({
      ...{ outcome: "one_answer", asks: "odeme_durdu" },
    });
    const off = counted({ rules: { odeme_durdu: false } }, { source: "A", fact: 2 }, { said });
    expect(off.outcome).toBe("under_line");
  });
  it("grades by their table, and never raises one", () => {
    const weak = (source: "A" | "C" | "D" | "E", f: number) => isWeak({ source, fact: f });
    expect([weak("A", 2), weak("C", 1), weak("D", 1)]).toEqual([false, false, false]);
    expect([weak("A", 3), weak("D", 2), weak("E", 1)]).toEqual([true, true, true]);
    const text = [1, 2, 3].map((n) => `Bu cümle iki sayfada da aynı biçimde duruyor, sayı ${n}.`);
    expect(isSameText(text.join(" "), `Başka. ${text.join(" ")}`)).toBe(true);
    expect(isSameText(text.join(" "), text.slice(1).join(" "))).toBe(false);
    const one = {
      ...{ no: 1, question: "q", event: null, happenedOn: null, host: "a.example" },
      ...{ text: "Kendi sözleri.", holds: true, confirms: [] },
    };
    const other = { ...one, no: 2, host: "b.example", text: "Başka sözler." };
    expect(settled(one, { fact: 1, same: [] }, [one, other])).toEqual({ fact: 1, same: [] });
    expect(settled(one, { fact: 1, same: [2] }, [one, other])).toEqual({ fact: 2, same: [2] });
    expect(settled(one, { fact: 3, same: [] }, [one, other])).toEqual({ fact: 3, same: [] });
  });
});
