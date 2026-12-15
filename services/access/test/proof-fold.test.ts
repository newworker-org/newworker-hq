import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { guardSlug, PROOF_SLUG, parseProofArgs } from "../src/cli/proof.js";
import type { FileRaw } from "../src/data/proof.js";
import { clashFound, fold, holdsPhrase, matches, matchKey, parseKey } from "../src/proof/fold.js";
import {
  byCode,
  fileLine,
  fileNumbers,
  median,
  num,
  totalLines,
  totals,
} from "../src/proof/numbers.js";

const KEY = join(import.meta.dirname, "..", "..", "..", "eval", "proof", "key.yaml");

describe("the fold of the proof key", () => {
  it("folds small letters, Turkish letters and numbers", () => {
    expect(fold("İSTANBUL – Ankara, ŞÖFÖR ığ çü")).toBe("istanbul ankara sofor ig cu");
    expect(fold("2.400 TL")).toBe("2400 tl");
    expect(fold("8,33 SDR")).toBe("833 sdr");
    expect(fold("1.000.000")).toBe("1000000");
    expect(fold("a  -- b")).toBe("a b");
  });
  it("2.400 equals 2400", () => {
    expect(matches("Ankara palet fiyatı 2.400 TL", ["ankara", "2400"])).toBe(true);
  });
  it("a phrase that ends in a digit is not followed by another digit", () => {
    expect(matches("Tutar 10000 TL", ["10"])).toBe(false);
    expect(matches("Tutar 10.000 TL", ["10"])).toBe(false);
    expect(matches("10 iş günü", ["10"])).toBe(true);
    expect(matches("Tutar 10", ["10"])).toBe(true);
  });
  it("a phrase must start a word", () => {
    expect(holdsPhrase(fold("ankara 16"), "6")).toBe(false);
    expect(holdsPhrase(fold("ankara 6 palet"), "6")).toBe(true);
    // the end of a phrase made of letters may run on: "bildir" in "bildirilmelidir"
    expect(matches("Hasar bildirilmelidir", ["bildir"])).toBe(true);
    expect(matches("Hasar kabildir", ["bildir"])).toBe(false);
  });
  it("Turkish capital I and dotted İ both fold to i", () => {
    expect(matches("ÇOK ÖNEMLİ İŞ", ["is"])).toBe(true);
    expect(matches("IŞIK", ["isik"])).toBe(true);
  });
  it("the key parses and sorts facts as wanted, junk or neither", () => {
    const key = parseKey(readFileSync(KEY, "utf8"));
    expect(key.facts).toHaveLength(46);
    const r = matchKey(key, [
      { id: "a", text: "Örnek: İstanbul–Ankara parsiyel palet 2.400 TL" },
      { id: "b", text: "Bilgi amaçlı hazırlanmıştır" },
      { id: "c", text: "Hiçbir şey" },
    ]);
    expect(r.wantedFound).toContain("F01");
    expect(r.wantedMissing).not.toContain("F01");
    expect(r.junk).toEqual({ matchedJunkLine: 1, matchedNoLine: 1, total: 2 });
    expect(r.junkLinesHit).toEqual(["J01", "J07"]);
  });
  it("finds the clash either way round", () => {
    const c = { a: ["vade", "30"], b: ["vade", "45"] };
    const texts = new Map([
      ["x", "Ödeme vadesi 30 gün"],
      ["y", "Vade 45 gün oldu"],
    ]);
    expect(clashFound(c, texts, [["y", "x"]])).toBe(true);
    expect(clashFound(c, texts, [["x", "x"]])).toBe(false);
  });
});

describe("the guards of pnpm proof", () => {
  it("writes only in olcum-testi", () => {
    expect(() => guardSlug(PROOF_SLUG)).not.toThrow();
    expect(() => guardSlug("baska-beyin")).toThrow("only in the Brain");
  });
  it("refuses a run without a cap, or with a bad one", () => {
    expect(parseProofArgs(["run"])).toMatchObject({ refused: expect.stringContaining("--cap") });
    expect(parseProofArgs(["run", "--cap", "0"])).toHaveProperty("refused");
    expect(parseProofArgs(["run", "--cap", "1e3"])).toHaveProperty("refused");
    expect(parseProofArgs(["run", "--cap", "2.5", "--ask"])).toMatchObject({
      mode: "run",
      cap: "2.5",
      wait: 40,
      ask: true,
      keep: false,
    });
    expect(parseProofArgs(["run", "--cap", "0.5", "--keep"])).toMatchObject({ keep: true });
  });
  it("empty takes nothing with it", () => {
    expect(parseProofArgs(["empty"])).toEqual({ mode: "empty" });
    expect(parseProofArgs(["empty", "--keep"])).toHaveProperty("refused");
    expect(parseProofArgs(["empty", "--brain", "baska-beyin"])).toHaveProperty("refused");
    expect(parseProofArgs(["read", "--keep"])).toHaveProperty("refused");
  });
  it("read takes days and a Brain, and nothing paid", () => {
    expect(parseProofArgs(["read"])).toMatchObject({ mode: "read", days: 2, brain: null });
    expect(parseProofArgs(["read", "--cap", "1"])).toHaveProperty("refused");
    expect(parseProofArgs(["run", "--cap", "1", "--brain", "x"])).toHaveProperty("refused");
  });
});

describe("the numbers-only printer", () => {
  it("keeps only plain codes as keys, in the lines and in the output file", () => {
    expect(
      byCode({ approve: 2, "Örnek Şirket A.Ş.": 1, "a name with spaces": 3, low_confidence: 1 }),
    ).toEqual({
      approve: 2,
      other: 4,
      low_confidence: 1,
    });
  });

  const raw: FileRaw & { name: string; title: string } = {
    id: "00000000-0000-0000-0000-000000000000",
    kept: 1000,
    state: "read",
    pages: 3,
    passages: 12,
    facts: { total: 10, live: 7, proposed: 3, rejected: 0 },
    stages: {
      parser: { first: 1240, last: 1300, tasks: 1, open: 0, failed: 0 },
      reader: { first: 1300, last: 1900, tasks: 1, open: 0, failed: 0 },
      checker: { first: null, last: null, tasks: 0, open: 0, failed: 0 },
      sorter: { first: 1900, last: 2200, tasks: 2, open: 1, failed: 1 },
      link: { first: null, last: null, tasks: 0, open: 0, failed: 0 },
    },
    cards: { approve: 3, "Örnek Gizli kind": 1 },
    reasons: { low_confidence: 2, "Örnek Gizli neden": 1 },
    low: { not_sure: 1, file_date: 1, both: 0, other: 0 },
    fails: [
      { worker: "sorter", verb: "not_judged", reason: "bad_reply", n: 1 },
      { worker: "Örnek Gizli işçi", verb: "sorted", reason: "Örnek Gizli neden", n: 2 },
    ],
    usd: 0.5,
    name: "Örnek Gizli Şirket",
    title: "Örnek gizli dosya.pdf",
  };
  it("gives minutes from kept, and null for a stage still open", () => {
    const n = fileNumbers(raw, 1, 2);
    expect(n.wakeMin).toBe(4);
    expect(n.doneMin.reader).toBe(15);
    expect(n.doneMin.sorter).toBeNull();
    expect(n.doneMin.checker).toBeNull();
  });
  it("never prints a name, a title or an odd code", () => {
    const text = fileLine({
      ...fileNumbers(raw, 1, 2),
      name: "Örnek Gizli Şirket",
      pages: "Örnek Gizli Şirket",
    } as never);
    expect(text).not.toContain("Örnek");
    expect(text).not.toContain("Gizli");
    expect(text).toContain("Beyin 1 dosya 2");
    expect(text).toContain("low_confidence 2");
    expect(text).toContain("other 1");
  });
  it("splits low confidence by cause, and names failed steps and tasks by codes only", () => {
    const n = fileNumbers(raw, 1, 2);
    expect(n.low).toEqual({ not_sure: 1, file_date: 1, both: 0, other: 0 });
    expect(n.failedTasks).toEqual({ sorter: 1 });
    expect(n.fails).toEqual([
      { worker: "other", verb: "sorted", reason: "other", n: 2 },
      { worker: "sorter", verb: "not_judged", reason: "bad_reply", n: 1 },
    ]);
    const text = fileLine(n);
    expect(text).toContain(
      "low confidence by cause: Checker not sure 1, date from the file 1, both 0, neither 0",
    );
    expect(text).toContain(
      "failed steps (worker verb reason): other sorted other 2; sorter not_judged bad_reply 1; failed tasks: sorter 1",
    );
    const t = totals([n, n]);
    expect(t.low).toEqual({ not_sure: 2, file_date: 2, both: 0, other: 0 });
    expect(t.reasons).toEqual({ low_confidence: 4, other: 2 });
    expect(t.failedTasks).toEqual({ sorter: 2 });
    expect(t.fails).toContainEqual({
      worker: "sorter",
      verb: "not_judged",
      reason: "bad_reply",
      n: 2,
    });
    const lines = totalLines(t).join("\n");
    expect(lines).toContain("held facts by reason: low_confidence 4, other 2");
    expect(lines).not.toContain("Örnek");
  });
  it("sums totals, median and worst", () => {
    const a = fileNumbers(raw, 1, 1);
    const t = totals([a, a]);
    expect(t.files).toBe(2);
    expect(t.heldShare).toBeCloseTo(0.3);
    expect(t.stages.reader).toEqual({ median: 15, worst: 15 });
    expect(median([1, 3, 2, 10])).toBe(2.5);
    expect(num("x")).toBe("-");
  });
});
