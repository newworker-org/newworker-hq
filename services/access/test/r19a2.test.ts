// Task R19a2: the answer side of end dates (switch reader_end_dates, off). Pure code and fake tools; no model call.

import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  MAX_EXTRAS,
  readerEndDatesOn,
  replacedLines,
  replacedSentence,
} from "../src/links/answer-side.js";
import { readCited } from "../src/work/cited-answer.js";
import {
  bodyWithoutReplaced,
  holdsReplacedFact,
  type SentPassage,
  sendPassages,
} from "../src/work/passages.js";
import type { Tools } from "../src/work/run.js";

const OLD = "Örnek Depo kirası 1 Mart 2025'e kadar 40.000 TL idi";
const NEW = "bu tarihten sonra Örnek Depo kirası 55.000 TL'dir";
const SENTENCE = `${OLD}; ${NEW}.`;
const BODY = `${SENTENCE} Başka bir cümle burada yer alır ve uzundur.`;

const passage = (o: Partial<SentPassage> = {}): SentPassage => ({
  ...sendPassages([
    {
      id: "p1",
      recordId: "r1",
      recordTitle: "Örnek Kira",
      recordDate: null,
      body: BODY,
      anchors: [],
      score: 0,
    },
  ])[0]!,
  retired: [OLD],
  ...o,
});
const cite = (p: SentPassage, text: string) => ({
  type: "search_result_location",
  cited_text: text,
  search_result_index: p.index,
  start_block_index: 0,
  end_block_index: 1,
  source: `passage:${p.id}`,
});
const reply = (p: SentPassage, sentence: string, cited: string) => [
  { type: "text", text: sentence, citations: [cite(p, cited)] },
];

describe("off equals today", () => {
  it("a passage with no keep and no told is retired exactly as before", () => {
    const p = passage();
    const at = BODY.indexOf(OLD);
    expect(holdsReplacedFact(p, at, at + 5)).toBe(true);
    expect(bodyWithoutReplaced(p)).toBe(` ${BODY.slice(at + OLD.length)}`.replace(/^ /, " "));
    expect(bodyWithoutReplaced({ ...p, keep: [], told: [] })).toBe(bodyWithoutReplaced(p));
  });
  it("the switch is off when the key or the file is missing, on only when true", () => {
    const dir = mkdtempSync(join(tmpdir(), "r19a2-"));
    expect(readerEndDatesOn(join(dir, "none.yaml"))).toBe(false);
    writeFileSync(join(dir, "a.yaml"), "meaning: true\n");
    expect(readerEndDatesOn(join(dir, "a.yaml"))).toBe(false);
    writeFileSync(join(dir, "b.yaml"), "reader_end_dates: true\n");
    expect(readerEndDatesOn(join(dir, "b.yaml"))).toBe(true);
    expect(readerEndDatesOn()).toBe(false);
  });
  it("the answerer reads the switch and passes it to retiredQuotes", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync(new URL("../src/work/answerer.ts", import.meta.url), "utf8");
    expect(src).toContain("if (endDates) {");
    expect(src).toContain("readerEndDatesOn()");
  });
});

describe("the same-sentence rule", () => {
  it("old and new quotes share one sentence: the whole sentence is not retired", () => {
    // The newer fact's quote is the whole sentence, so nothing of it is old.
    const p = passage({ keep: [SENTENCE.slice(0, -1)] });
    const now = readCited(reply(p, "Örnek Depo kirası 55.000 TL'dir.", SENTENCE), [p], []);
    expect(now.badCitations.concat(now.refused.map((r) => r.why))).toEqual([]);
    expect(now.known).toHaveLength(1);
    const before = readCited(
      reply(p, "Örnek Depo kirası 1 Mart 2025'e kadar 40.000 TL idi.", SENTENCE),
      [p],
      [],
    );
    expect(before.badCitations.concat(before.refused.map((r) => r.why))).toEqual([]);
    expect(before.known).toHaveLength(1);
  });
  it("without the rule the same answer is refused (today)", () => {
    const p = passage();
    const now = readCited(reply(p, "Örnek Depo kirası 55.000 TL'dir.", SENTENCE), [p], []);
    expect(now.known).toHaveLength(0);
  });
  it("only the part outside the newer quote is retired", () => {
    const p = passage({ keep: [NEW] });
    const at = BODY.indexOf(NEW);
    expect(holdsReplacedFact(p, at, at + NEW.length)).toBe(false);
    expect(holdsReplacedFact(p, 0, 10)).toBe(true);
  });
});

describe("the old quote is accepted when the line was sent", () => {
  it("told: a 'what was it' answer with the old number is Known", () => {
    const p = passage({ told: [OLD], keep: [NEW] });
    const got = readCited(
      reply(p, "Örnek Depo kirası 1 Mart 2025'e kadar 40.000 TL idi.", OLD + ";"),
      [p],
      [],
    );
    expect(got.known).toHaveLength(1);
  });
  it("not told: the same answer is refused", () => {
    const p = passage({ keep: [NEW] });
    const got = readCited(
      reply(p, "Örnek Depo kirası 1 Mart 2025'e kadar 40.000 TL idi.", OLD + ";"),
      [p],
      [],
    );
    expect(got.known).toHaveLength(0);
  });
});

const row = {
  oldPassageId: "p1",
  oldQuote: OLD,
  oldStatement: "Kira 40.000 TL",
  replacedOn: "2025-03-01",
  newPassageId: "p2",
  newQuote: NEW,
  newStatement: "Kira 55.000 TL",
};
const fakeTools = (rows: unknown[], held: string[] = []) => {
  const asked: unknown[] = [];
  const tools = {
    brain: {
      answers: {
        replacedFacts: async () => rows,
        extraPassages: async (_v: unknown, by: { ids?: string[] }) => {
          asked.push(by.ids);
          return (by.ids ?? [])
            .filter((i) => !held.includes(i))
            .map((id) => ({
              id,
              recordId: "r2",
              title: "Örnek Yeni",
              docDate: null,
              body: `${NEW}. Uzun bir cümle daha burada.`,
              anchors: [],
            }));
        },
      },
    },
  } as unknown as Tools;
  return { tools, asked };
};
const view = { level: 2, sections: ["B"] };

describe("replacedLines", () => {
  it("says the plain line, marks the old quote told, adds the newer passage as an extra", async () => {
    const p = passage();
    const { tools } = fakeTools([row]);
    const add = await replacedLines(tools, view, [p], 0);
    expect(add.notes).toEqual([
      "The fact 'Kira 40.000 TL' was replaced on 2025-03-01 by 'Kira 55.000 TL'.",
    ]);
    expect(add.extras.map((e) => e.id)).toEqual(["p2"]);
    expect(add.extras[0]?.index).toBe(1);
    expect(p.told).toEqual([OLD]);
    expect(add.extras[0]?.keep).toEqual([NEW]);
  });
  it("adds no more than two extras in all", async () => {
    const rows = [
      row,
      { ...row, oldStatement: "Kira 42", newPassageId: "p3" },
      { ...row, oldStatement: "Kira 41", newPassageId: "p4" },
    ];
    const { tools } = fakeTools(rows);
    expect((await replacedLines(tools, view, [passage()], 0)).extras).toHaveLength(MAX_EXTRAS);
    expect((await replacedLines(tools, view, [passage()], 1)).extras).toHaveLength(1);
    expect((await replacedLines(tools, view, [passage()], 2)).extras).toHaveLength(0);
  });
  it("does not add a newer passage that was already sent, and still keeps its quote", async () => {
    const p1 = passage();
    const p2 = passage({ id: "p2", index: 1, body: `${NEW}.`, retired: [] });
    const { tools, asked } = fakeTools([row]);
    const add = await replacedLines(tools, view, [p1, p2], 0);
    expect(add.extras).toHaveLength(0);
    expect(asked).toHaveLength(0);
    expect(p2.keep).toEqual([NEW]);
    expect(add.notes).toHaveLength(1);
  });
  it("writes no line when no date is known, and nothing when no tool or no pair", async () => {
    const p = passage();
    expect(
      (await replacedLines(fakeTools([{ ...row, replacedOn: null }]).tools, view, [p], 0)).notes,
    ).toEqual([]);
    expect(p.told).toBeUndefined();
    expect(
      await replacedLines({ brain: { answers: {} } } as unknown as Tools, view, [p], 0),
    ).toEqual({ notes: [], extras: [] });
    expect(await replacedLines(fakeTools([]).tools, view, [p], 0)).toEqual({
      notes: [],
      extras: [],
    });
  });
  it("cuts a long statement", () => {
    expect(replacedSentence("a".repeat(400), "2025-03-01", "b")).toContain("…'");
  });
});
