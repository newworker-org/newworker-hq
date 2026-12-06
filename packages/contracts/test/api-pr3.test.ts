// Contract PR 3 (task G6): the shapes this contract adds. One block for each change that has a shape.
import { describe, expect, it } from "vitest";
import { claimSheet, recordSheet } from "../src/index.js";

const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;

describe("the sheets (change 5)", () => {
  const claim = {
    id: id(1),
    kind: "fact",
    short: "Örnek kısa",
    body: "Örnek metin",
    state: "live",
    trust: "checked",
    section_code: "B",
    true_from: null,
    true_to: null,
    quote: null,
    passage: null,
    source: null,
    check_verdict: null,
    marks: 0,
  };
  it("a fact sheet of before the change still parses, and one with the new fields too", () => {
    expect(claimSheet.safeParse({ claim }).success).toBe(true);
    const more = {
      ...claim,
      origin: "hand",
      replaces: id(2),
      replaced_by: null,
      about: { id: id(3), name: "Örnek Ltd" },
      passage: {
        id: id(4),
        page: 1,
        body: "Örnek: 0212 000 00 00",
        context: null,
        pii: [{ kind: "phone", start: 7, end: 21 }],
      },
    };
    expect(claimSheet.safeParse({ claim: more }).success).toBe(true);
    expect(claimSheet.safeParse({ claim: { ...more, origin: "robot" } }).success).toBe(false);
    expect(
      claimSheet.safeParse({ claim: { ...more, about: { id: "x", name: "y" } } }).success,
    ).toBe(false);
    expect(
      claimSheet.safeParse({
        claim: { ...more, passage: { ...more.passage, pii: [{ kind: "name", start: 0, end: 1 }] } },
      }).success,
    ).toBe(false);
  });
  it("a source sheet carries the spans of each page", () => {
    const record = {
      id: id(5),
      title: "Örnek teklif",
      kind: "file",
      state: "read",
      url: null,
      path: null,
      doc_date: null,
      claims: [],
      pages: [{ page: 1, text: "Örnek" }],
    };
    expect(recordSheet.safeParse({ record }).success).toBe(true);
    const spans = [{ kind: "email", start: 0, end: 5 }];
    expect(
      recordSheet.safeParse({
        record: { ...record, pages: [{ page: 1, text: "Örnek", pii: spans }] },
      }).success,
    ).toBe(true);
    expect(
      recordSheet.safeParse({
        record: {
          ...record,
          pages: [{ page: 1, text: "Örnek", pii: [{ kind: "email", start: 3, end: 3 }] }],
        },
      }).success,
    ).toBe(false);
  });
});
