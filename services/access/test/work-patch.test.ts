// An answer to what the team believes, laid into its file: right, corrected, or taken out. Örnek data only.

import { join } from "node:path";
import { expect, it } from "vitest";
import { readTeam } from "../src/customer/folder.js";
import { versionFaults } from "../src/customer/forms.js";
import { patched, wrongIn } from "../src/customer/work/patch.js";

const read = readTeam(join(import.meta.dirname, "../../../scripts/demo/team/2026-11-10-1"));
if (!read.ok) throw new Error(read.faults.join("; "));
const file = read.value.version;
const said = { by: "Örnek Selin", on: "2026-12-26" };
const line = (key: string, state: "confirmed" | "rejected", says?: string) =>
  patched(file, { assumptions: { [key]: { state, ...(says ? { says } : {}) } } }, said);

it("keeps who said that a guess is right, and the file stays whole", () => {
  const next = line("price-floor", "confirmed");
  expect(versionFaults(next)).toEqual([]);
  expect(next.profile.lines.find((l) => l.key === "price-floor")).toMatchObject({
    ...{ status: "confirmed", confirmed_by: said.by, confirmed_on: said.on },
  });
  const patch = { assumptions: { "price-floor": { state: "confirmed" as const } } };
  expect(wrongIn(file, patch, { monthUsd: 120, mostUsd: 10, forRun: false })).toEqual([]);
});

it("keeps the first name on a line that was right before, until its words change", () => {
  const was = file.profile.lines.find((l) => l.key === "size");
  expect(line("size", "confirmed").profile.lines).toContainEqual(was);
  expect(
    line("size", "confirmed", "Otuz sekiz kişisiniz.").profile.lines.find((l) => l.key === "size"),
  ).toMatchObject({ says: "Otuz sekiz kişisiniz.", confirmed_by: said.by });
});

it("takes a wrong line out of the file", () => {
  expect(line("city", "rejected").profile.lines.some((l) => l.key === "city")).toBe(false);
});
