// Job B6B: the rules of a Brain, group and thing report (src/work/report-rules.ts, report-config.ts) and the card's
// fixed parts. Pure: no database, no model. Made-up "Örnek" data only.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CORE_SCHEMA, load } from "js-yaml";
import { describe, expect, it } from "vitest";
import { newFence } from "../src/work/grader-rules.js";
import { parseReportConfig, readReportConfig } from "../src/work/report-config.js";
import {
  fenceFor,
  groupLines,
  groupRequest,
  linksOf,
  numbersHeld,
  PEOPLE_GROUP,
  pruneScope,
  readReport,
  scopeBody,
  scopeCalls,
} from "../src/work/report-rules.js";

const ROOT = join(import.meta.dirname, "..", "..", "..");
const config = readReportConfig();
const fact = (
  n: number,
  grp: string,
  label: string | null,
  body = `Örnek bilgi ${n}`,
  sensitivity = 2,
) => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  recordId: null,
  grp,
  label,
  body,
  sensitivity,
});

describe("the groups", () => {
  it("makes one call for each group, refs run on, people apart, levels from the facts", () => {
    const calls = scopeCalls(
      [
        fact(1, "B", "Örnek alan"),
        fact(2, "B", "Örnek alan"),
        fact(3, "D", "Örnek başka"),
        fact(4, PEOPLE_GROUP, "İnsanlar", "Örnek kişi", 3),
      ],
      config,
    );
    expect(calls).toHaveLength(3);
    expect(calls.flatMap((c) => c.items.map((i) => i.ref))).toEqual(["F1", "F2", "F3", "F4"]);
    expect(calls.filter((c) => c.people)).toHaveLength(1);
    expect(calls.find((c) => c.people)?.level).toBe(3);
    expect(calls.find((c) => !c.people)?.level).toBe(2);
  });
  it("names a thing's report groups by the kind's Turkish word", () => {
    const calls = scopeCalls([fact(1, "decision", null), fact(2, "fact", null)], config);
    expect(calls.map((c) => c.label).sort()).toEqual(["Bilgiler", "Kararlar"]);
  });
  it("keeps a label inside the fence and draws the fence word again when a fact holds it", () => {
    const calls = scopeCalls([fact(1, "g", "Örnek Konu Adı")], config);
    const lines = groupLines(calls[0] as (typeof calls)[0], 400);
    expect(lines[0]).toBe("GROUP Örnek Konu Adı");
    const words = ["kitap", "kitap", "defter"];
    const fence = fenceFor(["F1 kitap burada"], () => words.shift() as string);
    expect(fence).toBe("defter");
    const request = groupRequest(lines, "abc123");
    const inside = request.split("=== DATA abc123 ===\n")[1] ?? "";
    expect(request.indexOf("Örnek Konu Adı")).toBeGreaterThan(request.indexOf("=== DATA abc123"));
    expect(inside).toContain("GROUP Örnek Konu Adı");
    expect(newFence()).not.toBe(newFence());
  });
});

describe("readReport", () => {
  const given = new Set(["F1", "F2"]);
  it("drops a ref not given, a sentence with no ref left, and a sentence over 600 characters; reads next", () => {
    const text = JSON.stringify({
      sentences: [
        { text: "Bir.", refs: ["F1", "F9"] },
        { text: "İki.", refs: ["F9"] },
        { text: "x".repeat(601), refs: ["F1"] },
        { text: "Üç.", refs: ["F2"] },
      ],
      next: [
        { text: "Adım.", refs: ["F2"] },
        { text: "Boş.", refs: [] },
      ],
    });
    const r = readReport(text, given);
    expect(r?.sentences).toEqual([
      { text: "Bir.", refs: ["F1"] },
      { text: "Üç.", refs: ["F2"] },
    ]);
    expect(r?.next).toEqual([{ text: "Adım.", refs: ["F2"] }]);
  });
  it("is null when the reply is not the fixed form, and has an empty next when it has none", () => {
    expect(readReport("not json", given)).toBeNull();
    expect(
      readReport(JSON.stringify({ sentences: [{ text: "Bir.", refs: ["F1"] }] }), given)?.next,
    ).toEqual([]);
  });
});

describe("numbersHeld", () => {
  it("compares digits with the dots and commas taken out", () => {
    expect(numbersHeld("Tutar 2.500 TL.", ["Örnek tutar 2500 TL"])).toBe(true);
    expect(numbersHeld("Tutar 3.000 TL.", ["Örnek tutar 2.500 TL"])).toBe(false);
    expect(numbersHeld("Sayı yok.", [])).toBe(true);
    expect(numbersHeld("12 Mart.", ["Tarih 12.03.2026"])).toBe(true);
  });
  it("reads Turkish thousands and decimals as numbers: a piece of a number is not held", () => {
    expect(numbersHeld("Tutar 500 TL.", ["Örnek tutar 2.500 TL"])).toBe(false);
    expect(numbersHeld("Tutar 000 TL.", ["Örnek tutar 2.500 TL"])).toBe(false);
    expect(numbersHeld("Tutar 2 TL.", ["Örnek tutar 2.000 TL"])).toBe(false);
    expect(numbersHeld("Oran 25.", ["Örnek oran 2,5"])).toBe(false);
    expect(numbersHeld("Oran 2,5.", ["Örnek oran 2,50"])).toBe(true);
    expect(numbersHeld("Tutar 1.250.000 TL.", ["Örnek tutar 1250000 TL"])).toBe(true);
    expect(numbersHeld("Tutar 2.500,75 TL.", ["Örnek tutar 2500,75 TL"])).toBe(true);
    expect(numbersHeld("Tutar 500 TL.", ["Örnek tutar 1.250.500 TL"])).toBe(false);
  });
});

describe("the body, the links and the prune", () => {
  const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const idOf = new Map([1, 2, 3, 4, 5, 6].map((n) => [`F${n}`, id(n)] as const));
  const s = (t: string, ref: string) => ({ text: t, refs: [ref] });
  const body = scopeBody(
    {
      sentences: [s("a", "F1"), s("b", "F2"), s("c", "F3")],
      people: [s("p", "F4")],
      next: [s("n", "F5")],
      changed: [{ text: "ch", claims: [id(6)] }],
      gaps: [{ text: "gp", claims: [id(7)] }],
    },
    idOf,
  );
  it("cites every list and links every fact seen, used for the cited ones only", () => {
    const links = linksOf([id(1), id(2), id(3), id(4), id(5), id(6), id(7), id(8)], body);
    expect(links).toHaveLength(8);
    expect(links.filter((l) => l.used).map((l) => l.id)).toEqual([1, 2, 3, 4, 5, 6, 7].map(id));
    expect(links.find((l) => l.id === id(8))?.used).toBe(false);
  });
  it("prunes lines whose facts left, over all six lists, and null when too few remain", () => {
    const links = linksOf([id(1), id(2), id(3), id(4), id(5), id(6), id(7)], body);
    const live = new Set([id(1), id(2), id(3), id(5), id(7)]);
    const kept = pruneScope(body, links, live, 3);
    expect(kept?.body.people).toEqual([]);
    expect(kept?.body.changed).toEqual([]);
    expect(kept?.body.next).toHaveLength(1);
    expect(kept?.body.gaps).toHaveLength(1);
    expect(kept?.links.map((l) => l.id)).not.toContain(id(4));
    expect(pruneScope(body, links, new Set([id(1)]), 3)).toBeNull();
  });
});

describe("config/reports.yaml and the card", () => {
  it("refuses an unknown key", () => {
    const text = readFileSync(join(ROOT, "config", "reports.yaml"), "utf8");
    expect(() => parseReportConfig(`${text}\nsurprise: 1\n`)).toThrow(/not valid/);
    expect(config.rewriteAfter).toBe(20);
  });
  it("keeps the batch steps and adds the two fixed steps and their JSON forms", () => {
    const card = load(readFileSync(join(ROOT, "workers", "reporter.yaml"), "utf8"), {
      schema: CORE_SCHEMA,
    }) as { instructions: string; starts_on: string[]; does: string };
    expect(card.instructions).toContain('STEP "area"');
    expect(card.instructions).toContain('STEP "upload"');
    expect(card.instructions).toContain('STEP "group"');
    expect(card.instructions).toContain('STEP "report"');
    expect(card.instructions).toContain(
      'Answer with JSON only: {"sentences": [{"text": "...", "refs": ["F1"]}]}',
    );
    expect(card.instructions).toContain(
      'Answer with JSON only: {"sentences": [{"text": "...", "refs": ["F1"]}], "next": [{"text": "...", "refs": ["F2"]}]}',
    );
    expect(card.starts_on).toEqual(["hand", "schedule"]);
  });
});
