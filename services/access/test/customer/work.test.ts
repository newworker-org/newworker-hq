// The pure rules behind the workspace (src/customer/work): which place a page belongs to, how well a case is known, the
// gates and the line of a team whose file names none, and what a patch says it changes. Örnek data only.

import { WORK_ON_FAIL } from "@hq/contracts";
import { describe, expect, it } from "vitest";
import { versionFaults } from "../../src/customer/forms.js";
import { changesOf } from "../../src/customer/work/changes.js";
import {
  evidenceOf,
  familiesOf,
  type Place,
  placeOf,
  stateOfPlace,
} from "../../src/customer/work/evidence.js";
import { GATE_KEYS, gatesOf } from "../../src/customer/work/gates.js";
import { decisionsOf, stageOf, stagesOf } from "../../src/customer/work/line.js";
import { settingsOf } from "../../src/customer/work/settings.js";
import { reasonAlone } from "../../src/customer/work/words.js";
import { version } from "./sample.js";

const place = (key: string, more: Partial<Place> = {}): Place => ({
  ...{ key, name: key, hosts: [], own: [], required: true, access: "open" as const },
  ...more,
});

describe("how well a case is known", () => {
  it("is counted from the needed places that were read and the findings that hold", () => {
    const level = (read: number, held: number) =>
      evidenceOf({ read, required: 20, held, checked: 20 }).level;
    expect([level(14, 18), level(13, 20), level(20, 17)]).toEqual(["strong", "fair", "fair"]);
    expect([level(9, 15), level(8, 20), level(20, 14)]).toEqual(["fair", "thin", "thin"]);
    // Nothing checked, or a team that needs no place: never better than thin.
    expect(evidenceOf({ read: 20, required: 20, held: 0, checked: 0 }).level).toBe("thin");
    expect(evidenceOf({ read: 0, required: 0, held: 9, checked: 9 }).level).toBe("thin");
  });

  it("finds the place a page belongs to by the closest fit, and none for a stranger's page", () => {
    const families = [
      {
        ...{ key: "own", name: "Kendi yerleri" },
        places: [
          place("site", { own: ["/"] }),
          place("news", { own: ["/basin"] }),
          place("shop", { hosts: ["magaza.ornek.example"] }),
        ],
      },
      { key: "press", name: "Basın", places: [place("daily", { hosts: ["gazete.example"] })] },
    ];
    const at = (address: string) => placeOf(address, families, "ornek.example")?.key ?? null;
    expect(at("https://www.ornek.example/hakkinda")).toBe("site");
    expect(at("https://ornek.example/basin/2026")).toBe("news");
    expect(at("https://magaza.ornek.example/basin")).toBe("shop");
    expect(at("https://ekonomi.gazete.example/a")).toBe("daily");
    expect(at("https://sahtegazete.example/a")).toBeNull();
    expect(at("no address")).toBeNull();
  });

  it("says of a place what became of it, and doesn't call a shut door read", () => {
    const seen = (...opened: string[]) =>
      opened.map((o) => ({ address: "https://a.example", opened: o, why: null, on: "2026-12-25" }));
    const none = { claims: 0, absent: false };
    expect(stateOfPlace(place("a"), seen("shut", "content"), none)).toBe("read");
    expect(stateOfPlace(place("a"), seen("content"), { claims: 0, absent: true })).toBe(
      "not_there",
    );
    expect(stateOfPlace(place("a"), seen("shut"), none)).toBe("shut");
    expect(stateOfPlace(place("a"), seen("failed"), none)).toBe("did_not_open");
    expect(stateOfPlace(place("a"), [], none)).toBe("not_reached");
    expect(stateOfPlace(place("a", { required: false }), [], none)).toBe("not_needed");
    expect(stateOfPlace(place("a", { on: false }), [], none)).toBe("not_needed");
    expect(stateOfPlace(place("a", { access: "person" }), [], none)).toBe("person");
    expect(stateOfPlace(place("a", { access: "door" }), [], none)).toBe("shut");
  });

  it("takes the kinds of sources as places in a file that names none", () => {
    const [family] = familiesOf(version().team);
    expect(family?.places.map((p) => p.key)).toEqual(version().team.sources.map((s) => s.key));
    expect(family?.places.some((p) => p.required)).toBe(true);
  });
});

describe("the gates of a team", () => {
  it("are the seven of ours without any in the file, with the team's own line in the score's", () => {
    const { team } = version();
    const gates = gatesOf(team);
    expect(gates.map((g) => g.key)).toEqual([...GATE_KEYS]);
    const score = gates.find((g) => g.key === "score");
    expect(score?.checks.find((c) => c.key === "line")?.min).toBe(team.limits.line);
    expect(gates.filter((g) => g.locked).map((g) => g.key)).toEqual(["scope", "spend"]);
    for (const g of gates) expect(WORK_ON_FAIL).toContain(g.on_fail);
  });

  it("can be the file's own, but a locked one keeps our checks and never goes missing", () => {
    const { team } = version();
    const scope = gatesOf(team).find((g) => g.key === "scope");
    if (!scope) throw new Error("no scope");
    const mine = { ...scope, name: "Kapsam bizde", locked: false, on_fail: "ask" as const };
    const gates = gatesOf({
      ...team,
      gates: [{ ...mine, checks: [{ key: "nothing", text: "Hiçbir şeye bakma" }] }],
    });
    expect(gates.map((g) => g.key)).toEqual(["scope", "spend"]);
    expect(gates[0]).toEqual({ ...scope, name: "Kapsam bizde" });
  });
});

describe("the line of a team", () => {
  const { team } = version();
  const stages = stagesOf(team);

  it("puts a case at the stage of the run that works on it, else at its state", () => {
    const work = team.states.find((s) => s.kind === "working")?.key ?? "";
    const at = (state: string, part: string | null, atWork: boolean) =>
      stageOf(team, stages, { state, part, atWork });
    expect(at(work, "check", true)).toMatchObject({ name: "Denetim", kind: "working" });
    expect(at(work, "write", true)).toMatchObject({ name: "Puan", kind: "working" });
    for (const s of team.states)
      expect(at(s.key, null, false), s.key).toMatchObject({ name: s.name, kind: s.kind });
  });

  it("offers a button for each state a decision may lead to, and asks why before a case is closed", () => {
    const waits = team.states.find((s) => s.kind === "waiting")?.key ?? "";
    const found = decisionsOf(team, waits);
    expect(found.length).toBeGreaterThan(1);
    expect(found.filter((d) => d.result !== null).every((d) => d.needsReason)).toBe(true);
  });
});

describe("a patch in words", () => {
  it("says each change with the names a person knows and the number it replaces", () => {
    const file = version();
    const question = file.team.questions.find((q) => !q.must);
    const said = changesOf(file, {
      ...{ depth: "deep", line: file.team.limits.line + 5, limits: { runUsd: 9 } },
      questions: { [question?.key ?? ""]: false },
      gates: { evidence: { onFail: "ask", checks: { holds: 90 } } },
      ownQuestions: [{ key: "own_1", ask: "Kendi deposu var mı?" }],
    });
    expect(said).toContain(
      `Puan sınırı: ${file.team.limits.line} yerine ${file.team.limits.line + 5}`,
    );
    expect(said).toContain(`Kapatılan sorular: “${question?.ask}”`);
    expect(said).toContain("Yeni soru: “Kendi deposu var mı?”");
    expect(said.find((s) => s.startsWith("“Kanıt” kapısı"))).toMatch(
      /geçmezse size sorsun.*80 yerine 90/,
    );
    expect(said.some((s) => /9,00 \$/.test(s))).toBe(true);
    for (const s of said) expect(s).not.toMatch(/undefined|—/);
    expect(changesOf(file, {})).toEqual([]);
  });
});

it("a reason stands alone without the answer it began with", () => {
  expect(reasonAlone("Evet: ilk şehir oteli dört haftalık.")).toBe(
    "İlk şehir oteli dört haftalık.",
  );
  expect(reasonAlone("Evet demek için erken.")).toBe("Evet demek için erken.");
});

it("the settings of a team that names nothing of its own still say every part", () => {
  const settings = settingsOf(version(), { version: 1, monthUsd: null });
  expect(settings.gates).toHaveLength(GATE_KEYS.length);
  expect(settings.outputs.length).toBeGreaterThan(0);
  expect(settings.limits.runUsd).toBeGreaterThan(0);
});

describe("what a team's file may not say", () => {
  const faults = (change: (v: ReturnType<typeof version>) => void) => {
    const v = version();
    change(v);
    return versionFaults(v).join("\n");
  };
  it("a question that must be asked is off, a gate stands behind no stage, a button leads nowhere", () => {
    expect(faults(() => {})).toBe("");
    expect(
      faults((v) => {
        const must = v.team.questions.find((q) => q.must);
        if (must) must.on = false;
      }),
    ).toMatch(/must be asked/);
    expect(
      faults((v) => {
        v.team.decisions = [
          {
            ...{ key: "go", label: "Git", kind: "main", leads: "Gider." },
            needs_reason: false,
            to: "yok",
          },
        ];
      }),
    ).toMatch(/decisions\.go/);
  });
});
