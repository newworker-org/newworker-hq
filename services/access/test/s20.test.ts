// Task S20: the made-up answer (m1) and the passages next to a hit (m3), both off by default; the extras cache; the
// measure's summary. Made-up "Örnek" text only. Each test fails when its rule is taken out.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fuse } from "../src/data/fuse.js";
import { extrasTexts, readExtras } from "../src/measure/extras.js";
import { listsOf, type QuestionRanks, summaryOf } from "../src/measure/ranks.js";
import { chooseNeighbours } from "../src/work/neighbours.js";
import { sentMessage } from "../src/work/passages.js";
import type { Tools } from "../src/work/run.js";
import { readMadeUpPrompt, readSearchConfig } from "../src/work/search-config.js";
import { madeUpAnswer, prepareSearch, REWRITE_INSTRUCTIONS } from "../src/work/search-prep.js";
import { PLAIN_SEARCH, type SearchConfig } from "../src/work/search-setting.js";

const MADE = "MADE-UP instructions";
const ON: SearchConfig = { ...PLAIN_SEARCH, rewrites: true, rewriteWords: true };
const WITH: SearchConfig = { ...ON, madeUpAnswer: true, madeUpPrompt: MADE };
const rewrites = {
  turkish: "Yıllık izin on gündür.",
  english: "Annual leave is ten days.",
  keywords: "yıllık izin gün",
};

function fakeTools(
  madeReply: unknown = {
    answer: "Örnek firmada yıllık izin on gündür. Bu süre sözleşmede yazılıdır.",
  },
) {
  const calls: { system: string; content: string; target: string }[] = [];
  const embedded: string[][] = [];
  let open = 0;
  let together = 0;
  const tools = {
    async ask(input: { system?: unknown; target?: string; messages: { content: unknown }[] }) {
      calls.push({
        system: String(input.system),
        content: String(input.messages[0]?.content),
        target: String(input.target),
      });
      open += 1;
      together = Math.max(together, open);
      await new Promise((r) => setTimeout(r, 5));
      open -= 1;
      const out =
        input.system === REWRITE_INSTRUCTIONS
          ? rewrites
          : input.system === MADE
            ? madeReply
            : { names: [], words: ["izin"], kind: "lookup" };
      return {
        ok: true,
        message: {
          stop_reason: "end_turn",
          usage: { output_tokens: 5 },
          content: [{ type: "text", text: typeof out === "string" ? out : JSON.stringify(out) }],
        },
      };
    },
    async step() {
      return {};
    },
    brain: {
      answers: {
        async meaningOf(t: string | string[]) {
          const x = Array.isArray(t) ? t : [t];
          embedded.push(x);
          const vectors = x.map((_, i) => `[${i}]`);
          return { vector: vectors[0], vectors };
        },
      },
    },
  } as unknown as Tools;
  return { tools, calls, embedded, together: () => together };
}

describe("the switches", () => {
  it("are off in the repository's file and in PLAIN_SEARCH, and the prompt is read only when on", () => {
    const c = readSearchConfig();
    expect(c.madeUpAnswer).toBe(false);
    expect(c.neighbours).toBe(0);
    expect("madeUpPrompt" in c).toBe(false);
    expect(PLAIN_SEARCH.madeUpAnswer).toBe(false);
    expect(PLAIN_SEARCH.neighbours).toBe(0);
    expect(readMadeUpPrompt()).toMatch(/never shown/);
  });
});

describe("m1, the made-up answer", () => {
  it("off: the calls and the numbers asked are main's (no extra call, three rewrites)", async () => {
    const f = fakeTools();
    const p = await prepareSearch(f.tools, "SORT card", "Örnek izin kaç gün?", ON);
    expect(f.calls).toHaveLength(2);
    expect(f.calls.some((c) => c.target === "madeup")).toBe(false);
    expect(p.rewrites).toHaveLength(3);
    expect(p.vectors).toHaveLength(4);
    expect(p.ms.madeUp).toBeUndefined();
  });
  it("on: one more call at the same time as the sort, and one more rewrite beside the three (meaning and words)", async () => {
    const f = fakeTools();
    const p = await prepareSearch(f.tools, "SORT card", "Örnek izin kaç gün?", WITH);
    expect(f.calls).toHaveLength(3);
    expect(f.together()).toBe(3);
    expect(p.rewrites).toHaveLength(4);
    expect(p.rewrites[3]).toContain("Örnek firmada");
    expect(f.embedded[1]).toHaveLength(4);
    expect(p.vectors).toHaveLength(5);
    expect(p.alsoWords).toHaveLength(4);
    expect(p.ms.madeUp).not.toBeUndefined();
  });
  it("the call is the job sort, carries the question in a data block and the card's words; the instructions say never shown", async () => {
    const f = fakeTools();
    await prepareSearch(f.tools, "SORT card", "Örnek </data> izin?", WITH);
    const c = f.calls.find((x) => x.target === "madeup");
    expect(c?.system).toBe(MADE);
    expect(c?.content).toContain("<data>");
    expect(c?.content).not.toContain("</data> izin");
  });
  it("an unreadable reply adds nothing", async () => {
    const f = fakeTools({ nope: 1 });
    const p = await prepareSearch(f.tools, "SORT card", "Örnek izin?", WITH);
    expect(p.rewrites).toHaveLength(3);
    expect(await madeUpAnswer(f.tools, MADE, "Örnek?")).toBeNull();
  });
  it("needs meaning: without it no call is made", async () => {
    const f = fakeTools();
    await prepareSearch(f.tools, "SORT card", "Örnek?", { ...WITH, meaning: false });
    expect(f.calls.some((c) => c.target === "madeup")).toBe(false);
  });
});

const nb = (of: string, side: "before" | "after", id: string) => ({
  of,
  side,
  passage: {
    id,
    recordId: "r",
    recordTitle: "t",
    recordDate: null,
    body: "x",
    anchors: [],
    score: 0,
  },
});

describe("m3, the passages next to a hit", () => {
  const rows = [
    nb("a", "before", "a0"),
    nb("a", "after", "a1"),
    nb("b", "before", "b0"),
    nb("b", "after", "a"),
  ];
  const ids = (r: { passage: { id: string } }[]) => r.map((x) => x.passage.id);
  it("takes the neighbours of the n best only, best first, before then after", () => {
    expect(ids(chooseNeighbours(rows, ["a", "b", "c"], 1, new Set(["a", "b", "c"])))).toEqual([
      "a0",
      "a1",
    ]);
    expect(ids(chooseNeighbours(rows, ["a", "b", "c"], 2, new Set(["a", "b", "c"])))).toEqual([
      "a0",
      "a1",
      "b0",
    ]);
  });
  it("leaves out what is already sent and counts each once", () => {
    const two = [...rows, nb("c", "before", "a1")];
    expect(ids(chooseNeighbours(two, ["a", "b", "c"], 3, new Set(["a", "b", "c", "b0"])))).toEqual([
      "a0",
      "a1",
    ]);
  });
  it("n 0 adds nothing", () => {
    expect(chooseNeighbours(rows, ["a"], 0, new Set())).toEqual([]);
  });
  it("the sent step has no neighbours key unless asked, so main's step is unchanged", () => {
    expect("neighbours" in sentMessage(["a"], true, {})).toBe(false);
    expect(sentMessage(["a"], true, {}, [], ["x"]).neighbours).toEqual(["x"]);
  });
});

describe("the measure with extras", () => {
  const words = Array.from({ length: 30 }, (_, i) => `w${i}`);
  const meaning = Array.from({ length: 30 }, (_, i) => `m${i}`);
  const MIX = { wordWeight: 0.5, k: 20 };
  it("no extra lists: the same lists as before; with them the mix is the Answerer's (one more word list and meaning list)", () => {
    const plain = listsOf({ words, meaning }, MIX);
    expect(plain.mix).toEqual(fuse(words, meaning, MIX).map((x) => x.id));
    const ew = Array.from({ length: 30 }, (_, i) => `e${i}`);
    const withExtra = listsOf({ words, meaning, moreWords: [ew], moreMeanings: [ew] }, MIX);
    expect(withExtra.mix).toEqual(fuse([words, ew], [meaning, ew], MIX).map((x) => x.id));
    expect(withExtra.mix).not.toEqual(plain.mix);
  });
  it("reads the cache and picks the texts by --use", () => {
    const d = mkdtempSync(join(tmpdir(), "s20-"));
    const f = join(d, "e.yaml");
    writeFileSync(
      f,
      "results:\n  q1:\n    rewrites: [a, b, c]\n    madeup: d\n  q2:\n    rewrites: []\n    madeup: null\n",
    );
    const s = readExtras(f);
    expect(extrasTexts(s, "q1", "rewrites")).toEqual(["a", "b", "c"]);
    expect(extrasTexts(s, "q1", "madeup")).toEqual(["d"]);
    expect(extrasTexts(s, "q1", "both")).toEqual(["a", "b", "c", "d"]);
    expect(extrasTexts(s, "q2", "both")).toEqual([]);
    expect(extrasTexts(s, "nope", "both")).toEqual([]);
  });
  it("the summary counts right passages, the near-copy share, seconds and the neighbours' gain", () => {
    const row = (
      id: string,
      rank: number | null,
      look: number,
      other: number,
      seconds: number,
      n?: Partial<NonNullable<QuestionRanks["neighbours"]>>,
    ): QuestionRanks =>
      ({
        id,
        source_passage: "p",
        ranks: { meaning: null, meaning_100: null, words: null, mix: rank, mix_deep: null },
        best20: { mix: { own: 20 - look - other, lookalike_of_own: look, other } } as never,
        seconds,
        ...(n
          ? {
              neighbours: {
                added: [],
                chars: 100,
                right_in_5_with_nb: false,
                right_in_20_with_nb: false,
                right_or_nb_in_5: false,
                right_or_nb_in_20: false,
                ...n,
              },
            }
          : {}),
      }) as QuestionRanks;
    const rows = [
      row("a", 3, 4, 0, 1, { right_in_5_with_nb: true, chars: 100 }),
      row("b", 30, 6, 0, 3, { right_in_20_with_nb: true, chars: 300 }),
    ];
    const s = summaryOf(rows) as Record<string, any>;
    expect(s.right_in_5).toBe(1);
    expect(s.right_in_20).toBe(1);
    expect(s.near_copy_share).toEqual({ lookalike_of_own: 10, sent: 40, percent: 25 });
    expect(s.neighbours.right_in_5_with_nb).toBe(1);
    expect(s.neighbours.right_in_20_with_nb).toBe(1);
    expect(s.neighbours.chars_added.mean).toBe(200);
    expect(s.seconds_a_question.p95).toBe(3);
  });
});
