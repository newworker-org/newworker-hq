// A20j: the direct answer first in the answer prompt. Pure. Made-up "Örnek" text only, fake model blocks. Each test fails
// when its rule is taken out of src/work/cited-answer.ts or the switch.

import { describe, expect, it } from "vitest";
import {
  ANSWER_SYSTEM,
  answerSystem,
  COUNT_RULE,
  DIRECT_ANSWER,
  type ReplyBlock,
  readCited,
} from "../src/work/cited-answer.js";
import { type Citation, type SentPassage, sendPassages, sourceOf } from "../src/work/passages.js";
import { readSearchConfig } from "../src/work/search-config.js";

const OWNER = "Örnek owner rule.";
const [p] = sendPassages([
  {
    id: "pid-1",
    recordId: "rec",
    recordTitle: "Örnek rapor.pdf",
    recordDate: null,
    body: "Şirketin 2024 yılı satış geliri 5 milyon TL olarak gerçekleşti.",
    anchors: ["a1"],
    score: 1,
  },
]) as [SentPassage];
const cite = (from: number, to: number): Citation => ({
  type: "search_result_location",
  search_result_index: p.index,
  source: sourceOf(p),
  start_block_index: from,
  end_block_index: to,
  cited_text: p.blocks.slice(from, to).join(" "),
});
const text = (t: string, citations: Citation[] | null = null): ReplyBlock => ({
  type: "text",
  text: t,
  citations,
});

describe("the direct answer, off", () => {
  it("the system text is exactly ANSWER_SYSTEM", () => {
    expect(answerSystem({ directAnswer: false }, OWNER)).toBe(ANSWER_SYSTEM);
    expect(answerSystem({}, OWNER)).toBe(ANSWER_SYSTEM);
  });
  it("gives what main gives with the other switches on", () => {
    const main = [ANSWER_SYSTEM, OWNER, COUNT_RULE].join("\n");
    expect(answerSystem({ ownerTag: true, countRule: true, directAnswer: false }, OWNER)).toBe(
      main,
    );
  });
  it("is on in config/search.yaml (kept by judge 20m, switched on by page 20o)", () => {
    expect(readSearchConfig().directAnswer).toBe(true);
  });
});

describe("the direct answer, on", () => {
  it("the system text holds the line, after ANSWER_SYSTEM", () => {
    const s = answerSystem({ directAnswer: true }, OWNER);
    expect(s).toBe(`${ANSWER_SYSTEM}\n${DIRECT_ANSWER}`);
    expect(s).not.toContain(OWNER);
  });
  it("the line keeps 'files do not say', and is two sentences at most", () => {
    expect(DIRECT_ANSWER).toContain("files do not say");
    // The "not in the files" case comes first, so a nearby fact is never asked for before it.
    expect(DIRECT_ANSWER.indexOf("files do not say")).toBeLessThan(
      DIRECT_ANSWER.indexOf("direct answer"),
    );
    expect(DIRECT_ANSWER.split(/(?<=\.)\s/)).toHaveLength(2);
  });
});

// A guard of main's reading, not of this switch: what the line asks for is read as Known[0] as it stands.
describe("a reply that begins with a cited direct sentence", () => {
  it("gives that sentence as Known[0] (main's reading, unchanged)", () => {
    const first = "Şirketin 2024 yılı satış geliri 5 milyon TL olarak gerçekleşti.";
    const r = readCited([text(first, [cite(0, 1)]), text("Başka bir şey eklenmedi.")], [p], []);
    expect(r.known[0]?.sentence).toBe(first);
    expect(r.known).toHaveLength(1);
  });
});
