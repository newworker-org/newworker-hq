// Planted facts, step 1 (task P1): copies of real passages with one made-up fact or trap hidden in
// each. Pure: the same passages and seed give the same plants. Nothing here reads a database.

import { rngOf, shuffled, sortedBy } from "../exam/random.js";
import { FACT_KINDS, type Plant } from "./key.js";
import { buildFact, buildTrap, type Lang, Names } from "./shapes.js";

export const MIN_CHARS = 300;
export const PLANTS = 60;
export const TRAPS = 10;
/** Four hedge traps, three order traps, three table traps: at least three of each. */
const TRAP_MIX = [
  "hedge",
  "order",
  "cell",
  "hedge",
  "order",
  "cell",
  "hedge",
  "order",
  "cell",
  "hedge",
];

export type Candidate = { passage: string; record: string; body: string };

/** Turkish or English by a simple count: common small words, and the Turkish letters. */
export function langOf(text: string): Lang {
  const count = (re: RegExp) => (text.match(re) ?? []).length;
  const word = (words: string) => new RegExp(`(?<![\\p{L}])(?:${words})(?![\\p{L}])`, "giu");
  const tr =
    count(word("ve|bir|bu|için|ile|olarak|da|de|daha|gibi|olan|ancak")) +
    count(/[çğışöüÇĞİŞÖÜ]/g) / 4;
  const en = count(word("the|and|of|to|is|for|with|that|in|on|are|was"));
  return tr >= en ? "tr" : "en";
}

const ABBREVIATIONS = new Set([
  "ltd",
  "şti",
  "tic",
  "san",
  "dr",
  "prof",
  "doç",
  "av",
  "no",
  "vb",
  "vs",
  "inc",
  "co",
  "mr",
  "mrs",
  "ms",
  "st",
]);

/**
 * Where a new sentence may go: a place right after a sentence end (. ! ? and a closing mark) that
 * is followed by a space or line break and a capital letter. Not in a table row or a heading, and
 * not after Ltd., A.Ş., Dr., a single capital or a number. Answers the place nearest the middle.
 */
export function sentenceEnd(body: string): number | null {
  const middle = body.length / 2;
  let best: number | null = null;
  for (const m of body.matchAll(/[.!?]["”')]?(?=\s+\p{Lu})/gu)) {
    const at = m.index + m[0].length;
    const lineStart = body.lastIndexOf("\n", m.index) + 1;
    const lineEnd = body.indexOf("\n", m.index);
    const line = body.slice(lineStart, lineEnd < 0 ? undefined : lineEnd);
    if (line.includes("|") || /^\s*#/.test(line)) continue;
    const token =
      body
        .slice(0, m.index + 1)
        .split(/\s/)
        .pop() ?? "";
    const bare = token.replace(/[^\p{L}\p{N}.]/gu, "").slice(0, -1);
    if (
      m[0].startsWith(".") &&
      (bare.includes(".") ||
        /^(\p{Lu}|\d+)$/u.test(bare) ||
        ABBREVIATIONS.has(bare.toLocaleLowerCase("tr")))
    )
      continue;
    if (best === null || Math.abs(at - middle) < Math.abs(best - middle)) best = at;
  }
  return best;
}

/** The passage with the text put in at a sentence end. Everything else is kept letter for letter. */
export function plantInto(
  body: string,
  sentence: string,
  table: boolean,
): { text: string; at: number; inserted: string } | null {
  const at = sentenceEnd(body);
  if (at === null) return null;
  const inserted = table ? `\n\n${sentence}\n\n` : ` ${sentence}`;
  return { text: body.slice(0, at) + inserted + body.slice(at), at, inserted };
}

export type Made = { plants: Plant[]; files: { name: string; text: string }[] };

/**
 * About 60 plants from the candidates: one passage a file while the files last, then a second
 * round. Skips a passage under 300 characters or with no place for a sentence. 50 facts, 10 traps.
 */
export function makePlants(
  candidates: readonly Candidate[],
  seed: number,
  count = PLANTS,
  traps = TRAPS,
): Made {
  const rng = rngOf(seed);
  const byRecord = new Map<string, Candidate[]>();
  for (const c of sortedBy(candidates, (x) => x.passage)) {
    if (c.body.length < MIN_CHARS || sentenceEnd(c.body) === null) continue;
    byRecord.set(c.record, [...(byRecord.get(c.record) ?? []), c]);
  }
  const records = shuffled(
    sortedBy([...byRecord.keys()], (r) => r),
    rng,
  );
  const lists = new Map(records.map((r) => [r, shuffled(byRecord.get(r) ?? [], rng)]));
  const picked: Candidate[] = [];
  for (let round = 0; picked.length < count; round++) {
    const before = picked.length;
    for (const r of records) {
      const c = lists.get(r)?.[round];
      if (c && picked.length < count) picked.push(c);
    }
    if (picked.length === before) break;
  }
  if (picked.length < count)
    throw new Error(`only ${picked.length} usable passages, ${count} are needed`);
  const trapAt = new Set(
    shuffled(
      picked.map((_, i) => i),
      rng,
    ).slice(0, traps),
  );
  const names = new Names(rng);
  const plants: Plant[] = [];
  const files: Made["files"] = [];
  let facts = 0;
  let trapNo = 0;
  picked.forEach((c, i) => {
    const lang = langOf(c.body);
    const trap = trapAt.has(i);
    const kind = trap
      ? (TRAP_MIX[trapNo] as string)
      : (FACT_KINDS[facts % FACT_KINDS.length] as string);
    const built = trap
      ? buildTrap(kind, lang, names, rng, trapNo)
      : buildFact(kind, lang, names, rng);
    if (trap) trapNo += 1;
    else facts += 1;
    const into = plantInto(c.body, built.sentence, trap && kind === "cell");
    if (!into) throw new Error("no place for the sentence");
    const id = `P${String(i + 1).padStart(3, "0")}`;
    const file = `planted-${String(i + 1).padStart(3, "0")}.txt`;
    plants.push({
      id,
      file,
      type: trap ? "trap" : "fact",
      kind: kind as Plant["kind"],
      lang,
      ...built,
      inserted: into.inserted,
      source_record: c.record,
      source_passage: c.passage,
    });
    files.push({ name: file, text: into.text });
  });
  return { plants, files };
}
