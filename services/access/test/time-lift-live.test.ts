// Task R19b: the live path of the date lift. Off reaches the search as b 0 (run.ts takes the number from the setting), and the
// prompt gets the date-lift line only when the search says it lifted. Fake tools; made-up "Örnek" text.

import { describe, expect, it } from "vitest";
import { timeArgOf } from "../src/load/time-window.js";
import { answerer } from "../src/work/answerer.js";
import type { Tools } from "../src/work/run.js";
import { readSearchConfig } from "../src/work/search-config.js";
import { PLAIN_SEARCH } from "../src/work/search-setting.js";

const UUID = "00000000-0000-4000-8000-000000000001";
const STOP = "stop-at-answer";
const P = (id: string) => ({
  id,
  recordId: `r-${id}`,
  recordTitle: "Örnek belge",
  recordDate: null,
  body: "Örnek kira bedeli 55.000 TL'dir.",
  anchors: [],
  score: 0,
});

async function run(lifted: boolean) {
  const searches: { time?: { question: string; b: number } }[] = [];
  let prompt = "";
  const tools = {
    search: PLAIN_SEARCH,
    async ask(i: { job?: string; messages?: unknown }) {
      if (i.job === "answer") {
        prompt = JSON.stringify(i.messages);
        throw new Error(STOP);
      }
      return {
        ok: true,
        message: {
          stop_reason: "end_turn",
          usage: { output_tokens: 5 },
          content: [
            {
              type: "text",
              text: JSON.stringify({ names: [], words: ["kira"], kind: "over_time", parts: [] }),
            },
          ],
        },
      };
    },
    async step() {
      return {};
    },
    brain: {
      answers: {
        async question() {
          return "Örnek Depo güncel kira bedeli nedir?";
        },
        async meaningOf(t: string[]) {
          return { vector: "[q]", vectors: t.map(() => "[v]") };
        },
        async findPassages(_v: unknown, s: { time?: { question: string; b: number } }) {
          searches.push(s);
          return {
            passages: [P("p1"), P("p2")],
            visible: 2,
            meaningPath: "exact",
            fallbacks: 0,
            ...(lifted
              ? { timeLift: { from: "2024-01-01", to: "2024-12-31", newest: false, lifted: 1 } }
              : {}),
          };
        },
        async linksSeenBy() {
          return [];
        },
        async extraPassages() {
          return [];
        },
        async retiredQuotes() {
          return new Map();
        },
        async factsOfPassages() {
          return [];
        },
        async lineOfPassages() {
          return new Map();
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
  return { searches, prompt };
}

describe("the date lift on the live path", () => {
  it("off: the setting is 0, the search is asked with b 0 for an over_time question, and the prompt has no date-lift line", async () => {
    expect(readSearchConfig().timeLift).toBe(0);
    const r = await run(false);
    expect(r.searches).toHaveLength(1);
    expect(r.searches[0]?.time).toEqual({ question: "Örnek Depo güncel kira bedeli nedir?", b: 0 });
    expect(r.prompt).not.toContain("date lift");
    // What run.ts adds from the setting: its number, never a fixed one.
    expect(timeArgOf(r.searches[0]?.time, readSearchConfig().timeLift).time?.b).toBe(0);
    expect(timeArgOf(undefined, 1 / 30)).toEqual({});
  });
  it("when the search lifted, the prompt says so, with the window", async () => {
    const r = await run(true);
    expect(r.prompt).toContain("A date lift was applied");
    expect(r.prompt).toContain("2024-01-01");
  });
});
