// C1: the scoreboard. Made-up "Örnek" rows only. Each test fails when its rule is taken out of
// src/exam/scoreboard.ts or src/data/exam-score.ts.

import { describe, expect, it } from "vitest";
import { idsIn } from "../src/data/exam-score.js";
import type { KeyRow } from "../src/exam/key.js";
import {
  ASKED_PASSAGES,
  piecesFound,
  quotePieces,
  type ScoreInput,
  type SentPassage,
  scoreboard,
  scoreboardLines,
  scoreOne,
  sourceFiles,
} from "../src/exam/scoreboard.js";

const pass = (id: string, file: string, body: string): SentPassage => ({ id, file, body });
const A = pass("p1", "ornek-a.md", "Örnek A.Ş. 2019 yılında kuruldu. Merkezi Örnek şehrindedir.");
const B = pass("p2", "ornek-b.md", "Depo sayısı üç olarak açıklandı ve yıl sonunda dört oldu.");

describe("pieces of a source quote", () => {
  it("cuts at an ellipsis of every form and at a bar, and drops one-word scraps", () => {
    expect(quotePieces("Örnek birinci parça … Örnek ikinci parça")).toEqual([
      "Örnek birinci parça",
      "Örnek ikinci parça",
    ]);
    expect(quotePieces("bir iki ... üç dört [...] beş altı | yedi sekiz")).toHaveLength(4);
    expect(quotePieces("Örnek parça … tek")).toEqual(["Örnek parça"]);
  });
  it("a quote with no ellipsis is one piece, even a short one", () => {
    expect(quotePieces("Örnek tam cümle burada.")).toEqual(["Örnek tam cümle burada."]);
    expect(quotePieces("tek")).toEqual(["tek"]);
    expect(quotePieces("   ")).toEqual([]);
  });
  it("the file field is cut at a plus", () => {
    expect(sourceFiles("a.md + b.pdf")).toEqual(["a.md", "b.pdf"]);
    expect(sourceFiles("a.md")).toEqual(["a.md"]);
  });
});

describe("right passage found", () => {
  it("an ellipsis quote is found when each piece is in a sent passage (the matcher fault of 13)", () => {
    const src = {
      file: "ornek-a.md",
      quote: "Örnek A.Ş. 2019 yılında kuruldu … Merkezi Örnek şehrindedir",
    };
    expect(piecesFound(src, [A])).toEqual({ pieces: 2, found: 2 });
    // matched as one string it would be lost: this is the rule that stops the false loss
    expect(A.body.includes(src.quote)).toBe(false);
  });
  it("two files joined by a plus: pieces may sit in different files", () => {
    const src = { file: "ornek-a.md + ornek-b.md", quote: "yılında kuruldu … üç olarak açıklandı" };
    expect(piecesFound(src, [A, B])).toEqual({ pieces: 2, found: 2 });
  });
  it("a passage of another file does not count, even with the words", () => {
    const src = { file: "ornek-a.md", quote: "üç olarak açıklandı" };
    expect(piecesFound(src, [B])).toEqual({ pieces: 1, found: 0 });
  });
  it("a piece that is nowhere is not found; the others still count", () => {
    const src = { file: "ornek-a.md", quote: "yılında kuruldu … hiç yazılmamış bir cümle" };
    expect(piecesFound(src, [A])).toEqual({ pieces: 2, found: 1 });
  });
});

const row = (
  id: string,
  kind: string,
  mark: KeyRow["mark"],
  filled: boolean,
  absent = false,
): KeyRow => ({
  id,
  kind,
  set: "A",
  mark,
  found_items: [],
  filled,
  answered_absent: absent,
});
const ans = (ms: number, cost: number, sent: SentPassage[] | null, count?: number) => ({
  ms,
  cost,
  sent,
  sentCount: count ?? sent?.length ?? null,
});

describe("the numbers", () => {
  const twenty = Array.from({ length: ASKED_PASSAGES }, (_, i) => pass(`x${i}`, "z.md", "Örnek"));
  const inputs: ScoreInput[] = [
    {
      row: row("1", "lookup", "right", true),
      source: { file: "ornek-a.md", quote: "yılında kuruldu" },
      answer: ans(2000, 0.1, [A, ...twenty.slice(1)]),
    },
    {
      row: row("2", "lookup", "wrong", true),
      source: { file: "ornek-a.md", quote: "yılında kuruldu … yok böyle söz" },
      answer: ans(4000, 0.3, [A]),
    },
    { row: row("3", "lookup", "wrong", false), source: null, answer: ans(6000, 0.2, twenty) },
    { row: row("4", "absent", "right", false), source: null, answer: ans(10000, 0.1, twenty) },
    { row: row("5", "absent", "wrong", true, true), source: null, answer: ans(8000, 0.1, null) },
    { row: row("6", "lookup", "partly", true), source: null, answer: null },
  ];
  const t = scoreOne(inputs);
  it("right, partly, and wrong when answered out of filled (an empty answer is not 'wrong when answered')", () => {
    expect(t).toMatchObject({ n: 6, right: 2, partly: 1, filled: 4, wrong_when_answered: 2 });
  });
  it("refused rightly out of absent, and absent answered", () => {
    expect(t).toMatchObject({ absent: 2, refused_rightly: 1, absent_answered: 1 });
  });
  it("passage found: strict needs every piece, loose needs one; an answer with no sent step is left out", () => {
    expect(t).toMatchObject({
      judged_passage: 2,
      passage_strict: 1,
      passage_loose: 2,
      no_sent_step: 1,
    });
  });
  it("short searches: fewer than asked, counted over answers with a sent step; the count of ids rules", () => {
    expect(t).toMatchObject({ searched: 4, short_searches: 1 });
    const gone = scoreOne([
      { row: row("1", "lookup", "right", true), source: null, answer: ans(1, 0, [], 20) },
    ]);
    expect(gone.short_searches).toBe(0);
    const asked = scoreOne(
      [{ row: row("1", "lookup", "right", true), source: null, answer: ans(1, 0, twenty) }],
      25,
    );
    expect(asked.short_searches).toBe(1);
  });
  it("seconds: middle and slowest; dollars an answer from the steps", () => {
    expect(t.seconds_median).toBe(6);
    expect(t.seconds_slowest).toBe(10);
    expect(t.dollars_total).toBeCloseTo(0.8);
    expect(t.dollars_per_answer).toBeCloseTo(0.16);
  });
  it("by kind, and the screen holds counts only", () => {
    const b = scoreboard(inputs);
    expect(Object.keys(b.by_kind)).toEqual(["absent", "lookup"]);
    expect(b.by_kind.absent).toMatchObject({ n: 2, refused_rightly: 1 });
    const text = scoreboardLines(b).join("\n");
    expect(text).toContain("wrong when answered 2 of 4 filled");
    expect(text).toContain("all pieces 1 of 2; at least one piece 2 of 2");
    expect(text).toContain('1 answer(s) have no "sent" step');
    expect(text).not.toContain("kuruldu");
    expect(JSON.stringify(b)).not.toContain("kuruldu");
  });
  it("nothing answered: no division by zero", () => {
    const e = scoreOne([]);
    expect(e.dollars_per_answer).toBeNull();
    expect(e.seconds_median).toBeNull();
  });
});

describe("the ids of the sent step", () => {
  it("reads a comma list, once each, in lower case", () => {
    const a = "0a1b2c3d-0000-4000-8000-000000000001";
    const b = "0A1B2C3D-0000-4000-8000-000000000002";
    expect(idsIn(`${a}, ${b},${a} `)).toEqual([a, b.toLowerCase()]);
    expect(idsIn("no ids here")).toEqual([]);
  });
});
