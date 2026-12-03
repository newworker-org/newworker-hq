// Task S20c: the Answerer's own wiring of the neighbours switch, with fake tools. The handler is stopped by a thrown marker as
// soon as it writes the "sent" note. Made-up "Örnek" text.

import { describe, expect, it } from "vitest";
import type { NeighbourPassage, PacketPassage } from "../src/data/passages.js";
import { answerer } from "../src/work/answerer.js";
import type { Tools } from "../src/work/run.js";
import { PLAIN_SEARCH } from "../src/work/search-setting.js";

const P = (id: string, body = "Örnek cümle bir. Örnek cümle iki."): PacketPassage => ({
  id,
  recordId: `r-${id}`,
  recordTitle: "Örnek belge",
  recordDate: null,
  body,
  anchors: [],
  score: 0,
});
const TABLE = "Örnek ad | Örnek bedel | Örnek vade";
const UUID = "00000000-0000-4000-8000-000000000001";
const STOP = "stop-after-sent";
const found = Array.from({ length: 30 }, (_, i) => P(`w${i}`, i === 0 ? TABLE : undefined));
const nb = (of: string, side: "before" | "after", id: string): NeighbourPassage => ({
  of,
  side,
  passage: P(id),
});

async function run(neighbours: number) {
  const steps: { verb: string; message?: unknown }[] = [];
  const asked: string[][] = [];
  const tools = {
    search: { ...PLAIN_SEARCH, rewrites: false, tablePieces: 5, neighbours },
    async ask() {
      return {
        ok: true,
        message: {
          stop_reason: "end_turn",
          usage: { output_tokens: 5 },
          content: [
            { type: "text", text: JSON.stringify({ names: [], words: ["bedel"], kind: "across" }) },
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
          return "Örnek soru: bedel nedir?";
        },
        async meaningOf(t: string[]) {
          return { vector: "[q]", vectors: t.map((_, i) => `[v${i}]`) };
        },
        async findPassages() {
          return { passages: found, visible: 30, meaningPath: "exact", fallbacks: 0 };
        },
        async tablePieces() {
          return [P("tp1", TABLE), P("tp2", TABLE)];
        },
        async neighbours(_v: unknown, ids: string[]) {
          asked.push(ids);
          return [
            nb("w0", "before", "n0"),
            nb("w0", "after", "tp1"), // a table piece already sent
            nb("w1", "before", "w2"), // in the best 20 already
            nb("w1", "after", "n1"),
            nb("w2", "after", "n2"), // beyond the n best: never asked for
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
  const sent = steps.find((s) => s.verb === "sent")?.message as Record<string, unknown>;
  return { asked, sent };
}

describe("the Answerer with the neighbours", () => {
  it("n 2: asks for the 2 best only; neighbours are logged apart, with no second copy of a sent piece", async () => {
    const r = await run(2);
    expect(r.asked).toEqual([["w0", "w1"]]);
    expect(r.sent.passages).toEqual(found.slice(0, 20).map((p) => p.id));
    expect(r.sent.extras).toEqual(["tp1", "tp2"]);
    expect(r.sent.neighbours).toEqual(["n0", "n1"]);
  });
  it("off: no call, and the step has no neighbours key (main's message)", async () => {
    const r = await run(0);
    expect(r.asked).toEqual([]);
    expect("neighbours" in r.sent).toBe(false);
    expect(r.sent.extras).toEqual(["tp1", "tp2"]);
    expect(Object.keys(r.sent)).toEqual([
      "passages",
      "extras",
      "meaning",
      "asked",
      "visible",
      "short",
      "meaning_path",
      "index_fallbacks",
    ]);
  });
});
