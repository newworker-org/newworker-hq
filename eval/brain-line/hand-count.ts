// The hand set's counter (Brain line, page 8 line 4): the links the link step wrote, against the hand key of the
// four real files (the links both of two hand readers took), as eval/links scores them. Not for the maker set: that
// is maker-count.ts. It returns numbers. No name, quote or line of a key, a text or a Brain is returned or printed.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type HandList, handKey } from "../links/keys.js";
import { blocksOf, dedupe, score } from "../links/link.js";
import { fileOfRecords, readTexts, type UnknownLink, unknownId } from "./links-of.js";
import type { Counts, LineSource } from "./source.js";

/** The key is a folder holding readerA.json and readerB.json. */
export async function countHand(
  keyFolder: string,
  textFolder: string,
  source: LineSource,
  sheet?: (rows: UnknownLink[]) => void,
): Promise<{ counts: Counts; unknownIds: string[] }> {
  const texts = readTexts(textFolder, [".txt"], true);
  const blocks = new Map([...texts.raw].map(([file, text]) => [file, blocksOf(file, text)]));
  const read = (n: string) => JSON.parse(readFileSync(join(keyFolder, n), "utf8")) as HandList;
  const hand = handKey(read("readerA.json"), read("readerB.json"), (f) => {
    const b = blocks.get(f);
    if (!b) throw new Error("a file of the key has no text in the text folder");
    return b;
  });

  const written = await source.writtenLinks();
  const fileOf = fileOfRecords(await source.longestPassages(), texts.folded);
  const unmatched = written.filter((w) => !fileOf.has(w.record)).length;
  const kept = dedupe(
    written
      .filter((w) => fileOf.has(w.record))
      .map((w) => ({
        a: w.a,
        rel: w.rel,
        b: w.b,
        quote: w.quote,
        file: fileOf.get(w.record) as string,
      })),
  );
  const all = score(kept, hand.key, hand.either);
  const held = score(
    kept,
    hand.key.filter((k) => k.half === "held"),
    hand.either,
  );
  const unknown = all.unknown as unknown as (typeof kept)[number][];
  if (sheet)
    sheet(
      unknown.map((u) => ({
        id: unknownId(u.file, u.a, u.b),
        file: u.file,
        a: u.a,
        rel: u.rel,
        b: u.b,
        quote: u.quote,
      })),
    );
  return {
    counts: {
      key_links: all.key,
      found: all.found,
      held_key: held.key,
      held_found: held.found,
      written: written.length,
      written_once: kept.length,
      matching_a_reader: all.right,
      unknown: all.unknown.length,
      unmatched_sources: unmatched,
      sources_matched: new Set(fileOf.values()).size,
      files_read: texts.folded.size,
    },
    unknownIds: unknown.map((u) => unknownId(u.file, u.a, u.b)),
  };
}
