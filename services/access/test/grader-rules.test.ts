// The grader's rules (task T7): the total from scores, the check of a reply, and the strict config.

import { describe, expect, it } from "vitest";
import type { CardRubric } from "../src/work/card.js";
import { parseGraderConfig } from "../src/work/grader-config.js";
import { gradeRequest, passedAt, readGrades, totalOf } from "../src/work/grader-rules.js";

const rubric: CardRubric = {
  pass: 0.7,
  items: [
    { key: "kaynak", weight: 5, says: "Örnek bir." },
    { key: "tarih", weight: 3, says: "Örnek iki." },
    { key: "sade", weight: 1, says: "Örnek üç." },
  ],
};
const scored = (a: 0 | 1 | 2, b: 0 | 1 | 2, c: 0 | 1 | 2) =>
  [
    { key: "kaynak", score: a, why: "x" },
    { key: "tarih", score: b, why: "x" },
    { key: "sade", score: c, why: "x" },
  ] as const;
const reply = (items: unknown) => JSON.stringify({ items });

describe("totalOf and passedAt", () => {
  it("all 2 is 1 and all 0 is 0", () => {
    expect(totalOf(rubric, [...scored(2, 2, 2)])).toBe(1);
    expect(totalOf(rubric, [...scored(0, 0, 0)])).toBe(0);
  });
  it("a weighted mix to 4 decimals", () => {
    // (5*2 + 3*1 + 1*0) / 18 = 13 / 18
    expect(totalOf(rubric, [...scored(2, 1, 0)])).toBe(0.7222);
  });
  it("exactly at the pass mark passes, under it does not", () => {
    const r: CardRubric = {
      pass: 0.75,
      items: [
        { key: "bir", weight: 1, says: "a" },
        { key: "iki", weight: 1, says: "b" },
      ],
    };
    const at = totalOf(r, [
      { key: "bir", score: 2, why: "" },
      { key: "iki", score: 1, why: "" },
    ]);
    expect(at).toBe(0.75);
    expect(passedAt(r, at)).toBe(true);
    expect(passedAt(r, 0.7499)).toBe(false);
  });
});

describe("readGrades", () => {
  const good = [
    { key: "kaynak", why: "a", score: 2 },
    { key: "tarih", why: "b", score: 1 },
    { key: "sade", why: "c", score: 0 },
  ];
  it("reads the rubric's keys in the rubric's order", () => {
    const got = readGrades(reply([good[2], good[0], good[1]]), rubric);
    expect(got?.map((s) => s.key)).toEqual(["kaynak", "tarih", "sade"]);
  });
  it("refuses a missing key, an extra key, a key twice and a score of 3", () => {
    expect(readGrades(reply(good.slice(0, 2)), rubric)).toBeNull();
    expect(readGrades(reply([...good, { key: "fazla", why: "x", score: 1 }]), rubric)).toBeNull();
    expect(readGrades(reply([good[0], good[0], good[2]]), rubric)).toBeNull();
    expect(readGrades(reply([{ ...good[0], score: 3 }, good[1], good[2]]), rubric)).toBeNull();
    expect(
      readGrades(reply([{ ...good[0], why: undefined }, good[1], good[2]]), rubric),
    ).toBeNull();
  });
  it("cuts a why of 600 characters to 500", () => {
    const got = readGrades(reply([{ ...good[0], why: "x".repeat(600) }, good[1], good[2]]), rubric);
    expect(got?.[0]?.why.length).toBe(500);
  });
  it("refuses prose around the JSON", () => {
    expect(readGrades(`Here it is: ${reply(good)}`, rubric)).toBeNull();
    expect(readGrades(`${reply(good)} Done.`, rubric)).toBeNull();
    expect(readGrades("```json\n" + reply(good) + "\n```", rubric)).toBeNull();
  });
});

describe("gradeRequest", () => {
  it("puts the work between the DATA lines, after the rubric", () => {
    const text = gradeRequest(rubric, "ÖRNEK İŞ");
    expect(text.indexOf("kaynak (weight 5)")).toBeLessThan(text.indexOf("=== DATA ==="));
    expect(text).toContain("=== DATA ===\nÖRNEK İŞ\n=== END DATA ===");
  });
});

describe("config/grader.yaml", () => {
  const ok = "max_facts: 200\nmax_source_chars: 60000\nmax_tokens: 4000\n";
  it("is read", () =>
    expect(parseGraderConfig(ok)).toEqual({
      maxFacts: 200,
      maxSourceChars: 60000,
      maxTokens: 4000,
    }));
  it("refuses an unknown key and a missing one", () => {
    expect(() => parseGraderConfig(`${ok}extra: 1\n`)).toThrow(/not valid/);
    expect(() => parseGraderConfig("max_facts: 200\n")).toThrow(/not valid/);
  });
});
