// S1b: the window of a passage, the quote of a passage, and the sentences that rest on one. Pure.
// Made-up "Örnek" text only. Each test fails when its rule is taken out of src/work/passages.ts
// or the passage part of codeChecks in src/work/answerer.ts.

import { describe, expect, it } from "vitest";
import type { PacketFact } from "../src/data/answer.js";
import { PASSAGE_WINDOW } from "../src/data/passages.js";
import { codeChecks } from "../src/work/answerer.js";
import { factHolding, passageQuote, type SentPassage, windowOf } from "../src/work/passages.js";

const passage = (text: string, ref = "p1"): SentPassage => ({
  ref,
  id: `id-${ref}`,
  recordTitle: "Örnek belge",
  recordDate: null,
  text,
  facts: [],
  anchors: ["anchor"],
  retired: [],
});
const TEXT = "Örnek Yapı A.Ş. teminat mektubu tutarı 2.500.000 TL olarak belirlendi.";
const fact = (over: Partial<PacketFact> = {}): PacketFact => ({
  id: "fact-1",
  kind: "fact",
  statement: "Örnek Yapı A.Ş. teminat mektubu verdi.",
  quote: null,
  thing: null,
  section: "B",
  passageId: null,
  trueFrom: null,
  trueTo: null,
  dateBasis: null,
  learned: "2026-11-01",
  score: 1,
  ...over,
});

describe("the window of a passage", () => {
  it("a short passage goes whole; a long one is cut to the window, from where the question's words are", () => {
    expect(windowOf(TEXT, ["teminat"])).toBe(TEXT);
    const filler = "Örnek dolgu cümlesi burada devam eder. ".repeat(80);
    const body = `${filler}Asıl bilgi: teminat mektubu 5 milyon TL oldu. ${filler}`;
    const w = windowOf(body, ["teminat"]);
    expect(w.length).toBeLessThanOrEqual(PASSAGE_WINDOW);
    expect(w).toContain("teminat mektubu 5 milyon TL");
    // exact text of the passage, never a changed one
    expect(body).toContain(w);
  });
  it("a long passage with no word found is cut from the start", () => {
    const body = "Örnek dolgu cümlesi burada devam eder. ".repeat(80);
    expect(windowOf(body, ["bulunmayan"])).toBe(body.slice(0, windowOf(body, []).length));
  });
});

describe("the quote of a passage", () => {
  it("is found letter for letter after the one fold (case, white space, quote marks), and answers the passage's own text", () => {
    const q = passageQuote(passage(TEXT), "ÖRNEK  yapı a.ş. TEMİNAT mektubu");
    expect(q).toEqual({ ok: true, text: "Örnek Yapı A.Ş. teminat mektubu" });
  });
  it("is refused when one letter, number or word differs", () => {
    for (const bad of [
      "teminat mektubu tutarı 2.500.001 TL",
      "teminat mektubu tutarı 2.500.000 USD",
      "teminat mektubu bedeli 2.500.000 TL",
    ]) {
      const q = passageQuote(passage(TEXT), bad);
      expect(q.ok).toBe(false);
      expect(!q.ok && q.why).toMatch(/passage quote not found/);
    }
  });
  it("is refused when it is shorter than 3 words or cuts a word in half", () => {
    expect(passageQuote(passage(TEXT), "teminat mektubu").ok).toBe(false);
    expect(passageQuote(passage(TEXT), "eminat mektubu tutarı").ok).toBe(false);
  });
});

describe("a Known sentence that rests on a passage", () => {
  const p1 = passage(TEXT);
  const passages = new Map([["p1", p1]]);
  const f1 = fact();
  const byRef = new Map([["f1", f1]]);
  const sentence = "Örnek Yapı A.Ş. teminat mektubu tutarı 2.500.000 TL olarak belirlendi.";
  const good = {
    sentence,
    passages: [
      { ref: "p1", quote: "ÖRNEK YAPI A.Ş. teminat mektubu tutarı 2.500.000 TL olarak belirlendi" },
    ],
  };

  it("is kept, and keeps the passage's own text as the quote, not the model's copy", () => {
    const r = codeChecks([good], byRef, passages);
    expect(r.refused).toEqual([]);
    expect(r.kept[0]?.quoted).toEqual([
      {
        ref: "p1",
        id: "id-p1",
        quote: "Örnek Yapı A.Ş. teminat mektubu tutarı 2.500.000 TL olarak belirlendi",
      },
    ]);
    expect(r.kept[0]?.cited).toEqual([]);
  });
  it("is refused when the quote is not in the passage letter for letter", () => {
    const r = codeChecks(
      [
        {
          ...good,
          passages: [{ ref: "p1", quote: "teminat mektubu tutarı 2.500.001 TL olarak belirlendi" }],
        },
      ],
      byRef,
      passages,
    );
    expect(r.kept).toEqual([]);
    expect(r.refused[0]?.why).toMatch(/passage quote not found/);
  });
  it("is refused when the quote lies outside the window that was sent", () => {
    const cut = passage("Örnek başka bir cümle yazıldı.");
    const r = codeChecks([good], byRef, new Map([["p1", cut]]));
    expect(r.refused[0]?.why).toMatch(/passage quote not found/);
  });
  it("is refused when it names a passage that was not sent", () => {
    const r = codeChecks([{ ...good, passages: [{ ref: "p9", quote: "x y z" }] }], byRef, passages);
    expect(r.refused[0]?.why).toMatch(/passage not sent/);
  });
  it("is tested against the quote: a number, a name or a denial the quote does not hold is refused", () => {
    for (const said of [
      "Örnek Yapı A.Ş. teminat mektubu tutarı 3.000.000 TL olarak belirlendi.",
      "Örnek Yapı A.Ş. teminat mektubu tutarı 2.500.000 TL olarak belirlenmedi.",
      "Örnek Bina A.Ş. teminat mektubu tutarı 2.500.000 TL olarak belirlendi.",
    ]) {
      const r = codeChecks([{ ...good, sentence: said }], byRef, passages);
      expect(r.kept).toEqual([]);
    }
  });
  it("cannot be a count or a sum", () => {
    const r = codeChecks([{ ...good, count: 1 }], byRef, passages);
    expect(r.refused[0]?.why).toMatch(/count or a sum cannot rest on a passage/);
  });
  it("names one source: a fact and a passage together are refused", () => {
    const r = codeChecks([{ ...good, facts: ["f1"] }], byRef, passages);
    expect(r.kept).toEqual([]);
    expect(r.refused[0]?.why).toMatch(/names 2 facts/);
  });
  it("facts first: a fact whose own quote holds the passage quote takes its place", () => {
    const withQuote = new Map([["f1", fact({ quote: TEXT })]]);
    const r = codeChecks([good], withQuote, passages);
    expect(r.refused).toEqual([]);
    expect(r.kept[0]?.quoted).toEqual([]);
    expect(r.kept[0]?.cited.map((f) => f.id)).toEqual(["fact-1"]);
    expect(r.kept[0]?.notes[0]).toMatch(/given up for the fact/);
  });
  it("moves to Thinking when its quote holds the quote of a retired or replaced fact", () => {
    const old = { ...p1, retired: ["teminat mektubu tutarı 2.500.000 TL"] };
    const r = codeChecks([good], byRef, new Map([["p1", old]]));
    expect(r.kept).toEqual([]);
    expect(r.refused[0]?.why).toBe("passage holds a replaced fact");
    // a retired quote of fewer than 3 words is not compared
    const tiny = { ...p1, retired: ["teminat mektubu"] };
    expect(codeChecks([good], byRef, new Map([["p1", tiny]])).kept).toHaveLength(1);
  });
  it("factHolding finds nothing when no fact's quote holds it", () => {
    expect(
      factHolding("teminat mektubu tutarı", [fact({ quote: "başka bir şey yazıyor burada" })]),
    ).toBeNull();
  });
});
