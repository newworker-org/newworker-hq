// The parts the two link counters share: the text of a folder of files, which file a record is, and a link's id.
// Nothing here prints.

import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fold } from "../links/link.js";
import type { RecordPassage } from "./source.js";

/** A written link that matches no key: its text, for a person to mark. Never printed by a counter. */
export type UnknownLink = {
  id: string;
  file: string;
  a: string;
  rel: string;
  b: string;
  quote: string;
};

/** A link's id: the file and the pair of names in either order. Twelve signs of a hash, so the id says nothing. */
export const unknownId = (file: string, a: string, b: string) =>
  createHash("sha256")
    .update([file, ...[fold(a), fold(b)].sort()].join("\0"))
    .digest("hex")
    .slice(0, 12);

/**
 * The files of a folder with one of the extensions: their text as written (`raw`) and as folded for a search
 * (`folded`, with a space at each end). The name is the file's name; `dropExt` takes its extension off (the hand set's
 * text files are one `.txt` for each of his files).
 */
export function readTexts(folder: string, exts: string[], dropExt: boolean) {
  const raw = new Map<string, string>();
  const folded = new Map<string, string>();
  for (const name of readdirSync(folder).sort()) {
    const ext = exts.find((e) => name.endsWith(e));
    if (!ext) continue;
    const text = readFileSync(join(folder, name), "utf8");
    const key = dropExt ? name.slice(0, -ext.length) : name;
    raw.set(key, text);
    folded.set(key, ` ${fold(text)} `);
  }
  return { raw, folded };
}

/** A record is matched to a file by its text: the file whose text holds the record's longest passage. */
export function fileOfRecords(passages: RecordPassage[], texts: Map<string, string>) {
  const fileOf = new Map<string, string>();
  for (const p of passages) {
    const f = fold(p.body);
    if (f === "") continue;
    const hit = [...texts.entries()].find(([, t]) => t.includes(` ${f} `));
    if (hit) fileOf.set(p.record, hit[0]);
  }
  return fileOf;
}
