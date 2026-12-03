// A20j: the Answerer's own wiring of `direct_answer`, with fake tools. The handler is stopped by a thrown marker at the
// answer call, so only the system text it would send is recorded. Made-up "Örnek" text.

import { describe, expect, it } from "vitest";
import type { PacketPassage } from "../src/data/passages.js";
import { answerer } from "../src/work/answerer.js";
import { ANSWER_SHAPE, ANSWER_SYSTEM, DIRECT_ANSWER } from "../src/work/cited-answer.js";
import type { Tools } from "../src/work/run.js";
import { PLAIN_SEARCH, type SearchConfig } from "../src/work/search-setting.js";

const P = (id: string): PacketPassage => ({
  id,
  recordId: `r-${id}`,
  recordTitle: "Örnek belge",
  recordDate: null,
  body: "Örnek cümle bir. Örnek cümle iki.",
  anchors: [],
  score: 0,
});
const UUID = "00000000-0000-4000-8000-000000000002";
const STOP = "stop-at-answer-call";

async function answerSystemSent(search: SearchConfig): Promise<string> {
  let answerSystem: string | null = null;
  const tools = {
    search,
    async ask(i: { system?: unknown }) {
      const system = String(i.system);
      if (system.startsWith(ANSWER_SYSTEM)) {
        answerSystem = system;
        throw new Error(STOP);
      }
      return {
        ok: true,
        message: {
          stop_reason: "end_turn",
          usage: { output_tokens: 5 },
          content: [{ type: "text", text: JSON.stringify({ names: [], words: ["örnek"] }) }],
        },
      };
    },
    async step() {
      return {};
    },
    brain: {
      answers: {
        async question() {
          return "Örnek soru: teklif bedeli nedir?";
        },
        async meaningOf(t: string[]) {
          return { vector: "[q]", vectors: t.map((_, i) => `[v${i}]`) };
        },
        async findPassages() {
          return { passages: [P("p1"), P("p2")], visible: 2, meaningPath: "exact", fallbacks: 0 };
        },
        async linksSeenBy() {
          return [];
        },
        async retiredQuotes() {
          return new Map();
        },
        async factsOfPassages() {
          return [];
        },
      },
    },
  } as unknown as Tools;
  const task = {
    input: { answer_id: UUID, asked_by: null, asked_as: { level: 2, sections: ["A"] } },
  };
  await expect(
    (answerer as unknown as (t: unknown, c: unknown, x: Tools) => Promise<unknown>)(
      task,
      { instructions: "SORT card" },
      tools,
    ),
  ).rejects.toThrow(STOP);
  if (answerSystem === null) throw new Error("the answer call was not reached");
  return answerSystem;
}

describe("the Answerer's answer call and direct_answer", () => {
  it("off: the system text is exactly ANSWER_SYSTEM", async () => {
    expect(await answerSystemSent({ ...PLAIN_SEARCH, rewrites: false })).toBe(ANSWER_SYSTEM);
  });
  it("on: the system text ends with the direct-answer line", async () => {
    expect(await answerSystemSent({ ...PLAIN_SEARCH, rewrites: false, directAnswer: true })).toBe(
      `${ANSWER_SYSTEM}\n${DIRECT_ANSWER}`,
    );
  });
});

describe("the Answerer's answer call and answer_shape (A20r)", () => {
  it("on: the shape line takes the direct-answer line's place, once", async () => {
    const sent = await answerSystemSent({
      ...PLAIN_SEARCH,
      rewrites: false,
      directAnswer: true,
      answerShape: true,
    });
    expect(sent).toBe(`${ANSWER_SYSTEM}\n${ANSWER_SHAPE}`);
    expect(sent).not.toContain(DIRECT_ANSWER);
  });
  it("off: what main sends, with direct_answer on", async () => {
    expect(
      await answerSystemSent({
        ...PLAIN_SEARCH,
        rewrites: false,
        directAnswer: true,
        answerShape: false,
      }),
    ).toBe(`${ANSWER_SYSTEM}\n${DIRECT_ANSWER}`);
  });
});
