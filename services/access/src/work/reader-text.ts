// The Reader's checks done by code, with no model and no database (task E2). Pure functions.
// The model's quote is only a claim until code finds it in the passage here.

import type { PassageRow } from "../data/index.js";
import { type Found, findAll, lower, normal } from "./quote.js";

export { type Found, findAll, lower, normal };

export const BATCH_WORDS = 800;
/** A batch may run over its size to reach a page or heading border, but never past this. */
export const BATCH_HARD_WORDS = 1200;
export const MIN_QUOTE_WORDS = 5;
/** Engine line, step 2: a whole sentence or line of the source may be a quote from this many words. */
export const MIN_SENTENCE_WORDS = 3;

/** The words of a text: runs of letters or digits. */
export const wordCount = (text: string) => (text.match(/[\p{L}\p{N}]+/gu) ?? []).length;

const ends = (text: string) => normal(text).text.replace(/[.!?;:\s]+$/u, "");

/** The sentences of a text: split at .!? before a capital letter, never at a line break. */
export function sentencesOf(text: string): string[] {
  const flat = text.replace(/\s+/g, " ").trim();
  const out: string[] = [];
  let from = 0;
  for (const m of flat.matchAll(/(?<=[.!?]) (?=\p{Lu})/gu)) {
    const before = flat.slice(from, m.index).split(" ").pop() ?? "";
    if (abbreviation(before)) continue;
    out.push(flat.slice(from, m.index));
    from = (m.index ?? 0) + 1;
  }
  out.push(flat.slice(from));
  return out.filter((p) => p !== "");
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
]);

/** A word that ends in a dot but does not end a sentence: Ltd., Şti., Dr., A.Ş., a single capital. */
function abbreviation(word: string): boolean {
  if (!word.endsWith(".")) return false;
  const bare = word.slice(0, -1);
  if (bare.includes(".")) return true; // A.Ş.
  if (/^\p{Lu}$/u.test(bare)) return true; // a single capital with a dot
  return ABBREVIATIONS.has(lower(bare));
}

/**
 * True when the quote dumps the passage: it holds more than one sentence and is all of the
 * passage or nearly (85 in 100 letters). A quote of one sentence is never a dump, however long.
 */
export function isWholePassage(passage: string, quote: string): boolean {
  if (sentencesOf(quote).length < 2) return false;
  const whole = ends(passage);
  const part = ends(quote);
  return part === whole || part.length >= whole.length * 0.85;
}

const LIST_MARK = /^\s*(?:[-*•–]|\d{1,3}[.)])\s+/u;

/**
 * True when the quote is one whole sentence of the passage, or one whole line of it (with or without its list
 * mark), and holds at least MIN_SENTENCE_WORDS words. A short sentence is a fact in its own right ("Kayıtlar 5 yıl
 * saklanır."); a few words cut from the middle of a sentence are not.
 */
export function isWholeSentence(passage: string, quote: string): boolean {
  if (wordCount(quote) < MIN_SENTENCE_WORDS) return false;
  const q = ends(quote.replace(LIST_MARK, ""));
  if (q === "") return false;
  return passage
    .split(/\n+/)
    .flatMap((line) => {
      const bare = line.replace(LIST_MARK, "");
      return [bare, ...sentencesOf(bare)];
    })
    .some((unit) => ends(unit) === q);
}

/** True when the quote is a part of the passage's context line, such as a table's header row. */
export function isContextPart(passage: PassageRow, quote: string): boolean {
  const q = normal(quote).text;
  return (passage.context ?? "").split(" > ").some((part) => {
    const p = normal(part).text;
    // The record service cuts a long header row short and ends it with "…".
    return p === q || (p.endsWith("…") && q.startsWith(p.slice(0, -1).trimEnd()));
  });
}

/** True when the stretch is one whole line of the body, and that line is a table row. */
export function isTableRow(body: string, found: Found): boolean {
  const before = found.start === 0 || /[\n\r]/.test(body.charAt(found.start - 1));
  const after = found.end >= body.length || /[\n\r]/.test(body.charAt(found.end));
  if (!before || !after) return false;
  return body.slice(found.start, found.end).includes(" | ");
}

// ---------- numbers and dates ----------

export const MONTHS: [string, string][] = [
  ["ocak", "01"],
  ["şubat", "02"],
  ["mart", "03"],
  ["nisan", "04"],
  ["mayıs", "05"],
  ["haziran", "06"],
  ["temmuz", "07"],
  ["ağustos", "08"],
  ["eylül", "09"],
  ["ekim", "10"],
  ["kasım", "11"],
  ["aralık", "12"],
];

export type Lang = "tr" | "en" | "unknown";

const trimZeros = (decimal: string) => decimal.replace(/0+$/, "");

/**
 * One written number as a value. A group of exactly three digits after a mark is thousands
 * ("1.250", "1,250.000"); anything else after the last mark is a decimal part ("12,50", "0,025").
 * The one form that reads two ways is a single mark and three digits ("1,250"). The passage's
 * language settles it when it is known: "," is thousands in English and decimal in Turkish, "."
 * the other way round. With no language "." is thousands and "," is kept as written. (call) A
 * tail of "000" is never a decimal part, so "120,000" is always 120000. A number that starts with
 * a lone 0 ("0,025") is always a decimal.
 */
function numberValue(token: string, lang: Lang = "unknown"): string {
  const parts = token.split(/[.,]/);
  const first = parts[0] ?? "";
  const rest = parts.slice(1);
  if (rest.length === 0) return first;
  const last = rest[rest.length - 1] ?? "";
  const lead = first.length <= 3 && !first.startsWith("0");
  if (rest.length === 1 && last.length === 3 && lead) {
    const mark = token.includes(",") ? "," : ".";
    if (last === "000") return first + last;
    if (lang === "en") return mark === "," ? first + last : `${first}.${trimZeros(last)}`;
    if (lang === "tr") return mark === "." ? first + last : `${first}.${trimZeros(last)}`;
    return mark === "," ? token : first + last;
  }
  if (rest.length >= 2 && lead && rest.every((p) => p.length === 3)) return first + rest.join("");
  // Zeros at the end of a decimal part say nothing: "12,50" is "12,5" (N2).
  const tail = trimZeros(last);
  const whole = `${first}${rest.slice(0, -1).join("")}`;
  return tail === "" ? whole : `${whole}.${tail}`;
}

const NUMBER = /(?<![\p{L}\p{N}])[-\u2212]?\d+(?:[.,]\d+)*/gu;
const squash = (text: string) => text.replace(/(\d)[\s\u00a0](?=\d{3}(?!\d))/g, "$1");

/** The numbers of a text, each as its value: "1.250" is "1250", "12,50" is "12.5". */
export function numbersOf(text: string, lang: Lang = "unknown"): string[] {
  // A minus sign counts when it stands at the start of the number: "-5" is not "5".
  return (squash(text).match(NUMBER) ?? []).map((n) =>
    /^[-\u2212]/.test(n) ? `-${numberValue(n.slice(1), lang)}` : numberValue(n, lang),
  );
}

/** The numbers of a text as they are written, spaces and signs aside. */
const writtenNumbers = (text: string) =>
  (squash(text).match(NUMBER) ?? []).map((n) => n.replace("\u2212", "-"));

const EN_MONTHS: [string, string][] = [
  ["january", "01"],
  ["february", "02"],
  ["march", "03"],
  ["april", "04"],
  ["may", "05"],
  ["june", "06"],
  ["july", "07"],
  ["august", "08"],
  ["september", "09"],
  ["october", "10"],
  ["november", "11"],
  ["december", "12"],
  ["jan", "01"],
  ["feb", "02"],
  ["mar", "03"],
  ["apr", "04"],
  ["jun", "06"],
  ["jul", "07"],
  ["aug", "08"],
  ["sep", "09"],
  ["sept", "09"],
  ["oct", "10"],
  ["nov", "11"],
  ["dec", "12"],
];

/** A month word as its number: a Turkish name with any suffix, or a whole English name or short form. */
function monthNo(word: string): string | null {
  const w = lower(word);
  for (const [name, no] of MONTHS) if (w.startsWith(name)) return no;
  for (const [name, no] of EN_MONTHS) if (w === name) return no;
  return null;
}

/**
 * The month names a text uses, as their number. A Turkish name may have a suffix (Mart'ta). An
 * English name or short form counts only with a capital letter and a number next to it ("March 3",
 * "3 Mar"), so the word "may" or "mar" in a sentence is no month.
 */
export function monthsOf(text: string): string[] {
  const out: string[] = [];
  for (const w of text.match(/[\p{L}]+/gu) ?? []) {
    const lw = lower(w);
    for (const [name, no] of MONTHS) if (lw.startsWith(name)) out.push(no);
  }
  const near =
    /(\p{Lu}\p{L}*)\.?[ \u00a0]+\d|\d(?:st|nd|rd|th)?\.?,?[ \u00a0]+(?:of[ \u00a0]+)?(\p{Lu}\p{L}*)/gu;
  for (const m of text.matchAll(near)) {
    const word = m[1] ?? m[2] ?? "";
    const turkish = MONTHS.some(([name]) => lower(word).startsWith(name));
    const no = turkish ? null : monthNo(word);
    if (no) out.push(no);
  }
  return out;
}

type DateHit = {
  iso: string;
  start: number;
  end: number;
  day: string;
  month: string;
  year: string;
};

function pickDate(y: string, m: string, d: string): string | null {
  const day = Number(d);
  const month = Number(m);
  const date = new Date(Date.UTC(Number(y), month - 1, day));
  const ok =
    date.getUTCFullYear() === Number(y) &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day;
  return ok ? `${y}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}` : null;
}

/**
 * The full dates of a text (day, month, year), each as YYYY-MM-DD with where it stands: "2031-03-03",
 * "03.03.2031", "3 March 2031", "March 3, 2031", "3 Mart 2031" are the same date.
 */
export function datesIn(text: string): DateHit[] {
  const t = text.normalize("NFC");
  const out: DateHit[] = [];
  const add = (m: RegExpMatchArray, y: string, mo: string, d: string) => {
    const iso = pickDate(y, mo, d);
    if (iso && m.index !== undefined) {
      out.push({
        iso,
        start: m.index,
        end: m.index + m[0].length,
        day: String(Number(d)),
        month: iso.slice(5, 7),
        year: y,
      });
    }
  };
  for (const m of t.matchAll(/(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)/g)) {
    add(m, m[1] ?? "", m[2] ?? "", m[3] ?? "");
  }
  for (const m of t.matchAll(/(?<![\d.,])(\d{1,2})[./](\d{1,2})[./](\d{4})(?!\d)/g)) {
    add(m, m[3] ?? "", m[2] ?? "", m[1] ?? "");
  }
  for (const m of t.matchAll(
    /(?<!\d)(\d{1,2})(?:st|nd|rd|th)?\.?[ \u00a0]+(?:of[ \u00a0]+)?(\p{L}+)\.?,?[ \u00a0]+(\d{4})(?!\d)/gu,
  )) {
    const no = monthNo(m[2] ?? "");
    if (no) add(m, m[3] ?? "", no, m[1] ?? "");
  }
  for (const m of t.matchAll(
    /(\p{L}+)\.?[ \u00a0]+(\d{1,2})(?:st|nd|rd|th)?,?[ \u00a0]+(\d{4})(?!\d)/gu,
  )) {
    const no = monthNo(m[1] ?? "");
    if (no) add(m, m[3] ?? "", no, m[2] ?? "");
  }
  return out;
}

/** The text with each full date cut out, so its parts are not read again as loose numbers. */
function withoutDates(text: string, dates: DateHit[]): string {
  const t = text.normalize("NFC");
  let out = "";
  let at = 0;
  for (const d of [...dates].sort((a, b) => a.start - b.start)) {
    if (d.start < at) continue;
    out += `${t.slice(at, d.start)} `;
    at = d.end;
  }
  return out + t.slice(at);
}

/**
 * The numbers, months and dates of the statement that the evidence (quote and heading) does not
 * hold. Numbers and dates are compared as values, in any of the written forms. The evidence's
 * language, when known, settles "1,250". A statement is Turkish, so it reads that way too; a
 * number written exactly as in the evidence always matches itself.
 */
export function missingFrom(statement: string, evidence: string, lang: Lang = "unknown"): string[] {
  const evDates = datesIn(evidence);
  const evRest = withoutDates(evidence, evDates);
  const stDates = datesIn(statement);
  const stRest = withoutDates(statement, stDates);
  const haveNumbers = new Set(numbersOf(evRest, lang));
  const haveWritten = new Set(writtenNumbers(evRest));
  const haveMonths = new Set(monthsOf(evRest));
  const haveIso = new Set(evDates.map((d) => d.iso));
  // The day and the year of a date are loose numbers; its month is only a month, never a number.
  for (const d of evDates) {
    haveNumbers.add(d.day).add(d.year);
    haveWritten.add(d.day).add(d.year);
    haveMonths.add(d.month);
  }
  for (const n of numbersOf(evRest, lang)) haveWritten.add(n);
  const readAs: Lang = lang === "unknown" ? "unknown" : "tr";
  const missing: string[] = [];
  const writtenSt = writtenNumbers(stRest);
  numbersOf(stRest, readAs).forEach((n, i) => {
    if (!haveNumbers.has(n) && !haveWritten.has(writtenSt[i] ?? "")) missing.push(n);
  });
  for (const m of monthsOf(stRest)) if (!haveMonths.has(m)) missing.push(`ay ${m}`);
  for (const d of stDates) {
    if (haveIso.has(d.iso)) continue;
    // A date put together from a day, a month and a year of the evidence, as before.
    const parts = haveNumbers.has(d.day) && haveNumbers.has(d.year) && haveMonths.has(d.month);
    if (!parts) missing.push(`tarih ${d.iso}`);
  }
  return missing;
}

/** The first full date in a text (day, month, year), as YYYY-MM-DD. Null when it has none. */
export function dateIn(text: string): string | null {
  const first = [...datesIn(text)].sort((a, b) => a.start - b.start)[0];
  return first?.iso ?? null;
}

/**
 * R4.4: the dates a text gives only by its year, said as a time, as ISO days: "2023'te", "2023 yılında", "in 2023",
 * "since 2020", "FY2019" give the 1st of January; "2021 sonu", "end of 2021" give the 31st of December; "Mayıs 2023'te"
 * gives the 1st of May. Full dates are left to datesIn. Never a count ("2000'den fazla", "2000'in üzerinde", "in 2000
 * stores"), an end ("2023'e kadar"), or a part of a year it cannot name ("2023'ün ikinci yarısında", "2023 ortası").
 */
export function yearDatesIn(text: string): string[] {
  const t = text.normalize("NFC");
  const dates = datesIn(t);
  const inDate = (at: number) => dates.some((d) => at >= d.start && at < d.end);
  const out: string[] = [];
  const Y = "(19[5-9]\\d|20\\d\\d)";
  const S = "[ \\u00a0]+";
  const end = "(?![\\p{L}\\p{N}])";
  // A month name before the year ("Mayıs 2023'te", "Haziran 2022 itibarıyla"): the 1st of that month.
  const monthBefore = (at: number) => {
    const word = /(\p{L}+)[  ]+$/u.exec(t.slice(Math.max(0, at - 20), at))?.[1];
    return word ? monthNo(word) : null;
  };
  const push = (at: number, y: string, mmdd: string) => {
    if (inDate(at)) return;
    const mo = mmdd === "01-01" ? monthBefore(at) : null;
    out.push(`${y}-${mo ? `${mo}-01` : mmdd}`);
  };
  const turkish: [RegExp, string][] = [
    // in, at: 2023'te, 2023'de, 2023 yılında, 2023 yılı içinde, 2023 itibarıyla
    [
      new RegExp(
        `${Y}(?:['’](?:te|ta|de|da)${end}(?!${S}(?:sabit|kaldı|durdu)(?!\\p{L}))|${S}yıl(?:ında|ı${S}içinde)${end}|${S}itibar(?:ıyla|iyle|en)${end})`,
        "gu",
      ),
      "01-01",
    ],
    // since: 2020'den beri, 2020'den bu yana, 2020'den itibaren
    [
      new RegExp(`${Y}['’](?:den|dan|ten|tan)${S}(?:beri|bu${S}yana|itibaren)${end}`, "gu"),
      "01-01",
    ],
    // the start: 2023 başı, 2023 başında, 2023 yılı başında
    [new RegExp(`${Y}${S}(?:yılı${S})?baş(?:ı|ında)${end}`, "gu"), "01-01"],
    // the end: 2021 sonu, 2021 sonunda, 2021 yılı sonu
    [new RegExp(`${Y}${S}(?:yılı${S})?son(?:u|unda)${end}`, "gu"), "12-31"],
  ];
  for (const [re, mmdd] of turkish)
    for (const m of t.matchAll(re)) if (m.index !== undefined) push(m.index, m[1] ?? "", mmdd);
  // English: FY, in, since, as of, end of; a year followed by a noun is a count ("in 2000 stores").
  const after =
    "(?![\\p{L}\\p{N}]|[.,]\\d|[ \\u00a0]+(?!(?:and|the|a|an|it|its|they|we|he|she|was|were|is|had|has|when|after|before|alone|only|as|to|with)\\b)\\p{L})";
  for (const m of t.matchAll(new RegExp(`\\bFY[ \\u00a0]?${Y}(?![\\p{L}\\p{N}])`, "gu")))
    push((m.index ?? 0) + m[0].length - 4, m[1] ?? "", "01-01");
  for (const m of t.matchAll(
    new RegExp(`\\b(in|since|as of|end of|year-end)[ \\u00a0]*${Y}${after}`, "giu"),
  )) {
    const at = (m.index ?? 0) + m[0].length - 4;
    const word = (m[1] ?? "").toLowerCase();
    push(at, m[2] ?? "", word === "end of" || word === "year-end" ? "12-31" : "01-01");
  }
  return out;
}

/**
 * R4.4: a quote that tells a goal, a plan or a forecast, not what is so ("2027'de 200 şubeye ulaşmayı hedefliyor",
 * "aims to reach", "is expected to"). The Reader's model rarely says `target` itself (none in 116 gold pages), so the
 * words decide too. Only verbs that look ahead, and a goal named as a goal: a goal reached or missed ("hedefine
 * ulaştı", "hedeflerini aştı", "exceeded its target"), something beyond what was expected ("beklenenin üzerinde"),
 * a plan done ("Planlanan yatırım tamamlandı"), an audience ("hedef kitle", "hedef pazar", "target market") and a
 * plain future tense ("açılacak") are not goals.
 */
export function goalLike(text: string): boolean {
  const tr = text.normalize("NFC").toLocaleLowerCase("tr");
  const en = text.normalize("NFC").toLowerCase();
  const turkish =
    /(?<!\p{L})(?:hedefl(?:iyor|eniyor|emektedir|enmektedir)|amaçl(?:ıyor|anıyor|amaktadır|anmaktadır)|planl(?:ıyor|anıyor|amaktadır|anmaktadır)|öngörül(?:üyor|mektedir)|beklen(?:iyor|mektedir)|tahmin[  ]+edil(?:iyor|mektedir))(?!\p{L})/u;
  // A goal named as a noun ("2026 hedefi", "hedefimiz"), unless the sentence says it was reached, passed or missed.
  const noun =
    /(?<!\p{L})hedef(?:i|imiz|leri|lerimiz)(?!\p{L})(?![ \u00a0]+(?:doğrultusunda|kapsamında|çerçevesinde|için)(?!\p{L}))(?![^.;]{0,40}(?<!\p{L})(?:ulaş(?:tı|ıldı|mış)|aş(?:tı|ıldı|mış)|tuttur(?:du|uldu)|yakala(?:dı|ndı)|gerçekleş(?:ti|tirdi|tirildi)|geçti|geçildi|kaçır(?:dı|ıldı)))/u;
  const english =
    /\b(?:aims? to|aiming to|is expected to|are expected to|expects to|is planning to|are planning to|plans to (?:open|launch|reach|expand|build|invest|hire|enter|double|grow|raise|add|become)|is forecast to|are forecast to|is projected to|are projected to|targets? to|goal is to)\b/u;
  // Only a goal with a number or a year: a mission ("muhasebeyi kolaylaştırmayı amaçlıyor") stays a fact.
  if (!/\d/.test(text)) return false;
  return turkish.test(tr) || noun.test(tr) || english.test(en);
}

// ---------- headings ----------

/**
 * The headings that apply to a passage: its context line (title, headings, a table's header row),
 * nearest last. The record service never lets a passage cross a heading, so a line of the body
 * is not a heading and never counts as one.
 */
export function headingsFor(passage: PassageRow): string[] {
  return passage.context ? passage.context.split(" > ") : [];
}

/** The date of the nearest dated heading above a quote, or null. */
export function headingDate(headings: string[]): string | null {
  for (let i = headings.length - 1; i >= 0; i--) {
    const d = dateIn(headings[i] ?? "");
    if (d) return d;
  }
  return null;
}

// ---------- batches ----------

const wordsOf = (p: PassageRow) => wordCount(p.body);

/**
 * Cuts the passages, in order, into batches of about BATCH_WORDS words. A batch closes at a page
 * or heading border (the next passage starts a page, or has another context line), once it has
 * its size. One that would pass BATCH_HARD_WORDS closes at the next passage border.
 */
export function batches(passages: PassageRow[]): PassageRow[][] {
  const out: PassageRow[][] = [];
  let current: PassageRow[] = [];
  let words = 0;
  for (const p of passages) {
    const last = current[current.length - 1];
    if (last) {
      const border = last.page !== p.page || (last.context ?? "") !== (p.context ?? "");
      const size = wordsOf(p);
      if ((words >= BATCH_WORDS && border) || words + size > BATCH_HARD_WORDS) {
        out.push(current);
        current = [];
        words = 0;
      }
    }
    current.push(p);
    words += wordsOf(p);
  }
  if (current.length > 0) out.push(current);
  return out;
}
