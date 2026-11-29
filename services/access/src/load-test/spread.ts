// L1: made-up "Örnek" facts for the load test. Pure code: the same seed gives the same facts, with
// no database and no model. Nothing here is a real person or company.
//
// The spread rule (call), stated in the report: the vocabulary holds 60,000 made-up words. The word
// of rank k is drawn with weight k^-0.8, so a few words sit in tens of thousands of facts of a
// 200,000-fact Brain, and most words in a few dozen. A fact has about 14 such words, split between
// its statement and its quote.

import { fold } from "../work/fold.js";

export const VOCABULARY = 60_000;
export const SPREAD_EXPONENT = 0.8;

/** Seeded random numbers in [0, 1) (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ONSETS = "bcçdfghjklmnprsştvyz";
const VOWELS = "aeıioöuü";
const FINALS = "ktpbcdgz";

/** The made-up word of a number: three open syllables and a closing letter. One number, one word. */
export function pseudoWord(n: number): string {
  const space = ONSETS.length * VOWELS.length; // 160 syllables
  let m = (n * 2654435761) % (space ** 3 * FINALS.length); // odd and not a multiple of 5: one to one
  const last = FINALS[m % FINALS.length] ?? "k";
  m = Math.floor(m / FINALS.length);
  let word = "";
  for (let i = 0; i < 3; i++) {
    const s = m % space;
    m = Math.floor(m / space);
    word += (ONSETS[Math.floor(s / VOWELS.length)] ?? "k") + (VOWELS[s % VOWELS.length] ?? "a");
  }
  return word + last;
}

/** The word of a rank (1 is the most common). */
export const wordOfRank = (rank: number): string => pseudoWord(rank);

let cumulative: Float64Array | undefined;
function table(): Float64Array {
  if (cumulative) return cumulative;
  const c = new Float64Array(VOCABULARY);
  let sum = 0;
  for (let k = 1; k <= VOCABULARY; k++) {
    sum += k ** -SPREAD_EXPONENT;
    c[k - 1] = sum;
  }
  cumulative = c;
  return c;
}

/** A rank (1 to VOCABULARY) drawn by the spread rule. */
export function drawRank(next: () => number): number {
  const c = table();
  const target = next() * (c[VOCABULARY - 1] ?? 1);
  let lo = 0;
  let hi = VOCABULARY - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((c[mid] ?? 0) < target) lo = mid + 1;
    else hi = mid;
  }
  return lo + 1;
}

/** How many facts of `facts` should hold the word of this rank, on average (14 words a fact). */
export function expectedDf(rank: number, facts: number): number {
  const c = table();
  const p = rank ** -SPREAD_EXPONENT / (c[VOCABULARY - 1] ?? 1);
  return facts * (1 - (1 - p) ** WORDS_PER_FACT);
}
const WORDS_PER_FACT = 14;

// ---------- the Brain ----------

export const SECTIONS = ["I", "B", "P", "D", "H", "F"] as const;
/** The asker of every timed question: level 2, all six areas. Section P has floor 3, so it is hidden. */
export const ASKER = { level: 2, sections: [...SECTIONS] };

export const BROAD_THINGS = [
  "Örnek Holding",
  "Örnek Bankası",
  "Örnek Enerji",
  "Örnek Lojistik",
  "Örnek Gıda",
];

export type MadeThing = { name: string; kind: string; section: string };

export type MadeFact = {
  kind: string;
  /** Index into the Brain's things, or null (about the Brain's own subject). */
  about: number | null;
  to: number | null;
  relation: string | null;
  section: string;
  statement: string;
  quote: string;
  /** A day, or null. */
  from: string | null;
  level: number;
  trust: "checked" | "draft";
};

export type BrainShape = { facts: number; things: number; broad: number; seed: number };

const THING_KINDS = ["org", "org", "project", "topic", "offer", "system", "place"];
const SUFFIX = ["A.Ş.", "Ltd.", "Grup", "Sanayi", "Ticaret", "Holding"];

/** The things of a Brain: the broad ones first, then ordinary ones with made-up names. */
export function makeThings(shape: BrainShape): MadeThing[] {
  const next = rng(shape.seed ^ 0x7f4a7c15);
  const things: MadeThing[] = [];
  for (let i = 0; i < shape.things; i++) {
    const section = SECTIONS[Math.floor(next() * SECTIONS.length)] ?? "B";
    const kind = THING_KINDS[Math.floor(next() * THING_KINDS.length)] ?? "org";
    const broad = BROAD_THINGS[i];
    if (i < shape.broad && broad) {
      things.push({ name: broad, kind: "org", section: i % 2 === 0 ? "B" : "I" });
    } else {
      // Rank 100000 and up: never a word of the vocabulary, so a name never matches a fact's words.
      const name = `Örnek ${capital(pseudoWord(100_000 + i))} ${SUFFIX[i % SUFFIX.length]}`;
      things.push({ name, kind, section });
    }
  }
  return things;
}

const capital = (w: string) => w.charAt(0).toLocaleUpperCase("tr") + w.slice(1);

// Frames hold functional words only (most are stop words of the "turkish" search configuration),
// so the made-up words are what the search sees. "{}" is a content word.
const TR_STATEMENT = [
  "{S} {} ve {} için {} {} kararı aldı.",
  "{S} içinde {} {} {} ile {} süreci sürüyor.",
  "{S} tarafından {} {} {} {} olarak bildirildi.",
  "{S} için {} {} bir {} {} {} gerekiyor.",
  "{S} ile {} arasında {} {} {} kuruldu.",
];
const EN_STATEMENT = [
  "{S} decided on {} {} and {} for the {}.",
  "{S} reported {} {} with {} and {} in the plan.",
  "{S} needs {} {} {} before the {} starts.",
  "{S} agreed that {} {} {} will follow {}.",
];
const TR_QUOTE = [
  "“{} {} {} ve {} için {} {} gerekli.”",
  "“Bizde {} {} {} var, {} {} {} yok.”",
  "“{} ile {} {} {} {} konuştuk.”",
];
const EN_QUOTE = [
  "“We have {} {} {} and {} {} {} on hold.”",
  "“{} {} {} was agreed, then {} {} {}.”",
];

const pick = <T>(list: readonly T[], next: () => number): T =>
  list[Math.floor(next() * list.length)] as T;

/** Fills a frame: "{S}" with the subject, each "{}" with the next word. Extra words are not used. */
function fill(frame: string, subject: string, words: string[]): string {
  let i = 0;
  const text = frame.replace("{S}", subject).replace(/\{\}/g, () => words[i++] ?? "");
  return text.charAt(0).toLocaleUpperCase("tr") + text.slice(1);
}

const slots = (frame: string) => (frame.match(/\{\}/g) ?? []).length;

/**
 * One sentence pair. `fixed` words are put in the first free places. English in 30 of 100 facts.
 * The subject is the thing's name, or "Şirket" / "The company".
 */
function compose(
  next: () => number,
  subject: string | null,
  fixed: { statement?: string[]; quote?: string[] } = {},
) {
  const english = next() < 0.3;
  const sFrame = pick(english ? EN_STATEMENT : TR_STATEMENT, next);
  const qFrame = pick(english ? EN_QUOTE : TR_QUOTE, next);
  const words = (frame: string, own: string[] = []) => {
    const out = [...own];
    while (out.length < slots(frame)) out.push(wordOfRank(drawRank(next)));
    return out;
  };
  const who = subject ?? (english ? "The company" : "Şirket");
  return {
    statement: fill(sFrame, who, words(sFrame, fixed.statement)),
    quote: fill(qFrame, who, words(qFrame, fixed.quote)).replace(who, "").trimStart(),
  };
}

const LEVELS = [1, 1, 1, 1, 1, 1, 2, 2, 2, 3, 3, 4]; // 50, 25, 17, 8 percent
const KINDS = [
  "fact",
  "fact",
  "fact",
  "fact",
  "fact",
  "fact",
  "fact",
  "decision",
  "decision",
  "need",
  "need",
  "promise",
  "signal",
  "signal",
  "quote",
  "quote",
];

/**
 * The i-th fact of a Brain. It depends on the seed and i only, never on what came before, so a
 * run split in batches, or run twice, gives the same facts.
 */
export function makeFact(shape: BrainShape, i: number): MadeFact {
  const next = rng((shape.seed * 7919 + i * 2654435761) >>> 0);
  const u = next();
  const ordinary = shape.things - shape.broad;
  let about: number | null;
  if (u < 0.15 && shape.broad > 0) about = Math.floor(next() * shape.broad);
  else if (u < 0.25 || ordinary <= 0) about = null;
  else about = shape.broad + Math.floor(ordinary * next() ** 1.5);
  const relation = next() < 0.02 && about !== null && shape.things > 1;
  let to: number | null = null;
  if (relation) {
    to = Math.floor(next() * shape.things);
    if (to === about) to = (to + 1) % shape.things;
  }
  const section = pick(SECTIONS, next);
  const dated = next() < 0.8;
  const year = 2018 + Math.floor(next() * 9);
  const month = 1 + Math.floor(next() * 12);
  const day = 1 + Math.floor(next() * 28);
  const from = dated
    ? `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
    : null;
  const kind = relation ? "relation" : pick(KINDS, next);
  const level = pick(LEVELS, next);
  const trust = next() < 0.04 ? "draft" : "checked";
  return {
    kind,
    about,
    to,
    relation: relation ? "part_of" : null,
    section,
    statement: "",
    quote: "",
    from,
    level,
    trust,
  };
}

/** The statement and the quote of the i-th fact, with the name of its thing as the subject. */
export function factText(shape: BrainShape, i: number, thingName: string | null) {
  const next = rng((shape.seed * 104729 + i * 40503) >>> 0);
  return compose(next, thingName);
}

// ---------- planted answers ----------

/**
 * L1 fix 1: a fact takes the level of its thing, and area P has floor 3, so a planted fact under a
 * thing of area P is hidden from the level-2 asker. Such a thing moves to the planted fact's own
 * area. Only the thing's area changes: its name, the question and every word stay as they were.
 */
export function moveOutOfP(things: MadeThing[], planted: Planted[]): MadeThing[] {
  const out = things.map((t) => ({ ...t }));
  for (const p of planted) {
    const t = out[p.about];
    if (t && t.section === "P") t.section = p.section;
  }
  return out;
}

export type Planted = {
  /** The question as the Sort step would give it: names and words, no model call. */
  search: { names: string[]; words: string[] };
  /** The question in plain Turkish, for people reading the report. */
  question: string;
  /** Which thing the fact is about (an index into the things), always set. */
  about: number;
  broad: boolean;
  /** The words the fact holds that the question names, with their ranks. */
  common: { word: string; rank: number }[];
  rare: { word: string; rank: number }[];
  statement: string;
  quote: string;
  section: string;
  level: number;
  from: string;
};

/**
 * The planted answers, fixed by the seed before any timing. Each fact holds 3 common words (ranks
 * 15 to 120: thousands of facts hold each) and 1 or 2 rarer words (ranks 6,000 to 30,000: a few
 * dozen facts). Facts 0, 3, 6, ... sit under a broad thing (the question names it). Facts 1, 4, 7,
 * ... sit under an ordinary thing and the question names it. The others sit under an ordinary
 * thing the question does not name. The rare words are split between statement and quote.
 */
export function makePlanted(shape: BrainShape, count: number): Planted[] {
  const out: Planted[] = [];
  const next = rng(shape.seed ^ 0x51ed270b);
  const ordinary = shape.things - shape.broad;
  const things = makeThings(shape);
  for (let p = 0; p < count; p++) {
    const takeRanks = (n: number, from: number, to: number, used: Set<number>) => {
      const ranks: number[] = [];
      while (ranks.length < n) {
        const r = from + Math.floor(next() * (to - from + 1));
        if (!used.has(r)) {
          used.add(r);
          ranks.push(r);
        }
      }
      return ranks.map((rank) => ({ word: wordOfRank(rank), rank }));
    };
    const used = new Set<number>();
    const common = takeRanks(3, 15, 120, used);
    const rare = takeRanks(1 + (p % 2), 6000, 30000, used);
    const broad = p % 3 === 0 && shape.broad > 0;
    const about = broad
      ? p % shape.broad
      : shape.broad + Math.floor(next() * Math.max(ordinary, 1));
    const names = p % 3 === 2 ? [] : [things[about]?.name ?? ""].filter((n) => n);
    const words = [...common, ...rare].map((w) => w.word);
    // Shuffle the question's words (seeded).
    for (let i = words.length - 1; i > 0; i--) {
      const j = Math.floor(next() * (i + 1));
      [words[i], words[j]] = [words[j] as string, words[i] as string];
    }
    const text = compose(rng(shape.seed + p * 977), things[about]?.name ?? null, {
      statement: [...common.map((w) => w.word), ...rare.slice(0, 1).map((w) => w.word)],
      quote: rare.slice(1).map((w) => w.word),
    });
    // With one rare word, it is in the statement; with two, the second is in the quote.
    out.push({
      search: { names, words },
      question: `${names[0] ?? "Şirket"} ile ilgili ${words.join(" ")} nedir?`,
      about,
      broad,
      common,
      rare,
      statement: text.statement,
      quote: text.quote,
      section: ["B", "I", "D", "H", "F"][p % 5] ?? "B",
      level: 1 + (p % 2),
      from: `2025-0${1 + (p % 9)}-1${p % 9}`,
    });
  }
  return out;
}

/** Questions whose words match nothing: letters the made-up words never use. */
export function makeNoMatch(count: number): { names: string[]; words: string[] }[] {
  const list = [
    { names: [], words: ["qwxzvort", "xqzkwyt"] },
    { names: [], words: ["wqxjzkvy", "qxwzvkjt", "zxqwvkjy"] },
    { names: ["Örnek Yokluk Anonim"], words: ["xwqzvkjh", "qzxvwkjy"] },
    { names: [], words: ["vwxqzjkyy", "xzqvwjkht", "qqwwxxzz", "jjkkvvxx"] },
    { names: ["Örnek Hiçbiri Ltd."], words: ["xqjzwvky"] },
  ];
  return Array.from({ length: count }, (_, i) => list[i % list.length] as (typeof list)[number]);
}

/** The words of a question, folded the way the search folds them (for counting). */
export const foldWords = (words: string[]) => words.map(fold);

// ---------- the numbers of a run ----------

export type Spec = { facts: number; things: number; broad: number };

/** The shapes of the two Brains: 200,000 facts and 20,000 things; 2,000 facts and 200 things. */
export function shapesOf(bigFacts: number, smallFacts: number, seed: number) {
  const scale = (facts: number, per: number) => Math.max(10, Math.round(facts / per));
  return {
    big: {
      facts: bigFacts,
      things: scale(bigFacts, 10),
      broad: Math.min(BROAD_THINGS.length, bigFacts >= 20_000 ? 5 : 3),
      seed,
    },
    small: {
      facts: smallFacts,
      things: scale(smallFacts, 10),
      broad: 1,
      seed: seed + 1,
    },
  };
}
