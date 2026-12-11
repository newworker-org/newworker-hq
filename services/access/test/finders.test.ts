// The TypeScript finders are a copy of the record service's finders. The sample file keeps the
// two equal: the same texts, the same spans (in code points there, converted here). The parity
// file is Python's own answer (eval/pii/parity.py, kept fresh by the record service's
// test_pii_parity.py) on the samples with every separator and on values wrapped across a line.

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { findIdentifiers, MAX_PASSES } from "../src/model/finders.js";

type Sample = {
  note: string;
  text: string;
  spans: { kind: string; start: number; end: number }[];
};

const here = dirname(fileURLToPath(import.meta.url));
const samples = JSON.parse(
  readFileSync(resolve(here, "../../../eval/pii/samples.ornek.json"), "utf8"),
) as Sample[];

const parity = JSON.parse(
  readFileSync(resolve(here, "../../../eval/pii/parity.ornek.json"), "utf8"),
) as Sample[];

const inCodePoints = (text: string, i: number) => Array.from(text.slice(0, i)).length;

describe("findIdentifiers", () => {
  it("has samples to hold the two copies together", () => {
    expect(samples.length).toBeGreaterThan(20);
  });

  it.each(samples.map((s) => [s.note, s] as const))("%s", (_note, sample) => {
    const found = findIdentifiers(sample.text).map((f) => ({
      kind: f.kind,
      start: inCodePoints(sample.text, f.start),
      end: inCodePoints(sample.text, f.end),
    }));
    expect(found).toEqual(sample.spans);
  });

  it("leaves 10,000 random ids untouched, alone and inside a sentence", () => {
    // mulberry32: the same ids every run. About 1 in 1,500 random ids held a card, a T.C.
    // number or a phone before UUIDs were left out.
    let a = 20261211;
    const next = () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const hex = (n: number) =>
      Array.from({ length: n }, () => Math.floor(next() * 16).toString(16)).join("");
    const touched: string[] = [];
    for (let i = 0; i < 10_000; i++) {
      // Version 4 and variant 8 to b, as gen_random_uuid() writes them.
      const id = `${hex(8)}-${hex(4)}-4${hex(3)}-${"89ab"[Math.floor(next() * 4)]}${hex(3)}-${hex(12)}`;
      const text = i % 2 === 0 ? id : `Örnek iş ${id.toUpperCase()}, sıra ${i}.`;
      if (findIdentifiers(text).length > 0) touched.push(text);
    }
    expect(touched).toEqual([]);
  });

  it("still finds a real card or T.C. number written in the shape of an id", () => {
    // Without the version and variant digits it is not an id: a card 4-4-4-4 fits groups 2 to 5.
    for (const text of [
      "deadbeef-4111-1111-1111-1111deadbeef",
      "12345678-4111-1111-1111-1111abcdefab",
      "kart deadbeef-4111-1111-1111-1111deadbeef son",
      "abcdefab-abcd-abcd-abcd-a10000000146",
    ]) {
      expect(findIdentifiers(text).length, text).toBeGreaterThan(0);
    }
  });

  it("leaves an id alone after an emoji", () => {
    const text =
      "😀 c9f92de0-7faa-43de-b87d-489196318274 ve 😀 4ac611ec-b5c8-4944-9122-85231ff83408";
    expect(findIdentifiers(text)).toEqual([]);
  });

  it("still finds a real card, T.C. number and phone written next to an id", () => {
    const id = "4ac611ec-b5c8-4944-9122-85231ff83408";
    for (const [value, kind] of [
      ["4111 1111 1111 1111", "card"],
      ["10000000146", "tc_kimlik"],
      ["0528 123 45 67", "phone"],
    ] as const) {
      const text = `${id} ${value} ${id}`;
      const found = findIdentifiers(text);
      expect(found.map((f) => [f.kind, text.slice(f.start, f.end)])).toEqual([[kind, value]]);
    }
  });

  it("finds exactly what personal.py finds, over every separator", () => {
    expect(parity.length).toBeGreaterThan(1000);
    const differ: string[] = [];
    for (const sample of parity) {
      const found = findIdentifiers(sample.text).map((f) => ({
        kind: f.kind,
        start: inCodePoints(sample.text, f.start),
        end: inCodePoints(sample.text, f.end),
      }));
      if (JSON.stringify(found) !== JSON.stringify(sample.spans)) differ.push(sample.note);
    }
    expect(differ).toEqual([]);
  });

  it("covers NEL, U+001C to U+001F and U+FEFF in the parity file", () => {
    for (const code of ["0085", "001C", "001D", "001E", "001F", "FEFF", "2028", "3000"]) {
      expect(parity.some((s) => s.note.includes(`[U+${code}]`))).toBe(true);
    }
  });

  it("covers values that touch in the parity file: pairs both ways, threes, beside an emoji", () => {
    const kinds = ["card", "email", "iban", "phone", "plate", "tc_kimlik"];
    for (const a of kinds) {
      for (const b of kinds) {
        expect(parity.some((s) => s.note.startsWith(`touching pair: ${a} 1 then ${b} 1`))).toBe(
          true,
        );
        expect(parity.some((s) => s.note === `touching pair beside an emoji: ${a} then ${b}`)).toBe(
          true,
        );
      }
    }
    expect(parity.filter((s) => s.note.startsWith("touching three: "))).toHaveLength(216);
    expect(parity.some((s) => s.note === "touching: e-mail then phone")).toBe(true);
  });

  it("returns on a text of 200,000 digits and separators", () => {
    const groups = ["123", "45", "6789", "0", "98765"];
    const seps = [" ", "-", ". ", "\n"];
    let text = "";
    for (let i = 0; text.length < 200_000; i++) {
      text += `${groups[i % groups.length]}${seps[i % seps.length]}`;
    }
    const found = findIdentifiers(text);
    expect(found.length).toBeLessThanOrEqual(500);
    const digits = "7".repeat(200_000);
    expect(findIdentifiers(digits)).toEqual([]);
    const spaced = "1 ".repeat(100_000);
    expect(Array.isArray(findIdentifiers(spaced))).toBe(true);
  });
});

// Values written with no space between them. Each finder wants a boundary on each side of a value,
// so two that touch used to hide each other: one was cut short, or neither was found.
describe("findIdentifiers: values that touch", () => {
  const PHONE = "0528 123 45 67";
  const IBAN = "TR14 0000 0001 2345 6789 0123 45";
  const MAIL = "ornek@example.com";
  const found = (text: string) =>
    findIdentifiers(text).map((f) => [f.kind, text.slice(f.start, f.end)]);

  it("finds both of a phone and an e-mail, an IBAN and an e-mail, an e-mail and a phone", () => {
    expect(found(`Örnek Ali ${PHONE}${MAIL}`)).toEqual([
      ["phone", PHONE],
      ["email", MAIL],
    ]);
    expect(found(`${IBAN}${MAIL}`)).toEqual([
      ["iban", IBAN],
      ["email", MAIL],
    ]);
    expect(found(`${MAIL}${PHONE}`)).toEqual([
      ["email", MAIL],
      ["phone", PHONE],
    ]);
  });

  it("finds three in a row", () => {
    expect(found(`Örnek: 10000000146${PHONE}4111111111111111 son.`)).toEqual([
      ["tc_kimlik", "10000000146"],
      ["phone", PHONE],
      ["card", "4111111111111111"],
    ]);
    expect(found(`Örnek: ${MAIL}${IBAN}${PHONE} son.`)).toEqual([
      ["email", MAIL],
      ["iban", IBAN],
      ["phone", PHONE],
    ]);
  });

  // Every value of the samples that hold one, by kind.
  const byKind = new Map<string, string[]>();
  for (const s of samples) {
    if (s.spans.length !== 1) continue;
    const p = s.spans[0] as Sample["spans"][number];
    const chars = Array.from(s.text);
    byKind.set(p.kind, [...(byKind.get(p.kind) ?? []), chars.slice(p.start, p.end).join("")]);
  }
  const kinds = [...byKind.keys()].sort();
  /** What of `values`, glued after `lead`, no span covers, and what a span covers outside them. */
  const gaps = (lead: string, values: string[], tail: string): string[] => {
    const text = `${lead}${values.join("")}${tail}`;
    const covered = new Uint8Array(text.length);
    const out: string[] = [];
    for (const f of findIdentifiers(text)) {
      covered.fill(1, f.start, f.end);
      if (f.start < lead.length || f.end > text.length - tail.length) {
        out.push(`${JSON.stringify(text)}: ${f.kind} reaches past the values`);
      }
    }
    if (covered.subarray(lead.length, text.length - tail.length).includes(0)) {
      out.push(`${JSON.stringify(text)}: a part of a value is not found`);
    }
    return out;
  };

  it("every value of every kind glued to every other, in both orders: nothing is left", () => {
    expect(kinds).toEqual(["card", "email", "iban", "phone", "plate", "tc_kimlik"]);
    const misses: string[] = [];
    let pairs = 0;
    for (const a of kinds) {
      for (const b of kinds) {
        for (const x of byKind.get(a) as string[]) {
          for (const y of byKind.get(b) as string[]) {
            pairs++;
            misses.push(...gaps("Örnek: ", [x, y], " son."));
          }
        }
      }
    }
    expect(pairs).toBeGreaterThan(1500);
    expect(misses).toEqual([]);
  });

  it("every three kinds in a row, and beside characters outside the BMP: nothing is left", () => {
    const misses: string[] = [];
    for (const a of kinds) {
      for (const b of kinds) {
        const x = (byKind.get(a) as string[])[0] as string;
        const y = (byKind.get(b) as string[])[0] as string;
        misses.push(...gaps("😀", [x, y], "😀 son"));
        for (const c of kinds) {
          misses.push(...gaps("Örnek: ", [x, y, (byKind.get(c) as string[])[0] as string], "."));
        }
      }
    }
    expect(misses).toEqual([]);
  });

  it("finds a phone written spaced with 90 and no plus", () => {
    const found = (text: string) =>
      findIdentifiers(text).map((s) => [s.kind, text.slice(s.start, s.end)]);
    expect(found("Tel 90 528 123 45 67 ara.")).toEqual([["phone", "90 528 123 45 67"]]);
    expect(found("Tel 90 (528) 123 45 67 ara.")).toEqual([["phone", "90 (528) 123 45 67"]]);
    expect(found("Tel 90-528-123-45-67")).toEqual([["phone", "90-528-123-45-67"]]);
    expect(found("Kod 90 628 123 45 67 son.")).toEqual([]);
    expect(found("Kod 190 528 123 45 67 son.")).toEqual([]);
    expect(found("Kod 90 528 123 45 678 son.")).toEqual([]);
    expect(found("Tel (90) 528 123 45 67 ara.")).toEqual([["phone", "(90) 528 123 45 67"]]);
    expect(found("Tel (90)528 123 45 67 ara.")).toEqual([["phone", "(90)528 123 45 67"]]);
    expect(found("Tel 90  528 123 45 67 ara.")).toEqual([["phone", "90  528 123 45 67"]]);
    expect(found("Tel (90)   (528) 123 45 67")).toEqual([["phone", "(90)   (528) 123 45 67"]]);
    // Twins: a wrong area digit, a digit before, four spaces, and a line break after the 90.
    expect(found("Kod (90) 628 123 45 67 son.")).toEqual([]);
    expect(found("Kod 1(90) 528 123 45 67 son.")).toEqual([]);
    expect(found("Kod 90    528 123 45 67 son.")).toEqual([]);
    expect(found("Kod 90\n528 123 45 67 son.")).toEqual([]);
    // The plus or the 00 in brackets, and a dash with spaces round it after the 90.
    expect(found("Tel (+90) 528 123 45 67 ara")).toEqual([["phone", "(+90) 528 123 45 67"]]);
    expect(found("Tel (0090) 528 123 45 67 ara")).toEqual([["phone", "(0090) 528 123 45 67"]]);
    expect(found("Tel 90 - 528 123 45 67 ara")).toEqual([["phone", "90 - 528 123 45 67"]]);
    expect(found("Tel (+90)(528) 123 45 67")).toEqual([["phone", "(+90)(528) 123 45 67"]]);
    // Twins: a wrong area digit, a digit before, one digit too many.
    expect(found("Kod (+90) 628 123 45 67 son.")).toEqual([]);
    expect(found("Kod (0090) 628 123 45 67 son.")).toEqual([]);
    expect(found("Kod 90 - 628 123 45 67 son.")).toEqual([]);
    expect(found("Kod 1(+90) 528 123 45 67 son.")).toEqual([]);
    expect(found("Kod (+90) 528 123 45 678 son.")).toEqual([]);
  });

  it("a long number is not cut into a value and a leftover", () => {
    for (const text of [
      "Kod 41111111111111111115 son.",
      "Kod 411111111111111111 son.",
      "Kod 710000000146033 son.",
      `Kod ${"7".repeat(40)} son.`,
    ]) {
      expect(findIdentifiers(text)).toEqual([]);
    }
  });

  it("finds a T.C. number in a run of 12 to 14 digits, at any of its windows of 11", () => {
    const found = (text: string) =>
      findIdentifiers(text).map((s) => [s.kind, text.slice(s.start, s.end)]);
    expect(found("Sıra 110000000146 tamam.")).toEqual([["tc_kimlik", "10000000146"]]);
    expect(found("Kod 1000000014600 son.")).toEqual([["tc_kimlik", "10000000146"]]);
    expect(found("Sıra 1210000000146 tamam.")).toEqual([["tc_kimlik", "10000000146"]]);
    expect(found("Sipariş 123456789012 tamam.")).toEqual([]);
    expect(found("Sipariş 1234567890123 tamam.")).toEqual([]);
    expect(found("Kod 10000000146000 son.")).toEqual([["tc_kimlik", "10000000146"]]);
    expect(found("Sıra 7100000001460 tamam.")).toEqual([["tc_kimlik", "10000000146"]]);
    expect(found("Sıra 71000000014603 tamam.")).toEqual([["tc_kimlik", "10000000146"]]);
    expect(found("Sipariş 12345678901234 tamam.")).toEqual([]);
    expect(found("Kod 710000000146033 son.")).toEqual([]);
  });

  it("runs again while a pass finds more, and marks the whole text past the last pass", () => {
    expect(MAX_PASSES).toBe(8);
    const phone = PHONE.replaceAll(" ", "");
    const thirty = `Örnek ${phone.repeat(30)}`;
    const spans = findIdentifiers(thirty);
    expect(spans).toHaveLength(30);
    expect(spans.every((s, i) => s.kind === "phone" && s.start === 6 + 11 * i)).toBe(true);
    const many = findIdentifiers(`Örnek ${phone.repeat(120)}`);
    expect(many).toHaveLength(120);
    expect(many.every((s, i) => s.kind === "phone" && s.start === 6 + 11 * i)).toBe(true);
    // Two values that touch only each other free nothing when both are blanked: one pass does.
    const pair = `Örnek ${PHONE}${MAIL} son.`;
    expect(findIdentifiers(pair, 500, 1).map((s) => s.kind)).toEqual(["phone", "email"]);
    // The first pass finds a value that touches a sign, so a second pass looks again around it.
    // With one pass allowed, the whole text is one value.
    const glued = `Örnek ${PHONE}${MAIL}, son.`;
    expect(findIdentifiers(glued, 500, 2).map((s) => s.kind)).toEqual(["phone", "email"]);
    expect(findIdentifiers(glued, 500, 2)).toEqual(findIdentifiers(glued));
    expect(findIdentifiers(glued, 500, 1)).toEqual([
      { kind: "phone", start: 0, end: glued.length },
    ]);
  });

  it("gives UTF-16 offsets beside characters outside the BMP", () => {
    const text = `😀😀 ${MAIL}${PHONE} 🚀`;
    expect(found(text)).toEqual([
      ["email", MAIL],
      ["phone", PHONE],
    ]);
  });

  it("reads a 2,000-character line dense with numbers in tens of milliseconds", () => {
    // A fixed line of digits, spaces, dashes and dots, with three values glued here and there.
    let seed = 7;
    const next = () => {
      seed = (seed * 48271) % 2147483647;
      return seed / 2147483647;
    };
    const chars = "0123456789 0123456789-.";
    let line = "";
    while (line.length < 2000) {
      line +=
        next() < 0.05
          ? ` ${PHONE}${MAIL}10000000146 `
          : Array.from({ length: 12 }, () => chars[Math.floor(next() * chars.length)]).join("");
    }
    line = line.slice(0, 2000);
    expect(findIdentifiers(line).filter((f) => f.kind === "email").length).toBeGreaterThan(2);
    let best = Number.POSITIVE_INFINITY;
    for (let i = 0; i < 3; i++) {
      const t = performance.now();
      findIdentifiers(line);
      best = Math.min(best, performance.now() - t);
    }
    expect(best).toBeLessThan(100);
  });

  it("gives a joined span the kind of its longest part", () => {
    // The e-mail finder reads "ornek.example10000000146ali.veli" as labels of one address, which
    // overlaps the T.C. number: the two are joined, and the address is the longer part.
    let glued = "ali.veli@ornek.example10000000146ali.veli@ornek.example";
    expect(found(`Örnek: ${glued} son.`)).toEqual([["email", glued]]);
    glued = "34 QX1234TR140000000123456789012345ali.veli@ornek.example";
    expect(found(`Örnek: ${glued} son.`)).toEqual([["email", glued]]);
    // Two addresses with a phone between them come out as three values, each of its own kind.
    expect(found("efe@ornek.example05281234567fatma@ornek.example")).toEqual([
      ["email", "efe@ornek.example"],
      ["phone", "05281234567"],
      ["email", "fatma@ornek.example"],
    ]);
  });

  // Text with no white space, dense with @ and digits, and minified JSON: the walk along the text
  // looks at each place a value may start once, so the time grows with the length. Measured on a
  // shared 4-core machine: at most 2.2 ms for 2,000 characters (best of 3) and, since the walk
  // keeps its places flat (SW4b review), 35 to 50 ms for the 100 KB line of an @ before every
  // short address (best of 5 after a warm-up; 65 to 86 ms before). The limits allow about 4 times
  // that (10 ms for the short line, where a millisecond is noise). Before SW4, 2,000 such
  // characters took up to 1.1 s and 100 KB 58 s.
  // The third number of each unit (T9b, 8 Dec 2026) bounds its constant factor: the 100 KB line's
  // best time over the best time of a plain character walk over 100 KB of prose, ten times, taken
  // in turn with it (both feel the same load). It is twice the worst factor seen on either machine:
  // 8 whole runs on a shared 4-core machine here (load 0.5 to 2; factors 2.0 for the phone units
  // to 12.6) and GitHub's runner (run 47960029379: 1.9 to 14.1; the unit "90 and three spaces"
  // gave 8.1 there against 3.1 here, so its bound rose from 6.3 to 16.3). Every run prints the
  // factors, one line a round of a unit (T9B), so the bounds can be checked against later runs. It replaces
  // an absolute 200 ms on the 100 KB line, which measured the runner as much as the walk (217 ms
  // once on GitHub). A walk run three times fails 13 of the 20 units here. The short line stays under 10 ms:
  // worst seen 1.65 ms (GitHub).
  const JSON_ROW = `{"mail":"${MAIL}","card":"4111111111111111","tel":"05281234567"},`;
  const DENSE: [string, string, number][] = [
    ["an e-mail glued to a card", "a@b.co4111111111111111", 26.5],
    ["an @ before every short address", "@a.bc4", 24.9],
    ["an address glued to a digit", "a@b.cd1", 19.9],
    ["a card, a phone and a T.C. number glued", "41111111111111110528123456710000000146", 19.1],
    ["minified JSON", JSON_ROW, 8.3],
    ["an IBAN's head again and again, compact", "AD12", 17.9],
    ["an IBAN's head again and again, in groups", "TR12 ", 28.2],
    ["a T.C. number in a run of 12 digits", "x110000000146", 18.1],
    ["a T.C. number with a digit glued on each side", "x7100000001460", 17.4],
    ["runs of 14 digits", "x12345678901234", 19.2],
    ["a phone written 90 with no plus", "x905281234567", 28.2],
    ["a phone written 90 and spaced", "x90 528 123 45 67", 26.5],
    ["90 and a space at every word", "x90 5", 13.7],
    ["(90) and three spaces again and again", "x(90)   5", 4.4],
    ["90 and three spaces again and again", "x90   5", 16.3],
    ["(+90) and a space again and again", "x(+90) 5", 4.9],
    ["(0090) and a space again and again", "x(0090) 5", 8.3],
    ["90, a dash and spaces again and again", "x90 - 5", 8.9],
    ["a lower-case IBAN's head again and again", "tr12", 15.4],
    ["a lower-case IBAN glued to words", "iban tr140000000123456789012345tl", 11.3],
  ];
  const lineOf = (unit: string, length: number) =>
    unit.repeat(Math.ceil(length / unit.length)).slice(0, length);

  // Time that grows with the length: after a warm-up, the 2,000 and the 100,000 line are timed in
  // turn, five times each, so a busy moment of the machine falls on both, and the best of each is
  // kept. Linear time gives 50 times as long for 50 times the text, n^1.5 about 350, quadratic
  // 2,500. Measured on a 4-core machine shared with four other agents (load 11 to 13, 7 Dec 2026),
  // the worst of the fifteen units gave 86 to 142 over five whole runs (most units 45 to 100: the
  // short line fits the processor's caches). The bound of 300 keeps twice the worst seen and fails
  // anything growing as n^1.46 or faster. (A ratio of 25,000 to 100,000 was tried first: linear 4,
  // quadratic 16, and the noise of a loaded machine reached 11.)
  // The same machine at the same moment, without the finders: 100 KB of plain Örnek prose, with no
  // digit and no @, counted into words. It must not call the finders, or a slower walk would slow
  // the reference too and the factor would not move.
  const PROSE = lineOf(
    "Örnek Mobilya'nın çalışanları her sabah siparişleri birlikte okur ve sıraya koyar. ",
    100_000,
  );
  const grows = (unit: string) => {
    const short = lineOf(unit, 2_000);
    const long = lineOf(unit, 100_000);
    const time = (text: string) => {
      const t = performance.now();
      findIdentifiers(text, Number.POSITIVE_INFINITY);
      return performance.now() - t;
    };
    // A walk of the same kind as the finders' (one character at a time, in JavaScript, with a test on
    // each), so a different processor moves both alike. A regular expression ran 2.3 times as fast
    // against the walk on GitHub's runner as here, and made the bound depend on the machine.
    const reference = () => {
      const t = performance.now();
      let words = 0;
      // ten times over, so the reference takes milliseconds, not a fraction of one
      for (let r = 0; r < 10; r++) {
        let inWord = false;
        for (let k = 0; k < PROSE.length; k++) {
          const c = PROSE.charCodeAt(k);
          const letter = c > 64 && c !== 32 && c !== 46 && c !== 39 && c !== 44;
          if (letter && !inWord) words++;
          inWord = letter;
        }
      }
      if (words < 100_000) throw new Error("the prose is not prose");
      return performance.now() - t;
    };
    time(short);
    time(short);
    time(long);
    reference();
    let small = Number.POSITIVE_INFINITY;
    let large = Number.POSITIVE_INFINITY;
    let prose = Number.POSITIVE_INFINITY;
    for (let i = 0; i < 5; i++) {
      small = Math.min(small, time(short));
      large = Math.min(large, time(long));
      prose = Math.min(prose, reference());
    }
    return { small, large, prose, ratio: large / small, factor: large / prose };
  };

  // Up to three rounds of `grows`, stopping at the first that keeps every bound; each number is
  // judged by its best round (T9c, 8 Dec 2026). A busy moment of a shared runner can fall on all
  // five timings of the 100 KB line and on none of the prose's: GitHub once gave the unit "a T.C.
  // number with a digit glued on each side" 85.5 ms against 4.4 ms of prose, a factor of 19.4 (its
  // other runs there 8.0 to 11.6). Such a moment passes; a slower walk does not: a walk that grows
  // faster than the length, or that is run three times, is slow in every round, so it fails the
  // bound it failed before. A quadratic T.C. finder (a copy of the text before each glued run) was
  // tried against this test on 8 Dec 2026: its ratio stood over 300 in all three rounds.
  const steady = (name: string, unit: string, most: number) => {
    let small = Number.POSITIVE_INFINITY;
    let ratio = Number.POSITIVE_INFINITY;
    let factor = Number.POSITIVE_INFINITY;
    let last = { large: 0, prose: 0 };
    for (let round = 1; round <= 3; round++) {
      const r = grows(unit);
      // Always printed, one line a round, so every run (here and on GitHub) leaves the factors that set the bounds.
      console.log(
        `T9B\t${name}\t${r.small.toFixed(2)}\t${r.large.toFixed(1)}\t${r.prose.toFixed(1)}\t${r.ratio.toFixed(0)}\t${r.factor.toFixed(2)}\tround ${round}`,
      );
      small = Math.min(small, r.small);
      ratio = Math.min(ratio, r.ratio);
      factor = Math.min(factor, r.factor);
      last = { large: r.large, prose: r.prose };
      if (small < 10 && ratio < 300 && factor < most) break;
    }
    return { small, ratio, factor, ...last };
  };

  for (const [name, unit, most] of DENSE) {
    it(`reads ${name}, with no white space, in time that grows with its length`, () => {
      const { small, large, prose, ratio, factor } = steady(name, unit, most);
      expect(small).toBeLessThan(10);
      expect(ratio).toBeLessThan(300);
      // The constant factor: the 100 KB line against 100 KB of plain prose, timed in turn on the same
      // machine; the times in the message are those of the last round.
      expect(factor, `${large.toFixed(1)} ms against ${prose.toFixed(1)} ms of prose`).toBeLessThan(
        most,
      );
    });
  }

  it("still finds every value of minified JSON", () => {
    const text = JSON_ROW.repeat(1_000);
    const spans = findIdentifiers(text, Number.POSITIVE_INFINITY);
    expect(spans).toHaveLength(3_000);
    expect(spans.filter((s) => s.kind === "email")).toHaveLength(1_000);
  });
});

// Glued values (SW4): an identifier glued to a word or a number is read by its own grammar, so the
// letters and digits around it are walked once. The same texts as test_pii_touching.py: 100 KB of
// letters and digits glued together, with no identifier and with one every 200 characters.
describe("identifiers glued to words and numbers", () => {
  const found = (text: string) =>
    findIdentifiers(text).map((f) => [f.kind, text.slice(f.start, f.end)]);
  const VALUES = [
    "05281234567", // phone
    "10000000146", // T.C. number
    "4111111111111111", // card
    "TR140000000123456789012345", // IBAN
    "efe@ornek.example", // e-mail
  ];
  const lcg = (seed: number) => {
    let state = seed;
    return () => {
      state = (state * 16807) % 2147483647;
      return state / 2147483647;
    };
  };
  /** Letters and runs of 1 to 10 digits, glued: no T.C. number, card or phone fits in it. */
  const filler = (length: number) => {
    const next = lcg(11);
    const letters = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
    let out = "";
    while (out.length < length) {
      let word = "";
      for (let i = 1 + Math.floor(next() * 6); i > 0; i--)
        word += letters[Math.floor(next() * letters.length)];
      let digits = "";
      for (let i = 1 + Math.floor(next() * 10); i > 0; i--)
        digits += String(Math.floor(next() * 10));
      out += word + digits;
    }
    return out.slice(0, length);
  };
  const gluedText = (length: number) => {
    const fill = filler(length);
    let text = "";
    const values: string[] = [];
    for (let i = 0; i < length; i += 200) {
      const value = VALUES[(i / 200) % VALUES.length] as string;
      text += `${fill.slice(i, i + 200 - value.length - 2)}x${value}y`;
      values.push(value);
    }
    return { text, values };
  };
  const bestOf3 = (text: string) => {
    let best = Number.POSITIVE_INFINITY;
    for (let i = 0; i < 3; i++) {
      const t = performance.now();
      findIdentifiers(text, Number.POSITIVE_INFINITY);
      best = Math.min(best, performance.now() - t);
    }
    return best;
  };

  it("finds each kind glued to a word, a sign or a number, by its own grammar", () => {
    const IBAN = "TR140000000123456789012345";
    expect(found("Tel05281234567 ara")).toEqual([["phone", "05281234567"]]);
    expect(found("WhatsApp 905281234567 yazdı")).toEqual([["phone", "905281234567"]]);
    expect(found("Tel905281234567ara")).toEqual([["phone", "905281234567"]]);
    expect(found("Kod 9052812345678 son")).toEqual([]);
    expect(found("Kod 906281234567 son")).toEqual([]);
    expect(found("GSM:05281234567ara")).toEqual([["phone", "05281234567"]]);
    expect(found("0299 123 45 67/123")).toEqual([["phone", "0299 123 45 67"]]);
    expect(found("02991234567dahili123")).toEqual([["phone", "02991234567"]]);
    expect(found(`${IBAN}1250`)).toEqual([["iban", IBAN]]);
    expect(found(`IBAN${IBAN}TL`)).toEqual([["iban", IBAN]]);
    const lower = IBAN.toLowerCase();
    expect(found(`iban${lower}tl`)).toEqual([["iban", lower]]);
    expect(found("Tr14 0000 0001 2345 6789 0123 45 ara")).toEqual([
      ["iban", "Tr14 0000 0001 2345 6789 0123 45"],
    ]);
    expect(found("iban tr150000000123456789012345 son")).toEqual([]);
    // Bank letters in mixed case, as autocorrect writes them: length and mod 97 decide.
    expect(found("Hesap Gb80 Ornk 0000 0012 3456 78 son")).toEqual([
      ["iban", "Gb80 Ornk 0000 0012 3456 78"],
    ]);
    expect(found("Hesap gB80oRNK00000012345678son")).toEqual([["iban", "gB80oRNK00000012345678"]]);
    expect(found("Hesap Gb81 Ornk 0000 0012 3456 78 son")).toEqual([]);
    expect(found("Hesap Gb80 oRNK 0000 0012 3456 78 son")).toEqual([
      ["iban", "Gb80 oRNK 0000 0012 3456 78"],
    ]);
    // In groups of four, any case: length and mod 97 decide. Glued, the letters keep one style.
    expect(found("Hesap GB80 OrNk 0000 0012 3456 78 son")).toEqual([
      ["iban", "GB80 OrNk 0000 0012 3456 78"],
    ]);
    expect(found("Hesap GB80 ORnk 0000 0012 3456 78 son")).toEqual([
      ["iban", "GB80 ORnk 0000 0012 3456 78"],
    ]);
    expect(found("Hesap GB80OrNk00000012345678son")).toEqual([]);
    expect(found("Hesap GB80ORnk00000012345678son")).toEqual([]);
    expect(found("TR14 0000 0001 2345 6789 0123 45 12.500,00 TL")).toEqual([
      ["iban", "TR14 0000 0001 2345 6789 0123 45"],
    ]);
    expect(found("efe@ornek.example- yaz")).toEqual([["email", "efe@ornek.example"]]);
    expect(found(`${"x".repeat(70)}efe@ornek.example`)).toEqual([
      ["email", `${"x".repeat(61)}efe@ornek.example`],
    ]);
    expect(found("TC10000000146ara")).toEqual([["tc_kimlik", "10000000146"]]);
    expect(found("Kart4111111111111111son")).toEqual([["card", "4111111111111111"]]);
  });

  it("leaves an ordinary number glued to a word alone", () => {
    expect(found("SiparişNo12345678901234567890123456x")).toEqual([]);
    expect(found("Tutar1234567890TL")).toEqual([]);
    expect(found("IBANTR1500000001234567890123451250")).toEqual([]);
    expect(found("Tel105281234567 ara")).toEqual([]);
    expect(found("Kart74111111111111111son")).toEqual([]);
  });

  it("reads 100 KB of glued letters and digits with no identifier in linear time", () => {
    const text = filler(100_000);
    expect(findIdentifiers(text)).toEqual([]);
    expect(bestOf3(text.slice(0, 2_000))).toBeLessThan(9);
    expect(bestOf3(text)).toBeLessThan(150);
  });

  it("finds an identifier glued every 200 characters of 100 KB in linear time", () => {
    const { text, values } = gluedText(100_000);
    const spans = findIdentifiers(text, Number.POSITIVE_INFINITY);
    expect(spans).toHaveLength(values.length);
    spans.forEach((s, i) => {
      expect(text.slice(s.start, s.end)).toContain(values[i]);
    });
    expect(bestOf3(text.slice(0, 2_000))).toBeLessThan(9);
    expect(bestOf3(text)).toBeLessThan(150);
  });
});
