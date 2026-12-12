// Alt gruplar (S6.1): invented replies of GET subgroups and GET subgroups/:code, with Örnek names only. Used by the
// tests and by the pictures (e2e/subgroups-walk.ts).
//
// The replies agree with each other at any line, as the server's do: each section holds a fixed set of things, each
// with its facts and links, and a thing is a subgroup when its signs reach the line, or it was made by hand, or it
// has a hard key. Raising the line moves exactly the things under it to the candidates.

import type { SectionSubgroups, SubgroupCounts, SubgroupItem } from "../api/subgroups.js";

const id = (n: number) => `00000000-0000-4000-8000-${(0x5000 + n).toString(16).padStart(12, "0")}`;

const WORDS = [
  "Kervan",
  "Liman",
  "Çay",
  "Lojistik",
  "Gıda",
  "Tekstil",
  "Enerji",
  "Yazılım",
  "Danışmanlık",
  "İnşaat",
];
const FORMS = [null, "A.Ş.", "Ltd.", null, null] as const;
/** Pazar's first three: a person-made one, and one name with two legal forms (the doubt "Aynı mı?" is for). */
const FIRST = ["Örnek Kervan", "Örnek Liman A.Ş.", "Örnek Liman Ltd."];
/** Candidates' names: the kinds of things a company's files name once. */
const CANDIDATES = [
  "Örnek Battaniye 138",
  "Örnek Oğuz Denizci",
  "Örnek Depo Kartal",
  "Örnek Forklift 7",
  "Örnek Ayşe Kaya",
  "Örnek Gümrük Müşaviri",
  "Örnek Kargo Hattı Ege",
  "Örnek Fatura Sistemi",
  "Örnek Soğuk Oda 2",
  "Örnek Tedarikçi Marmara",
  "Örnek Çadır Bezi 40",
  "Örnek Mehmet Arslan",
  "Örnek Kantar Yazılımı",
  "Örnek Liman Sözleşmesi",
  "Örnek Palet 120",
  "Örnek Zeynep Doğan",
  "Örnek Sigorta Poliçesi",
  "Örnek Rampa 3",
  "Örnek Nakliye Ortağı",
  "Örnek Ambalaj Bandı",
];

/** A thing with its facts and links. */
function item(
  n: number,
  name: string,
  facts: number,
  links: number,
  more: Partial<SubgroupItem> = {},
): SubgroupItem {
  return {
    id: id(n),
    name,
    kind: "org",
    signs: facts + links,
    facts,
    links,
    by_hand: false,
    keyed: false,
    form: FORMS.find((f) => f !== null && name.endsWith(` ${f}`)) ?? null,
    at: new Date(Date.UTC(2026, 2, 1, 0, n % 60, Math.floor(n / 60))).toISOString(),
    ...more,
  };
}

/**
 * The nth thing that is a subgroup at the line 2. In Pazar with 12 or fewer, the first three are strong and the rest
 * have exactly 2 signs; in a long list, signs fall slowly down to 2.
 */
export function subgroupOf(n: number, total = 12): SubgroupItem {
  const strong = n < 3;
  const signs = strong ? 40 - n : total <= 12 ? 2 : Math.max(2, 40 - Math.floor(n / 3));
  const links = signs === 2 ? (n % 2 === 0 ? 1 : 0) : Math.min(signs, 2 + (n % 5));
  const word = WORDS[n % WORDS.length] ?? "Örnek";
  const form = FORMS[n % FORMS.length] ?? null;
  const name = n < 3 ? (FIRST[n] as string) : `Örnek ${word} ${n + 1}${form ? ` ${form}` : ""}`;
  return item(n, name, signs - links, links, { by_hand: n === 0, keyed: n === 1 });
}

/** The nth candidate at the line 2: one sign, or none. */
export function candidateOf(n: number): SubgroupItem {
  const base = CANDIDATES[n % CANDIDATES.length] as string;
  const name = n < CANDIDATES.length ? base : `${base} (${Math.floor(n / CANDIDATES.length) + 1})`;
  const signs = n % 4 === 3 ? 0 : 1;
  return item(1000 + n, name, n % 2 === 0 ? signs : 0, n % 2 === 0 ? 0 : signs);
}

/** Every thing of a section: Pazar (B) as asked, the others a fixed mix. */
function thingsOf(code: string, subgroups: number, candidates: number): SubgroupItem[] {
  const pos = "IBDNPYHF".indexOf(code);
  if (code !== "B") {
    // 20 + pos subgroups at the line 2, every fourth with exactly 2 signs; 3 × pos candidates.
    const subs = Array.from({ length: 20 + pos }, (_, i) =>
      item(
        2000 + pos * 100 + i,
        `Örnek ${WORDS[i % WORDS.length]} ${code}${i + 1}`,
        i % 4 === 3 ? 1 : 8,
        1,
      ),
    );
    const cands = Array.from({ length: pos * 3 }, (_, i) => candidateOf(40 + pos * 3 + i));
    return [...subs, ...cands];
  }
  return [
    ...Array.from({ length: subgroups }, (_, i) => subgroupOf(i, subgroups)),
    ...Array.from({ length: candidates }, (_, i) => candidateOf(i)),
  ];
}

const isSubgroup = (t: SubgroupItem, line: number) => t.by_hand || t.keyed || t.signs >= line;
const bySigns = (a: SubgroupItem, b: SubgroupItem) =>
  b.signs - a.signs || a.name.localeCompare(b.name, "tr") || a.id.localeCompare(b.id);

/** A section's read: these things, split at the line, as the server splits them. */
export function readOf(code: string, things: readonly SubgroupItem[], line = 2): SectionSubgroups {
  const subs = things.filter((t) => isSubgroup(t, line)).sort(bySigns);
  const cands = things.filter((t) => !isSubgroup(t, line)).sort(bySigns);
  return {
    code,
    line,
    subgroups: subs,
    candidates: { total: cands.length, items: cands.slice(0, 100) },
  };
}

/** One section's read with this many subgroups and candidates at the line 2, read at `line`. */
export function sectionSample(
  code: string,
  subgroups: number,
  candidates = 40,
  line = 2,
): SectionSubgroups {
  return readOf(code, thingsOf(code, subgroups, candidates), line);
}

/** The counts read at the line, from the same things as sectionSample. */
export function countsSample(
  subgroups: number,
  line: { value: number; house: number; own: boolean } = { value: 2, house: 2, own: false },
  /** Pazar's things when they changed (a merge, a candidate made a subgroup). */
  pazar?: readonly SubgroupItem[],
): SubgroupCounts {
  return {
    line,
    sections: ["I", "B", "D", "N", "P", "Y", "H", "F"].map((code) => {
      const things = code === "B" && pazar ? pazar : thingsOf(code, subgroups, 40);
      const read = readOf(code, things, line.value);
      return { code, subgroups: read.subgroups.length, candidates: read.candidates.total };
    }),
  };
}

/** Pazar's things, for a walk that changes them. */
export const pazarThings = (subgroups: number, candidates = 40) =>
  thingsOf("B", subgroups, candidates);
