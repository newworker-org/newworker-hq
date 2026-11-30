// C1: the scoreboard. Made-up "Örnek" rows only. Each test fails when its rule is taken out of
// src/exam/scoreboard.ts or src/data/exam-score.ts.

import { describe, expect, it } from "vitest";
import { askedOf, sentIdsOf } from "../src/data/exam-score.js";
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
  it("cuts at an ellipsis of every form and nowhere else: not at a line break or a bar", () => {
    expect(quotePieces("Örnek birinci parça … Örnek ikinci parça")).toEqual([
      "Örnek birinci parça",
      "Örnek ikinci parça",
    ]);
    expect(quotePieces("bir iki üç ... dört beş altı [...] yedi sekiz dokuz")).toHaveLength(3);
    expect(quotePieces("Örnek bir satır\nikinci satır | sütun burada")).toEqual([
      "Örnek bir satır\nikinci satır | sütun burada",
    ]);
  });
  it("a piece under 3 words is joined to the next, never dropped, never alone", () => {
    expect(quotePieces("Örnek 2019 … yılında kuruldu burada")).toEqual([
      "Örnek 2019 yılında kuruldu burada",
    ]);
    expect(quotePieces("bir … iki … üç dört beş")).toEqual(["bir iki üç dört beş"]);
  });
  it("a short last piece is joined to the one before it", () => {
    expect(quotePieces("Örnek A.Ş. 2019 yılında kuruldu … 2020")).toEqual([
      "Örnek A.Ş. 2019 yılında kuruldu 2020",
    ]);
  });
  it("a quote under 3 words in all is not checkable", () => {
    expect(quotePieces("tek")).toBeNull();
    expect(quotePieces("iki … söz")).toBeNull();
    expect(quotePieces("   ")).toBeNull();
    expect(quotePieces("Örnek tam cümle burada.")).toEqual(["Örnek tam cümle burada."]);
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
    expect(piecesFound(src, [A])).toEqual({ pieces: 2, found: 2, checkable: true });
    expect(A.body.includes(src.quote)).toBe(false);
  });
  it("a short piece is not dropped: the fact after the ellipsis must be there, next to its words", () => {
    // "2019" alone would be found; joined to the next piece it must stand as one stretch
    const src = { file: "ornek-a.md", quote: "Örnek A.Ş. 2019 yılında kuruldu … 2031" };
    expect(piecesFound(src, [A])).toEqual({ pieces: 1, found: 0, checkable: true });
  });
  it("a line break inside a quote is a space, not a cut", () => {
    const src = { file: "ornek-a.md", quote: "kuruldu.\nMerkezi Örnek şehrindedir" };
    expect(piecesFound(src, [A])).toEqual({ pieces: 1, found: 1, checkable: true });
    const missing = { file: "ornek-a.md", quote: "kuruldu.\nBaşka bir yerde yazmıyor" };
    expect(piecesFound(missing, [A])).toEqual({ pieces: 1, found: 0, checkable: true });
  });
  it("two files joined by a plus: pieces may sit in different files", () => {
    const src = {
      file: "ornek-a.md + ornek-b.md",
      quote: "yılında kuruldu burada … üç olarak açıklandı",
    };
    expect(
      piecesFound({ ...src, quote: "Örnek A.Ş. 2019 yılında kuruldu … Depo sayısı üç olarak" }, [
        A,
        B,
      ]),
    ).toEqual({
      pieces: 2,
      found: 2,
      checkable: true,
    });
  });
  it("a passage of another file does not count, even with the words", () => {
    const src = { file: "ornek-a.md", quote: "Depo sayısı üç olarak açıklandı" };
    expect(piecesFound(src, [B])).toEqual({ pieces: 1, found: 0, checkable: true });
  });
  it("a piece that is nowhere is not found; the others still count", () => {
    const src = {
      file: "ornek-a.md",
      quote: "Örnek A.Ş. 2019 yılında kuruldu … hiç yazılmamış bir cümle",
    };
    expect(piecesFound(src, [A])).toEqual({ pieces: 2, found: 1, checkable: true });
  });
  it("a source under 3 words is not checkable", () => {
    expect(piecesFound({ file: "ornek-a.md", quote: "2019" }, [A])).toEqual({
      pieces: 0,
      found: 0,
      checkable: false,
    });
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
      source: { file: "ornek-a.md", quote: "A.Ş. 2019 yılında kuruldu" },
      answer: ans(2000, 0.1, [A, ...twenty.slice(1)]),
    },
    {
      row: row("2", "lookup", "wrong", true),
      source: { file: "ornek-a.md", quote: "A.Ş. 2019 yılında kuruldu … yok böyle söz burada" },
      answer: ans(4000, 0.3, [A]),
    },
    { row: row("3", "lookup", "wrong", false), source: null, answer: ans(6000, 0.2, twenty) },
    { row: row("4", "absent", "right", false), source: null, answer: ans(10000, 0.1, twenty) },
    { row: row("5", "absent", "wrong", true, true), source: null, answer: ans(8000, 0.1, null) },
    { row: row("6", "lookup", "partly", true), source: null, answer: null },
    // filled, the key did not mark it, and its source has under 3 words
    {
      row: row("7", "lookup", "not_key_marked", true),
      source: { file: "ornek-a.md", quote: "2019" },
      answer: ans(2000, 0, [A]),
    },
  ];
  const t = scoreOne(inputs);
  it("right, partly, wrong when answered out of filled; a filled answer the key did not mark counts as wrong and is shown", () => {
    expect(t).toMatchObject({
      n: 7,
      right: 2,
      partly: 1,
      filled: 5,
      wrong_when_answered: 3,
      wrong_not_key_marked: 1,
    });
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
      not_checkable: 1,
    });
  });
  it("short searches: fewer than asked, counted over answers with a sent step; the count of ids rules", () => {
    expect(t).toMatchObject({ searched: 5, short_searches: 2 });
    const gone = scoreOne([
      { row: row("1", "lookup", "right", true), source: null, answer: ans(1, 0, [], 20) },
    ]);
    expect(gone.short_searches).toBe(0);
    const asked = scoreOne(
      [{ row: row("1", "lookup", "right", true), source: null, answer: ans(1, 0, twenty) }],
      25,
    );
    expect(asked.short_searches).toBe(1);
    // B2: a Brain the asker sees only 3 passages of is not short when 3 were sent; 2 sent is short.
    const three = (n: number) => ({ ...ans(1, 0, twenty.slice(0, n)), asked: 3 });
    const small = (n: number) =>
      scoreOne([{ row: row("1", "lookup", "right", true), source: null, answer: three(n) }]);
    expect(small(3).short_searches).toBe(0);
    expect(small(2).short_searches).toBe(1);
  });
  it("the step's asked and visible give min(asked, visible), and nothing when they are not whole numbers", () => {
    expect(askedOf({ asked: 20, visible: 3 })).toBe(3);
    expect(askedOf({ asked: 20, visible: 500 })).toBe(20);
    expect(askedOf({ asked: 20 })).toBeNull();
    expect(askedOf({ asked: "20", visible: 5 })).toBeNull();
    expect(askedOf(null)).toBeNull();
  });
  it("seconds: middle and slowest; dollars an answer from the steps", () => {
    expect(t.seconds_median).toBe(5);
    expect(t.seconds_slowest).toBe(10);
    expect(t.dollars_total).toBeCloseTo(0.8);
    expect(t.dollars_per_answer).toBeCloseTo(0.8 / 6);
  });
  it("by kind, and the screen holds counts only", () => {
    const b = scoreboard(inputs);
    expect(Object.keys(b.by_kind)).toEqual(["absent", "lookup"]);
    expect(b.by_kind.absent).toMatchObject({ n: 2, refused_rightly: 1 });
    const text = scoreboardLines(b).join("\n");
    expect(text).toContain(
      "wrong when answered 3 of 5 filled (1 of them not key-marked, counted wrong)",
    );
    expect(text).toContain("1 not checkable (under 3 words); 2 judged");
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
  const a = "0a1b2c3d-0000-4000-8000-000000000001";
  const b = "0A1B2C3D-0000-4000-8000-000000000002";
  it("reads the passages list of the message, once each, in lower case", () => {
    expect(sentIdsOf({ passages: [a, b, a] })).toEqual([a, b.toLowerCase()]);
    expect(sentIdsOf({ passages: [] })).toEqual([]);
  });
  it("any other shape is no sent step: ids in other keys, text, or a bad id are never read", () => {
    expect(sentIdsOf(null)).toBeNull();
    expect(sentIdsOf(`${a}, ${b}`)).toBeNull();
    expect(sentIdsOf({ call: a, task: b })).toBeNull();
    expect(sentIdsOf({ passages: `${a},${b}` })).toBeNull();
    expect(sentIdsOf({ passages: [a, "not an id"] })).toBeNull();
    expect(sentIdsOf({ passages: [a, 5] })).toBeNull();
  });
});
