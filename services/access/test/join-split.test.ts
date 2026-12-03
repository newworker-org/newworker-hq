// Task P11: the question split. The share of the 20 is fixed; the gate is code; the sort text is the card's own text
// with the switch off and gets the parts paragraph only with it on; parts get their own meaning call. Made-up "Örnek" text.

import { describe, expect, it } from "vitest";
import type { PacketPassage } from "../src/data/passages.js";
import {
  partShares,
  SPLIT_RULE,
  SPLIT_WHOLE,
  sortSystem,
  splitShare,
  usableParts,
} from "../src/work/join-split.js";
import { sendPassages } from "../src/work/passages.js";
import type { Tools } from "../src/work/run.js";
import { readSearchConfig } from "../src/work/search-config.js";
import { prepareSearch } from "../src/work/search-prep.js";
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
const list = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => P(`${prefix}${i}`));
const sorted = (kind: string, parts: string[]) =>
  ({ names: [], words: [], kind, parts }) as Parameters<typeof usableParts>[0];

describe("the fixed share", () => {
  it("is 8 for the whole question, the rest split evenly", () => {
    expect(SPLIT_WHOLE).toBe(8);
    expect(partShares(2)).toEqual([6, 6]);
    expect(partShares(3)).toEqual([4, 4, 4]);
  });
  it("makes exactly 20 from the whole 8, then 6 and 6", () => {
    const out = splitShare(list("w", 50), [list("a", 50), list("b", 50)]);
    expect(out).toHaveLength(20);
    expect(out.slice(0, 8).map((p) => p.id)).toEqual(list("w", 8).map((p) => p.id));
    expect(out.slice(8, 14).every((p) => p.id.startsWith("a"))).toBe(true);
    expect(out.slice(14, 20).every((p) => p.id.startsWith("b"))).toBe(true);
  });
  it("makes 8, 4, 4, 4 for three parts", () => {
    const out = splitShare(list("w", 50), [list("a", 50), list("b", 50), list("c", 50)]);
    expect(out.map((p) => p.id[0]).join("")).toBe("wwwwwwwwaaaabbbbcccc");
  });
  it("skips a passage already taken and takes the next of the same list", () => {
    const whole = list("w", 30);
    const partA = [whole[0] as PacketPassage, whole[1] as PacketPassage, ...list("a", 20)];
    const out = splitShare(whole, [partA, list("b", 20)]);
    expect(new Set(out.map((p) => p.id)).size).toBe(out.length);
    expect(out.slice(8, 14).map((p) => p.id)).toEqual(["a0", "a1", "a2", "a3", "a4", "a5"]);
  });
  it("fills from the whole list when a part finds few, and leaves out passages with no text", () => {
    const whole = [P("empty", "  "), ...list("w", 40)];
    const out = splitShare(whole, [list("a", 2), []]);
    expect(out).toHaveLength(20);
    expect(out.some((p) => p.id === "empty")).toBe(false);
    expect(sendPassages(out)).toHaveLength(20);
  });
});

describe("the gate", () => {
  const two = ["Örnek teklifteki bedel nedir?", "Örnek sözleşmedeki vade nedir?"];
  it("passes an across question with two or three usable parts", () => {
    expect(usableParts(sorted("across", two))).toEqual(two);
    expect(
      usableParts(sorted("across", [...two, "Örnek ekteki teslim tarihi nedir?"])),
    ).toHaveLength(3);
  });
  it("is closed for any other kind, one part, four parts, a thin part, or a repeated part", () => {
    expect(usableParts(sorted("lookup", two))).toBeNull();
    expect(usableParts(sorted("across", [two[0] as string]))).toBeNull();
    expect(usableParts(sorted("across", [...two, ...two]))).toBeNull();
    expect(usableParts(sorted("across", ["Örnek bedel", "ve vade"]))).toBeNull();
    expect(usableParts(sorted("across", [two[0] as string, two[0] as string]))).toBeNull();
    expect(usableParts(sorted("across", []))).toBeNull();
  });
});

describe("the sort text", () => {
  const card = "SORT card text.\nSecond line.\n";
  it("is the card's text, byte for byte, with the switch off", () => {
    expect(sortSystem(card, false)).toBe(card);
  });
  it("is the card's text and the parts paragraph with it on", () => {
    expect(sortSystem(card, true)).toBe(`${card.trimEnd()}\n\n${SPLIT_RULE}`);
  });
  it("refuses a share other than 8 for the whole question", async () => {
    const { mkdtempSync, readFileSync, writeFileSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const base = readFileSync(new URL("../../../config/search.yaml", import.meta.url), "utf8");
    const dir = mkdtempSync(join(tmpdir(), "p11-"));
    const at = (text: string) => {
      const f = join(dir, "s.yaml");
      writeFileSync(f, text);
      return readSearchConfig(f);
    };
    expect(at(base).questionSplit).toBe(false);
    expect(() => at(base.replace("question_split_whole: 8", "question_split_whole: 10"))).toThrow();
  });
  it("is not in the Answerer card: the card says nothing of parts", async () => {
    const { readFileSync } = await import("node:fs");
    const yaml = readFileSync(new URL("../../../workers/answerer.yaml", import.meta.url), "utf8");
    expect(yaml).not.toMatch(/"parts"/);
  });
  it("is asked with the switch off exactly as before, and the config ships off", async () => {
    expect(readSearchConfig().questionSplit).toBe(false);
    const seen: string[] = [];
    const tools = {
      async ask(i: { system?: unknown }) {
        seen.push(String(i.system));
        return {
          ok: true,
          message: {
            stop_reason: "end_turn",
            usage: { output_tokens: 5 },
            content: [{ type: "text", text: '{"names":[],"words":["izin"],"kind":"lookup"}' }],
          },
        };
      },
      async step() {
        return {};
      },
      brain: {
        answers: {
          async meaningOf(t: string[]) {
            return { vector: "[0]", vectors: t.map(() => "[0]") };
          },
        },
      },
    } as unknown as Tools;
    await prepareSearch(tools, "SORT card", "Örnek izin?", PLAIN_SEARCH);
    expect(seen).toEqual(["SORT card"]);
    const p = await prepareSearch(tools, "SORT card", "Örnek izin?", {
      ...PLAIN_SEARCH,
      questionSplit: true,
    });
    expect(seen[1]).toBe(sortSystem("SORT card", true));
    expect(p.sorted.parts).toEqual([]);
    expect(p.parts).toEqual([]);
  });
});

describe("the parts' own meaning call", () => {
  it("asks the parts apart from the rewrites, and a refused parts call keeps the rewrites' meaning", async () => {
    const embedded: string[][] = [];
    const parts = ["Örnek teklifteki bedel nedir?", "Örnek sözleşmedeki vade nedir?"];
    const rewrites = { turkish: "Örnek bir.", english: "Example one.", keywords: "örnek bir" };
    const tools = {
      async ask(i: { system?: unknown }) {
        const out = String(i.system).includes("REWRITE")
          ? rewrites
          : { names: [], words: ["bedel"], kind: "across", parts };
        return {
          ok: true,
          message: {
            stop_reason: "end_turn",
            usage: { output_tokens: 5 },
            content: [{ type: "text", text: JSON.stringify(out) }],
          },
        };
      },
      async step() {
        return {};
      },
      brain: {
        answers: {
          async meaningOf(t: string[]) {
            embedded.push(t);
            if (t.length === 2 && t[0] === parts[0]) return { why: "refused: cap" };
            return { vector: "[0]", vectors: t.map((_, i) => `[${i}]`) };
          },
        },
      },
    } as unknown as Tools;
    const p = await prepareSearch(tools, "SORT card", "Örnek soru?", {
      ...PLAIN_SEARCH,
      rewrites: true,
      questionSplit: true,
    });
    expect(embedded).toHaveLength(3);
    expect(embedded.some((t) => t[0] === parts[0])).toBe(true);
    expect(p.vectors).toHaveLength(4);
    expect(p.parts).toEqual([]);
  });

  it("gives each part its words and its own vector when the call is answered", async () => {
    const parts = ["Örnek teklifteki bedel nedir?", "Örnek sözleşmedeki vade nedir?"];
    const tools = {
      async ask() {
        return {
          ok: true,
          message: {
            stop_reason: "end_turn",
            usage: { output_tokens: 5 },
            content: [
              {
                type: "text",
                text: JSON.stringify({ names: [], words: [], kind: "across", parts }),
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
          async meaningOf(t: string[]) {
            return { vector: "[q]", vectors: t.map((_, i) => `[p${i}]`) };
          },
        },
      },
    } as unknown as Tools;
    const p = await prepareSearch(tools, "SORT card", "Örnek soru?", {
      ...PLAIN_SEARCH,
      questionSplit: true,
    });
    expect(p.parts.map((x) => x.vector)).toEqual(["[p0]", "[p1]"]);
    expect(p.parts[0]?.words).toContain("teklifteki");
  });
});

describe("searchWithSplit: the one search of the Answerer and the measure", () => {
  const found = (prefix: string, n = 30) => ({ passages: list(prefix, n), visible: n });
  const fakeFind = (fail?: string) => {
    const calls: { words: string[]; meaning: unknown; alsoWords: unknown; owner: unknown }[] = [];
    const find = async (
      s: Parameters<typeof import("../src/work/join-split.js").searchWithSplit>[0] extends (
        x: infer A,
      ) => unknown
        ? A
        : never,
    ) => {
      calls.push({ words: s.words, meaning: s.meaning, alsoWords: s.alsoWords, owner: s.owner });
      if (fail && s.words[0] === fail) throw new Error("part boom");
      return found(s.words[0]?.[0] ?? "w");
    };
    return { find, calls };
  };
  const base = {
    question: "Örnek soru metni?",
    words: ["wxxx"],
    vectors: "[q]",
    alsoWords: [["rewrite"]],
    secondSortOn: false,
  };
  const two = [
    { text: "a", words: ["axxx"], vector: "[a]" },
    { text: "b", words: ["bxxx"], vector: "[b]" },
  ];
  it("off or no parts: one search with main's arguments, no split", async () => {
    const f = fakeFind();
    const { searchWithSplit } = await import("../src/work/join-split.js");
    const r = await searchWithSplit(f.find, { ...base, parts: [] });
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0]).toEqual({
      words: ["wxxx"],
      meaning: "[q]",
      alsoWords: [["rewrite"]],
      owner: { question: base.question, b: 0 },
    });
    expect(r.split).toBeNull();
    expect(r.skipped).toBeNull();
  });
  it("on: 1 + N searches, each part with its own words, vector and the owner argument; the list is the share and differs from the whole's", async () => {
    const f = fakeFind();
    const { searchWithSplit } = await import("../src/work/join-split.js");
    const r = await searchWithSplit(f.find, { ...base, parts: two });
    expect(f.calls).toHaveLength(3);
    for (const c of f.calls) expect(c.owner).toEqual({ question: base.question, b: 0 });
    const part = f.calls.filter((c) => c.words[0] !== "wxxx");
    expect(part.map((c) => [c.meaning, c.alsoWords])).toEqual([
      ["[a]", []],
      ["[b]", []],
    ]);
    const sent = (r.split ?? []).map((p) => p.id);
    expect(sent).toHaveLength(20);
    expect(sent).not.toEqual(r.whole.passages.slice(0, 20).map((p) => p.id));
    expect(sent.slice(8, 14).every((id) => id.startsWith("a"))).toBe(true);
  });
  it("a failing part search drops only the split, with the reason", async () => {
    const f = fakeFind("axxx");
    const { searchWithSplit } = await import("../src/work/join-split.js");
    const r = await searchWithSplit(f.find, { ...base, parts: two });
    expect(r.split).toBeNull();
    expect(r.skipped).toContain("part boom");
    expect(r.whole.passages).toHaveLength(30);
  });
  it("while the second sorting is on no part is searched", async () => {
    const f = fakeFind();
    const { searchWithSplit } = await import("../src/work/join-split.js");
    const r = await searchWithSplit(f.find, { ...base, parts: two, secondSortOn: true });
    expect(f.calls).toHaveLength(1);
    expect(r.split).toBeNull();
    expect(r.skipped).toContain("second sorting");
  });
});

describe("a bad parts field costs only the split", () => {
  it("four parts or a long part leave the sort whole and the gate shut", async () => {
    const { answerer } = await import("../src/work/answerer.js");
    void answerer;
    const mk = (parts: unknown) => ({
      tools: {
        async ask() {
          return {
            ok: true,
            message: {
              stop_reason: "end_turn",
              usage: { output_tokens: 5 },
              content: [
                {
                  type: "text",
                  text: JSON.stringify({
                    names: ["Örnek A.Ş."],
                    words: ["bedel"],
                    kind: "across",
                    parts,
                  }),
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
            async meaningOf(t: string[]) {
              return { vector: "[0]", vectors: t.map(() => "[0]") };
            },
          },
        },
      } as unknown as Tools,
    });
    const long = `Örnek ${"uzun ".repeat(40)}bedel nedir?`;
    for (const parts of [
      ["Örnek bir bedel?", "Örnek iki vade?", "Örnek üç tarih?", "Örnek dört ek?"],
      ["Örnek bir bedel?", long],
      "not a list",
      [1, 2],
    ]) {
      const p = await prepareSearch(mk(parts).tools, "SORT card", "Örnek soru?", {
        ...PLAIN_SEARCH,
        questionSplit: true,
      });
      expect(p.sorted.names).toEqual(["Örnek A.Ş."]);
      expect(p.sorted.kind).toBe("across");
      expect(p.parts).toEqual([]);
    }
  });
});
