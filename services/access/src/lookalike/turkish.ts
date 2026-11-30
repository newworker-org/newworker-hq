// Turkish endings after a changed name (task B1b). "Örnek'in" must become "Örnek Lale A.Ş.'nin", not
// "Örnek Lale A.Ş.'un". The ending of the old name is read as a chain of parts (plural, "his/her",
// one case), and each part is written again for the new name by vowel harmony. Pure.
//
// What it knows (call): plural lar/ler, "his" (si), and the cases genitive (nin), dative (ye),
// locative (de), ablative (den), accusative (yi) and "with" (yle). An ending it cannot read as such a
// chain is not guessed at: the caller keeps it and counts it.

import { flat } from "./flat.js";

const VOWELS = "aeıioöuüâîû";
const VOICELESS = "fstkhpçş";
const BACK = "aıou";

/** The last vowel of a name, as it is said ("A.Ş." is said "a-şe"). */
function lastVowel(name: string): string {
  if (/A\.?Ş\.?$/u.test(name.trim())) return "e";
  const letters = [...name.trim().toLocaleLowerCase("tr")].filter((c) => /\p{L}/u.test(c));
  for (let i = letters.length - 1; i >= 0; i--) {
    if (VOWELS.includes(letters[i] as string)) return letters[i] as string;
  }
  return "a";
}

function endsInVowel(name: string): boolean {
  if (/A\.?Ş\.?$/u.test(name.trim())) return true;
  const letters = [...name.trim().toLocaleLowerCase("tr")].filter((c) => /\p{L}/u.test(c));
  return VOWELS.includes(letters.at(-1) ?? "");
}

function voiceless(name: string): boolean {
  if (/A\.?Ş\.?$/u.test(name.trim())) return false;
  const letters = [...name.trim().toLocaleLowerCase("tr")].filter((c) => /\p{L}/u.test(c));
  return VOICELESS.includes(letters.at(-1) ?? "");
}

const twoWay = (v: string): "a" | "e" => (BACK.includes(v) || v === "â" || v === "û" ? "a" : "e");
function fourWay(v: string): string {
  if ("aı".includes(v) || v === "â") return "ı";
  if ("ei".includes(v) || v === "î") return "i";
  if ("ou".includes(v) || v === "û") return "u";
  return "ü";
}

type Part = "pl" | "poss" | "gen" | "dat" | "loc" | "abl" | "acc" | "ins";

// The folded letters: ı became i and ü became u, so the patterns are written for i, u, a, e only.
const CASES: [Part, RegExp][] = [
  ["gen", /^n?[iu]n$/],
  ["abl", /^n?[dt][ae]n$/],
  ["loc", /^n?[dt][ae]$/],
  ["ins", /^y?l[ae]$/],
  ["dat", /^[yn]?[ae]$/],
  ["acc", /^[yn]?[iu]$/],
];

/** The parts of an ending as written (the letters after the apostrophe), or null when not understood. */
export function partsOf(ending: string): Part[] | null {
  let rest = flat(ending);
  const parts: Part[] = [];
  const pl = /^l[ae]r/.exec(rest);
  if (pl) {
    parts.push("pl");
    rest = rest.slice(pl[0].length);
  }
  const poss = /^s[iu](?=[ndy]|$)/.exec(rest);
  if (poss) {
    parts.push("poss");
    rest = rest.slice(poss[0].length);
  }
  if (rest !== "") {
    const hit = CASES.find(([, re]) => re.test(rest));
    if (!hit) return null;
    parts.push(hit[0]);
  }
  return parts.length > 0 ? parts : null;
}

/** The ending for the new name, written for its sound. Null: the old ending was not understood. */
export function inflect(newName: string, oldEnding: string): string | null {
  const parts = partsOf(oldEnding);
  if (!parts) return null;
  let vowel = lastVowel(newName);
  let vowelEnd = endsInVowel(newName);
  let soft = voiceless(newName);
  let out = "";
  let previous: Part | null = null;
  const add = (s: string) => {
    out += s;
    const v = [...s].reverse().find((c) => VOWELS.includes(c));
    if (v) vowel = v;
    vowelEnd = VOWELS.includes(s.at(-1) as string);
    soft = VOICELESS.includes(s.at(-1) as string);
  };
  for (const p of parts) {
    const a = twoWay(vowel);
    const i4 = fourWay(vowel);
    const buffer = previous === "poss" ? "n" : "y"; // sine, sinde: n after "his"; ye, yi: y after a vowel
    const needsBuffer = vowelEnd;
    switch (p) {
      case "pl":
        add(`l${a}r`);
        break;
      case "poss":
        add(vowelEnd ? `s${i4}` : i4);
        break;
      case "gen":
        add(needsBuffer ? `n${i4}n` : `${i4}n`);
        break;
      case "dat":
        add(needsBuffer ? `${buffer}${a}` : a);
        break;
      case "loc":
        add(`${previous === "poss" ? "n" : ""}${soft && previous !== "poss" ? "t" : "d"}${a}`);
        break;
      case "abl":
        add(`${previous === "poss" ? "n" : ""}${soft && previous !== "poss" ? "t" : "d"}${a}n`);
        break;
      case "acc":
        add(needsBuffer ? `${buffer}${i4}` : i4);
        break;
      case "ins":
        add(needsBuffer ? `yl${a}` : `l${a}`);
        break;
    }
    previous = p;
  }
  return out;
}
