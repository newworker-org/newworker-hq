// S1b: the window of a passage, the quote of a passage, and the sentences that rest on one. Pure.
// Made-up "Örnek" text only. Each test fails when its rule is taken out of src/work/passages.ts
// or the passage part of codeChecks in src/work/answerer.ts.

import { describe, expect, it } from "vitest";
import type { PacketFact } from "../src/data/answer.js";
import type { PacketPassage } from "../src/data/passages.js";
import { PASSAGE_WINDOW } from "../src/data/passages.js";
import { codeChecks } from "../src/work/answerer.js";
import {
  factHolding,
  passageQuote,
  type SentPassage,
  trimPassages,
  windowOf,
} from "../src/work/passages.js";

const passage = (text: string, ref = "p1"): SentPassage => ({
  ref,
  id: `id-${ref}`,
  recordTitle: "Örnek belge",
  recordDate: null,
  text,
  body: text,
  offset: 0,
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

const found = (body: string, id = "pid"): PacketPassage => ({
  id,
  recordId: "r",
  recordTitle: "Örnek belge",
  recordDate: null,
  body,
  anchors: [],
  score: 1,
});

describe("the window that is sent", () => {
  const filler = "Örnek dolgu cümlesi burada devam eder. ".repeat(60);
  const body = `${filler}Sonunda ambar sayımı 7 bin adet çıktı. ${filler}`;
  it("is shorter than the body, an exact piece of it, and holds the question's words", () => {
    const [p] = trimPassages([found(body)], new Map(), ["ambar", "sayımı"]);
    expect(p?.text.length).toBeLessThanOrEqual(PASSAGE_WINDOW);
    expect(p?.text.length).toBeLessThan(body.length);
    expect(p?.text).toContain("ambar sayımı 7 bin");
    expect(body.slice(p?.offset, (p?.offset ?? 0) + (p?.text.length ?? 0))).toBe(p?.text);
  });
  it("a question word in quote marks still picks the window (M2's marks)", () => {
    const [p] = trimPassages([found(body)], new Map(), ["“ambar”"]);
    expect(p?.text).toContain("ambar sayımı 7 bin");
  });
  it("a quote that is in the body but outside the window is refused", () => {
    const far = `Başka bilgi: kira bedeli 100 TL oldu. ${body}`;
    const [p] = trimPassages([found(far)], new Map(), ["ambar", "sayımı"]);
    expect(far).toContain("kira bedeli 100 TL oldu");
    const r = codeChecks(
      [
        {
          sentence: "Başka bilgi: kira bedeli 100 TL oldu.",
          passages: [{ ref: "p1", quote: "kira bedeli 100 TL oldu" }],
        },
      ],
      new Map(),
      new Map([["p1", p as SentPassage]]),
    );
    expect(r.kept).toEqual([]);
    expect(r.refused[0]?.why).toMatch(/passage quote not found/);
  });
});

describe("the quote of a passage", () => {
  it("is found letter for letter after the one fold (case, white space, quote marks), and answers the passage's own text", () => {
    const q = passageQuote(passage(TEXT), "ÖRNEK  yapı a.ş. TEMİNAT mektubu");
    expect(q).toMatchObject({ ok: true, text: "Örnek Yapı A.Ş. teminat mektubu", start: 0 });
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
  it("counts words after the quote marks are taken out", () => {
    for (const q of ["“ teminat mektubu", '" " teminat mektubu', "«teminat» ‘mektubu’"]) {
      const r = passageQuote(passage(TEXT), q);
      expect(r.ok, q).toBe(false);
      expect(!r.ok && r.why).toMatch(/shorter than 3 words/);
    }
    expect(passageQuote(passage(TEXT), "“teminat mektubu tutarı”").ok).toBe(true);
  });
  it("a curly apostrophe inside a word does not split it: Örnek’in deposu is 2 words", () => {
    const p = passage("Örnek’in deposu kapandı bugün.");
    const r = passageQuote(p, "Örnek’in deposu");
    expect(r.ok).toBe(false);
    expect(!r.ok && r.why).toMatch(/shorter than 3 words/);
    expect(passageQuote(p, "Örnek’in deposu kapandı").ok).toBe(true);
  });
  it("counts a piece between spaces as one word: A.Ş., a number with dots; a lone dash is none", () => {
    const p = passage("Örnek Yapı A.Ş. kapandı. Tutar 2.500.000 - TL olarak yazıldı.");
    for (const q of ["A.Ş. kapandı", "2.500.000 - TL", "kapandı. Tutar"]) {
      const r = passageQuote(p, q);
      expect(r.ok, q).toBe(false);
    }
    // three real pieces pass
    expect(passageQuote(p, "Yapı A.Ş. kapandı").ok).toBe(true);
    expect(passageQuote(p, "Tutar 2.500.000 - TL").ok).toBe(true); // the dash is no word, the rest are three
    expect(passageQuote(p, "Tutar 2.500.000 - TL olarak").ok).toBe(true);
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
    const withQuote = new Map([["f1", fact({ quote: TEXT, passageId: "id-p1" })]]);
    const r = codeChecks([good], withQuote, passages);
    expect(r.refused).toEqual([]);
    expect(r.kept[0]?.quoted).toEqual([]);
    expect(r.kept[0]?.cited.map((f) => f.id)).toEqual(["fact-1"]);
    expect(r.kept[0]?.notes[0]).toMatch(/given up for the fact/);
  });
  it("moves to Thinking when its quote overlaps the quote of a retired or replaced fact, by even a part", () => {
    for (const retired of [
      "Örnek Yapı A.Ş. teminat mektubu tutarı 2.500.000 TL", // inside the sentence's quote
      "teminat mektubu tutarı 2.500.000 TL olarak belirlendi", // the same words
      "Örnek Yapı A.Ş. teminat", // only the first words overlap
      "olarak belirlendi", // only the last words overlap
    ]) {
      const old = { ...p1, retired: [retired] };
      const r = codeChecks([good], byRef, new Map([["p1", old]]));
      expect(r.kept, retired).toEqual([]);
      expect(r.refused[0]?.why).toBe("passage holds a replaced fact");
    }
  });
  it("a retired quote in another place of the passage does not stop a quote elsewhere", () => {
    const two = passage(`Eski bilgi: kira bedeli 100 TL idi. ${TEXT}`);
    const old = { ...two, retired: ["kira bedeli 100 TL idi"] };
    expect(codeChecks([good], byRef, new Map([["p1", old]])).kept).toHaveLength(1);
  });
  it("a retired quote that the window edge cuts still counts, found in the whole body", () => {
    const filler = "Örnek dolgu cümlesi burada devam eder. ".repeat(40);
    const body = `${filler}${TEXT} ${filler}`;
    const [sent] = trimPassages([found(body)], new Map(), ["teminat"]);
    const p = {
      ...(sent as SentPassage),
      retired: ["mektubu tutarı 2.500.000 TL olarak belirlendi"],
    };
    expect(p.text.length).toBeLessThanOrEqual(1000);
    // the quote may be taken from what was sent; the retired fact's place is in the whole body
    const r = codeChecks(
      [
        {
          sentence: "Örnek Yapı A.Ş. teminat mektubu tutarı",
          passages: [{ ref: "p1", quote: "Örnek Yapı A.Ş. teminat mektubu tutarı" }],
        },
      ],
      byRef,
      new Map([["p1", p]]),
    );
    expect(r.refused[0]?.why).toBe("passage holds a replaced fact");
  });
  it("facts first only hands the sentence to a fact read from the same passage", () => {
    const other = new Map([["f1", fact({ quote: TEXT, passageId: "another-passage" })]]);
    const r = codeChecks([good], other, passages);
    expect(r.kept[0]?.cited).toEqual([]);
    expect(r.kept[0]?.quoted).toHaveLength(1);
    const same = new Map([["f1", fact({ quote: TEXT, passageId: "id-p1" })]]);
    expect(codeChecks([good], same, passages).kept[0]?.cited).toHaveLength(1);
  });
  it("factHolding finds nothing when no fact's quote holds it", () => {
    expect(
      factHolding("teminat mektubu tutarı", [fact({ quote: "başka bir şey yazıyor burada" })], "p"),
    ).toBeNull();
  });
});
