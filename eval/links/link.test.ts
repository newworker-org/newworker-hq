import { describe, expect, it } from "vitest";
import { handKey, makerKey } from "./keys.js";
import {
  blocksOf,
  checkLink,
  dedupe,
  fold,
  parseLinks,
  piecesOf,
  sameName,
  score,
} from "./link.js";

describe("the link measure's pure parts (T8-1)", () => {
  it("folds case, the Turkish i and suffixes after an apostrophe", () => {
    expect(fold("İŞ Emri'nin")).toBe("iş emri");
    expect(fold("Örnek Satış Birimi 79.")).toBe("örnek satiş birimi 79");
  });

  it("cuts a PDF's text into pages and a one-page text at its headings; odd blocks tune", () => {
    const pdf = blocksOf("a", "page one\fpage two\f\fpage four");
    expect(pdf.map((b) => [b.n, b.half])).toEqual([
      [1, "tune"],
      [2, "held"],
      [4, "held"],
    ]);
    const md = blocksOf("b", "# Title\nintro\n## One\ntext\n## Two\nmore");
    expect(md.map((b) => b.half)).toEqual(["tune", "held", "tune"]);
  });

  it("cuts a block into pieces at line ends, never across blocks", () => {
    const pieces = piecesOf(blocksOf("a", "one two three\nfour five\nsix\fseven"), 4);
    expect(pieces.map((p) => [p.block, p.text])).toEqual([
      [1, "one two three"],
      [1, "four five\nsix"],
      [2, "seven"],
    ]);
  });

  it("reads a reply item by item and counts the broken ones", () => {
    const r = parseLinks(
      '```json\n{"things": [], "links": [{"a":"X","rel":"uses","b":"Y","quote":"X uses Y."},{"a":"X"}]}\n```',
    );
    expect(r).toEqual({
      ok: true,
      links: [{ a: "X", rel: "uses", b: "Y", quote: "X uses Y." }],
      bad: 1,
      things: [],
    });
    expect(parseLinks("no").ok).toBe(false);
    // A broken reply keeps the link objects that parse on their own.
    const cut = parseLinks(
      '{"links": [{"a":"X","rel":"uses","b":"Y","quote":"X uses Y."}, {"a":"X","rel":"uses","b":"Z","quo',
    );
    expect(cut).toEqual({
      ok: true,
      links: [{ a: "X", rel: "uses", b: "Y", quote: "X uses Y." }],
      bad: 0,
      things: [],
    });
  });

  it("keeps a link whose quote is in the piece with both names; the own company may stand as 'we'", () => {
    const piece =
      "Storage.\nHindsight runs on PostgreSQL with pgvector. Müşterimiz Örnek Lojistik.";
    const link = (a: string, b: string, quote: string) => ({ a, b, rel: "x", quote });
    expect(
      checkLink(
        link("Hindsight", "PostgreSQL", "Hindsight runs on PostgreSQL"),
        piece,
        "newworker",
      ),
    ).toBeNull();
    expect(
      checkLink(link("Hindsight", "MySQL", "Hindsight runs on MySQL"), piece, "newworker"),
    ).toBe("quote_not_in_text");
    expect(
      checkLink(
        link("newworker", "Örnek Lojistik", "Müşterimiz Örnek Lojistik."),
        piece,
        "newworker",
      ),
    ).toBeNull();
    expect(
      checkLink(link("Hindsight", "pgvector", "PostgreSQL with pgvector"), piece, "newworker"),
    ).toBe("name_not_in_quote");
    // The "piece" rule: one end in the quote, the other in the piece (a heading's subject).
    expect(
      checkLink(
        link("Hindsight", "pgvector", "PostgreSQL with pgvector"),
        piece,
        "newworker",
        "piece",
      ),
    ).toBeNull();
    expect(checkLink(link("Storage", "storage", "Storage."), piece, "newworker")).toBe(
      "same_thing",
    );
  });

  it("takes a name inside a longer one as the same thing, by whole words only", () => {
    expect(sameName("The front door", "front door")).toBe(true);
    expect(sameName("Cloud SQL", "Cloud SQL for PostgreSQL")).toBe(true);
    expect(sameName("HQ", "HQs")).toBe(false);
  });

  it("scores found X of Y by the pair in either order, and splits right from unknown", () => {
    const key = [{ a: "A", b: "B", rel: "uses", file: "f", quote: "", half: "held" as const }];
    const written = dedupe([
      { a: "B", b: "A", rel: "is used by", quote: "q", file: "f" },
      { a: "A", b: "B", rel: "uses", quote: "q", file: "f" },
      { a: "A", b: "C", rel: "uses", quote: "q", file: "f" },
      { a: "A", b: "D", rel: "uses", quote: "q", file: "f" },
    ]);
    const s = score(written, key, [{ a: "C", b: "A", file: "f" }]);
    expect([s.found, s.written, s.right, s.unknown.length]).toEqual([1, 3, 2, 1]);
  });
});

describe("the two keys", () => {
  it("makes the maker's key from rows whose two names share a sentence of the file", () => {
    const key = {
      company: { name: "Örnek Tekstil Ateş" },
      truth: {
        rows: [
          {
            thing: "Örnek Birim 1",
            facet: "yonetici",
            value: { kind: "text", s: "Örnek Ali" },
            files: ["0001-a.md"],
          },
          {
            thing: "Örnek Şube 2",
            facet: "urunleri",
            value: { kind: "list", items: ["Örnek Halı 3", "Örnek Perde 4"] },
            files: ["0002-b.md"],
          },
          { thing: "Örnek Halı 3", facet: "fiyat", value: { kind: "money" }, files: ["0002-b.md"] },
        ],
      },
    };
    const files: Record<string, string> = {
      "0001-a.md": "Örnek Birim 1 yöneticisi Örnek Ali.",
      "0002-b.md": "Örnek Şube 2 sunar: Örnek Halı 3.\nÖrnek Perde 4 başka yerde.",
    };
    const links = makerKey(key, (f) => files[f] ?? "");
    expect(links.map((l) => [l.a, l.rel, l.b, l.half])).toEqual([
      ["Örnek Ali", "manages", "Örnek Birim 1", "tune"],
      ["Örnek Şube 2", "offers", "Örnek Halı 3", "held"],
    ]);
  });

  it("makes the hand key from the pairs both readers took, placed in the block that holds the quote", () => {
    const a = {
      files: [
        {
          file: "x",
          links: [
            { a: "Örnek A", rel: "uses", b: "Örnek B", quote: "Örnek A uses Örnek B." },
            { a: "Örnek A", rel: "owns", b: "Örnek C", quote: "Örnek A owns Örnek C." },
          ],
        },
      ],
    };
    const b = {
      files: [
        {
          file: "x",
          links: [{ a: "örnek b", rel: "is used by", b: "Örnek A", quote: "uses Örnek B" }],
        },
      ],
    };
    const blocks = blocksOf("x", "intro\fÖrnek A uses Örnek B.\fÖrnek A owns Örnek C.");
    const k = handKey(a, b, () => blocks);
    expect(k.key.map((l) => [l.a, l.b, l.half])).toEqual([["Örnek A", "Örnek B", "held"]]);
    expect(k.either).toHaveLength(3);
    expect(k.notPlaced).toBe(0);
  });
});
