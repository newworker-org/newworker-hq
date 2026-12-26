// What the workspace of the demo is made of: the team's folder, sixteen brands and their pictures. Everything in them is
// invented, and whoever changes one hears here what does not fit before the demo refuses to start.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readTeam } from "../../services/access/src/customer/folder.js";
import { addressAt, BRANDS_FOLDER, brand } from "./brand-files.js";

const names = (folder: string, ending: string) =>
  readdirSync(folder)
    .filter((f) => f.endsWith(ending))
    .map((f) => f.slice(0, -ending.length));
const BRANDS = names(BRANDS_FOLDER, ".yaml");
const LOGOS = join(import.meta.dirname, "logos");
const read = readTeam(join(import.meta.dirname, "team", "2026-11-10-1"));

describe("the demo's agency", () => {
  it("has a team without a fault: five parts of a score that make 100, and only invented places", () => {
    if (!read.ok) throw new Error(read.faults.join("\n"));
    const { team } = read.value.version;
    const points = team.score.map((p) => p.signals.reduce((n, s) => n + s.full.points, 0));
    expect(points).toHaveLength(5);
    expect(points.reduce((a, b) => a + b, 0)).toBe(100);
    const places = (team.places ?? []).flatMap((f) => f.places);
    expect(places.length).toBeGreaterThanOrEqual(40);
    for (const host of places.flatMap((p) => p.hosts)) expect(host).toMatch(/\.example$/);
  });

  it("looks at sixteen invented brands, each on addresses that lead nowhere", () => {
    expect(BRANDS).toHaveLength(16);
    if (!read.ok) return;
    const { team } = read.value.version;
    for (const file of BRANDS) {
      const b = brand(file);
      expect(b.name).toMatch(/^Örnek /);
      expect(b.site).toMatch(/\.example$/);
      expect(new URL(addressAt(b, team, "basin_odasi")).hostname).toMatch(/\.example$/);
      const text = readFileSync(join(BRANDS_FOLDER, `${file}.yaml`), "utf8");
      expect(text, `${file}: an em dash`).not.toContain("—");
      for (const [address] of text.matchAll(/https?:\/\/[^\s/"']+/g))
        expect(address, file).toMatch(/\.example$/);
    }
  });

  it("has a small picture of 128 by 128 for each of them and for itself", () => {
    expect(names(LOGOS, ".png").toSorted()).toEqual([...BRANDS, "ornek-ajans"].toSorted());
    for (const file of names(LOGOS, ".png")) {
      const bytes = readFileSync(join(LOGOS, `${file}.png`));
      expect(bytes.length, file).toBeLessThan(6 * 1024);
      expect(bytes.subarray(1, 4).toString(), file).toBe("PNG");
      expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], file).toEqual([128, 128]);
    }
  });
});
