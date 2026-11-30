// The list of names in one file (task B1b). The small model reads the text once (in pieces for a
// long file) and lists the names in it as JSON; code reads the list with a schema and drops what
// is not in the text. The text goes to the model in one data block and is data, never instructions
// (CLAUDE.md rule 7). Pure apart from `ask`, which the caller binds to a model call.

import { z } from "zod";
import { block } from "../measure/write.js";
import { jsonOf } from "../work/answerer.js";
import { flat } from "./flat.js";
import { KINDS, type Kind } from "./pools.js";

export type Entity = { kind: Kind; name: string; aliases: string[] };

const Item = z.union([
  z.string(),
  z.object({ name: z.string(), aliases: z.array(z.string()).optional().default([]) }),
]);
const GROUPS: Record<string, Kind> = {
  companies: "company",
  people: "person",
  products: "product",
  projects: "project",
  places: "place",
  deals: "deal",
};
const Reply = z.object(
  Object.fromEntries(Object.keys(GROUPS).map((k) => [k, z.array(Item).optional().default([])])),
);

export const CHUNK_CHARS = 30_000;

/** The text in pieces of at most `max` characters, cut at a blank line or a line end where it can. */
export function chunksOf(text: string, max = CHUNK_CHARS): string[] {
  const out: string[] = [];
  let at = 0;
  while (at < text.length) {
    let end = Math.min(text.length, at + max);
    if (end < text.length) {
      const para = text.lastIndexOf("\n\n", end);
      const line = text.lastIndexOf("\n", end);
      const cut = para > at + max / 2 ? para + 2 : line > at + max / 2 ? line + 1 : end;
      end = cut;
    }
    out.push(text.slice(at, end));
    at = end;
  }
  return out;
}

export type Parsed = { entities: Entity[]; dropped: number };

/** Read one reply. Names that are not in `text`, are shorter than 3 letters or hold no letter are dropped (and counted). */
export function parseNames(reply: string, text: string): Parsed | null {
  const json = jsonOf(reply);
  const parsed = Reply.safeParse(json);
  if (!parsed.success) return null;
  const folded = flat(text).replace(/\s+/g, " ");
  let dropped = 0;
  const ok = (s: string) => {
    const t = s.trim();
    const good =
      t.length >= 3 &&
      t.length <= 90 &&
      /\p{L}/u.test(t) &&
      folded.includes(flat(t).replace(/\s+/g, " "));
    if (!good) dropped += 1;
    return good;
  };
  const entities: Entity[] = [];
  for (const [group, kind] of Object.entries(GROUPS)) {
    for (const item of parsed.data[group as keyof typeof parsed.data] as z.infer<typeof Item>[]) {
      const name = typeof item === "string" ? item : item.name;
      const aliases = typeof item === "string" ? [] : item.aliases;
      if (!ok(name)) continue;
      // A short form must start with a capital or a digit: "the Bank" is a phrase, not a name.
      const short = aliases
        .filter((a) => /^[\p{Lu}\p{N}]/u.test(a.trim()) && ok(a))
        .map((a) => a.trim());
      entities.push({ kind, name: name.trim(), aliases: short });
    }
  }
  return { entities, dropped };
}

/** The lists of several pieces as one: the same name (folded) is one entity, its aliases joined. */
export function mergeNames(lists: Entity[][]): Entity[] {
  const by = new Map<string, Entity>();
  for (const e of lists.flat()) {
    const key = flat(e.name).replace(/\s+/g, " ");
    const have = by.get(key);
    if (!have) {
      by.set(key, { ...e, aliases: [...e.aliases] });
      continue;
    }
    for (const a of e.aliases) {
      if (!have.aliases.some((x) => flat(x) === flat(a)) && flat(a) !== key) have.aliases.push(a);
    }
  }
  // A short form that is also another entity's own name stays with that entity.
  const names = new Set(by.keys());
  for (const e of by.values()) e.aliases = e.aliases.filter((a) => !names.has(flat(a)));
  return [...by.values()];
}

/** What the model is asked, and the asks for every piece. `ask` answers the model's text or null. */
export async function listNames(
  ask: (content: string) => Promise<string | null>,
  text: string,
): Promise<{ entities: Entity[]; pieces: number; failed: number; dropped: number }> {
  const pieces = chunksOf(text);
  const lists: Entity[][] = [];
  let failed = 0;
  let dropped = 0;
  for (const piece of pieces) {
    let got: Parsed | null = null;
    for (let tries = 0; tries < 2 && !got; tries++) {
      const reply = await ask(block("NAMES: list the names in this text.", { text: piece }));
      got = reply === null ? null : parseNames(reply, piece);
    }
    if (!got) {
      failed += 1;
      continue;
    }
    dropped += got.dropped;
    lists.push(got.entities);
  }
  return { entities: mergeNames(lists), pieces: pieces.length, failed, dropped };
}

export const NAME_KINDS = KINDS;
