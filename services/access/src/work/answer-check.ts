// The Answerer's checks done by code (spec section 5, step 5). Pure: no model, no database.
// A Known sentence passes only when it names one fact (or every fact it counts) and every number,
// amount, date, proper name and denial in it is found in the fact. The number reading ("1.250",
// "12,50", "-5") and "lower" come from reader-text.ts and quote.ts, the code the Reader's quote
// rule uses.
//
// A sentence that counts or adds names several facts. Then each fact must hold everything the
// sentence says, apart from the count, the total and the parts: details of one fact go in a
// sentence of their own. This is what stops a stitched sentence behind "count: 2".
//
// What code still cannot see, and the check call must (it asks per sentence and per fact):
// a verb that means the opposite (kapattı for açtı); roles swapped inside one fact ("A, B'nin
// kurucusudur" for "B, A'nın kurucusudur"); a "değil" moved inside the sentence; a hedge dropped
// (önerildi, planlanıyor, olabilir); a relative time (geçen ay, ilk yarısında); "bir";
// denials with no marker in DENIAL below (hariç, dışında, ancak, yalnızca, ne olduğu); a passive
// against an active verb (kapatılmadı for kapatmadı: refused, the safe side); two facts about one thing counted twice; the number of a range
// ("5-10"); a currency that code does not know; which of two amounts of a fact a part means.

import { lower, MONTHS, numbersOf } from "./reader-text.js";

/** A fact as the checks read it. The text is its statement and quote. */
export type FactText = {
  statement: string;
  quote: string | null;
  /** The thing it is about, when the asker may see it. */
  thing?: string | null;
  trueFrom: string | null;
  trueTo: string | null;
  dateBasis: string | null;
};

// ---------- words ----------

/** The apostrophe marks of Turkish suffixes: Örnek A.Ş.'nin, Ankara'da. */
const APOSTROPHE = /['’ʼ‘`´]/;
const NO_BREAK = /[  ]/g;

/** Turkish lower case, then the Turkish letters as plain ones. For denial, unit and number words. */
export function plain(word: string): string {
  return lower(word)
    .replaceAll("ğ", "g")
    .replaceAll("ı", "i")
    .replaceAll("ö", "o")
    .replaceAll("ş", "s")
    .replaceAll("ü", "u")
    .replaceAll("ç", "c")
    .replaceAll("â", "a")
    .replaceAll("î", "i")
    .replaceAll("û", "u");
}

/** A word's stem for names: before the apostrophe, no dots (A.Ş. is aş), Turkish lower case. */
function nameKey(token: string): string {
  const stem = token.split(APOSTROPHE)[0] ?? "";
  return lower(stem.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "").replaceAll(".", ""));
}

const tokensOf = (text: string) => text.split(/[\s/|]+/u).filter(Boolean);
const wordsOf = (text: string) => text.match(/[\p{L}%]+/gu) ?? [];

/** The capital-letter words of a text: name key, and the word as written (for a reason). */
function capitalised(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const token of tokensOf(text)) {
    const stem = (token.split(APOSTROPHE)[0] ?? "").replace(/^[^\p{L}\p{N}]+/u, "");
    if (/^\p{Lu}/u.test(stem)) out.set(nameKey(token), stem.replace(/[.,;:!?)]+$/u, ""));
  }
  return out;
}

// ---------- dates ----------

/** A month by its exact name, with or without an apostrophe suffix: "Mart'ta", not "Martin". */
function monthNo(word: string): string | null {
  const w = lower((word.split(APOSTROPHE)[0] ?? "").trim());
  for (const [name, no] of MONTHS) if (w === name) return no;
  return null;
}

/** The short month names, read only inside "1 Şub 2027" (digits on both sides), never as plain words. */
const SHORT_MONTHS: Record<string, string> = {
  oca: "01",
  sub: "02",
  şub: "02",
  mar: "03",
  nis: "04",
  may: "05",
  haz: "06",
  tem: "07",
  agu: "08",
  ağu: "08",
  eyl: "09",
  eki: "10",
  kas: "11",
  ara: "12",
};
const monthOrShort = (word: string) => monthNo(word) ?? SHORT_MONTHS[lower(word)] ?? null;

function isDate(y: string, m: string, d: string): boolean {
  const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  return (
    date.getUTCFullYear() === Number(y) &&
    date.getUTCMonth() === Number(m) - 1 &&
    date.getUTCDate() === Number(d)
  );
}
const two = (n: string) => n.padStart(2, "0");

export type Dates = {
  /** Whole dates, as YYYY-MM-DD. */
  iso: Set<string>;
  /** A month and a year ("Şubat 2027", "2027 Şubat ayı"), as YYYY-MM. */
  ym: Set<string>;
  /** A day and a month with no year ("1 Şubat"), as MM-DD. */
  md: Set<string>;
  /** The text with each date taken out, so its parts are not read as numbers or names. */
  rest: string;
  /** The new forms an answer may write ("02.2027", "1 Şub 2027"): the date they make, and how they are written. */
  newForms: Map<string, Set<string>>;
};

/**
 * The dates a text states: 2027-02-01, 01.02.2027 (or slashes), "1 Şubat 2027", "Şubat 2027",
 * "2027 Şubat" ("2027 yılı Şubat ayında"), "1 Şubat". In an answer (answer true) also "02.2027"
 * and a short month in "1 Şub 2027": a passage's "2 eki 2027" is not a date. A date that does not exist (30 Şubat) is no
 * date and stays in "rest", so its numbers are checked as numbers.
 */
export function readDates(text: string, answer = false): Dates {
  const out: Dates = {
    iso: new Set(),
    ym: new Set(),
    md: new Set(),
    rest: "",
    newForms: new Map(),
  };
  const form = (key: string, raw: string) =>
    out.newForms.set(key, (out.newForms.get(key) ?? new Set()).add(raw.toLowerCase()));
  let rest = text.normalize("NFC").replace(NO_BREAK, " ");
  const take = (re: RegExp, keep: (m: string[]) => boolean) => {
    rest = rest.replace(re, (...args) => {
      const groups = args.slice(0, -2) as string[];
      return keep(groups) ? " " : (groups[0] as string);
    });
  };
  take(/(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)/g, (m) => {
    if (!isDate(m[1] as string, m[2] as string, m[3] as string)) return false;
    out.iso.add(`${m[1]}-${m[2]}-${m[3]}`);
    return true;
  });
  take(/(?<![\d.,])(\d{1,2})[./](\d{1,2})[./](\d{4})(?!\d)/g, (m) => {
    if (!isDate(m[3] as string, m[2] as string, m[1] as string)) return false;
    out.iso.add(`${m[3]}-${two(m[2] as string)}-${two(m[1] as string)}`);
    return true;
  });
  // A month and a year in numbers: "02.2027" (N2).
  take(/(?<![\d.,])(\d{1,2})[./](\d{4})(?!\d)/g, (m) => {
    if (!answer) return false;
    const month = Number(m[1]);
    const year = Number(m[2]);
    if (month < 1 || month > 12 || year < 1900 || year > 2100) return false;
    out.ym.add(`${m[2]}-${two(m[1] as string)}`);
    form(`${m[2]}-${two(m[1] as string)}`, m[0] as string);
    return true;
  });
  take(/(?<![\d.,])(\d{1,2})\s+(\p{L}+)\.?\s+(\d{4})(?!\d)/gu, (m) => {
    const month = answer ? monthOrShort(m[2] as string) : monthNo(m[2] as string);
    if (!month || !isDate(m[3] as string, month, m[1] as string)) return false;
    out.iso.add(`${m[3]}-${month}-${two(m[1] as string)}`);
    if (answer && monthNo(m[2] as string) === null)
      form(`${m[3]}-${month}-${two(m[1] as string)}`, m[0] as string);
    return true;
  });
  // Year first: "2027 Şubat", "2027 yılı Şubat ayında", "2027'nin Şubat ayı".
  take(
    /(?<![\d.,])(\d{4})(?:['’]\p{L}+)?\s+(?:y[ıi]l[ıi]n?[ıi]?\p{L}*\s+)?(\p{L}+)(?:\s+ay[ıi]?\p{L}*)?/gu,
    (m) => {
      const month = monthNo(m[2] as string);
      if (!month) return false;
      out.ym.add(`${m[1]}-${month}`);
      return true;
    },
  );
  take(/(\p{L}+)\s+(\d{4})(?!\d)/gu, (m) => {
    const month = monthNo(m[1] as string);
    if (!month) return false;
    out.ym.add(`${m[2]}-${month}`);
    return true;
  });
  take(/(?<![\d.,])(\d{1,2})\s+(\p{L}+)/gu, (m) => {
    const month = monthNo(m[2] as string);
    if (!month || !isDate("2000", month, m[1] as string)) return false;
    out.md.add(`${month}-${two(m[1] as string)}`);
    return true;
  });
  out.rest = rest;
  return out;
}

/** The months a text names on their own (no day or year next to them), as numbers. */
export function bareMonths(rest: string): string[] {
  return wordsOf(rest).flatMap((w) => {
    const m = monthNo(w);
    return m ? [m] : [];
  });
}

// ---------- numbers and amounts ----------

const SCALE = 6;

/** A written number as a count of millionths. Null for "1,250": one mark and three digits is two meanings. */
function scaled(value: string): bigint | null {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value);
  if (!m || (m[3] ?? "").length > SCALE) return null;
  const n = BigInt((m[2] as string) + (m[3] ?? "").padEnd(SCALE, "0"));
  return m[1] === "-" ? -n : n;
}

const SCALES: Record<string, bigint> = {
  bin: 1_000n,
  milyon: 1_000_000n,
  milyar: 1_000_000_000n,
  trilyon: 1_000_000_000_000n,
};
const CURRENCIES: Record<string, string> = {
  tl: "TRY",
  lira: "TRY",
  "₺": "TRY",
  usd: "USD",
  dolar: "USD",
  $: "USD",
  eur: "EUR",
  euro: "EUR",
  avro: "EUR",
  "€": "EUR",
  gbp: "GBP",
  sterlin: "GBP",
  "£": "GBP",
  yuzde: "PCT",
  "%": "PCT",
};

/** What a Turkish scale, money or percent word is, suffix and all. Apostrophes are already gone. */
const SUFFIX =
  "(?:l[iu]k|lar|ler|larca|lerce|n[iu]n|s[iu]|y[ae]|d[ae]n|d[ae]|t[ae]n|l[ae]|[iu]yla|[iu]n|[iu]|[ae])?";
const SCALE_WORD = new RegExp(`^(milyon|milyar|trilyon|mn|mlr|bn)${SUFFIX}$`);
// "bin": the dative is "bine", never "bina" (a building)
const BIN_WORD = /^(bin)(?:l[iu]k|ler|lerce|n[iu]n|s[iu]|d[ae]n|d[ae]|[iu]n|[iu]|e)?$/;
const MONEY_WORD = new RegExp(`^(tl|lira|usd|dolar|eur|euro|avro|gbp|sterlin)${SUFFIX}$`);
// English words: "million", "dollars", "euros". Weights are g, kg, ton in either language.
const EN_SCALE: Record<string, string> = {
  thousand: "bin",
  k: "bin",
  million: "milyon",
  billion: "milyar",
  trillion: "trilyon",
};
const EN_MONEY: Record<string, string> = { dollar: "USD", euro: "EUR", pound: "GBP" };
// "g" and "gr" take no ending: "gün" (day) would read as g + "ün".
const WEIGHT_WORD = new RegExp(`^(?:(g|gr)|(gram|kg|kilo|kilogram|ton|tonne)s?${SUFFIX})$`);
const WEIGHTS: Record<string, string> = {
  g: "g",
  gr: "g",
  gram: "g",
  kg: "kg",
  kilo: "kg",
  kilogram: "kg",
  ton: "ton",
  tonne: "ton",
};

const MONEY_CANON: Record<string, string> = {
  TRY: "lira",
  USD: "dolar",
  EUR: "avro",
  GBP: "sterlin",
};

type UnitWord = { scale?: string; currency?: string; weight?: string; canon: string };

/** A word as a scale or a money word, or null. "milyonluk" is milyon, "liraya" is lira, "bina" nothing. */
export function unitWord(word: string): UnitWord | null {
  return readUnit(word, true);
}

/** The words the answer check counted before U1: Turkish scale, money and percent words only. */
function oldUnitWord(word: string): UnitWord | null {
  return readUnit(word, false);
}

/**
 * wide false is the old reading. Weights, English scale and money words, "k", GBP and "percent"
 * are the wide reading, for the Reader's unit test. "TRY" counts only when written in capitals:
 * the word "try" is a verb.
 */
function readUnit(word: string, wide: boolean): UnitWord | null {
  const w = plain(word.replace(/['’ʼ‘`´]/g, ""));
  if (wide && word === "TRY") return { currency: "TRY", canon: "lira" };
  const sc = SCALE_WORD.exec(w) ?? BIN_WORD.exec(w);
  if (sc) {
    const scale =
      ({ mn: "milyon", mlr: "milyar", bn: "milyar" } as Record<string, string>)[sc[1] as string] ??
      (sc[1] as string);
    return { scale, canon: scale };
  }
  const en = /^(thousand|million|billion|trillion|k)s?$/.exec(w);
  if (wide && en) {
    const scale = EN_SCALE[en[1] as string] as string;
    return { scale, canon: scale };
  }
  const enMoney = /^(dollar|euro|pound)s?$/.exec(w);
  if (wide && enMoney) {
    const c = EN_MONEY[enMoney[1] as string] as string;
    return { currency: c, canon: MONEY_CANON[c] as string };
  }
  const mo = MONEY_WORD.exec(w);
  if (mo && (wide || !/^(gbp|sterlin)/.test(w))) {
    const c = CURRENCIES[mo[1] as string] as string;
    return { currency: c, canon: MONEY_CANON[c] as string };
  }
  if (/^[₺€$£]$/.test(w) && (wide || w !== "£")) {
    const c = CURRENCIES[w] as string;
    return { currency: c, canon: MONEY_CANON[c] as string };
  }
  const wt = WEIGHT_WORD.exec(w);
  if (wide && wt) {
    const weight = WEIGHTS[(wt[1] ?? wt[2]) as string] as string;
    return { weight, canon: weight };
  }
  if (w === "yuzde" || w === "%" || (wide && w === "percent"))
    return { currency: "PCT", canon: "yuzde" };
  if (w === "kurus") return { canon: "kurus" };
  return null;
}

export type Amount = {
  /** The number as written, in its value form ("1250", "12.50"). */
  num: string;
  /** Its value with the scale word applied, in millionths. Null when the mark is ambiguous (1,250). */
  value: bigint | null;
  scale: string;
  currency: string | null;
  /** The weight word after the number, as g, kg or ton. "" for none. */
  weight: string;
  /** A year: 1900 to 2100, no scale, no currency, with a suffix or "yılı" after it. */
  year: boolean;
  /** The hedges next to the number (yaklaşık, kadar, fazla ...), sorted and joined. "" for none. */
  hedge: string;
  /** The counted word right before and after the number, skipping units, hedges and filler. */
  near: string[];
};

/** Words that make a number approximate or a limit. Broad on purpose: a refusal only moves a sentence to Thinking. */
const HEDGES =
  /^(yaklasik\w*|civar\w*|tahmin\w*|takriben|neredeyse|nerdeyse|kadar|fazla\w*|az|azami|asgari|uzeri\w*|ustu\w*|ustun\w*|altinda|altina|altindan|ila|asan|asmayan|eksik|yakin\w*|dolay\w*|varan|maksimum|minimum|dusuk\w*|yuksek\w*|askin|kusur\w*|en)$/;

function hedgesOf(words: string[]): string {
  const out = new Set<string>();
  const w = words.map((x) => plain(x));
  for (const [i, x] of w.entries()) {
    if (x === "|" || x === "en") continue;
    if (HEDGES.test(x))
      out.add(
        x.replace(
          /(fazla|yaklasik|civar|tahmin|uzeri|ustu|ustun|yakin|dolay|dusuk|yuksek|kusur)\w*/,
          "$1",
        ),
      );
    else if (x === "cok" && w[i - 1] === "en") out.add("encok");
  }
  return [...out].sort().join(",");
}

/** "arası", "arasında", "arada": they join two numbers of a range. */
const RANGE_WORD = /^(arasi\w*|arada|arayla)$/;

const FILLER = new Set(
  "ve ile de da ki bir bu su o icin olarak toplam toplami adet tane her ayrica gibi ise ama fakat veya hem".split(
    " ",
  ),
);

/** One word each side of a number (not across a mark), skipping units, hedges, number words, filler. */
function nearWords(beforeText: string, afterText: string): string[] {
  const out: string[] = [];
  // A weight is compared by the weight check, "TRY" and "M" are a unit and a scale written in
  // capitals, and a range word is no counted word (N2).
  const skip = (w: string) =>
    FILLER.has(w) ||
    unitWord(w) !== null ||
    w === "try" ||
    w === "m" ||
    RANGE_WORD.test(w) ||
    HEDGES.test(w) ||
    numberRoot(w) !== null;
  // Walk back over endings ('nin) and skipped words to the counted word, or stop at a mark.
  const back = [...beforeText.matchAll(/(['’]?)(\p{L}+)|[,.;:!?()]/gu)];
  for (let i = back.length - 1; i >= 0; i--) {
    const t = back[i] as RegExpMatchArray;
    if (t[2] === undefined) break;
    if (t[1]) continue;
    const w = plain(t[2]);
    if (skip(w)) continue;
    // A mark between the word and the number ends the walk.
    if (/[,.;:!?()]/.test(beforeText.slice((t.index ?? 0) + t[0].length))) break;
    out.push(w);
    break;
  }
  for (const t of afterText.matchAll(/(['’]?)(\p{L}+)|[,.;:!?()]/gu)) {
    if (t[2] === undefined) break;
    if (t[1]) continue;
    const w = plain(t[2]);
    if (skip(w)) continue;
    out.push(w);
    break;
  }
  return out;
}

/** The hedges and the counted words around the text at start..end: the same reading for a digit number and a number word. */
function contextOf(joined: string, start: number, end: number): { hedge: string; near: string[] } {
  const nextDigit = joined.slice(end).search(/\d/);
  const afterText = joined.slice(end, nextDigit < 0 ? undefined : end + nextDigit);
  const beforeText = joined.slice(0, start).split(/\d/).pop() ?? "";
  const hedge = hedgesOf([
    ...beforeText
      .split(/[^\p{L}]+/u)
      .filter(Boolean)
      .slice(-4),
    "|",
    ...afterText
      .split(/[^\p{L}]+/u)
      .filter(Boolean)
      .slice(0, 6),
  ]);
  return { hedge, near: nearWords(beforeText, afterText) };
}

const sameStem = (a: string, b: string) =>
  a.slice(0, 5) === b.slice(0, 5) ||
  (Math.min(a.length, b.length) >= 3 && (a.startsWith(b) || b.startsWith(a)));

/** Each number of a text with the scale word ("5 milyon") and currency ("TL", "$") around it. */
export function amountsOf(text: string): Amount[] {
  const joined = text.replace(NO_BREAK, " ").replace(/(\d)[\s](?=\d{3}(?!\d))/g, "$1");
  const out: Amount[] = [];
  for (const m of joined.matchAll(/(?<![\p{L}\p{N}])[-−]?\d+(?:[.,]\d+)*/gu)) {
    const written = m[0];
    const [num] = numbersOf(written);
    if (num === undefined) continue;
    const after = plain(
      joined.slice((m.index ?? 0) + written.length, (m.index ?? 0) + written.length + 40),
    );
    const next = (from: string) => /^\s*([a-z%₺€$£'’ʼ‘`´]+)/.exec(from);
    let scale = "";
    let currency: string | null = null;
    let weight = "";
    const w1 = next(after);
    const u1 = w1 ? unitWord(w1[1] as string) : null;
    if (u1?.scale) {
      scale = u1.scale;
      const w2 = next(after.slice((w1 as RegExpExecArray)[0].length));
      const u2 = w2 ? unitWord(w2[1] as string) : null;
      if (u2?.currency) currency = u2.currency;
    } else if (u1?.currency) {
      currency = u1.currency;
    } else if (u1?.weight) {
      weight = u1.weight;
    }
    // Percent and money signs come before the number: "yüzde 15", "%15", "$5".
    const lead = joined.slice(0, m.index ?? 0).trimEnd();
    if (currency === null && /[$€₺£%]$/.test(lead) && !/\d\s*[$€₺£%]$/.test(lead))
      currency = CURRENCIES[lead.slice(-1)] ?? null;
    if (currency === null && /(?:^|[^\p{L}])y[uü]zde$/iu.test(lead)) currency = "PCT";
    // "10M" and "10M+": a capital M right after the digits is million. A small "m" only after a
    // money sign ("$5m"), since "5m" is also metres.
    const tail = joined.slice((m.index ?? 0) + written.length);
    if (
      scale === "" &&
      (/^M(?![\p{L}])/u.test(tail) || (/^m(?![\p{L}])/u.test(tail) && /[$€₺£]$/.test(lead)))
    )
      scale = "milyon";
    // The code TRY, in capitals, before or after the number.
    if (
      currency === null &&
      (/^\s*TRY(?![\p{L}])/u.test(tail) ||
        /(?:^|[^\p{L}])TRY$/u.test(lead) ||
        // "5 million TRY": the code after a scale word.
        (scale !== "" && /^\s*\p{L}+\s+TRY(?![\p{L}])/u.test(tail)))
    )
      currency = "TRY";
    const base = scaled(num);
    const n = Number(num);
    const { hedge, near } = contextOf(joined, m.index ?? 0, (m.index ?? 0) + written.length);
    out.push({
      num,
      hedge,
      near,
      value: base === null ? null : base * (SCALES[scale] ?? 1n),
      scale,
      currency,
      weight,
      year:
        scale === "" &&
        currency === null &&
        Number.isInteger(n) &&
        n >= 1900 &&
        n <= 2100 &&
        (APOSTROPHE.test(joined.charAt((m.index ?? 0) + written.length)) || /^\s*yil/.test(after)),
    });
  }
  return out;
}

/** Number words: a sentence may not say one the fact does not. "bir" is left out: it is also "a". */
const NUMBER_WORDS = new Set(
  (
    "iki üç dört beş altı yedi sekiz dokuz on yirmi otuz kırk elli altmış yetmiş seksen doksan yüz " +
    "yarım çeyrek birinci ikinci üçüncü dördüncü beşinci altıncı yedinci sekizinci dokuzuncu onuncu"
  )
    .split(" ")
    .map(plain),
);

const NUMBER_SUFFIX =
  /^(?:s[iu]|[iu]|n[iu]|n[iu]n|ler|lar|er|ar|ser|sar|[ae]|y[ae]|d[ae]n?|t[ae]n?|l[ae]|[iu]n|[iu]yla)$/;
/** "on" and "yüz" with an ending are other words (ona, yüzü): they count only whole. */
const WHOLE_ONLY = new Set(["on", "yuz"]);

/** The number word a word is, with a Turkish ending taken off ("ikisi" and "ikişer" are iki), or null. */
export function numberRoot(word: string): string | null {
  const w = plain(word);
  let best: string | null = null;
  for (const n of NUMBER_WORDS) {
    if (w === n) return n;
    if (WHOLE_ONLY.has(n) && (w === `${n}ar` || w === `${n}er`)) return n;
    if (
      !WHOLE_ONLY.has(n) &&
      w.startsWith(n) &&
      NUMBER_SUFFIX.test(w.slice(n.length)) &&
      (best === null || n.length > best.length)
    ) {
      best = n;
    }
  }
  return best;
}

/**
 * The value of the simple number words (N2, call: the coordinator). "bir" is not here: it is mostly
 * "a". "yüz" and "on" count only as the whole word (numberRoot never reads "yüzü" or "önü" as one).
 */
const WORD_VALUE: Record<string, number> = Object.fromEntries(
  Object.entries({
    iki: 2,
    üç: 3,
    dört: 4,
    beş: 5,
    altı: 6,
    yedi: 7,
    sekiz: 8,
    dokuz: 9,
    on: 10,
    yirmi: 20,
    otuz: 30,
    kırk: 40,
    elli: 50,
    altmış: 60,
    yetmiş: 70,
    seksen: 80,
    doksan: 90,
    yüz: 100,
  }).map(([k, v]) => [plain(k), v]),
);

/**
 * One run of number words: its roots, its value and where it stands. The value is null for a run
 * that cannot be read to one number (an ordinal, "dörtte", "yarım", "iki bin beş yüz"); nothing
 * inside such a run is a number on its own. "key" is the run's words, "multi" says it has more
 * than one.
 */
export type WordNumber = {
  roots: string[];
  value: number | null;
  start: number;
  end: number;
  key: string;
  multi: boolean;
};

/** Whether the next word continues a number: "on iki", "yirmi beş", "yüz bir", "iki yüz", "yüz elli". */
function joins(values: number[], next: number): boolean {
  const last = values[values.length - 1] as number;
  if (next === 100) return values.length === 1 && last >= 2 && last <= 9;
  if (last === 100) return next < 100;
  return last >= 10 && last < 100 && next >= 1 && next <= 9;
}

/** Ordinals written out: birinci, ikinci, otuz beşinci's last word ... (plain letters). */
const ORDINAL =
  /^(bir|iki|uc|dort|bes|alti|yedi|sekiz|dokuz|on|yirmi|otuz|kirk|elli|altmis|yetmis|seksen|doksan|yuz|bin)(inci|nci|uncu|ncu)$/;

type Tok = {
  kind: "num" | "bir" | "ord" | "scale" | "other";
  root: string | null;
  exact: boolean;
  plain: string;
  start: number;
  end: number;
};

/**
 * The numbers written in words in a text. A run of adjacent number words (with "bir", ordinals and
 * scale words inside it) is read whole. It has a value only when it is one number: words that
 * join ("on iki", "yüz bir"), and at most one scale word at the end ("iki milyon"). Any other run
 * has no value (when unsure, refuse: the coordinator).
 */
export function wordNumbers(text: string): WordNumber[] {
  const toks: Tok[] = [...text.matchAll(/\p{L}+/gu)].map((m) => {
    const root = numberRoot(m[0]);
    const w = plain(m[0]);
    // Only the bare word (or "beşer", five each) has a value. "dörtte" (in four), "ikisi" (the two
    // of them) and any other ending do not.
    const exact = root !== null && (w === root || /^(er|ar|ser|sar)$/.test(w.slice(root.length)));
    const kind: Tok["kind"] =
      root !== null
        ? "num"
        : w === "bir"
          ? "bir"
          : ORDINAL.test(w)
            ? "ord"
            : w.length > 1 && unitWord(m[0])?.scale
              ? "scale"
              : "other";
    return { kind, root, exact, plain: w, start: m.index ?? 0, end: (m.index ?? 0) + m[0].length };
  });
  const out: WordNumber[] = [];
  let i = 0;
  while (i < toks.length) {
    if ((toks[i] as Tok).kind === "other") {
      i += 1;
      continue;
    }
    let j = i + 1;
    while (
      j < toks.length &&
      (toks[j] as Tok).kind !== "other" &&
      (toks[j] as Tok).start === (toks[j - 1] as Tok).end + 1
    )
      j += 1;
    const run = toks.slice(i, j);
    i = j;
    if (!run.some((t) => t.kind === "num" || t.kind === "ord")) continue;
    const first = run[0] as Tok;
    const last = run[run.length - 1] as Tok;
    const whole = {
      start: first.start,
      end: last.end,
      key: run.map((t) => t.plain).join(" "),
      multi: run.length > 1,
    };
    const roots = run.flatMap((t) => (t.root === null ? [] : [t.root]));
    // Try to read the run as one number: joined words, then at most one scale word.
    const values: number[] = [];
    let pos = 0;
    for (; pos < run.length; pos++) {
      const t = run[pos] as Tok;
      const v = t.kind === "bir" ? 1 : t.exact && t.root !== null ? WORD_VALUE[t.root] : undefined;
      if (v === undefined) break;
      if (values.length === 0 ? t.kind === "bir" : !joins(values, v)) break;
      values.push(v);
    }
    const rest = run.slice(pos);
    if (
      values.length > 0 &&
      (rest.length === 0 || (rest.length === 1 && rest[0]?.kind === "scale"))
    ) {
      let total = 0;
      let seg = 0;
      for (const v of values) {
        if (v === 100) {
          total += (seg || 1) * 100;
          seg = 0;
        } else seg += v;
      }
      const end = (run[pos - 1] as Tok).end;
      out.push({ ...whole, end, roots: roots.slice(0, pos), value: total + seg, multi: pos > 1 });
    } else {
      out.push({ ...whole, roots, value: null });
    }
  }
  return out;
}

// ---------- denials ----------

/**
 * The denial words, each as its root: değil(dir), yok (yoktu, yokmuş, yoksa, yokken; not yoksul),
 * hiç and hiçbir, asla, hayır. With or without Turkish letters.
 */
const DENIAL_ROOTS: [RegExp, string][] = [
  [/^degil\w*$/, "değil"],
  [/^yok(?!sul)\w*$/, "yok"],
  [/^hic(?:bir\w*)?$/, "hiç"],
  [/^asla$/, "asla"],
  [/^hayir$/, "hayır"],
  [/^haric\w*$/, "hariç"],
  [/^disinda\w*$/, "dışında"],
  [/^yalniz(?:ca)?$/, "yalnızca"],
  [/^sadece$/, "sadece"],
  [/^ancak$/, "ancak"],
];

/**
 * A verb that carries its denial in its ending, with its stem in front: -madı/-medi (and
 * -madığını), -mayacak, -mıyor/-miyor/-muyor, -mamaktadır, -mamış, -maz/-mez, -mayan/-meyen,
 * -madan/-meden. On words folded by plain(), so ı is i and ü is u.
 */
const NEGATED = new RegExp(
  "^(.{2,}?)(?:" +
    [
      "m[ae]d[iu]\\w*", // -madı, -medi, -madığını
      "m[ae]y[ae]ca[kg]\\w*", // -mayacak, -mayacağını (ğ is g once folded)
      "m[ae]yece[kg]\\w*", // -meyecek, -meyeceğini
      "m[iu]yor\\w*", // -mıyor, -miyor, -muyor
      "m[ae]m[aeiu]\\w*", // -mamak, -mamaya, -mamasını, -mamalı, -mamış, -memesi, -memektedir
      "m[ae]z(?:lar|ler|di|sa|se|si|dan|den|lik|luk)?", // -maz, -mez
      "m[ae]y[ae]n\\w*", // -mayan, -meyen
      "m[ae]y[ae]bil\\w*", // -mayabilir, -meyebilir
      "m[ae]ks[iu]z\\w*", // -maksızın, -meksizin
      "m[ae]d[ae]n", // -madan, -meden
      "m[ae]y[iu]p", // -mayıp, -meyip
      "s[iu]z(?:lar|ler|ce|l[iu]k|l[iu]g\\w*)?", // -sız, -siz, -suz, -süz (without)
    ].join("|") +
    ")$",
);

export type Negation = {
  roots: Set<string>;
  /** The stems in front of a denial ending, sorted, so "kapatmadı" and "almıyor" are "al", "kapat". */
  stems: string[];
  /** "ne ... ne" (neither ... nor): two "ne" words. */
  neNe: boolean;
};

export function negationOf(text: string): Negation {
  const out: Negation = { roots: new Set(), stems: [], neNe: false };
  let ne = 0;
  for (const raw of wordsOf(text)) {
    const w = plain(raw);
    if (w === "ne") ne += 1;
    for (const [re, root] of DENIAL_ROOTS) if (re.test(w)) out.roots.add(root);
    const m = NEGATED.exec(w);
    if (m) out.stems.push(m[1] as string);
  }
  out.stems.sort();
  out.neNe = ne >= 2;
  return out;
}

// ---------- what a text holds ----------

type Held = {
  dates: Dates;
  numbers: Set<string>;
  months: Set<string>;
  caps: Map<string, string>;
  /** Months written as a time ("Nisan'da", "Mart'tan"), by number. */
  monthTimes: Set<string>;
  words: Set<string>;
  numberWords: Set<string>;
  /** Scale, money and percent words, by what they are (milyonluk is milyon, liraya is lira). */
  units: Set<string>;
  amounts: Amount[];
  /** The numbers written in words. A valued one is read as digits (see hold); the rest need their word. */
  wordNumbers: WordNumber[];
  /** The new date forms the text writes, read for a copy only (see Dates.newForms). */
  forms: Map<string, Set<string>>;
  /** The words of each multi-word run that has no value: a copy of the run is the only match. */
  runKeys: Set<string>;
  /** Values that only a number word gave ("beş" is 5), never a digit. */
  wordOnly: Set<string>;
  /** Digit numbers written as an ordinal ("2. çalışan"). */
  ordinals: Set<string>;
  /** Ranges as "low|high" ("5-10", "5 ile 10 arasında"), and the numbers outside any range. */
  ranges: Set<string>;
  rangeEnds: Set<string>;
  freeNumbers: Set<string>;
};

const RANGES = [
  /(?<![\p{L}\p{N}.,\-–])(\d+(?:[.,]\d+)*)\s*[-–]\s*(\d+(?:[.,]\d+)*)/gu,
  /(?<![\p{L}\p{N}.,])(\d+(?:[.,]\d+)*)(?:\s+\p{L}+){0,2}\s+(?:ile|ila)\s+(\d+(?:[.,]\d+)*)(?:\s+\p{L}+){0,3}?\s+aras\p{L}*/gu,
];

const squashed = (text: string) => text.replace(/(\d)[\s\u00a0](?=\d{3}(?!\d))/g, "$1");

function hold(dates: Dates): Held {
  const rest = dates.rest;
  const words = wordNumbers(rest);
  // A number word with a value is read as the digits it stands for, so it goes through the same
  // amount, scale, hedge, currency and counted-word checks as digits (N2, call: the coordinator).
  let digits = rest;
  const wordValues = new Set<string>();
  for (const w of [...words].reverse()) {
    if (w.value === null) continue;
    wordValues.add(String(w.value));
    digits = `${digits.slice(0, w.start)}${w.value}${digits.slice(w.end)}`;
  }
  // "2 bin 500" is one number, 2500 (not 2 bin and 500).
  digits = digits.replace(
    /(?<![\p{L}\p{N}.,])(\d{1,3}) bin (\d{1,3})(?![\d.,])/gu,
    (_m, n: string, r: string) => String(Number(n) * 1000 + Number(r)),
  );
  const written = new Set(numbersOf(rest));
  // Ranges: the pair is one thing, and an end of it alone is not the range.
  let free = digits;
  const ranges = new Set<string>();
  const rangeEnds = new Set<string>();
  for (const re of RANGES) {
    free = free.replace(re, (...m: string[]) => {
      const lo = numbersOf(m[1] as string)[0] as string;
      const hi = numbersOf(m[2] as string)[0] as string;
      ranges.add(`${lo}|${hi}`);
      rangeEnds.add(lo).add(hi);
      return " ";
    });
  }
  const held: Held = {
    dates,
    numbers: new Set(numbersOf(digits)),
    months: new Set(bareMonths(rest)),
    caps: capitalised(rest),
    monthTimes: new Set(
      [...rest.matchAll(/(\p{L}+)['’](?:d[ae]|t[ae])(?:n)?(?![\p{L}])/gu)].flatMap((m) => {
        const no = monthNo(m[1] as string);
        return no ? [no] : [];
      }),
    ),
    words: new Set(wordsOf(rest).map(plain)),
    numberWords: new Set(
      wordsOf(rest).flatMap((w) => {
        const r = numberRoot(w);
        return r ? [r] : [];
      }),
    ),
    units: new Set(
      [...wordsOf(rest), ...(rest.match(/[$€₺]/g) ?? [])].flatMap((w) => {
        const u = unitWord(w);
        return u ? [u.canon] : [];
      }),
    ),
    amounts: amountsOf(digits),
    wordNumbers: words,
    forms: dates.newForms,
    runKeys: new Set(words.filter((w) => w.value === null && w.multi).map((w) => w.key)),
    wordOnly: new Set([...wordValues].filter((v) => !written.has(v))),
    ordinals: new Set(
      [...rest.matchAll(/(?<![\p{L}\p{N}.,])(\d+)\.(?=\s+\p{Ll})/gu)].map((m) => m[1] as string),
    ),
    ranges,
    rangeEnds,
    freeNumbers: new Set(numbersOf(free)),
  };
  return held;
}

/** A fact as the checks hold it: its words, and its own dates as the table keeps them. */
function holdFact(f: FactText): Held {
  const text = `${f.statement}\n${f.quote ?? ""}\n${f.thing ?? ""}`;
  const dates = readDates(text);
  const held = hold(dates);
  // A passage's "02.2027" or "1 Şub 2027" is no date, but a word-for-word copy of it passes.
  held.forms = readDates(text, true).newForms;
  for (const [k, v] of capitalised(f.thing ?? "")) held.caps.set(k, v);
  const own = [f.trueFrom, f.trueTo].filter(
    (d): d is string => !!d && /^\d{4}-\d{2}-\d{2}$/.test(d),
  );
  // A date the source wrote: all of it. A date worked out from "geçen ay": its month and year only.
  for (const day of own) {
    const [y, m, d] = day.split("-") as [string, string, string];
    if (f.dateBasis === "stated") {
      dates.iso.add(day);
      dates.md.add(`${m}-${d}`);
    }
    if (f.dateBasis === "stated" || f.dateBasis === "relative") {
      dates.ym.add(`${y}-${m}`);
      held.numbers.add(y);
      held.months.add(m);
    }
  }
  for (const day of dates.iso) {
    const [y, m, d] = day.split("-") as [string, string, string];
    dates.ym.add(`${y}-${m}`);
    dates.md.add(`${m}-${d}`);
    held.numbers.add(y);
    held.months.add(m);
  }
  for (const ym of dates.ym) {
    held.numbers.add(ym.slice(0, 4));
    held.months.add(ym.slice(5));
  }
  for (const md of dates.md) held.months.add(md.slice(0, 2));
  return held;
}

// ---------- another language (task A20r) ----------

/** English denials, plain: "not", "no", "never", "none", "neither", "nor", "without", "cannot", and "-n't". */
const ENGLISH_DENIAL =
  /(?:^|[^\p{L}])(?:not|no|never|none|neither|nor|without|cannot)(?![\p{L}])|\p{L}n['’]t(?![\p{L}])/iu;

/** English words that make a number approximate or a limit. Broad on purpose, like HEDGES. */
const ENGLISH_HEDGES =
  /^(about|approximately|approx|around|nearly|almost|roughly|circa|ca|some|estimated|up|over|under|above|below|more|less|fewer|least|most|than|maximum|minimum|max|min|exceeding|exceeds|exceed|beyond|upto|until|highest|lowest)$/;

/** The words of English and of Turkish that tell the two apart. Small, common words only. */
const ENGLISH_WORDS = new Set(
  "the and of to in is was for with by on are were that from as at be has have its this which an or not will been".split(
    " ",
  ),
);
const TURKISH_WORDS = new Set(
  "ve bir bu ile olarak de da ki olan daha gibi ise veya icin olup sonra kadar yili yilinda".split(
    " ",
  ),
);

/**
 * Task A20r: the language of a text, by code: "tr", "en", or null when it cannot tell. A word with a Turkish letter
 * (ç ğ ı ö ş ü İ) or a common Turkish word counts for Turkish; a common English word for English. Two English words
 * or more, and more than the Turkish count, make English; more Turkish than English makes Turkish.
 */
export function textLanguage(text: string): "tr" | "en" | null {
  let tr = 0;
  let en = 0;
  // A Turkish ending after an apostrophe ("Lojistik'in") is no English "in".
  for (const raw of wordsOf(text.replace(/['’][\p{L}]+/gu, ""))) {
    const low = lower(raw);
    if (/[çğıöşüİ]/u.test(raw) || /[çğıöşü]/u.test(low) || TURKISH_WORDS.has(plain(raw))) tr += 1;
    else if (ENGLISH_WORDS.has(low)) en += 1;
  }
  if (en >= 2 && en > tr) return "en";
  if (tr > en) return "tr";
  return null;
}

/** Task A20r: two texts whose languages are both known and differ (a Turkish sentence from an English quote). */
export function otherLanguage(sentence: string, quote: string): boolean {
  const a = textLanguage(sentence);
  const b = textLanguage(quote);
  return a !== null && b !== null && a !== b;
}

/**
 * Task A20r: for each number of a text, whether it is hedged, in English or Turkish. Each hedge word belongs to the
 * number nearest to it, at most four words away; on a tie, to the one after it ("about 5", "yaklaşık 5"). The same
 * reading for the sentence and its quote, since the two languages put the hedge in different places. A number
 * written twice may be both.
 */
function hedgedNumbers(text: string): Map<string, Set<boolean>> {
  const joined = text
    .replace(NO_BREAK, " ")
    .replace(/(\d)[\s](?=\d{3}(?!\d))/g, "$1")
    .replace(/['’][\p{L}]+/gu, "");
  const tokens = [...joined.matchAll(/(?<![\p{L}\p{N}])[-−]?\d+(?:[.,]\d+)*|\p{L}+/gu)].map((m) => {
    const t = m[0];
    if (/\d/.test(t)) return { num: numbersOf(t)[0] ?? null, hedge: false };
    return { num: null, hedge: ENGLISH_HEDGES.test(lower(t)) || hedgesOf([t]) !== "" };
  });
  const hedged = new Set<number>();
  for (const [j, t] of tokens.entries()) {
    if (!t.hedge) continue;
    let left = -1;
    for (let i = j - 1; i >= 0 && j - i <= 4; i--) {
      if (tokens[i]?.num) {
        left = i;
        break;
      }
    }
    let right = -1;
    for (let i = j + 1; i < tokens.length && i - j <= 4; i++) {
      if (tokens[i]?.num) {
        right = i;
        break;
      }
    }
    const to = right >= 0 && (left < 0 || right - j <= j - left) ? right : left;
    if (to >= 0) hedged.add(to);
  }
  const out = new Map<string, Set<boolean>>();
  for (const [i, t] of tokens.entries()) {
    if (t.num) out.set(t.num, (out.get(t.num) ?? new Set()).add(hedged.has(i)));
  }
  return out;
}

// ---------- the check ----------

export type Sentence = {
  sentence: string;
  /** The facts it names, as the checks read them. At least one. */
  facts: FactText[];
  /** A count the sentence makes: code counts the facts it names. */
  count?: number | undefined;
  /** A sum: the amount written in each named fact, and the total. Code adds them. */
  sum?: { total: string; parts: { fact: number; amount: string }[] } | undefined;
  /**
   * Task A20r (only with the `answer_shape` switch): the sentence is in another language than its fact (a Turkish
   * sentence put from an English quote). Then numbers, dates, units, names, whether a number is hedged and whether
   * the text denies are compared; the word beside a number, the hedge word itself and the denied verbs are not.
   */
  translated?: boolean | undefined;
};

/** What the sentence says that is not a detail of one fact: its count, its total and its parts. */
type Shared = { numbers: Set<string>; values: Set<bigint> };

const hasDenial = (n: Negation) => n.roots.size > 0 || n.stems.length > 0;

/** A bare whole number from 1900 to 2100: as a part of a sum it is more likely a year than money. */
const yearLike = (a: Amount, written: string) =>
  a.scale === "" &&
  a.currency === null &&
  /^\s*\d{4}\s*$/.test(written) &&
  +a.num >= 1900 &&
  +a.num <= 2100;

/** The sum's own checks. Answers why it fails, or the numbers and values the sentence may state. */
function sumProblem(s: Sentence, facts: Held[]): string | Shared {
  const sum = s.sum as NonNullable<Sentence["sum"]>;
  const shared: Shared = { numbers: new Set(), values: new Set() };
  const [total] = amountsOf(sum.total);
  if (!total || total.value === null || amountsOf(sum.total).length !== 1) {
    return `the total "${sum.total}" is not one clear number`;
  }
  if (total.year || yearLike(total, sum.total)) return `the total "${sum.total}" is a year`;
  const named = new Set<number>();
  let added = 0n;
  let currency: string | null = null;
  let hedged = false;
  for (const part of sum.parts) {
    const fact = s.facts[part.fact];
    const held = facts[part.fact];
    if (!fact || !held || named.has(part.fact)) {
      return "a part of the sum names a fact twice or one not named";
    }
    named.add(part.fact);
    if (hasDenial(negationOf(fact.statement))) {
      return "a part of the sum comes from a fact that denies something";
    }
    const [p] = amountsOf(part.amount);
    if (!p || amountsOf(part.amount).length !== 1 || p.value === null) {
      return `the amount "${part.amount}" is not one clear number`;
    }
    if (p.year || yearLike(p, part.amount))
      return `the amount "${part.amount}" is a year, not an amount`;
    const match = held.amounts.find(
      (a) => !a.year && a.value === p.value && (p.currency === null || a.currency === p.currency),
    );
    if (!match)
      return `the amount "${part.amount}" is not in its fact, with that scale and currency`;
    if (match.hedge !== "") hedged = true;
    const cur = p.currency ?? match.currency;
    if (cur !== null) {
      if (currency !== null && currency !== cur) return "the parts of the sum have two currencies";
      currency = cur;
    }
    added += p.value;
    shared.values.add(p.value);
    shared.numbers.add(p.num);
  }
  if (named.size !== s.facts.length) return "the sum leaves out a fact it names";
  if (added !== total.value) return "code adds the amounts and the total is not what they make";
  if (total.currency !== null && currency !== null && total.currency !== currency) {
    return "the total has another currency than its parts";
  }
  shared.values.add(total.value);
  shared.numbers.add(total.num);
  const stated = amountsOf(readDates(s.sentence, true).rest).some(
    (a) =>
      a.value === total.value &&
      (!hedged || a.hedge !== "") &&
      (a.currency === null || currency === null || a.currency === currency),
  );
  if (!stated) {
    return hedged
      ? "a part of the sum is hedged and the total carries no hedge"
      : "the sentence does not state its total";
  }
  return shared;
}

/**
 * The kinds of mismatch, to count (N2). Fixed list, no text. "other" is a name, a denial or a
 * sentence that is badly formed.
 */
export type Mismatch =
  | "not_in_passage"
  | "mark"
  | "scale_word"
  | "unit"
  | "near_word"
  | "hedge"
  | "number_word"
  | "date_value"
  | "date_part"
  | "sum"
  | "other";

export type Problem = { why: string; kind: Mismatch };
const no = (kind: Mismatch, why: string): Problem => ({ kind, why });

const digitsOf = (n: string) => n.replace(/\D/g, "");

/**
 * Two amounts that say the same thing in other words (N2): the same value (digits times scale),
 * and the same unit. A bare sentence number may leave out the currency; a weight must match. The
 * value is never enough alone: "3 milyon TL" is not "3.000.000 dolar".
 */
function twin(a: Amount, b: Amount): boolean {
  return (
    a.value !== null &&
    a.value === b.value &&
    !a.year &&
    !b.year &&
    (a.currency === null || a.currency === b.currency) &&
    a.weight === b.weight
  );
}

/** The held amounts a said amount stands for: the same digits and scale, or a twin. */
const standsFor = (a: Amount, held: Held) =>
  held.amounts.filter((b) => (b.num === a.num && b.scale === a.scale) || twin(a, b));

/** Why a sentence says something the fact does not, or null. "shared" is not held against the fact. */
function againstFact(
  said: Held,
  saidNeg: Negation,
  fact: FactText,
  held: Held,
  shared: Shared,
  translated = false,
  sentence = "",
): Problem | null {
  const copied = (key: string) =>
    [...(said.forms.get(key) ?? [])].some((raw) => held.forms.get(key)?.has(raw));
  for (const day of said.dates.iso) {
    if (!held.dates.iso.has(day) && !copied(day))
      return no("date_value", `the date ${day} is not in its fact`);
  }
  for (const ym of said.dates.ym)
    if (!held.dates.ym.has(ym) && !copied(ym))
      return no("date_part", `the month ${ym} is not in its fact`);
  for (const md of said.dates.md)
    if (!held.dates.md.has(md)) return no("date_part", `the day ${md} is not in its fact`);
  for (const n of said.numbers) {
    if (held.numbers.has(n) || shared.numbers.has(n)) continue;
    const mine = said.amounts.filter((a) => a.num === n);
    // The sentence writes the amount in other words (scale word, number word): its twin is enough.
    if (mine.length > 0 && mine.every((a) => standsFor(a, held).length > 0)) continue;
    const sameValue = mine.some(
      (a) => a.value !== null && held.amounts.some((b) => b.value === a.value),
    );
    const sameDigits = [...held.numbers].some((h) => digitsOf(h) === digitsOf(n));
    const scaled = mine.some((a) => a.scale !== "") || held.amounts.some((b) => b.scale !== "");
    const kind: Mismatch = sameValue
      ? "unit"
      : sameDigits
        ? scaled
          ? "scale_word"
          : "mark"
        : "not_in_passage";
    return no(kind, `the number ${n} is not in its fact`);
  }
  // A number only a word gave ("iki") is not an ordinal ("2.").
  for (const n of said.ordinals) {
    if (held.wordOnly.has(n)) return no("number_word", `the number ${n} is written as an ordinal`);
  }
  // A range is one thing ("5-10", "5 ile 10 arasında"); an end of it alone is not the range.
  for (const r of said.ranges) {
    if (!held.ranges.has(r)) return no("not_in_passage", "a range is not in its fact");
  }
  for (const n of said.freeNumbers) {
    if (held.rangeEnds.has(n) && !held.freeNumbers.has(n) && !shared.numbers.has(n)) {
      return no("not_in_passage", `the number ${n} is only the end of a range in its fact`);
    }
  }
  for (const m of said.months)
    if (!held.months.has(m)) return no("date_part", `the month ${m} is not in its fact`);
  for (const a of said.amounts) {
    if (a.year || (a.scale === "" && a.currency === null)) continue;
    if (a.value !== null && shared.values.has(a.value)) continue;
    const ok = held.amounts.some(
      (b) =>
        twin(a, b) ||
        (b.num === a.num &&
          b.scale === a.scale &&
          (a.currency === null || b.currency === a.currency)),
    );
    if (!ok) {
      const sameNum = held.amounts.filter((b) => b.num === a.num);
      const kind: Mismatch =
        sameNum.length === 0
          ? "not_in_passage"
          : sameNum.some((b) => b.scale !== a.scale)
            ? "scale_word"
            : "unit";
      return no(
        kind,
        `the amount ${a.num} ${a.scale} ${a.currency ?? ""} is not in its fact`.replace(/ +/g, " "),
      );
    }
  }
  // A weight belongs to its number: 50 kg is not 50 ton, also when the fact holds both words.
  for (const a of said.amounts) {
    if (a.weight === "" || shared.numbers.has(a.num)) continue;
    if (a.value !== null && shared.values.has(a.value)) continue;
    if (!held.amounts.some((b) => b.weight === a.weight && standsFor(a, held).includes(b))) {
      return no("unit", `the number ${a.num} has the weight "${a.weight}" and its fact does not`);
    }
  }
  // A number whose fact writes a scale word must carry it: "2 bin kişi" is not "2 kişi".
  for (const a of said.amounts) {
    if (a.year || shared.numbers.has(a.num)) continue;
    if (a.value !== null && shared.values.has(a.value)) continue;
    const sameNum = held.amounts.filter((b) => b.num === a.num);
    if (sameNum.length > 0 && !sameNum.some((b) => b.scale === a.scale || twin(a, b))) {
      return no(
        "scale_word",
        `the number ${a.num} has a scale word in its fact the sentence dropped`,
      );
    }
  }
  // Task A20r: in another language the hedge words and the word beside a number cannot be compared. Whether the
  // number is hedged at all can: "yaklaşık 5" needs "about 5", and a bare "5" needs a bare 5.
  if (translated) {
    const hedged = hedgedNumbers(fact.statement);
    const mine = hedgedNumbers(sentence);
    for (const a of said.amounts) {
      if (a.year || shared.numbers.has(a.num)) continue;
      if (a.value !== null && shared.values.has(a.value)) continue;
      const same = standsFor(a, held);
      if (same.length === 0) continue;
      const theirs = new Set(same.flatMap((b) => [...(hedged.get(b.num) ?? [false])]));
      const ours = [...(mine.get(a.num) ?? [false])];
      if (!ours.some((h) => theirs.has(h))) {
        return no(
          "hedge",
          ours.includes(true)
            ? `the number ${a.num} has a hedge its fact (another language) does not have`
            : `the number ${a.num} is hedged in its fact (another language) and the sentence dropped it`,
        );
      }
    }
  }
  // A hedge on a number belongs to it: the sentence and the fact carry the same hedges.
  for (const a of translated ? [] : said.amounts) {
    if (a.year || shared.numbers.has(a.num)) continue;
    if (a.value !== null && shared.values.has(a.value)) continue;
    const same = standsFor(a, held);
    if (same.length > 0 && !same.some((b) => b.hedge === a.hedge)) {
      const f = same[0]?.hedge ?? "";
      return no(
        "hedge",
        a.hedge === ""
          ? `the number ${a.num} has a hedge in its fact (${f}) and the sentence dropped it`
          : `the number ${a.num} has a hedge (${a.hedge}) the fact does not have`,
      );
    }
    // The word next to the number belongs to it too: "5 milyon TL gelir" is not "5 milyon TL yatırım".
    for (const w of a.near) {
      if (same.length > 0 && !same.some((b) => b.near.some((x) => sameStem(x, w)))) {
        return no("near_word", `the word "${w}" next to ${a.num} is not next to it in its fact`);
      }
    }
  }
  for (const u of said.units) {
    if (held.units.has(u)) continue;
    // A scale word is also said by its value: "3 milyon" for "3.000.000" (checked above).
    const said3 = said.amounts.filter((a) => a.scale === u);
    if (said3.length > 0 && said3.every((a) => held.amounts.some((b) => twin(a, b)))) continue;
    return no("unit", `the word "${u}" is not in its fact`);
  }
  // A number word with no value (an ordinal, "dörtte", "yarım") is in the fact as that word. One
  // with a value was read as digits above.
  for (const w of said.wordNumbers) {
    if (w.value !== null) continue;
    if (w.multi ? held.runKeys.has(w.key) : w.roots.every((r) => held.numberWords.has(r))) continue;
    return no("number_word", `the number word "${w.key}" is not in its fact`);
  }
  // A proper name is a capital-letter word of the sentence. The fact must write it with a capital
  // too: "Enerji" is not the fact's "enerji". The first word of the sentence is not excused.
  for (const [key, shown] of said.caps) {
    const month = monthNo(key);
    if (month !== null && said.monthTimes.has(month) && held.months.has(month)) continue;
    if (!held.caps.has(key))
      return no("other", `the name "${shown}" is not in its fact (as a name)`);
  }
  // Task A20r: in another language the denied verbs cannot be compared; that the text denies can. A Turkish denial
  // ("değil", "yok", "-madı", "-sız") needs an English one in its fact ("not", "no", "never", "without"), and back.
  if (translated) {
    const factDenies = hasDenial(negationOf(fact.statement)) || ENGLISH_DENIAL.test(fact.statement);
    if (hasDenial(saidNeg) !== factDenies) {
      return no(
        "other",
        factDenies
          ? "its fact (another language) denies and the sentence does not: a turned-around denial"
          : "the sentence denies and its fact (another language) does not: a turned-around denial",
      );
    }
    return null;
  }
  // A denial in one is in the other, and it sits on the same verbs.
  const factNeg = negationOf(fact.statement);
  for (const root of saidNeg.roots) {
    if (!factNeg.roots.has(root))
      return no("other", `"${root}" is in the sentence and not in its fact`);
  }
  for (const root of factNeg.roots) {
    if (!saidNeg.roots.has(root))
      return no("other", `"${root}" is in its fact and the sentence dropped it`);
  }
  if (saidNeg.stems.join(",") !== factNeg.stems.join(",")) {
    return no(
      "other",
      factNeg.stems.length === 0
        ? "the sentence has a denied verb and its fact has none"
        : saidNeg.stems.length === 0
          ? "its fact has a denied verb and the sentence has none"
          : `the denied verbs differ: ${saidNeg.stems.join(", ")} against ${factNeg.stems.join(", ")}`,
    );
  }
  if (saidNeg.neNe !== factNeg.neNe)
    return no("other", `"ne ... ne" is in only one of the sentence and its fact`);
  return null;
}

/** Why a Known sentence fails the code checks, or null when it passes. */
export function sentenceMismatch(s: Sentence): Problem | null {
  const sentence = s.sentence.trim();
  if (sentence === "") return no("other", "the sentence is empty");
  if (s.facts.length === 0) return no("other", "it names no fact");
  const counting = s.count !== undefined || s.sum !== undefined;
  if (!counting && s.facts.length !== 1) {
    return no(
      "other",
      `it names ${s.facts.length} facts and does not count them: a sentence names one fact`,
    );
  }
  const held = s.facts.map(holdFact);
  let shared: Shared = { numbers: new Set(), values: new Set() };

  if (s.count !== undefined) {
    if (!Number.isInteger(s.count) || s.count < 1)
      return no("sum", `its count ${s.count} is not a count`);
    if (s.count !== s.facts.length) {
      return no("sum", `it says ${s.count} but code counts ${s.facts.length} facts it names`);
    }
    shared.numbers.add(String(s.count));
  }
  if (s.sum !== undefined) {
    const out = sumProblem(s, held);
    if (typeof out === "string") return no("sum", out);
    shared = {
      numbers: new Set([...shared.numbers, ...out.numbers]),
      values: new Set([...shared.values, ...out.values]),
    };
  }
  const dates = readDates(sentence, true);
  const said = hold(dates);
  if (s.count !== undefined && !said.numbers.has(String(s.count))) {
    return no("sum", "the sentence does not state its count");
  }
  const saidNeg = negationOf(sentence);
  // Each fact the sentence names must hold all of it, except the count, the total and the parts.
  for (const [i, fact] of s.facts.entries()) {
    const found = againstFact(
      said,
      saidNeg,
      fact,
      held[i] as Held,
      shared,
      s.translated === true,
      sentence,
    );
    if (found)
      return counting && s.facts.length > 1
        ? { ...found, why: `${found.why} (in fact ${i + 1} of ${s.facts.length})` }
        : found;
  }
  return null;
}

/** Why a Known sentence fails the code checks, or null when it passes. */
export const sentenceProblem = (s: Sentence): string | null => sentenceMismatch(s)?.why ?? null;
