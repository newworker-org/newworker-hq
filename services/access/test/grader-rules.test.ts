// The grader's rules (task T7): the total from scores, the check of a reply, and the strict config.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { load } from "js-yaml";
import { describe, expect, it } from "vitest";
import { findIdentifiers } from "../src/model/finders.js";
import type { CardRubric } from "../src/work/card.js";
import { parseGraderConfig } from "../src/work/grader-config.js";
import { gradeRequest, newFence, passedAt, readGrades, totalOf } from "../src/work/grader-rules.js";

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
    expect(readGrades("```json\n" + reply(good) + "\nthen more\n```", rubric)).toBeNull();
    expect(readGrades(`Here:\n\`\`\`json\n${reply(good)}\n\`\`\``, rubric)).toBeNull();
  });
  it("takes one surrounding code fence, with or without json", () => {
    expect(readGrades("```json\n" + reply(good) + "\n```", rubric)).not.toBeNull();
    expect(readGrades("```\n" + reply(good) + "\n```\n", rubric)).not.toBeNull();
  });
});

describe("gradeRequest", () => {
  it("puts the work between the DATA lines, after the rubric", () => {
    const text = gradeRequest(rubric, "ÖRNEK İŞ", "abc123");
    expect(text.indexOf("kaynak (weight 5)")).toBeLessThan(text.indexOf("\n=== DATA abc123 ==="));
    expect(text).toContain("\n=== DATA abc123 ===\nÖRNEK İŞ\n=== END DATA abc123 ===");
  });
  it("a fence word is new for every request", () => {
    expect(newFence()).not.toBe(newFence());
    expect(newFence()).toMatch(/^[a-p]{24}$/);
  });
  it("a fence word holds nothing the model wrapper would mask, so the DATA lines reach the model as drawn", () => {
    // A word in hex did, about once in 900 draws: 11 digits that read as a phone or a TC kimlik number.
    const hex = "04618160098a0865c79ad594";
    expect(findIdentifiers(`=== DATA ${hex} ===`).length).toBeGreaterThan(0);
    for (let i = 0; i < 5_000; i += 1) {
      const fence = newFence();
      expect(findIdentifiers(`=== DATA ${fence} ===\n=== END DATA ${fence} ===`)).toEqual([]);
    }
  });
  it("our note about a cut stands before the data, outside it", () => {
    const text = gradeRequest(rubric, "x", "f", ["3 more cited facts are not shown."]);
    expect(text.indexOf("NOTE FROM US")).toBeLessThan(text.indexOf("=== DATA f"));
    expect(text).toContain("3 more cited facts are not shown.");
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

describe("the grader card's cap covers the largest work", () => {
  const root = join(import.meta.dirname, "..", "..", "..");
  const yaml = (f: string) => load(readFileSync(join(root, f), "utf8")) as { [k: string]: any }; // biome-ignore lint/suspicious/noExplicitAny: a yaml file
  it("three worst asks at the limits fit in usd and seconds", () => {
    const g = yaml("config/grader.yaml");
    const card = yaml("workers/grader.yaml");
    const models = yaml("config/models.yaml");
    const price = models.prices.find((p: { model: string }) => p.model === models.routes.score);
    // Worst work: the source at its limit, and every fact with a body of 500 and a quote of 300 characters.
    const chars = g.max_source_chars + g.max_facts * (500 + 300 + 40);
    const tokens = Math.ceil(chars / 3) + 2000; // 3 characters a token (Turkish), rubric and rules
    const inUsd = (tokens * 1.1 * price.usd_in) / 1e6;
    const outUsd = (g.max_tokens * price.usd_out) / 1e6;
    // A cut reply asks again at twice the cap, and a reply not in the form asks once more: three asks.
    const spent =
      2 * (inUsd / 1.1 + outUsd) + (inUsd / 1.1 + (2 * g.max_tokens * price.usd_out) / 1e6);
    const lastHold = inUsd + outUsd;
    expect(spent + lastHold).toBeLessThanOrEqual(card.budget.usd);
    // About 30 s of reading and 60 tokens a second of writing: three asks, one of them cut and asked again at twice the cap.
    const seconds = 3 * 30 + (g.max_tokens + 2 * g.max_tokens + g.max_tokens) / 60;
    expect(seconds).toBeLessThanOrEqual(card.budget.seconds);
  });
});
