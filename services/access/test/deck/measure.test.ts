import { existsSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { describe, expect, it } from "vitest";
import { loadFixed } from "../../src/deck/fixed-file.js";
import { measureHtml } from "../../src/deck/measure.js";
import { renderDeck } from "../../src/deck/render.js";
import { at, DECK_DIR, fullSlots, sample } from "./helpers.js";

// These need a Chromium. Where there is none the file says so and skips.
const hasChromium = existsSync(chromium.executablePath());
const fixed = () => loadFixed(join(DECK_DIR, "fixed.ornek.json"));
const draw = (s = sample()) =>
  renderDeck(s, fixed(), { brainId: "4a1b2c3d-0000-4000-8000-000000000001" });

if (!hasChromium) {
  console.log("deck overflow tests skipped: no Chromium found at the Playwright path.");
}

describe.skipIf(!hasChromium)("the overflow check", () => {
  it("finds nothing wrong in a sample that fits", async () => {
    const m = await measureHtml(draw());
    expect(m.slots).toBeGreaterThan(80);
    expect(m.issues).toEqual([]);
    expect(m.fixedIssues).toEqual([]);
    expect(m.ok).toBe(true);
  }, 60_000);

  it("finds nothing wrong when every slot is at its longest length", async () => {
    const m = await measureHtml(draw(fullSlots()));
    expect(m.issues).toEqual([]);
    expect(m.fixedIssues).toEqual([]);
  }, 60_000);

  it("names each slot that overflows", async () => {
    const s = sample();
    s.company.name = "WWWWWWWWWWWWWWWW"; // passes the length rule, is far too wide for the cover
    at(s.moments, 3).with = "WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW";
    const m = await measureHtml(draw(s));
    expect(m.ok).toBe(false);
    const names = m.issues.map((i) => i.slot);
    expect(names).toContain("company.name");
    expect(names).toContain("moments.3.with");
    expect(names.every((n) => !n.startsWith("fixed:"))).toBe(true);
    const one = m.issues.find((i) => i.slot === "moments.3.with");
    expect(one?.page).toBe(4);
    expect(one?.needs.height).toBeGreaterThanOrEqual(one?.box.height ?? 0);
  }, 60_000);
});

describe.skipIf(!hasChromium)("the names of overflows are schema paths", () => {
  it("names the first team and the cover counts by their schema paths", async () => {
    const s = sample();
    s.firstTeam.name = "W".repeat(30);
    const m = await measureHtml(draw(s));
    expect(m.issues.map((i) => i.slot)).toContain("firstTeam.name");
    expect(m.fixedIssues.map((i) => i.slot).filter((n) => n.startsWith("fixed:Bir"))).toEqual([]);
  }, 60_000);
});
