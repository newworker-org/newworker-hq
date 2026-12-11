// P.3: what each side's PDF holds and the key it is kept under (deck/report-print.ts), on invented data.

import { describe, expect, it } from "vitest";
import { printable } from "../../src/deck/report-print.js";

const BRAIN = "4a1b2c3d-0000-4000-8000-000000000001";
const REPORT = "4a1b2c3d-0000-4000-8000-000000000002";
const LOW = "4a1b2c3d-0000-4000-8000-0000000000a1";
const PERSON = "4a1b2c3d-0000-4000-8000-0000000000a2";
const OURS = "4a1b2c3d-0000-4000-8000-0000000000a3";
const line = (text: string, ...claims: string[]) => ({ text, claims });

function dataWith(kind: string, hiddenIds: string[] = []) {
  const report = {
    id: REPORT,
    scope: "brain",
    scope_key: "",
    edition: 1,
    room: kind === "guest",
    frozen: true,
    written_at: "2026-11-19T10:00:00+03:00",
    written_by: "reporter",
    number: 1,
    kind,
    body: {
      lead: line("Örnek özet.", LOW),
      notable: [line("Örnek görünen satır.", LOW), line("Örnek Ayşe ile görüşün.", PERSON)],
      people: [line("Örnek Ayşe müdür.", PERSON)],
      changed: [],
      gaps: [line("Örnek bizim satırımız.", OURS)],
      next: [],
    },
  };
  return {
    reports: { byId: async () => ({ report, unreadable: false, brainId: BRAIN }) },
    hiddenOf: async () => ({
      codes: new Set<string>(),
      ids: new Set(hiddenIds),
      view: { level: 2, sections: [] },
    }),
    // A person's fact is level 3: not at a share link's level.
    claimsAtGuestLevel: async (_slug: string, ids: string[]) => ids.filter((x) => x !== PERSON),
  } as unknown as Parameters<typeof printable>[0];
}

describe("a report's printable", () => {
  it("a guest edition's paper drops every line on a person's fact, on both sides", async () => {
    for (const side of ["our", "their"] as const) {
      const p = await printable(dataWith("guest"), "ornek", REPORT, side);
      const text = JSON.stringify(p?.report.body);
      expect(text, side).not.toContain("Örnek Ayşe");
      expect(text, side).toContain("Örnek görünen satır.");
      expect(p?.key, side).toMatch(
        new RegExp(`^brains/${BRAIN}/reports/${REPORT}\\.${side}\\.[0-9a-f]{16}\\.pdf$`),
      );
    }
  });

  it("a first report keeps its people for us; theirs leaves out a line on a fact only we see", async () => {
    const ours = await printable(dataWith("first", [OURS]), "ornek", REPORT, "our");
    expect(JSON.stringify(ours?.report.body)).toContain("Örnek Ayşe müdür.");
    const theirs = await printable(dataWith("first", [OURS]), "ornek", REPORT, "their");
    expect(JSON.stringify(theirs?.report.body)).not.toContain("bizim satırımız");
    // What they may see changed: a new file, never the old one again.
    const before = await printable(dataWith("first"), "ornek", REPORT, "their");
    expect(before?.key).not.toBe(theirs?.key);
  });

  it("gives a customer no file of our view", async () => {
    expect(await printable(dataWith("our_view"), "ornek", REPORT, "their")).toBeNull();
    expect(await printable(dataWith("our_view"), "ornek", REPORT, "our")).not.toBeNull();
  });
});
