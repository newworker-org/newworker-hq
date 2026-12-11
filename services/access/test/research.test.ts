// Task W4: the round's settings file, the card text of the Reader's round part, and the card fields
// a round starts with. No database.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { withOurFields as fieldsOf } from "../src/data/research.js";
import { cardText, ROUND_QUESTIONS_MARK } from "../src/work/reader-ends.js";
import {
  parseResearchConfig,
  RESEARCH_FILE,
  readResearchConfig,
} from "../src/work/research-config.js";

describe("config/research.yaml", () => {
  it("is read, with the numbers of the brief", () => {
    const c = readResearchConfig();
    expect(c.depths.light).toEqual({
      questions: 6,
      passes: 2,
      queriesPerQuestion: 2,
      readsPerQuestion: 2,
    });
    expect(c.depths.standard).toEqual({
      questions: 14,
      passes: 3,
      queriesPerQuestion: 3,
      readsPerQuestion: 3,
    });
    expect(c.depths.deep).toEqual({
      questions: 24,
      passes: 4,
      queriesPerQuestion: 3,
      readsPerQuestion: 4,
    });
    expect(c).toMatchObject({
      candidatesPerQuestion: 2,
      gapMaxLevel: 2,
      settleCheckSeconds: 90,
      settleMaxMinutes: 20,
      stopAtPercent: 85,
      searchesAtOnce: 4,
      noteMaxChars: 4000,
      lists: { on: true, lists: 2, pages: 40, waves: 5, pageBytes: 1024 * 1024 },
    });
  });
  it("refuses a key it does not know, at the top and in a depth, and a value out of range", () => {
    const text = readFileSync(RESEARCH_FILE, "utf8");
    expect(() => parseResearchConfig(`${text}\nornek_anahtar: 1\n`)).toThrow(/not valid/);
    expect(() => parseResearchConfig(text.replace("passes: 2", "passes: 2, ornek: 1"))).toThrow();
    expect(() =>
      parseResearchConfig(text.replace("settle_check_seconds: 90", "settle_check_seconds: 5")),
    ).toThrow();
  });
});

describe("the Reader's round part", () => {
  const card = "Head.\n\n=== END DATES ===\nDates.\n\n=== ROUND QUESTIONS ===\nRound words.\n";
  it("is cut out when the source is in no round", () => {
    expect(cardText(card, true)).not.toContain("Round words");
    expect(cardText(card, false)).not.toContain("Round words");
  });
  it("comes last in a round, without its marker line, and the end dates part follows its switch", () => {
    expect(cardText(card, true, true)).toContain("Dates.");
    expect(cardText(card, true, true).endsWith("Round words.\n")).toBe(true);
    expect(cardText(card, true, true)).not.toContain(ROUND_QUESTIONS_MARK);
    const off = cardText(card, false, true);
    expect(off).not.toContain("Dates.");
    expect(off).toContain("Round words.");
  });
  it("a card with no round part is unchanged", () => {
    expect(cardText("Head.\n", false, true)).toBe("Head.\n");
  });
});

const withOurFields = (stored: unknown, fields: Record<string, string | null>) => {
  const card = fieldsOf(stored, fields);
  if (card === "unreadable") throw new Error("the card was unreadable");
  return card;
};

describe("the card fields a round starts with", () => {
  it("never replaces a stored card that does not read: it says so", () => {
    expect(fieldsOf({ title: "Örnek", tags: null }, { Marka: "Örnek" })).toBe("unreadable");
    expect(fieldsOf("not a card", { Marka: "Örnek" })).toBe("unreadable");
  });
  it("keeps keys it does not know, and skips an empty label", () => {
    const stored = {
      title: null,
      tags: [],
      updated_by: "Örnek",
      groups: [
        { key: "who", fields: [{ label: "Unvan", value: "A", state: "found", source: "s1" }] },
        { key: "shape", fields: [] },
        { key: "what", fields: [] },
        { key: "run", fields: [] },
      ],
      voice: null,
      for_us: [],
    };
    const card = withOurFields(stored, { unvan: "B", "  ": "x" }) as Record<string, unknown>;
    expect(card.updated_by).toBe("Örnek");
    const first = (card.groups as { fields: Record<string, unknown>[] }[])[0]?.fields[0];
    expect(first).toEqual({ label: "Unvan", value: "B", state: "ours", source: "s1" });
    expect(JSON.stringify(card)).not.toContain('"x"');
  });
  it("starts a card when there is none", () => {
    const card = withOurFields(null, { Marka: "Örnek" });
    expect(card.title).toBeNull();
    expect(card.groups.map((g) => g.key)).toEqual(["who", "shape", "what", "run"]);
    expect(card.groups[0]?.fields).toEqual([{ label: "Marka", value: "Örnek", state: "ours" }]);
  });
  it("replaces a field by its label, keeps a confirmed one, ignores a null", () => {
    const stored = {
      title: "Örnek",
      tags: [],
      groups: [
        { key: "who", fields: [{ label: "Unvan", value: "A", state: "confirmed" }] },
        { key: "shape", fields: [{ label: "Çalışan", value: "1", state: "found" }] },
        { key: "what", fields: [] },
        { key: "run", fields: [] },
      ],
      voice: null,
      for_us: [],
    };
    const card = withOurFields(stored, { " ÇALIŞAN ": "9", unvan: "B", Boş: null });
    expect(card.groups[1]?.fields[0]).toEqual({ label: "Çalışan", value: "9", state: "ours" });
    expect(card.groups[0]?.fields).toEqual([{ label: "Unvan", value: "A", state: "confirmed" }]);
    expect(JSON.stringify(card)).not.toContain("Boş");
  });
});
