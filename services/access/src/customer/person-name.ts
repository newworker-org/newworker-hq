// Finds a person's name in running text and in addresses, however it is written: large or small letters, with or without
// Turkish marks, with an ending ("Örnek Kişi'nin", "Örnek Kişiyle"), or as one word in an e-mail or an account
// ("@ornekkisi"). For an erase, and to keep names out of what the writer says. When in doubt it takes too much: another
// person whose name begins the same is found too. What a person is reached by, an e-mail, an account or a number, is
// looked for like a name. Pure.

import { nameWords } from "../work/name-fold.js";
import { endsAs } from "./ending.js";

/** Letters that stand for each other when a name is typed without care. */
const ALIKE = ["cçCÇ", "gğGĞ", "iıİI", "oöOÖ", "sşSŞ", "uüûUÜÛ", "aâAÂ"];
const letter = (l: string) =>
  `[${ALIKE.find((a) => a.includes(l)) ?? l.toLowerCase() + l.toUpperCase()}]`;
/** The words of a name, each as the pattern of its letters. */
const patterns = (name: string) =>
  (name.normalize("NFC").match(/[\p{L}\p{N}]+/gu) ?? []).map((w) => [...w].map(letter).join(""));

const NOWHERE = /(?!)/gu;
const BEGINS = "(?<![\\p{L}\\p{N}])";
const GAP = "[^\\p{L}\\p{N}]";

/** An e-mail, or an account with its @. A dot at its end is the sentence's. */
const MAIL = /[\p{L}\p{N}._%+-]*@[\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+)*/gu;
const NUMBER = /\+?\(?\d[\d ().-]{8,}\d/g;
const digitsOf = (text: string) => text.replace(/\D/g, "");
/** A number to call has ten digits, and up to three more for the country. */
const isNumber = (text: string) =>
  /^[+\d ().-]+$/.test(text) && digitsOf(text).length >= 10 && digitsOf(text).length <= 13;

/** What a person is reached by, as it stands in the text: an e-mail, an account, a number. */
export const contactsIn = (text: string): string[] => [
  ...(text.normalize("NFC").match(MAIL) ?? []),
  ...(text.match(NUMBER) ?? []).filter(isNumber),
];

/** How the words of a job begin, in plain letters. A value made of them mostly is a title, and names nobody. */
const JOB =
  /^(mudur|direktor|baskan|kurul|kurucu|yonetici|yonetim|genel|bolge|marka|pazarlama|satis|iletisim|kaynak|sorumlu|uzman|temsilci|koordinator|ortak|sahib|marketing|sales|brand|manager|director|officer|founder|chief|president|board|chair|head|ceo|cmo|cfo|coo)/;
/**
 * The names in the value of a claim about a person, without what stands beside them ("Örnek Kişi, Satış Müdürü"). A
 * question that asks for the name has it in any form. Another one, such as whom to call first, may give it too: then two
 * to four words with large first letters are a name, unless they are a job.
 */
export function namesIn(value: string, asked: boolean): string[] {
  const isName = (part: string) => {
    const words = part.split(/\s+/);
    const jobs = nameWords(part).filter((w) => JOB.test(w)).length;
    return (
      words.length >= 2 &&
      words.length <= 4 &&
      words.every((w) => /^\p{Lu}[\p{L}.'’-]*$/u.test(w)) &&
      jobs <= words.length / 2
    );
  };
  const found = value
    .normalize("NFC")
    .split(/[,;:/()|]|\s[-–]\s/)
    .map((part) => part.trim())
    .filter(isName);
  return found.length === 0 && asked ? [value] : found;
}

/** A number in any of its forms: "0532 000 11 22", "+90 (532) 000-11-22". */
const asNumber = (number: string) =>
  `(?<!\\d)(?:\\+?\\d{1,3}[ ().-]*)?\\(?${[...digitsOf(number).slice(-10)].join("[ ().-]*")}(?!\\d)`;
/** A name of so many letters is hardly another word by chance when its words stand together. */
const ONE_WORD = 6;

/** The name in running text, with the ending that hangs on it. */
function inText(name: string): RegExp {
  if (isNumber(name)) return new RegExp(asNumber(name), "gu");
  const words = patterns(name);
  if (words.length === 0) return NOWHERE;
  // An e-mail or an account is itself or nothing: "satis@" is not in "yurtdisi-satis@".
  if (name.includes("@"))
    return new RegExp(
      `(?<![\\p{L}\\p{N}._%+-])${name.startsWith("@") ? "@" : ""}${words.join(`${GAP}+`)}(?![.-]?[\\p{L}\\p{N}_])`,
      "gu",
    );
  const together = (name.match(/[\p{L}\p{N}]/gu) ?? []).length >= ONE_WORD;
  return new RegExp(`${BEGINS}${words.join(GAP + (together ? "*" : "+"))}\\p{L}*`, "gu");
}
/** In an address its words may stand together, and other words around them. */
function inAddress(name: string): RegExp {
  if (isNumber(name)) return new RegExp(asNumber(name), "gu");
  const words = patterns(name);
  return words.length === 0 ? NOWHERE : new RegExp(words.join(`${GAP}*`), "gu");
}

/** The text without the name, and without an e-mail or an account that carries it. "[…]" stands where it stood. */
export function blankName(text: string, name: string): string {
  const before = text.normalize("NFC");
  const isContact = name.includes("@") || isNumber(name);
  const after = before
    .replace(MAIL, (mail) => (!isContact && inAddress(name).test(mail) ? "[…]" : mail))
    .replace(inText(name), "[…]");
  return after === before ? text : after;
}
export const hasName = (text: string, name: string): boolean => blankName(text, name) !== text;

const decoded = (part: string) => {
  const plain = part.replaceAll("+", " ");
  try {
    return decodeURIComponent(plain).normalize("NFC");
  } catch {
    return plain;
  }
};

const WEB = /(?:https?:\/\/|www\.)\S+/gu;
/** From this many letters on, a word of the name is found also inside a word of an address: "oornekci@". */
const INSIDE = 5;

/**
 * Whether a word of the name stands in the text by itself or with an ending. "name": with a large first letter, or in an
 * e-mail, an account or a page's address. "word": with a small one. Many names are plain words too, so nothing is blanked
 * for it: a person looks. A word that "except" has too, the name of the company, is no sign.
 */
export function partOf(text: string, name: string, except = ""): "name" | "word" | null {
  const common = nameWords(except);
  const parts = nameWords(name).filter((w) => w.length > 2 && !common.includes(w));
  const all = text.normalize("NFC");
  const inWeb = [...(all.match(WEB) ?? []), ...(all.match(MAIL) ?? [])]
    .flatMap((a) => nameWords(decoded(a)))
    .some((w) => parts.some((p) => endsAs(p, w) || (p.length >= INSIDE && w.includes(p))));
  if (inWeb) return "name";
  const found = (
    all
      .replace(WEB, " ")
      .replace(MAIL, " ")
      .match(/[\p{L}\p{N}]+/gu) ?? []
  ).filter((w) => parts.some((p) => endsAs(p, nameWords(w)[0] ?? "")));
  if (found.length === 0) return null;
  return found.some((w) => /^\p{Lu}/u.test(w)) ? "name" : "word";
}

/**
 * The words of a name that partOf leaves out: those the company's name has too, and those of one or two letters. Too much
 * else reads the same, so nobody looks for them unasked. But a person has to be told where they stand. Null when no word
 * was left out. Counted are a large first letter, an e-mail, an account and a page's address. Not counted are the
 * company's whole name, when it has more than one word, and the name of a site.
 */
export function leftOut(name: string, company: string) {
  const common = nameWords(company);
  const own = nameWords(name).filter((w) => w.length > 2 && common.includes(w));
  const short = nameWords(name).filter((w) => w.length <= 2);
  if (own.length + short.length === 0) return null;
  const is = (word: string) => short.includes(word) || own.some((w) => endsAs(w, word));
  const isInside = (word: string) => own.some((w) => w.length >= INSIDE && word.includes(w));
  const less = (text: string, whole: (name: string) => RegExp) =>
    common.length > 1 ? text.replace(whole(company), " ") : text;
  const standsIn = (text: string): boolean => {
    const all = text.normalize("NFC");
    const inWeb = [
      ...(all.match(WEB) ?? []).map((a) => a.replace(/^(?:https?:\/\/)?[^/?#]*/u, "")),
      ...(all.replace(WEB, " ").match(MAIL) ?? []).map((m) => m.replace(/(?<=.)@.*$/u, "")),
    ].flatMap((a) => nameWords(less(decoded(a), inAddress)));
    const words = less(all.replace(WEB, " ").replace(MAIL, " "), inText).match(/[\p{L}\p{N}]+/gu);
    return (
      inWeb.some((w) => is(w) || isInside(w)) ||
      (words ?? []).some((w) => /^\p{Lu}/u.test(w) && is(nameWords(w)[0] ?? ""))
    );
  };
  return { own: own.length > 0, short: short.length > 0, standsIn };
}

/** The address without what names the person: the site alone, or no site at all when its own name is theirs. */
export function blankAddress(address: string, name: string): string {
  const url = URL.parse(address);
  if (!url) return address;
  if (inAddress(name).test(decoded(url.host))) return "https://erased.invalid/";
  const rest = decoded(url.pathname + url.search + url.hash);
  return inAddress(name).test(rest) ? `${url.protocol}//${url.host}/` : address;
}
