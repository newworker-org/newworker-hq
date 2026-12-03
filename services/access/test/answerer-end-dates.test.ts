// Task R19a2: the Answerer's wiring of end dates, with fake tools. The handler is stopped at the answer call, so we see the
// prompt and the retiredQuotes call. Off: no line, no replacedFacts call, retiredQuotes(ids, false). On: the line is in the prompt.
import { describe, expect, it } from "vitest";
import { answerer } from "../src/work/answerer.js";
import type { Tools } from "../src/work/run.js";
import { PLAIN_SEARCH } from "../src/work/search-setting.js";

const STOP = "stop-at-answer";
const UUID = "00000000-0000-4000-8000-000000000001";
const OLD = "Örnek Depo kirası 1 Mart 2025'e kadar 40.000 TL idi.";
const NEWQ = "Örnek Depo kirası 55.000 TL'dir.";

async function run(readerEndDates: boolean) {
  const calls: { retired: unknown[]; replaced: number } = { retired: [], replaced: 0 };
  let prompt: { type: string; text?: string }[] = [];
  const tools = {
    search: { ...PLAIN_SEARCH, readerEndDates },
    async ask(i: { job?: string; messages?: { content: typeof prompt }[] }) {
      if (i.job === "answer") {
        prompt = i.messages?.[0]?.content ?? [];
        throw new Error(STOP);
      }
      return {
        ok: true,
        message: {
          stop_reason: "end_turn",
          usage: { output_tokens: 5 },
          content: [
            { type: "text", text: JSON.stringify({ names: [], words: ["kira"], kind: "one" }) },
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
          return "Örnek Depo kirası nedir?";
        },
        async meaningOf(t: string[]) {
          return { vector: "[q]", vectors: t.map(() => "[v]") };
        },
        async findPassages() {
          return {
            passages: [
              {
                id: "p1",
                recordId: "r1",
                recordTitle: "Örnek kira",
                recordDate: null,
                body: OLD,
                anchors: [],
                score: 0,
              },
            ],
            visible: 1,
            meaningPath: "exact",
            fallbacks: 0,
          };
        },
        async linksSeenBy() {
          return [];
        },
        async retiredQuotes(ids: string[], endDates?: boolean) {
          calls.retired.push([ids, endDates]);
          return new Map();
        },
        async factsOfPassages() {
          return [];
        },
        async replacedFacts() {
          calls.replaced += 1;
          return [
            {
              oldPassageId: "p1",
              oldQuote: OLD,
              oldStatement: "Kira 40.000 TL",
              replacedOn: "2025-03-01",
              newPassageId: "p2",
              newQuote: NEWQ,
              newStatement: "Kira 55.000 TL",
            },
          ];
        },
        async extraPassages() {
          return [
            {
              id: "p2",
              recordId: "r2",
              title: "Örnek yeni",
              docDate: null,
              body: `${NEWQ} Başka bir uzun cümle.`,
              anchors: [],
            },
          ];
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
  return { calls, prompt };
}

describe("the Answerer and end dates", () => {
  it("off: no replaced line, no extra read, retiredQuotes as before", async () => {
    const r = await run(false);
    expect(r.calls.replaced).toBe(0);
    expect(r.calls.retired).toEqual([[["p1"], false]]);
    expect(r.prompt.filter((b) => b.type === "search_result")).toHaveLength(1);
    expect(r.prompt.some((b) => b.text?.includes("was replaced on"))).toBe(false);
  });
  it("on: the line is in the prompt, the newer passage is sent, retiredQuotes gets the switch", async () => {
    const r = await run(true);
    expect(r.calls.retired).toEqual([[["p1", "p2"], true]]);
    expect(r.prompt.filter((b) => b.type === "search_result")).toHaveLength(2);
    expect(
      r.prompt.some(
        (b) =>
          b.text === "The fact 'Kira 40.000 TL' was replaced on 2025-03-01 by 'Kira 55.000 TL'.",
      ),
    ).toBe(true);
  });
});
