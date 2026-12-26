// One patch over a version's file (src/customer/work/patch.ts), the way back to an older one, and the gates of a run
// (src/case-run/steps.ts). Pure: no database.

import { join } from "node:path";
import type { WorkPatch } from "@hq/contracts";
import { describe, expect, it } from "vitest";
import { gateDue, gateSays } from "../../src/case-run/steps.js";
import { readTeam } from "../../src/customer/folder.js";
import { versionFaults } from "../../src/customer/forms.js";
import { patched, wrongIn } from "../../src/customer/work/patch.js";
import { backTo, notCounted } from "../../src/data/work/versions.js";
import { DOOR, did, runCase, steps } from "../case-run/sample-run.js";

const read = readTeam(join(import.meta.dirname, "../../../../scripts/demo/team/2026-11-10-1"));
if ("faults" in read) throw new Error("the demo's team can't be read");
const file = read.value.version;
const wrong = (patch: WorkPatch, forRun = false) =>
  wrongIn(file, patch, { monthUsd: 120, mostUsd: 10, forRun });
const signals = file.team.score.flatMap((p) => p.signals);
const [a, b] = signals;
if (!a || !b) throw new Error("the demo's team has no signals");

describe("a patch", () => {
  it("that is empty changes nothing", () => {
    expect(patched(file, {})).toEqual(file);
    expect(wrong({})).toEqual([]);
  });

  it("makes a whole file that its own rules take, and moves every number that says the line", () => {
    const next = patched(file, {
      ...{ line: 72, depth: "deep", limits: { runUsd: 4, onLimit: "stop" } },
      points: { [a.key]: a.full.points - 1, [b.key]: b.full.points + 1 },
      ownQuestions: [{ key: "kendi_sorumuz", ask: "Merkezleri hangi şehirde?" }],
    });
    expect(versionFaults(next)).toEqual([]);
    expect(next.team.limits).toMatchObject({
      line: 72,
      depth: "deep",
      run_usd: 4,
      on_limit: "stop",
    });
    const min = (gate: string, check: string) =>
      next.team.gates?.find((g) => g.key === gate)?.checks.find((c) => c.key === check)?.min;
    expect([min("quick", "reachable"), min("score", "line"), min("coverage", "places")]).toEqual([
      72, 72, 70,
    ]);
    expect(next.team.questions.at(-1)).toMatchObject({
      key: "kendi_sorumuz",
      own: true,
      feeds: [],
    });
    expect(next.team.score.reduce((n, p) => n + p.points, 0)).toBe(100);
  });

  it("takes what a person calls wrong out of the file the agents read", () => {
    const [line] = file.profile.lines;
    const next = patched(file, { assumptions: { [line?.key ?? ""]: { state: "rejected" } } });
    expect(next.profile.lines).toHaveLength(file.profile.lines.length - 1);
  });

  it("may not open what is shut, change what is locked, or be more than the contract", () => {
    const shut = file.team.places?.flatMap((f) => f.places).find((p) => p.access !== "open");
    expect(wrong({ places: { [shut?.key ?? ""]: true } }).join()).toContain("açılamaz");
    expect(wrong({ gates: { scope: { onPass: "ask" } } }).join()).toContain("sabittir");
    expect(wrong({ gates: { score: { onPass: "continue" } } }).join()).toContain("bir kişi verir");
    expect(wrong({ gates: { quick: { onFail: "repair" } } }).join()).toContain("bu seçenek yok");
    expect(wrong({ gates: { quick: { checks: { reachable: 40 } } } }).join()).toContain(
      "altında olamaz",
    );
    expect(wrong({ limits: { monthUsd: 121 } }).join()).toContain("120,00 $");
    expect(wrong({ limits: { runUsd: 500 } }).join()).toContain("üstünde olamaz");
    expect(wrong({ points: { [a.key]: a.full.points + 5 } }).join()).toContain("Şimdi 105");
    expect(wrong({ services: { yok: true } }).join()).toContain("olmayan bir hizmet");
    expect(wrong({ limits: { monthUsd: 90 } }, true).join()).toContain("tek bir çalışma");
  });

  it("leads back from a newer version to the older one, and only by what differs", () => {
    const patch: WorkPatch = {
      ...{ line: 72, depth: "deep", limits: { runUsd: 4 } },
      gates: { coverage: { onPass: "ask", checks: { places: 80 } } },
    };
    const next = patched(file, patch);
    const back = backTo(next, file);
    expect(back).toEqual({
      ...{ line: 65, depth: "standard", limits: { runUsd: 6 } },
      gates: { coverage: { onPass: "continue", checks: { places: 70 } } },
    });
    expect(patched(next, back)).toEqual(file);
    expect(notCounted(patch)).toHaveLength(2);
    expect(notCounted({ line: 70 })).toEqual([]);
  });
});

describe("a gate of a run", () => {
  const c = (passed: string[] = []) => ({ ...runCase(), version: file, passed });
  const talk = (part: "gather" | "check" | "write") => ({ do: "talk" as const, part, talk: 1 });
  const due = (
    todo: Parameters<typeof gateDue>[3],
    did_: ReturnType<typeof steps>,
    passed?: string[],
  ) => gateDue("file", c(passed), did_, todo)?.gate.key ?? null;
  const note = (gate: string, gateSaid: "passed" | "repair") =>
    ({ part: "gather", kind: "note", message: { gate, gateSaid } }) as const;
  const gathered = [DOOR, ...did("quick", 1), ...did("gather", 1)];

  it("stands between its stage and the next, once", () => {
    expect(due(talk("gather"), steps(DOOR))).toBeNull();
    expect(due(talk("gather"), steps(DOOR, ...did("quick", 1)))).toBe("quick");
    const past = [...gathered, note("quick", "passed")];
    expect(due(talk("check"), steps(...past))).toBe("coverage");
    expect(due(talk("check"), steps(...past, note("coverage", "passed")))).toBeNull();
    expect(due(talk("check"), steps(...past), ["coverage"])).toBeNull();
    const checked = [...past, note("coverage", "passed"), ...did("check", 2, [1])];
    expect(due(talk("write"), steps(...checked))).toBe("evidence");
    expect(
      due({ do: "finish" }, steps(...checked, note("evidence", "passed"), ...did("write", 3))),
    ).toBe("release");
  });

  it("is none for a quick look alone, nor for a team whose file names none", () => {
    const { gates: _, ...team } = file.team;
    expect(gateDue("card", c(), steps(...gathered), { do: "finish" })).toBeNull();
    const plain = { version: { ...file, team }, passed: [] };
    expect(gateDue("file", plain, steps(...gathered), talk("check"))).toBeNull();
  });

  it("does what the file says, and repairs only once", () => {
    const says = (on_pass: "continue" | "ask", on_fail: "stop" | "ask" | "rest" | "repair") =>
      [true, false].map((holds) => gateSays({ on_pass, on_fail }, holds, "gather"));
    expect(says("continue", "stop")).toEqual(["passed", "stop"]);
    expect(says("ask", "rest")).toEqual(["ask", "rest"]);
    expect(says("continue", "repair")).toEqual(["passed", "repair"]);
    expect(gateSays({ on_pass: "continue", on_fail: "repair" }, false, null)).toBe("ask");
  });
});

it("one start adds to the lists and changes nothing on them, and never costs more than a run may", () => {
  const listed = {
    ...file,
    profile: {
      ...file.profile,
      never_contact: [{ name: "Örnek Yasak", address: "https://ornek-yasak.example" }],
    },
  };
  const once = (patch: WorkPatch) =>
    wrongIn(listed, patch, { monthUsd: 120, mostUsd: 10, forRun: true });
  const row = { name: "Örnek Yasak", address: "https://ornek-yasak.example", why: "" };
  expect(once({ never: [row, { ...row, name: "Örnek Yeni" }] })).toEqual([]);
  // The name stays and the address goes, or is another one: the run would walk past the list.
  expect(once({ never: [{ ...row, address: null }] }).join()).toContain("değiştirilemez");
  expect(once({ never: [{ ...row, address: "https://baska.example" }] })).toHaveLength(1);
  expect(once({ limits: { runUsd: 11 } }).join()).toContain("10,00 $");
});
