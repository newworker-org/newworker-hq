// The tag list of the test Brain (task B1b, condition 3). The loader writes it: one line per record
// with the record's id and its kind: "original", "look-alike" or "legislation". The measure reads it
// to count, for each question, how many of the passages sent came from each kind, and how many
// answers rest on a look-alike. Counts only: no text. The file stays outside the repository.

import { readFileSync } from "node:fs";
import { join, sep } from "node:path";
import { CORE_SCHEMA, load } from "js-yaml";
import { z } from "zod";
import { realPath } from "../exam/folders.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");

export const TAG_KINDS = ["original", "look-alike", "legislation"] as const;
export type TagKind = (typeof TAG_KINDS)[number];
export const UNTAGGED = "untagged";

const Kind = z.enum(TAG_KINDS);
const Line = z.object({ id: z.string().min(1), kind: Kind }).passthrough();
const Shape = z.union([
  z.array(Line),
  z.object({ records: z.array(Line) }).passthrough(),
  z.record(z.string(), Kind),
]);

export type Tags = Map<string, TagKind>;

/** Why this tag list may not be used (it is inside the repository), or null. */
export function refusedTags(path: string): string | null {
  const real = realPath(path);
  const root = realPath(REPO_ROOT);
  return real === root || real.startsWith(root + sep)
    ? `${path} is inside the repository. The tag list names real records and stays outside it.`
    : null;
}

/**
 * The tag list as a table (a .tsv with the header record_id, kind, original_record_id, original_name, as the loader
 * writes it): the kind of each record, and for a look-alike the record it was made from. Counts only are ever
 * printed from it (task D4).
 */
export function readTagTable(path: string): { kinds: Tags; madeFrom: Map<string, string> } {
  const lines = readFileSync(path, "utf8")
    .split(/\r?\n/)
    .filter((l) => l.length > 0);
  const head = (lines.shift() ?? "").split("\t");
  const col = (name: string) => head.indexOf(name);
  const [iId, iKind, iFrom] = [col("record_id"), col("kind"), col("original_record_id")];
  if (iId < 0 || iKind < 0 || iFrom < 0)
    throw new Error("the tag table needs the columns record_id, kind and original_record_id");
  const kinds: Tags = new Map();
  const madeFrom = new Map<string, string>();
  for (const line of lines) {
    const c = line.split("\t");
    const id = c[iId] ?? "";
    kinds.set(id, Kind.parse(c[iKind]));
    if ((c[iFrom] ?? "") !== "") madeFrom.set(id, c[iFrom] as string);
  }
  return { kinds, madeFrom };
}

/** Reads the list: an array of {id, kind}, or {records: [...]}, or an object id to kind. Throws on a kind it does not know. */
export function readTags(path: string): Tags {
  const raw = load(readFileSync(path, "utf8"), { schema: CORE_SCHEMA });
  const parsed = Shape.parse(raw);
  const lines = Array.isArray(parsed)
    ? parsed
    : "records" in parsed && Array.isArray(parsed.records)
      ? parsed.records
      : Object.entries(parsed as Record<string, TagKind>).map(([id, kind]) => ({ id, kind }));
  return new Map(lines.map((l) => [l.id, l.kind as TagKind]));
}

/** How many of these records are of each kind (a record that is not in the list is "untagged"). */
export function countKinds(recordIds: string[], tags: Tags): Record<string, number> {
  const out: Record<string, number> = Object.fromEntries(
    [...TAG_KINDS, UNTAGGED].map((k) => [k, 0]),
  );
  for (const id of recordIds) {
    const k = tags.get(id) ?? UNTAGGED;
    out[k] = (out[k] ?? 0) + 1;
  }
  return out;
}

export const addKinds = (a: Record<string, number>, b: Record<string, number>) => {
  for (const [k, v] of Object.entries(b)) a[k] = (a[k] ?? 0) + v;
  return a;
};
