// D4: the free ranks of `engine:measure found --no-rewrites`. Pure parts and the whole run with a stub database.
// Made-up "Örnek" data only. Each test fails when its rule is taken out of src/measure/ranks.ts.
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dump, load } from "js-yaml";
import { describe, expect, it } from "vitest";
import { fuse } from "../src/data/fuse.js";
import {
  countsOf,
  kindsOf,
  labelOf,
  listsOf,
  lookalikeAbove,
  placeOf,
  type QuestionRanks,
  RANK_AT,
  ranks,
  ranksPathOf,
} from "../src/measure/ranks.js";
import { readTagTable } from "../src/measure/tags.js";
import { fakeMeaning } from "../src/model/meaning.js";

const ids = (n: number, p = "p") => Array.from({ length: n }, (_, i) => `${p}${i + 1}`);
const MIX = { wordWeight: 1, k: 20 };

describe("places", () => {
  it("are one-based, and null when the id is not in the list or there is none", () => {
    expect(placeOf(["a", "b", "c"], "c")).toBe(3);
    expect(placeOf(["a"], "z")).toBeNull();
    expect(placeOf(["a"], null)).toBeNull();
  });
  it("the mix is the Answerer's: each list cut to 100 before it is mixed; the deep mix holds all 500", () => {
    const words = ids(500, "w");
    const meaning = ids(500, "m");
    const four = listsOf({ words, meaning }, MIX);
    expect(four.mix).toEqual(
      fuse(words.slice(0, 100), meaning.slice(0, 100), MIX).map((x) => x.id),
    );
    expect(four.mix).toHaveLength(200);
    expect(four.mix_deep).toHaveLength(1000);
    expect(four.meaning).toBe(meaning);
    expect(four.meaning_100).toEqual(meaning.slice(0, 100));
  });
  it("with an index the Answerer's own lists make the mix, not the deep search's first 100", () => {
    const deep = { words: ids(500, "w"), meaning: ids(500, "m") };
    const own = { words: ids(100, "w"), meaning: ids(100, "n") };
    const four = listsOf(deep, MIX, own);
    expect(four.mix).toEqual(fuse(own.words, own.meaning, MIX).map((x) => x.id));
    expect(four.meaning_100).toBe(own.meaning);
    expect(four.meaning).toBe(deep.meaning);
  });
});

describe("kinds", () => {
  const tags = new Map([
    ["rO", "original"],
    ["rOwn", "look-alike"],
    ["rOther", "look-alike"],
    ["rL", "legislation"],
  ] as const);
  const madeFrom = new Map([
    ["rOwn", "rO"],
    ["rOther", "rZ"],
  ]);
  const recordOf = new Map([
    ["p1", "rL"],
    ["p2", "rOther"],
    ["p3", "rOwn"],
    ["p4", "rO"],
    ["p5", "rX"],
  ]);
  const ctx = { tags, madeFrom, recordOf, sourceRecord: "rO" };
  const list = ["p1", "p2", "p3", "p4", "p5"];
  const four = { meaning: list, meaning_100: list, words: ["p5"], mix: list, mix_deep: [] };
  it("the top passage's kind: a record not in the list is untagged, an empty list has none", () => {
    const k = kindsOf(four, ctx);
    expect(k.top.mix).toEqual({ id: "p1", kind: "legislation" });
    expect(k.top.words).toEqual({ id: "p5", kind: "untagged" });
    expect(k.top.mix_deep).toEqual({ id: null, kind: null });
  });
  it("a look-alike counts only when it was made from the question's own source (place 3 here, not place 2)", () => {
    const k = kindsOf(four, ctx);
    expect(k.own.mix).toBe(3);
    expect(k.own.words).toBeNull();
  });
  it("the best 20 is counted as own source file, look-alike of it, other (task S3)", () => {
    const k = kindsOf(four, ctx);
    expect(k.best20.mix).toEqual({ own: 1, lookalike_of_own: 1, other: 3 });
    expect(k.best20.mix_deep).toEqual({ own: 0, lookalike_of_own: 0, other: 0 });
  });
  it("above the right passage: placed, and the right one lower or missing", () => {
    expect(lookalikeAbove(4, 3)).toBe(true);
    expect(lookalikeAbove(null, 3)).toBe(true);
    expect(lookalikeAbove(2, 3)).toBe(false);
    expect(lookalikeAbove(2, null)).toBe(false);
  });
});

describe("counts", () => {
  const row = (r: number | null, source: string | null = "x"): QuestionRanks => ({
    id: "q",
    source_passage: source,
    ranks: { meaning: r, meaning_100: r, words: null, mix: r, mix_deep: r },
    seconds: 0,
  });
  it("count the right passage in each best N, and leave a question with no source passage out", () => {
    const c = countsOf([
      row(1),
      row(5),
      row(6),
      row(21),
      row(499),
      row(501),
      row(null),
      row(1, null),
    ]);
    expect(c.scorable).toBe(7);
    expect(RANK_AT).toEqual([5, 20, 50, 100, 200, 500]);
    expect(c.within.mix).toEqual({ 5: 2, 20: 3, 50: 4, 100: 4, 200: 4, 500: 5 });
    expect(c.not_in_500.mix).toBe(2);
    expect(c.not_in_500.words).toBe(7);
  });
});

describe("tag table and file names", () => {
  it("reads the kind of each record and which original a look-alike was made from", () => {
    const dir = mkdtempSync(join(tmpdir(), "d4-tags-"));
    const f = join(dir, "t.tsv");
    writeFileSync(
      f,
      "record_id\tkind\toriginal_record_id\toriginal_name\nr1\toriginal\t\t\nr2\tlook-alike\tr1\tÖrnek a.pdf\nr3\tlegislation\t\t\n",
    );
    const t = readTagTable(f);
    expect(t.kinds.get("r2")).toBe("look-alike");
    expect(t.madeFrom.get("r2")).toBe("r1");
    expect(t.madeFrom.has("r1")).toBe(false);
    writeFileSync(f, "record_id\tkind\nr1\toriginal\n");
    expect(() => readTagTable(f)).toThrow(/original_record_id/);
  });
  it("a label is a safe name, the time when none is given", () => {
    expect(labelOf("d4-70.a")).toBe("d4-70.a");
    expect(() => labelOf("../x")).toThrow();
    expect(labelOf(undefined, new Date("2026-12-01T07:35:09Z"))).toBe("20261201T073509");
    expect(ranksPathOf("/x/exam/q1.yaml", "a")).toBe("/x/exam/q1.ranks.a.yaml");
  });
});

describe("a run", () => {
  // A stub database: 3 passages, the question's source is passage "s".
  const dir = join(mkdtempSync(join(tmpdir(), "d4-run-")), "exam");
  mkdirSync(dir);
  const qfile = join(dir, "q.yaml");
  const q = {
    id: "q1",
    question: "Örnek soru metni kaynak",
    mode: "own_words",
    fact: "f1",
    record: "r1",
    file: "a.pdf",
    file_hash: null,
    quote: "Örnek alıntı",
    seed: 1,
  };
  writeFileSync(
    qfile,
    dump({
      seed: 1,
      brain: "ornek",
      asker: { level: 4, sections: ["B"] },
      count_asked: 1,
      per_file: 1,
      drawn: 1,
      skipped: {},
      cost_usd: "0",
      questions: [q],
    }),
  );
  const asked: { depth?: number }[] = [];
  const parts = {
    data: {
      brainBySlug: async () => ({ id: "b1", state: "open" }),
      sectionsOfBrain: async () => [{ code: "B" }],
      passageLists: async (_b: string, _v: unknown, s: { depth?: number }) => {
        asked.push(s);
        return {
          words: ["x", "s"].map((id) => ({ id })),
          also: [],
          meanings: [["s", "x", "y"]],
          cut: [],
          visible: [],
          meaningPath: "exact",
          fallbacks: 0,
        };
      },
    },
    measure: {
      details: async () => [{ id: "f1", passage_id: "s" }],
      recordsOfPassages: async () =>
        new Map([
          ["s", "r1"],
          ["x", "rx"],
          ["y", "ry"],
        ]),
    },
  } as never;
  const tags = {
    kinds: new Map([
      ["r1", "original"],
      ["rx", "look-alike"],
      ["ry", "legislation"],
    ] as const),
    madeFrom: new Map([["rx", "r1"]]),
  };

  it("asks for depth 500, keeps ids and places only, and never writes over an earlier run's file", async () => {
    const said: string[] = [];
    const run = () =>
      ranks(
        parts,
        fakeMeaning(),
        { slug: "ornek", file: qfile, tags, label: "one", mix: MIX },
        (l) => said.push(l),
      );
    expect(await run()).toBe(0);
    expect(asked[0]?.depth).toBe(500);
    const text = readFileSync(ranksPathOf(qfile, "one"), "utf8");
    expect(text).not.toContain("Örnek");
    const got = load(text) as {
      results: QuestionRanks[];
      counts: { own_lookalike_above: Record<string, number> };
    };
    expect(got.results[0]?.ranks.meaning).toBe(1);
    expect(got.results[0]?.ranks.words).toBe(2);
    expect(got.results[0]?.top?.words.kind).toBe("look-alike");
    expect(got.results[0]?.own_lookalike?.words).toBe(1);
    expect(got.counts.own_lookalike_above.words).toBe(1);
    expect(said.join("\n")).toMatch(/Results kept in/);
    const before = asked.length;
    const again: string[] = [];
    expect(
      await ranks(
        parts,
        fakeMeaning(),
        { slug: "ornek", file: qfile, tags, label: "one", mix: MIX },
        (l) => again.push(l),
      ),
    ).toBe(1);
    expect(again.join("\n")).toMatch(/is there already/);
    expect(asked.length).toBe(before);
    expect(readFileSync(ranksPathOf(qfile, "one"), "utf8")).toBe(text);
  });

  it("writes the ids sent (the best 20 of the mix) only with writeSent", async () => {
    const read = (label: string) =>
      (load(readFileSync(ranksPathOf(qfile, label), "utf8")) as { results: QuestionRanks[] })
        .results;
    expect(
      await ranks(
        parts,
        fakeMeaning(),
        { slug: "ornek", file: qfile, label: "nosent", mix: MIX },
        () => {},
      ),
    ).toBe(0);
    expect(read("nosent")[0]).not.toHaveProperty("sent");
    expect(
      await ranks(
        parts,
        fakeMeaning(),
        { slug: "ornek", file: qfile, label: "withsent", mix: MIX, writeSent: true },
        () => {},
      ),
    ).toBe(0);
    const sent = read("withsent")[0]?.sent;
    expect(Array.isArray(sent)).toBe(true);
    expect((sent ?? []).length).toBeGreaterThan(0);
    expect((sent ?? []).length).toBeLessThanOrEqual(20);
  });

  it("with the index, a second search with no depth makes the mix row and meaning_100", async () => {
    const calls: { depth?: number }[] = [];
    const indexParts = {
      data: {
        ...(parts as unknown as { data: object }).data,
        passageLists: async (_b: string, _v: unknown, s: { depth?: number }) => {
          calls.push(s);
          // The deep search finds the source at 2, the Answerer's own search at 1.
          const own = s.depth === undefined;
          return {
            words: (own ? ["s"] : ["x"]).map((id) => ({ id })),
            also: [],
            meanings: [own ? ["s", "x"] : ["x", "s", "y"]],
            cut: [],
            visible: [],
            meaningPath: "index",
            fallbacks: 0,
          };
        },
      },
      measure: (parts as unknown as { measure: object }).measure,
    } as never;
    const said: string[] = [];
    expect(
      await ranks(
        indexParts,
        fakeMeaning(),
        { slug: "ornek", file: qfile, tags, label: "idx", mix: MIX },
        (l) => said.push(l),
      ),
    ).toBe(0);
    // deep, the one exact check of the first question, then the Answerer's own
    expect(calls.map((c) => c.depth)).toEqual([500, 500, undefined]);
    const got = load(readFileSync(ranksPathOf(qfile, "idx"), "utf8")) as {
      results: QuestionRanks[];
    };
    const r = got.results[0]?.ranks;
    expect(r?.meaning).toBe(2);
    expect(r?.meaning_100).toBe(1);
    expect(r?.mix).toBe(1);
    expect(r?.mix_deep).toBe(2);
  });

  it("S20: without --neighbours and --extras-from the file and the search are main's; with them a summary is added", async () => {
    const said: string[] = [];
    const read = (label: string) =>
      load(readFileSync(ranksPathOf(qfile, label), "utf8")) as Record<string, unknown> & {
        results: QuestionRanks[];
      };
    const searches: Record<string, unknown>[] = [];
    const spy = {
      data: {
        ...(parts as unknown as { data: Record<string, unknown> }).data,
        passageLists: async (b: string, v: unknown, s: Record<string, unknown>) => {
          searches.push(s);
          return (
            parts as never as { data: { passageLists: (...a: unknown[]) => unknown } }
          ).data.passageLists(b, v, s);
        },
        passageNeighbours: async () => [],
      },
      measure: (parts as unknown as { measure: object }).measure,
    } as never;
    expect(
      await ranks(
        spy,
        fakeMeaning(),
        { slug: "ornek", file: qfile, tags, label: "s20off", mix: MIX },
        (l) => said.push(l),
      ),
    ).toBe(0);
    const off = read("s20off");
    for (const k of ["summary", "neighbours", "extras"]) expect(off).not.toHaveProperty(k);
    expect(off.results[0]).not.toHaveProperty("neighbours");
    expect(searches[0]).not.toHaveProperty("alsoWords");
    expect(typeof searches[0]?.meaning).toBe("string");
    expect(said.join("\n")).not.toMatch(/Summary \(task S20\)/);
    const on: string[] = [];
    expect(
      await ranks(
        spy,
        fakeMeaning(),
        { slug: "ornek", file: qfile, tags, label: "s20on", mix: MIX, neighbours: 0 },
        (l) => on.push(l),
      ),
    ).toBe(0);
    expect(read("s20on")).toHaveProperty("summary");
    expect(on.join("\n")).toMatch(/Summary \(task S20\)/);
    // Everything else in the two files is the same.
    const { summary: _s, neighbours: _n, extras: _e, label: _l, ...a } = read("s20on");
    const { label: _l2, ...b } = off;
    const strip = (o: Record<string, unknown> & { results: QuestionRanks[] }) =>
      JSON.stringify({
        ...o,
        results: o.results.map(({ seconds: _x, neighbours: _y, ...r }) => r),
        seconds_a_question: 0,
      });
    expect(strip(a as never)).toBe(strip(b as never));
  });
});
