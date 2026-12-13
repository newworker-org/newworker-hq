// The maker set's counters (Brain line, page 8). The maker's key.json gives the truth list; the Brain gives the balls
// (things with at least one claim). Three counts:
//   - the pass lines 1, 2 and 5 (T8-3's counter of 11 Dec, as a function that takes the key path),
//   - the real things found of the truth list (line 7),
//   - the maker set's link score (line 3): the written links against the key's sentence links.
// It returns numbers. No name, quote or line of a key or a Brain is returned or printed.

import { readFileSync } from "node:fs";
import { type MakerKey, makerKey } from "../links/keys.js";
import { dedupe, score } from "../links/link.js";
import { fileOfRecords, readTexts, type UnknownLink, unknownId } from "./links-of.js";
import type { Counts, LineSource, LineThing } from "./source.js";

const FOLD_FROM = "ABCDEFGHIJKLMNOPQRSTUVWXYZİıŞĞÜÖÇ";
const FOLD_TO = "abcdefghijklmnopqrstuvwxyziişğüöç";
const map = new Map([...FOLD_FROM].map((c, i) => [c, FOLD_TO[i] as string]));
/** Lower case with the Turkish letters folded, spaces squeezed. */
export const fold = (s: string) =>
  [...s.replace(/[ \t\n\r\f\v]+/g, " ").trim()].map((c) => map.get(c) ?? c).join("");

/** Document kinds and their words: a ball with only such a name is a bad subgroup. */
const TITLES = [
  "Toplantı Tutanağı",
  "Teklif Mektubu",
  "Fiyat Listesi",
  "Personel Notu",
  "E-posta",
  "Meeting Minutes",
  "Offer Letter",
  "Price List",
  "Staff Note",
  "Email",
  "tutanak",
  "teklif",
  "fiyat",
  "personel",
  "eposta",
].map(fold);

/** The parts of the maker's key.json the counters read. */
export type MakerCountKey = MakerKey & {
  truth: MakerKey["truth"] & {
    people: { name: string }[];
    products: string[];
    sites: string[];
    plants: string[];
    departments: string[];
    customers: string[];
    rows: { thing: string }[];
  };
  cases: { kind: string; thing: string }[];
};

export function readMakerKey(keyPath: string): MakerCountKey {
  return JSON.parse(readFileSync(keyPath, "utf8")) as MakerCountKey;
}

/** Things with a claim that are not merged away and are not a worker. */
export const ballsOf = (things: LineThing[]) =>
  things.filter((x) => !x.merged_into && x.claims > 0 && x.kind !== "worker");

/** How many balls name the Brain's own company. 1 is the mark. */
export function ownBalls(things: LineThing[], ownName: string): number {
  const own = fold(ownName);
  return ballsOf(things).filter((b) => {
    const n = fold(b.name);
    return n === own || n.includes(own);
  }).length;
}

export type MakerCounts = {
  counts: Counts;
};

/** Lines 1, 2, 5 and 7 on one maker set. */
export async function countMaker(keyPath: string, source: LineSource): Promise<MakerCounts> {
  const key = readMakerKey(keyPath);
  const t = key.truth;
  const truth = new Set<string>(
    [
      ...t.people.map((p) => p.name),
      ...t.products,
      ...t.sites,
      ...t.plants,
      ...t.departments,
      ...t.customers,
      ...t.rows.map((r) => r.thing),
    ].map(fold),
  );
  const company = fold(key.company.name);
  const pairs = key.cases
    .filter((c) => c.kind === "merge_undo")
    .map((c) => [c.thing, c.thing.replace(/ A\.Ş\.$/, " Ltd.")] as const);

  const things = await source.things();
  const byId = new Map(things.map((x) => [x.id, x]));
  const root = (id: string): string => {
    let x = byId.get(id);
    while (x?.merged_into) x = byId.get(x.merged_into);
    return x?.id ?? id;
  };
  const balls = ballsOf(things);
  const own = fold(source.ownName);

  let titles = 0;
  let kinds = 0;
  let companyAgain = 0;
  let empty = 0;
  let notInTruth = 0;
  let companyBalls = 0;
  let ownCount = 0;
  for (const b of balls) {
    const n = fold(b.name);
    if (n === "") {
      empty++;
      continue;
    }
    if (n.includes(company)) companyBalls++;
    if (n === own || n.includes(own)) ownCount++;
    if (TITLES.includes(n)) kinds++;
    else if (TITLES.some((w) => n.includes(w))) titles++;
    else if (n.includes(company) && n !== company) companyAgain++;
    else if (!truth.has(n) && n !== company && n !== own) notInTruth++;
  }

  // Line 2: a ball whose name is a real name cut short (the start of a longer real name, at a word boundary).
  const truthList = [...truth];
  const cut = balls.filter((b) => {
    const n = fold(b.name);
    return n !== "" && !truth.has(n) && truthList.some((r) => r.startsWith(`${n} `));
  }).length;
  const longerSelf = balls.filter((b) => {
    const n = fold(b.name);
    return n !== "" && balls.some((o) => o.id !== b.id && fold(o.name).startsWith(`${n} `));
  }).length;

  // Line 5: a planted two-firm pair is merged when both names land on one ball.
  const ballOf = (name: string) => {
    const f = fold(name);
    const hit = things.find(
      (x) => fold(x.name) === f || (x.aliases ?? []).some((a) => fold(a) === f),
    );
    return hit ? root(hit.id) : null;
  };
  const pairsMerged = pairs.filter(([a, b]) => {
    const ra = ballOf(a);
    return ra !== null && ra === ballOf(b);
  }).length;

  // Line 7: a real thing of the truth list with a ball of the same name.
  const found = truthList.filter((r) => balls.some((b) => fold(b.name) === r)).length;

  return {
    counts: {
      balls: balls.length,
      thing_rows: things.length,
      truth_things: truth.size,
      truth_found: found,
      titles,
      kinds,
      company_again: companyAgain,
      empty_names: empty,
      not_in_truth: notInTruth,
      cut_names: cut,
      longer_self: longerSelf,
      company_balls: companyBalls,
      own_balls: ownCount,
      pairs: pairs.length,
      pairs_merged: pairsMerged,
    },
  };
}

export type LinkCounts = {
  counts: Counts;
  /** Ids of the written links that match no key link and no reader's link: a person marks which are wrong. */
  unknownIds: string[];
};

/**
 * Line 3 on one maker set: the key's sentence links (a unit's manager, what a site offers, where a product is made,
 * each kept when one sentence of its file names both) against the links the link step wrote. `textFolder` holds the
 * maker's files, which are also what the key's sentences are looked up in. `sheet`, when given, is called with the
 * unknown links' text so the caller can write it outside the repository; this function itself keeps none.
 */
export async function countMakerLinks(
  keyPath: string,
  textFolder: string,
  source: LineSource,
  sheet?: (rows: UnknownLink[]) => void,
): Promise<LinkCounts> {
  const key = readMakerKey(keyPath);
  const texts = readTexts(textFolder, [".md", ".txt"], false);
  const links = makerKey(key, (file) => {
    const raw = texts.raw.get(file);
    return raw ?? "";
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
  const s = score(kept, links);
  const unknown = s.unknown as unknown as (typeof kept)[number][];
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
      key_links: s.key,
      found: s.found,
      written: written.length,
      written_once: kept.length,
      matching_key: s.right,
      unknown: s.unknown.length,
      unmatched_sources: unmatched,
      sources_matched: new Set(fileOf.values()).size,
      files_read: texts.folded.size,
    },
    unknownIds: unknown.map((u) => unknownId(u.file, u.a, u.b)),
  };
}
