// Task R19a: the Reader's end dates, by code only (no model, no database). Örnek names only.

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CORE_SCHEMA, load } from "js-yaml";
import { describe, expect, it } from "vitest";
import { pick, sheetOf } from "../src/cli/engine-links-a.js";
import { datesFor, parseReply } from "../src/work/reader.js";
import { cardText, endDateOf, linkProblem, type Side, TRIGGERS } from "../src/work/reader-ends.js";
import { PLAIN_SEARCH, readSearchConfig } from "../src/work/search-config.js";

const ROOT = join(import.meta.dirname, "..", "..", "..");
const card = (
  load(readFileSync(join(ROOT, "workers", "reader.yaml"), "utf8"), { schema: CORE_SCHEMA }) as {
    instructions: string;
  }
).instructions;

describe("the end date of a fact (R19a)", () => {
  // One sentence per trigger word, each with a date written inside it.
  const cases: [string, string][] = [
    ["kadar", "Örnek Depo kirası 1 Mart 2025'e kadar 40.000 TL idi."],
    ["tarihine kadar", "Örnek Depo kirası 1 Mart 2025 tarihine kadar 40.000 TL olarak ödendi."],
    ["artık", "Örnek Depo kirası 1 Mart 2025 tarihinden itibaren artık 40.000 TL değildir."],
    [
      "yerine",
      "Örnek Depo kirası 40.000 TL idi, 1 Mart 2025 tarihli sözleşme yerine yenisi geçti.",
    ],
    [
      "yürürlükten kaldırılmıştır",
      "Örnek Tarife 1 Mart 2025 tarihinde yürürlükten kaldırılmıştır.",
    ],
    ["sona ermiştir", "Örnek Hizmet sözleşmesi 1 Mart 2025 tarihinde sona ermiştir."],
    ["değişik", "Madde 4 (Değişik 1 Mart 2025) uyarınca Örnek Depo kirası değişmiştir."],
  ];
  for (const [word, quote] of cases) {
    it(`the trigger word "${word}" lets the end date pass`, () => {
      expect(endDateOf("2025-03-01", quote)).toEqual({ trueTo: "2025-03-01" });
    });
  }
  it("every trigger word of the card has a case above", () => {
    expect(TRIGGERS.length).toBe(6);
    for (const t of TRIGGERS) expect(cases.some(([w]) => w.includes(t.word))).toBe(true);
  });

  it("a plan or a deadline is never an end date", () => {
    for (const quote of [
      "Örnek Yapı raporu 1 Mart 2025'e kadar teslim edilecek.",
      "Örnek İhale için son başvuru 1 Mart 2025'e kadar yapılabilir.",
      "Örnek Fatura vadesi 1 Mart 2025'e kadar uzatıldı.",
      "Örnek Depo kirası 1 Mart 2025'e kadar ödenmelidir.",
      "Örnek Ofis 1 Mart 2025'e kadar taşınacak.",
      "Örnek Şirket hedefi 1 Mart 2025'e kadar yüzde on büyümektir.",
    ]) {
      expect(endDateOf("2025-03-01", quote), quote).toEqual({ drop: "end_deadline" });
    }
  });

  it("a date that is not written in the quote is dropped", () => {
    expect(endDateOf("2025-04-01", "Örnek Depo kirası 1 Mart 2025'e kadar 40.000 TL idi.")).toEqual(
      { drop: "end_not_in_quote" },
    );
    expect(
      endDateOf("belki bahar", "Örnek Depo kirası 1 Mart 2025'e kadar 40.000 TL idi."),
    ).toEqual({ drop: "end_bad_date" });
  });

  it("a date with no trigger word is not an end date", () => {
    expect(endDateOf("2025-03-01", "Örnek Depo kirası 1 Mart 2025 günü 40.000 TL oldu.")).toEqual({
      drop: "end_no_trigger",
    });
  });

  it("none given: null", () => {
    expect(endDateOf(undefined, "Örnek Depo kirası 1 Mart 2025'e kadar 40.000 TL idi.")).toBeNull();
    expect(endDateOf(null, "x")).toBeNull();
  });

  it("a date used as the end is never also the start", () => {
    const quote = "Örnek Depo kirası 1 Mart 2025'e kadar 40.000 TL idi.";
    const fact = { true_from: null, date_basis: null };
    expect(datesFor(fact, quote, []).trueFrom).toBe("2025-03-01"); // today's reading, unchanged
    expect(datesFor(fact, quote, [], "2025-03-01")).toEqual({ trueFrom: null, dateBasis: null });
    // another date in the quote stays the start
    const two = "Örnek Depo kirası 1 Ocak 2024 ile 1 Mart 2025'e kadar 40.000 TL idi.";
    expect(datesFor(fact, two, [], "2025-03-01")).toEqual({
      trueFrom: "2024-01-01",
      dateBasis: "stated",
    });
    // the model's own start may not be the end date either
    expect(
      datesFor({ true_from: "2025-03-01", date_basis: "assumed" }, quote, [], "2025-03-01"),
    ).toEqual({ trueFrom: null, dateBasis: null });
  });
});

describe("one fact replaces another (R19a)", () => {
  const side = (o: Partial<Side>): Side => ({
    pos: 1,
    aboutId: "t1",
    section: "B",
    passageAt: 0,
    quote: "1 Mart 2025'e kadar 40.000 TL idi",
    trueFrom: null,
    dateBasis: null,
    trueTo: "2025-03-01",
    ...o,
  });
  const newer = (o: Partial<Side> = {}) =>
    side({ pos: 2, quote: "bu tarihten sonra 55.000 TL'dir", trueTo: null, ...o });

  it("the new fact closes the old one on the old fact's end date", () => {
    expect(linkProblem(side({}), newer())).toEqual({ closeOn: "2025-03-01" });
  });
  it("with no end date on the old one, the stated start of the new one closes it", () => {
    expect(
      linkProblem(
        side({ trueTo: null }),
        newer({
          quote: "(Değişik 1 Mart 2025) kira 55.000 TL'dir",
          trueFrom: "2025-03-01",
          dateBasis: "stated",
        }),
      ),
    ).toEqual({ closeOn: "2025-03-01" });
    expect(linkProblem(side({ trueTo: null }), newer())).toEqual({ problem: "ref_no_date" });
  });
  it("another thing, another section, or far apart: no link", () => {
    expect(linkProblem(side({}), newer({ aboutId: "t2" }))).toEqual({ problem: "ref_other_thing" });
    expect(linkProblem(side({}), newer({ section: "C" }))).toEqual({
      problem: "ref_other_section",
    });
    expect(linkProblem(side({}), newer({ passageAt: 2 }))).toEqual({ problem: "ref_far" });
    expect(linkProblem(side({}), newer({ passageAt: 1 }))).toEqual({ closeOn: "2025-03-01" });
  });
  it("the reference must point at an earlier fact", () => {
    expect(linkProblem(newer(), side({}))).toEqual({ problem: "ref_not_earlier" });
  });
  it("the old-value trap: a fact told as the old value sets an end and replaces nothing", () => {
    const old = "Eski kira 1 Mart 2025'e kadar 40.000 TL idi.";
    expect(endDateOf("2025-03-01", old)).toEqual({ trueTo: "2025-03-01" });
    expect(linkProblem(side({}), newer({ quote: "Eski kira 40.000 TL idi" }))).toEqual({
      problem: "ref_old_value",
    });
  });
  it("a plan in the new fact is no replacement", () => {
    expect(linkProblem(side({}), newer({ quote: "kira 55.000 TL olacak" }))).toEqual({
      problem: "ref_deadline",
    });
  });
  it("a link whose close date is before the old start is refused", () => {
    expect(linkProblem(side({ trueFrom: "2026-01-01" }), newer())).toEqual({
      problem: "ref_before_start",
    });
  });
});

describe("the switch is off as shipped, and off equals today (R19a)", () => {
  it("config/search.yaml and the plain setting say off", () => {
    expect(readSearchConfig().readerEndDates).toBe(false);
    expect(PLAIN_SEARCH.readerEndDates).toBe(false);
  });
  it("the card without its end-dates part is the old card, letter for letter", () => {
    const off = cardText(card, false);
    expect(createHash("sha256").update(off).digest("hex")).toBe(
      // T8-3 (page 8): the card's thing rules changed on purpose (kinds, full names, no title subject, own name).
      // R4.2 (0071): and again, on purpose: a fact's scope, a target, a rule's state and its time kind.
      // Engine line, step 2 (15 Dec 2026): and again, on purpose: what to keep and what to drop in place of "write
      // every fact", one fact for each person of a line of roles, and a whole short sentence as a quote.
      "91167c157e00409f19799e7071ba140743135f5daea1a6a8f3d3febcdac457d7",
    );
    expect(off).not.toContain("true_to");
    expect(off).not.toContain("replaces_ref");
  });
  it("on, the card names both fields and the trigger words", () => {
    const on = cardText(card, true);
    expect(on).toContain('"true_to"');
    expect(on).toContain('"replaces_ref"');
    expect(on).not.toContain("=== END DATES");
    for (const t of TRIGGERS) expect(on).toContain(t.word);
    expect(on.startsWith(cardText(card, false).trimEnd())).toBe(true);
  });
  it("a reply with the two new fields still parses; a slip in them loses nothing", () => {
    const fact = {
      thing: { name: "Örnek A.Ş.", kind: "company" },
      statement: "x",
      quote: "y",
      section: "B",
    };
    const got = parseReply(
      JSON.stringify({
        facts: [{ ...fact, true_to: "2025-03-01", replaces_ref: "bir" }],
        gaps: [],
      }),
    );
    expect(got.ok && got.facts.length).toBe(1);
    expect(got.ok && got.skipped).toEqual([]);
  });
});

describe("the link sheet (R19a)", () => {
  const links = Array.from({ length: 30 }, (_, i) => ({
    oldId: `o${i}`,
    newId: `n${i}`,
    oldQuote: `eski ${i}`,
    newQuote: `yeni ${i}`,
    oldTitle: "Örnek A",
    newTitle: "Örnek B",
    trueTo: "2025-03-01",
  }));
  it("the same seed picks the same links, another seed others", () => {
    expect(pick(links, 20, 7).map((l) => l.oldId)).toEqual(pick(links, 20, 7).map((l) => l.oldId));
    expect(pick(links, 20, 7).map((l) => l.oldId)).not.toEqual(
      pick(links, 20, 8).map((l) => l.oldId),
    );
    expect(pick(links, 20, 7)).toHaveLength(20);
  });
  it("the sheet holds both quotes and no verdict", () => {
    const sheet = sheetOf(links.slice(0, 2));
    expect(sheet).toContain("Old quote: eski 0");
    expect(sheet).toContain("New quote: yeni 1");
    expect(sheet).not.toMatch(/right: |wrong: |verdict:/i);
  });
});
