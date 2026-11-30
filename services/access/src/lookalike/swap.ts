// The look-alike itself (task B1b). `analyze` reads a text once (where the names are, what the
// numbers and dates are); `render` writes one look-alike from it with a seed. The same seed gives
// the same text. Pure. The check (check.ts) reads the result again on its own.
//
// What changes: every name of the list (also its short forms) by a made-up "Örnek" name; Turkish
// endings after the name are written again by vowel harmony (turkish.ts); every date and year by
// the same whole years; every number by a number of about the same size, written the same way; the
// digits of codes. A total is not kept equal to the sum of its parts (call): a number is changed on
// its own, the same number written twice is changed to the same new number.

import { rngOf } from "../exam/random.js";
import { escapeRe, flat, isAllCaps } from "./flat.js";
import type { Entity } from "./names.js";
import { type Kind, nameFrom, poolSize, wordOf } from "./pools.js";
import {
  dateKey,
  MONTH_WRITE,
  monthStyle,
  numberValue,
  type Sets,
  type Span,
  scan,
  setsOf,
  styleOf,
} from "./scan.js";
import { inflect } from "./turkish.js";

export type Variant = { entity: number; form: "full" | "short"; raw: string; flat: string };
export type NameHit = {
  start: number;
  end: number;
  variant: number;
  /** The apostrophe and the letters after it, when the name has a Turkish ending. */
  ending: { start: number; apostrophe: string; letters: string } | null;
  /** Letters stuck to the name with no apostrophe (never changed). */
  tail: boolean;
};

export type Analysis = {
  text: string;
  entities: Entity[];
  variants: Variant[];
  hits: NameHit[];
  spans: Span[];
  sets: Sets;
};

const norm = (s: string) => flat(s).replace(/\s+/g, " ").trim();

/** Every way an entity's name is written: the whole name, then each short form. Longest first. */
export function variantsOf(entities: Entity[]): Variant[] {
  const out: Variant[] = [];
  entities.forEach((e, entity) => {
    out.push({ entity, form: "full", raw: e.name, flat: norm(e.name) });
    for (const a of e.aliases) out.push({ entity, form: "short", raw: a, flat: norm(a) });
  });
  return out.sort((a, b) => b.flat.length - a.flat.length);
}

function nameRegex(variants: Variant[]): RegExp | null {
  if (variants.length === 0) return null;
  const alt = variants
    .map((v) => {
      const body = v.flat.split(" ").map(escapeRe).join("\\s+");
      return v.flat.length >= 5 ? body : `${body}(?![\\p{L}\\p{N}])`;
    })
    .join("|");
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${alt})`, "gu");
}

/** The places of the names in a text (folded the same way), longest name first at each place. */
export function findNames(text: string, variants: Variant[]): NameHit[] {
  const re = nameRegex(variants);
  if (!re) return [];
  const byFlat = new Map<string, number>();
  variants.forEach((v, i) => {
    if (!byFlat.has(v.flat)) byFlat.set(v.flat, i);
  });
  const hits: NameHit[] = [];
  for (const m of flat(text).matchAll(re)) {
    const start = m.index as number;
    let end = start + m[0].length;
    const variant = byFlat.get(m[0].replace(/\s+/g, " "));
    if (variant === undefined) continue;
    let ending: NameHit["ending"] = null;
    let tail = false;
    const rest = /^(['’])(\p{L}+)/u.exec(text.slice(end, end + 24));
    if (rest && flat(rest[2] as string) !== "s") {
      ending = { start: end, apostrophe: rest[1] as string, letters: rest[2] as string };
      end += rest[0].length;
    } else if (!rest && /^\p{L}/u.test(text.slice(end, end + 1))) {
      tail = true;
    }
    hits.push({ start, end, variant, ending, tail });
  }
  return hits;
}

export function analyze(text: string, entities: Entity[]): Analysis {
  const variants = variantsOf(entities);
  const spans = scan(text);
  const urls = spans.filter((s) => s.kind === "url");
  const hits = findNames(text, variants).filter(
    (h) => !urls.some((u) => h.start >= u.start && h.start < u.end),
  );
  const keep = spans.filter(
    (s) => s.kind === "url" || !hits.some((h) => h.start < s.end && s.start < h.end),
  );
  return { text, entities, variants, hits, spans: keep, sets: setsOf(keep) };
}

// ------------------------------------------------------------------ names

/** The new names of every entity for one look-alike. */
export type NameMap = { full: string; short: string; word: string }[];

/** What each entity was called in the look-alikes made so far, so no entity is called the same twice. */
export type Taken = Map<number, Set<string>>;

/** The company whose paper the look-alike is: its own made-up name, another in every look-alike of the file. */
export function chooseOwner(
  a: Analysis,
  seed: number,
  taken: Taken,
  used: NameMap,
): NameMap[number] {
  const rng = rngOf(seed ^ 0x0a11e);
  const key = a.entities.length;
  const was = taken.get(key) ?? new Set<string>();
  const originals = a.variants.map((v) => v.flat).filter((f) => f.length >= 3);
  const size = poolSize("company");
  for (let tries = 0; tries < 400; tries++) {
    const w = wordOf("company", Math.floor(rng() * size));
    const f = norm(`örnek ${w}`);
    if (was.has(w) || used.some((u) => u.word === w && u.full.endsWith("A.Ş."))) continue;
    if (originals.some((o) => f.includes(o))) continue;
    return { ...nameFrom("company", w), word: w };
  }
  throw new Error("no free owner name");
}

export function chooseNames(a: Analysis, seed: number, taken: Taken): NameMap {
  const rng = rngOf(seed ^ 0x5eed1);
  const originals = a.variants.map((v) => v.flat).filter((f) => f.length >= 3);
  const usedNow = new Set<string>();
  return a.entities.map((e, i) => {
    const size = poolSize(e.kind);
    const was = taken.get(i) ?? new Set<string>();
    let word = "";
    for (let tries = 0; tries < 400; tries++) {
      const w = wordOf(e.kind, Math.floor(rng() * size));
      const f = norm(`örnek ${w}`);
      if (was.has(w) || usedNow.has(`${e.kind}:${w}`)) continue;
      if (originals.some((o) => f.includes(o))) continue;
      word = w;
      break;
    }
    if (word === "") throw new Error(`no free name for entity ${i}`);
    usedNow.add(`${e.kind}:${word}`);
    return { ...nameFrom(e.kind as Kind, word), word };
  });
}

// ------------------------------------------------------------------ dates and numbers

const leap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const monthName = (m: number, like: string): string => {
  const { lang, abbr } = monthStyle(like);
  const base = MONTH_WRITE[lang][abbr ? "abbr" : "full"][m - 1] as string;
  if (isAllCaps(like)) return base.toLocaleUpperCase("tr");
  if (like === like.toLocaleLowerCase("tr")) return base.toLocaleLowerCase("tr");
  return base;
};

/** A whole number of years that moves every year of the file onto years it does not use (with a year to spare). */
export function yearShift(years: Set<number>, rng: () => number): number {
  if (years.size === 0) return 0;
  const lo = Math.min(...years);
  const hi = Math.max(...years);
  const span = hi - lo;
  const sign = rng() < 0.5 ? -1 : 1;
  const prefer = [sign, -sign];
  for (const s of prefer) {
    const size = span + 2 + Math.floor(rng() * 8);
    if (s > 0 && hi + size <= 2090) return size;
    if (s < 0 && lo - size >= 1950) return -size;
  }
  return span + 2 + Math.floor(rng() * 8);
}

const addDays = (y: number, m: number, d: number, days: number) => {
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
};

function shiftDate(s: Span, years: number, days: number): { y: number; m: number; d: number } {
  const y = (s.y as number) + years;
  const d = s.m === 2 && s.d === 29 && !leap(y) ? 28 : (s.d as number);
  return addDays(y, s.m as number, d, days);
}

/** A day count so that no day-and-month of the file moves onto another day-and-month it already has. */
function pickJitter(spans: Span[], rng: () => number): number {
  const dm = spans.filter((s) => s.kind === "dm");
  const own = new Set(dm.map((s) => `${s.m}-${s.d}`));
  const order = Array.from({ length: 27 }, (_, i) => i + 1).sort(() => rng() - 0.5);
  for (const j of order) {
    if (dm.every((s) => !own.has(dateKey(rngless(s, j))))) return j;
  }
  return order[0] as number;
}
const rngless = (s: Span, j: number): Span => {
  const t = addDays(2001, s.m as number, Math.min(s.d as number, 28), j);
  return { ...s, kind: "dm", m: t.m, d: t.d };
};

function writeDate(s: Span, n: { y: number; m: number; d: number }): string {
  const parts = [...(s.parts ?? [])].sort((a, b) => b.start - a.start);
  let out = s.text;
  for (const p of parts) {
    const old = out.slice(p.start, p.end);
    let neu = old;
    if (p.kind === "year") neu = String(n.y);
    else if (p.kind === "day") neu = old.length === 2 ? String(n.d).padStart(2, "0") : String(n.d);
    else if (p.kind === "month")
      neu = old.length === 2 ? String(n.m).padStart(2, "0") : String(n.m);
    else neu = monthName(n.m, old);
    out = out.slice(0, p.start) + neu + out.slice(p.end);
  }
  return out;
}

const group = (digits: string, sep: string) => digits.replace(/\B(?=(\d{3})+(?!\d))/g, sep);

function writeNumber(v: number, decimals: number, style: ReturnType<typeof styleOf>): string {
  const fixed = Math.abs(v).toFixed(decimals);
  const [int = "0", dec] = fixed.split(".");
  const head = style?.thousand ? group(int, style.thousand) : int;
  return dec === undefined ? head : `${head}${style?.decimal ?? "."}${dec}`;
}

/** A new number of about the same size, written the same way, that the original text does not hold. */
export function freshNumber(
  t: string,
  rng: () => number,
  forbidden: Set<string>,
  percent: boolean,
): string {
  const style = styleOf(t);
  if (!style) return t;
  const v = numberValue(t, style);
  const digits = t.replace(/\D/g, "").length;
  const roundish = style.decimals === 0 && v >= 100 && v % 10 === 0;
  for (let tries = 0; tries < 60; tries++) {
    let decimals = style.decimals;
    let f = Math.exp(Math.log(0.55) + rng() * (Math.log(1.8) - Math.log(0.55)));
    if (Math.abs(f - 1) < 0.08) f = 1.3;
    if (tries >= 30) {
      // Every size near the number is taken: one more decimal, or a bigger number.
      if (percent || decimals > 0) decimals += 1;
      else f *= 2 + Math.floor(rng() * 8);
    }
    let x = v * f;
    if (percent) x = Math.min(99.9, Math.max(1, x));
    if (digits < 2 && decimals === 0) x = 1 + Math.floor(rng() * 9);
    else if (decimals === 0) x = Math.max(1, Math.round(roundish ? Math.round(x / 10) * 10 : x));
    const text = writeNumber(x, decimals, style);
    if (text !== t && !forbidden.has(text)) return text;
  }
  return t;
}

function freshCode(t: string, rng: () => number, forbidden: Set<string>): string {
  // A code of two digits is read again as a number when it follows a hyphen (SP-27), so the new one
  // may not be a number of the original either. When every digit string of this length is taken, one more digit.
  for (let tries = 0; tries < 80; tries++) {
    const length = t.length + (tries >= 40 ? 1 : 0);
    let out = "";
    for (let i = 0; i < length; i++) {
      out += i === 0 && t[0] !== "0" ? 1 + Math.floor(rng() * 9) : Math.floor(rng() * 10);
    }
    if (out !== t && !forbidden.has(out)) return out;
  }
  return t;
}

// ------------------------------------------------------------------ the render

export type Stats = {
  names: Record<string, number>;
  numbers: number;
  codes: number;
  dates: number;
  links: number;
  endingsFixed: number;
  endingsLeft: number;
};

export type Rendered = { text: string; stats: Stats; names: NameMap };

const slug = (word: string) => `ornek-${flat(word).replace(/\s+/g, "-")}`;

/** The ways a name can be written inside a link: the whole name with no space or with hyphens, and its first word that is not "Örnek". */
export function linkForms(variants: Variant[]): { form: string; entity: number }[] {
  const out: { form: string; entity: number }[] = [];
  for (const v of variants) {
    const words = v.flat.split(" ");
    const forms = new Set([v.flat.replace(/ /g, ""), v.flat.replace(/ /g, "-")]);
    const lead = words.find((x) => x !== "ornek");
    if (words.length > 1 && lead && lead.length >= 4) forms.add(lead);
    for (const form of forms) if (form.length >= 3) out.push({ form, entity: v.entity });
  }
  return out.sort((x, y) => y.form.length - x.form.length);
}

/** A link with a name of the list in it: the name goes, a made-up slug comes. */
function renderLink(url: string, a: Analysis, names: NameMap): { text: string; changed: boolean } {
  const forms = linkForms(a.variants);
  if (forms.length === 0) return { text: url, changed: false };
  const re = new RegExp(forms.map((x) => escapeRe(x.form)).join("|"), "gu");
  const by = new Map(forms.map((x) => [x.form, x.entity]));
  let changed = false;
  let out = "";
  let at = 0;
  for (const m of flat(url).matchAll(re)) {
    const i = m.index as number;
    if (i < at) continue;
    const entity = by.get(m[0]) as number;
    out += url.slice(at, i) + slug(names[entity]?.word ?? "x");
    at = i + m[0].length;
    changed = true;
  }
  return { text: out + url.slice(at), changed };
}

export function render(a: Analysis, seed: number, taken: Taken): Rendered {
  const entityNames = chooseNames(a, seed, taken);
  const owner = chooseOwner(a, seed, taken, entityNames);
  const names = [...entityNames, owner];
  const numRng = rngOf(seed ^ 0x7a11);
  const shift = yearShift(a.sets.years, rngOf(seed ^ 0x3ea5));
  const jitter = pickJitter(a.spans, rngOf(seed ^ 0x51de));
  const codeForbidden = new Set([...a.sets.codes, ...a.sets.numbers]);
  const sameNumber = new Map<string, string>();
  const stats: Stats = {
    names: {},
    numbers: 0,
    codes: 0,
    dates: 0,
    links: 0,
    endingsFixed: 0,
    endingsLeft: 0,
  };

  type Event = { start: number; end: number; write: () => string };
  const events: Event[] = [];
  for (const h of a.hits) {
    const v = a.variants[h.variant] as Variant;
    const e = a.entities[v.entity] as Entity;
    events.push({
      start: h.start,
      end: h.end,
      write: () => {
        const n = names[v.entity] as NameMap[number];
        const shown = a.text.slice(h.start, h.ending ? h.ending.start : h.end);
        let base = v.form === "full" ? n.full : n.short;
        if (isAllCaps(shown)) base = base.toLocaleUpperCase("tr");
        stats.names[e.kind] = (stats.names[e.kind] ?? 0) + 1;
        if (!h.ending) {
          if (h.tail) stats.endingsLeft += 1;
          return base;
        }
        const fixed = inflect(base, h.ending.letters);
        if (fixed === null) {
          stats.endingsLeft += 1;
          return base + h.ending.apostrophe + h.ending.letters;
        }
        stats.endingsFixed += 1;
        return base + h.ending.apostrophe + fixed;
      },
    });
  }
  const percentAround = (s: Span) =>
    /^\s?%/.test(a.text.slice(s.end, s.end + 3)) ||
    /%\s?$/.test(a.text.slice(Math.max(0, s.start - 2), s.start));
  for (const s of a.spans) {
    events.push({
      start: s.start,
      end: s.end,
      write: () => {
        if (s.kind === "url") {
          const r = renderLink(s.text, a, names);
          if (r.changed) stats.links += 1;
          return r.text;
        }
        if (s.kind === "year") {
          stats.dates += 1;
          return String((s.y as number) + shift);
        }
        if (s.kind === "date" || s.kind === "monthyear") {
          stats.dates += 1;
          const n = shiftDate(s, shift, s.kind === "date" ? jitter : 0);
          return writeDate(s, n);
        }
        if (s.kind === "dm") {
          stats.dates += 1;
          const r = rngless(s, jitter);
          return writeDate(s, { y: 2001, m: r.m as number, d: r.d as number });
        }
        const key = `${s.kind}:${s.text}`;
        const had = sameNumber.get(key);
        if (had !== undefined) {
          if (s.kind === "code") stats.codes += 1;
          else stats.numbers += 1;
          return had;
        }
        const neu =
          s.kind === "code"
            ? freshCode(s.text, numRng, codeForbidden)
            : freshNumber(s.text, numRng, a.sets.numbers, percentAround(s));
        sameNumber.set(key, neu);
        if (s.kind === "code") stats.codes += 1;
        else stats.numbers += 1;
        return neu;
      },
    });
  }
  events.sort((x, y) => x.start - y.start);
  let out = "";
  let at = 0;
  for (const ev of events) {
    if (ev.start < at) continue;
    out += a.text.slice(at, ev.start) + ev.write();
    at = ev.end;
  }
  out += a.text.slice(at);
  // The first line says whose paper it is, so "we" and "our" in it are never read as ours.
  out = `# ${owner.full} iç belgesi\n\n${out}`;
  // Remember the names, so the next look-alike of this file takes others.
  names.forEach((n, i) => {
    const set = taken.get(i) ?? new Set<string>();
    set.add(n.word);
    taken.set(i, set);
  });
  return { text: out, stats, names };
}
