// Task T8-1: the two answer keys of the link measure, rebuilt from what they are made of. Pure: the caller reads the files.
//
//   maker   the maker's invented company (`pnpm maker make --shape uretici --seed 1`): every truth row that ties two
//           things (a unit's manager, what a site offers, where a product is made), kept when one sentence or line of
//           its file names both. Seed 1 gives 81: 31 manages, 43 offers, 7 made at.
//   hand    two readers' hand lists of one set of files (reports/link-diagnosis/readerA.json, readerB.json, never in
//           this repository): the links both took, the same pair of names in either order. His four files give 171.

import { type Block, fold, type Half, halfOf, hasName, type KeyLink } from "./link.js";

/** The parts of the maker's key.json this needs. */
export type MakerKey = {
  company: { name: string };
  truth: {
    rows: {
      thing: string;
      facet: string;
      value: { kind: string; s?: string; items?: string[] };
      files: string[];
    }[];
  };
};

const MAKER_REL: Record<string, string> = {
  yonetici: "manages",
  urunleri: "offers",
  uretim_yeri: "is made at",
};

/** A maker file's number ("0077-personel.md" is 77). Its half: odd numbers tune, even are held. */
export function makerFileNumber(file: string): number {
  const n = Number.parseInt(file, 10);
  if (!Number.isInteger(n)) throw new Error(`${file} does not start with its number`);
  return n;
}

/** Lines and sentences: where a maker file says one thing. */
const sentencesOf = (text: string) => text.split(/\n|(?<=[.!?])\s/);

export function makerKey(key: MakerKey, read: (file: string) => string): KeyLink[] {
  const out: KeyLink[] = [];
  for (const row of key.truth.rows) {
    const rel = MAKER_REL[row.facet];
    if (!rel) continue;
    const others = row.value.kind === "list" ? (row.value.items ?? []) : [row.value.s ?? ""];
    for (const other of others) {
      if (other === "") continue;
      for (const file of row.files) {
        const line = sentencesOf(read(file)).find(
          (s) => s.includes(row.thing) && s.includes(other),
        );
        if (line === undefined) continue;
        // A manager manages the unit: the person is the first end.
        const [a, b] = row.facet === "yonetici" ? [other, row.thing] : [row.thing, other];
        out.push({ a, b, rel, file, quote: line.trim(), half: halfOf(makerFileNumber(file)) });
        break;
      }
    }
  }
  return out;
}

/** The parts of a hand reader's list this needs (reports/link-diagnosis/BRIEF.md, "Output"). */
export type HandList = {
  files: { file: string; links: { a: string; rel: string; b: string; quote: string }[] }[];
};

const pairKey = (a: string, b: string) => [fold(a), fold(b)].sort().join(" | ");

/** A stable half for a link whose place in the text cannot be found. */
function hashHalf(text: string): Half {
  let h = 0;
  for (const ch of text) h = (Math.imul(h, 31) + (ch.codePointAt(0) ?? 0)) >>> 0;
  return h % 2 === 1 ? "tune" : "held";
}

/**
 * The block a hand link sits in: the block holding its quote (either reader's), else the first block naming both
 * ends, else none (its half then comes from its pair, and it is counted as "not placed").
 */
function placeOf(blocks: Block[], quotes: string[], a: string, b: string): Block | null {
  for (const q of quotes) {
    const f = ` ${fold(q)} `;
    const hit = blocks.find((bl) => ` ${fold(bl.text)} `.includes(f));
    if (hit) return hit;
  }
  return blocks.find((bl) => hasName(bl.text, a) && hasName(bl.text, b)) ?? null;
}

export type HandKey = {
  /** The links both readers took. */
  key: KeyLink[];
  /** Every link either reader took: a written link matching one of these is not wrong. */
  either: { a: string; b: string; file: string }[];
  notPlaced: number;
};

export function handKey(
  first: HandList,
  second: HandList,
  blocksOf: (file: string) => Block[],
): HandKey {
  const key: KeyLink[] = [];
  const either: { a: string; b: string; file: string }[] = [];
  let notPlaced = 0;
  for (const fa of first.files) {
    const fb = second.files.find((f) => f.file === fa.file);
    const blocks = blocksOf(fa.file);
    for (const l of [...fa.links, ...(fb?.links ?? [])])
      either.push({ a: l.a, b: l.b, file: fa.file });
    if (!fb) continue;
    const seen = new Set<string>();
    for (const l of fa.links) {
      const k = pairKey(l.a, l.b);
      if (seen.has(k)) continue;
      const other = fb.links.find((m) => pairKey(m.a, m.b) === k);
      if (!other) continue;
      seen.add(k);
      const block = placeOf(blocks, [l.quote, other.quote], l.a, l.b);
      if (!block) notPlaced += 1;
      key.push({
        a: l.a,
        b: l.b,
        rel: l.rel,
        file: fa.file,
        quote: l.quote,
        half: block?.half ?? hashHalf(k),
      });
    }
  }
  return { key, either, notPlaced };
}
