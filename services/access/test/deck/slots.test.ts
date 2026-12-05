import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FixedSchema } from "../../src/deck/fixed.js";
import { claimIds, MAX, SlotsSchema } from "../../src/deck/slots.js";
import { at, DECK_DIR, fullSlots, sample } from "./helpers.js";

describe("deck slots", () => {
  it("accepts the sample and the sample at every longest length", () => {
    expect(SlotsSchema.safeParse(sample()).success).toBe(true);
    expect(SlotsSchema.safeParse(fullSlots()).success).toBe(true);
  });

  it("refuses a text one character over its longest length", () => {
    const s = sample();
    s.company.name = "x".repeat(MAX.companyName + 1);
    expect(SlotsSchema.safeParse(s).success).toBe(false);
    const t = sample();
    at(t.moments, 2).with = "x".repeat(MAX.momentWith + 1);
    expect(SlotsSchema.safeParse(t).success).toBe(false);
  });

  it("refuses a fact without a claim, and a claim that is not an id", () => {
    const s = sample();
    s.world.line.claims = [];
    expect(SlotsSchema.safeParse(s).success).toBe(false);
    const t = sample();
    t.answer.unknown.claims = ["not-an-id"];
    expect(SlotsSchema.safeParse(t).success).toBe(false);
  });

  it("refuses a source that does not exist, an area used twice, a wrong count of moments", () => {
    const a = sample();
    at(a.answer.items, 0).refs = [5];
    a.answer.sources = a.answer.sources.slice(0, 3);
    expect(SlotsSchema.safeParse(a).success).toBe(false);
    const b = sample();
    at(b.cover.areas, 1).code = at(b.cover.areas, 0).code;
    expect(SlotsSchema.safeParse(b).success).toBe(false);
    const c = sample();
    c.moments = c.moments.slice(0, 5);
    expect(SlotsSchema.safeParse(c).success).toBe(false);
  });

  it("refuses answers that need more than five lines", () => {
    const s = sample();
    s.answer.items = s.answer.items.map((i) => ({ ...i, text: "x".repeat(MAX.answerText) }));
    expect(SlotsSchema.safeParse(s).success).toBe(false);
  });

  it("lists every claim once", () => {
    const ids = claimIds(sample());
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBeGreaterThanOrEqual(5);
  });

  it("the fixed sample has the fixed shape", () => {
    const raw = JSON.parse(readFileSync(join(DECK_DIR, "fixed.ornek.json"), "utf8"));
    expect(FixedSchema.safeParse(raw).success).toBe(true);
    raw.cover.countLabels = ["a", "b"];
    expect(FixedSchema.safeParse(raw).success).toBe(false);
  });
});

describe("claims on every fact", () => {
  it("lists the claims of the stale-knowledge line and of each partner", () => {
    const s = sample();
    const ids = claimIds(s);
    for (const c of s.memory.stale.claims) expect(ids).toContain(c);
    for (const p of s.partners) for (const c of p.claims) expect(ids).toContain(c);
  });

  it("refuses a partner or a stale line with no claim", () => {
    const a = sample();
    at(a.partners, 1).claims = [];
    expect(SlotsSchema.safeParse(a).success).toBe(false);
    const b = sample();
    b.memory.stale.claims = [];
    expect(SlotsSchema.safeParse(b).success).toBe(false);
  });
});
