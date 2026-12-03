// Task P11: the Answerer's own wiring of the split, with fake tools. The handler is stopped by a thrown marker as soon as it
// writes the "sent" note, so only the search and the share run. Made-up "Örnek" text.

import { describe, expect, it } from "vitest";
import type { PacketPassage } from "../src/data/passages.js";
import { answerer } from "../src/work/answerer.js";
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
const list = (prefix: string, n = 30) => Array.from({ length: n }, (_, i) => P(`${prefix}${i}`));
const UUID = "00000000-0000-4000-8000-000000000001";
const STOP = "stop-after-sent";
const parts = ["Örnek teklifteki bedel nedir?", "Örnek sözleşmedeki vade nedir?"];

async function run(search: SearchConfig, failPart = false) {
  const searches: { words: string[]; meaning: unknown; owner: unknown }[] = [];
  const steps: { verb: string; target?: string; message?: unknown; error?: string | null }[] = [];
  const asked: string[] = [];
  const tools = {
    search,
    async ask(i: { system?: unknown; target?: string }) {
      asked.push(String(i.system));
      return {
        ok: true,
        message: {
          stop_reason: "end_turn",
          usage: { output_tokens: 5 },
          content: [
            {
              type: "text",
              text: JSON.stringify({ names: [], words: ["bedel"], kind: "across", parts }),
            },
          ],
        },
      };
    },
    async step(s: (typeof steps)[number]) {
      steps.push(s);
      if (s.verb === "sent") throw new Error(STOP);
      return {};
    },
    brain: {
      answers: {
        async question() {
          return "Örnek soru: teklif bedeli ve sözleşme vadesi?";
        },
        async meaningOf(t: string[]) {
          return { vector: "[q]", vectors: t.map((_, i) => `[v${i}]`) };
        },
        async findPassages(_v: unknown, s: { words: string[]; meaning: unknown; owner: unknown }) {
          searches.push(s);
          const isPart = s.words.some((w) => parts.join(" ").includes(w)) && s.words[0] !== "bedel";
          if (failPart && isPart) throw new Error("part boom");
          const prefix = isPart ? (searches.length % 2 === 0 ? "a" : "b") : "w";
          return { passages: list(prefix), visible: 30, meaningPath: "exact", fallbacks: 0 };
        },
      },
    },
  } as unknown as Tools;
  const task = {
    input: { answer_id: UUID, asked_by: null, asked_as: { level: 2, sections: ["A"] } },
  };
  const card = { instructions: "SORT card" };
  await expect(
    (answerer as unknown as (t: unknown, c: unknown, x: Tools) => Promise<unknown>)(
      task,
      card,
      tools,
    ),
  ).rejects.toThrow(STOP);
  const sent = steps.find((s) => s.verb === "sent");
  return { searches, steps, asked, sent };
}

const sentIds = (r: { sent?: { message?: unknown } }) =>
  (r.sent?.message as { passages: string[] } | undefined)?.passages ?? [];
const wholeTwenty = list("w", 20).map((p) => p.id);

describe("the Answerer with the split", () => {
  it("off: one search, main's arguments, the whole list sent", async () => {
    const r = await run({ ...PLAIN_SEARCH, rewrites: false });
    expect(r.searches).toHaveLength(1);
    expect(r.steps.some((s) => s.verb === "split")).toBe(false);
    expect(r.asked).toEqual(["SORT card"]);
    expect(sentIds(r)).toEqual(wholeTwenty);
  });
  it("on: one search for the whole and one for each part, each with owner; the split note and a different 20", async () => {
    const r = await run({ ...PLAIN_SEARCH, questionSplit: true });
    expect(r.searches).toHaveLength(3);
    for (const s of r.searches)
      expect(s.owner).toEqual({ question: "Örnek soru: teklif bedeli ve sözleşme vadesi?", b: 0 });
    const note = r.steps.find((s) => s.verb === "split");
    const sent = (note?.message as { sent: string[] } | undefined)?.sent ?? [];
    expect(sent.length).toBeGreaterThan(0);
    expect(sent).toHaveLength(20);
    expect(sent.slice(0, 8)).toEqual(list("w", 8).map((p) => p.id));
    expect(sent.slice(8).some((id) => id.startsWith("w"))).toBe(false);
    // The step the model's list comes from: the 20 sent are the split's 20, not the whole question's.
    expect(sentIds(r)).toEqual(sent);
    expect(sentIds(r)).not.toEqual(wholeTwenty);
  });
  it("on, a part search fails: the whole list goes with a skipped note that says why", async () => {
    const r = await run({ ...PLAIN_SEARCH, questionSplit: true }, true);
    expect(r.steps.some((s) => s.verb === "split")).toBe(false);
    const skipped = r.steps.find((s) => s.target === "split");
    expect(skipped?.error).toContain("part boom");
    expect(sentIds(r)).toEqual(wholeTwenty);
  });
  it("on, with the second sorting on: no part is searched and no split is made", async () => {
    const r = await run({
      ...PLAIN_SEARCH,
      questionSplit: true,
      secondSort: { mode: "small", depth: 100, cutChars: 0 },
    });
    expect(r.searches).toHaveLength(1);
    expect(r.steps.some((s) => s.verb === "split")).toBe(false);
  });
});
