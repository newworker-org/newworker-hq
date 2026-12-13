// The Brain line's counters on tiny made-up keys and Brains. Every name starts with "Örnek". No database: the Brain
// is a few rows handed to the counters.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { countHand } from "./hand-count.js";
import { countMaker, countMakerLinks, ownBalls } from "./maker-count.js";
import type { LineSource, LineThing, WrittenLink } from "./source.js";

const COMPANY = "Örnek Tekstil Ateş";
let dir = "";
let keyPath = "";
let makerFiles = "";
let handFolder = "";
let handText = "";

const thing = (id: string, name: string, over: Partial<LineThing> = {}): LineThing => ({
  id,
  name,
  aliases: [],
  kind: "org",
  merged_into: null,
  claims: 1,
  ...over,
});
const source = (
  things: LineThing[],
  links: WrittenLink[] = [],
  passages: { record: string; body: string }[] = [],
  ownName = COMPANY,
): LineSource => ({
  ownName,
  things: async () => things,
  writtenLinks: async () => links,
  longestPassages: async () => passages,
});

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "brain-line-"));
  keyPath = join(dir, "key.json");
  writeFileSync(
    keyPath,
    JSON.stringify({
      company: { name: COMPANY },
      truth: {
        people: [{ name: "Örnek Ayşe Kaya" }],
        products: ["Örnek Kumaş"],
        sites: ["Örnek Bursa Tesisi"],
        plants: [],
        departments: ["Örnek Satış"],
        customers: [],
        rows: [
          {
            thing: "Örnek Satış",
            facet: "yonetici",
            value: { kind: "text", s: "Örnek Ayşe Kaya" },
            files: ["0001-personel.md"],
          },
        ],
      },
      cases: [
        { kind: "merge_undo", thing: "Örnek Boya A.Ş." },
        { kind: "other", thing: "Örnek Başka" },
      ],
    }),
  );
  makerFiles = join(dir, "files");
  mkdirSync(makerFiles);
  writeFileSync(
    join(makerFiles, "0001-personel.md"),
    "# Personel\nÖrnek Ayşe Kaya, Örnek Satış birimini yönetir. Başka bir cümle.\n",
  );
  handFolder = join(dir, "hand");
  handText = join(dir, "hand-text");
  mkdirSync(handFolder);
  mkdirSync(handText);
  writeFileSync(
    join(handText, "belge.txt"),
    "Örnek Mehmet Örnek Ofis müdürüdür.\nÖrnek Zeynep Örnek Ofis çalışanıdır.\n",
  );
  const link = (a: string, b: string, quote: string) => ({ a, rel: "works at", b, quote });
  const both = (links: ReturnType<typeof link>[]) => ({ files: [{ file: "belge", links }] });
  const first = link("Örnek Mehmet", "Örnek Ofis", "Örnek Mehmet Örnek Ofis müdürüdür.");
  const second = link("Örnek Zeynep", "Örnek Ofis", "Örnek Zeynep Örnek Ofis çalışanıdır.");
  writeFileSync(join(handFolder, "readerA.json"), JSON.stringify(both([first, second])));
  writeFileSync(join(handFolder, "readerB.json"), JSON.stringify(both([first, second])));
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("the maker counter (lines 1, 2, 5 and 7)", () => {
  it("counts a clean Brain: nothing bad, one own ball, no pair merged", async () => {
    const r = await countMaker(
      keyPath,
      source([
        thing("1", COMPANY),
        thing("2", "Örnek Ayşe Kaya"),
        thing("3", "Örnek Satış"),
        thing("4", "Örnek Boya A.Ş."),
        thing("5", "Örnek Boya Ltd."),
      ]),
    );
    expect(r.counts).toMatchObject({
      balls: 5,
      titles: 0,
      kinds: 0,
      company_again: 0,
      empty_names: 0,
      cut_names: 0,
      own_balls: 1,
      pairs: 1,
      pairs_merged: 0,
      truth_things: 4,
      truth_found: 2,
    });
  });

  it("counts a document kind, a title, the company under another name, an empty name", async () => {
    const r = await countMaker(
      keyPath,
      source([
        thing("1", COMPANY),
        thing("2", "Teklif Mektubu"),
        thing("3", "Örnek Boya Fiyat Listesi 2026"),
        thing("4", `${COMPANY} Genel Müdürlük`),
        thing("5", "   "),
        thing("6", "Örnek Kimse"),
      ]),
    );
    expect(r.counts).toMatchObject({
      kinds: 1,
      titles: 1,
      company_again: 1,
      empty_names: 1,
      not_in_truth: 1,
    });
    // The Brain's own name sits inside "Örnek Tekstil Ateş Genel Müdürlük": two balls name the company.
    expect(r.counts.own_balls).toBe(2);
  });

  it("counts a cut name: a ball that is the start of a longer real name", async () => {
    const r = await countMaker(
      keyPath,
      source([thing("1", COMPANY), thing("2", "Örnek Ayşe"), thing("3", "Örnek Ayşe Kaya")]),
    );
    expect(r.counts.cut_names).toBe(1);
    expect(r.counts.longer_self).toBe(1);
  });

  it("counts a pair as merged only when both names land on one ball", async () => {
    const merged = await countMaker(
      keyPath,
      source([
        thing("1", COMPANY),
        thing("4", "Örnek Boya A.Ş."),
        thing("5", "Örnek Boya Ltd.", { merged_into: "4" }),
      ]),
    );
    expect(merged.counts.pairs_merged).toBe(1);
    const alias = await countMaker(
      keyPath,
      source([
        thing("1", COMPANY),
        thing("4", "Örnek Boya A.Ş.", { aliases: ["Örnek Boya Ltd."] }),
      ]),
    );
    expect(alias.counts.pairs_merged).toBe(1);
  });

  it("does not count a ball with no claim, a merged-away thing or a worker", async () => {
    const things = [
      thing("1", COMPANY),
      thing("2", "Örnek Boş", { claims: 0 }),
      thing("3", "Örnek Eski", { merged_into: "1" }),
      thing("4", "Örnek İşçi", { kind: "worker" }),
    ];
    expect(ownBalls(things, COMPANY)).toBe(1);
    expect((await countMaker(keyPath, source(things))).counts.balls).toBe(1);
  });

  it("returns numbers only", async () => {
    const r = await countMaker(
      keyPath,
      source([thing("1", COMPANY), thing("2", "Teklif Mektubu")]),
    );
    for (const v of Object.values(r.counts)) expect(typeof v).toBe("number");
    expect(JSON.stringify(r)).not.toContain("Örnek");
  });
});

describe("the maker link score (line 3)", () => {
  const passage = [
    { record: "r1", body: "Örnek Ayşe Kaya, Örnek Satış birimini yönetir. Başka bir cümle." },
  ];
  const good: WrittenLink = {
    record: "r1",
    a: "Örnek Ayşe Kaya",
    b: "Örnek Satış",
    rel: "manages",
    quote: "Örnek Ayşe Kaya, Örnek Satış birimini yönetir.",
  };
  const stray: WrittenLink = { ...good, a: "Örnek Satış", b: "Örnek Birim", rel: "part of" };

  it("finds the key link and leaves the stray one for a person", async () => {
    const seen: unknown[] = [];
    const r = await countMakerLinks(
      keyPath,
      makerFiles,
      source([], [good, stray], passage),
      (rows) => seen.push(...rows),
    );
    expect(r.counts).toMatchObject({
      key_links: 1,
      found: 1,
      written_once: 2,
      matching_key: 1,
      unknown: 1,
      unmatched_sources: 0,
    });
    expect(r.unknownIds).toHaveLength(1);
    expect(r.unknownIds[0]).toMatch(/^[0-9a-f]{12}$/);
    // The names go only to the sheet the caller asked for, never into the result.
    expect(seen).toHaveLength(1);
    expect(JSON.stringify(r)).not.toContain("Örnek");
  });

  it("counts a link on an unmatched source apart, and finds nothing when nothing was written", async () => {
    const r = await countMakerLinks(
      keyPath,
      makerFiles,
      source([], [{ ...good, record: "zz" }], passage),
    );
    expect(r.counts).toMatchObject({ found: 0, written_once: 0, unmatched_sources: 1 });
  });

  it("counts the same pair written twice in one file once", async () => {
    const r = await countMakerLinks(
      keyPath,
      makerFiles,
      source([], [good, { ...good, a: good.b, b: good.a }], passage),
    );
    expect(r.counts.written).toBe(2);
    expect(r.counts.written_once).toBe(1);
  });
});

describe("the hand counter (line 4)", () => {
  const passage = [
    {
      record: "h1",
      body: "Örnek Mehmet Örnek Ofis müdürüdür.\nÖrnek Zeynep Örnek Ofis çalışanıdır.",
    },
  ];
  const write = (a: string, b: string): WrittenLink => ({
    record: "h1",
    a,
    b,
    rel: "works at",
    quote: "",
  });

  it("counts the key found, the held half and the written links no reader took", async () => {
    const r = await countHand(
      handFolder,
      handText,
      source(
        [],
        [write("Örnek Mehmet", "Örnek Ofis"), write("Örnek Mehmet", "Örnek Boşluk")],
        passage,
      ),
    );
    expect(r.counts).toMatchObject({
      key_links: 2,
      found: 1,
      written_once: 2,
      matching_a_reader: 1,
      unknown: 1,
      unmatched_sources: 0,
      files_read: 1,
    });
    expect(r.unknownIds).toHaveLength(1);
    expect(JSON.stringify(r)).not.toContain("Örnek");
  });

  it("finds all when all were written", async () => {
    const r = await countHand(
      handFolder,
      handText,
      source(
        [],
        [write("Örnek Ofis", "Örnek Mehmet"), write("Örnek Zeynep", "Örnek Ofis")],
        passage,
      ),
    );
    expect(r.counts.found).toBe(2);
    expect(r.counts.unknown).toBe(0);
  });

  it("stops when a file of the key has no text", async () => {
    const empty = join(dir, "empty-text");
    mkdirSync(empty);
    await expect(countHand(handFolder, empty, source([]))).rejects.toThrow(/no text/);
  });
});
