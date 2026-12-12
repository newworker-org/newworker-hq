// Alt gruplar (S6.1): invented replies of GET subgroups and GET subgroups/:code, with Örnek names only. Used by the
// tests and by the pictures (e2e/subgroups-walk.ts).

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

/** The nth Örnek subgroup: fewer signs further down, a legal form on some, one made by hand. */
export function subgroupOf(n: number, signs?: number): SubgroupItem {
  const form = FORMS[n % FORMS.length] ?? null;
  const word = WORDS[n % WORDS.length] ?? "Örnek";
  const name = `Örnek ${word} ${n + 1}${form ? ` ${form}` : ""}`;
  return {
    id: id(n),
    name,
    kind: "org",
    signs: signs ?? Math.max(2, 40 - Math.floor(n / 3)),
    by_hand: n === 4,
    keyed: n === 6,
    form,
    at: new Date(Date.UTC(2026, 2, 1, 0, n)).toISOString(),
  };
}

/** One section's read with this many subgroups and candidates. */
export function sectionSample(code: string, subgroups: number, candidates = 40): SectionSubgroups {
  const shown = Math.min(candidates, 100);
  return {
    code,
    line: 2,
    subgroups: Array.from({ length: subgroups }, (_, i) => subgroupOf(i)),
    candidates: {
      total: candidates,
      items: Array.from({ length: shown }, (_, i) => ({
        ...subgroupOf(1000 + i, i < shown / 2 ? 1 : 0),
        name: `Örnek Aday ${i + 1}`,
        form: null,
        by_hand: false,
        keyed: false,
      })),
    },
  };
}

/** The counts read: this many subgroups in B, a few in the others. */
export function countsSample(
  subgroups: number,
  line = { value: 2, house: 2, own: false },
): SubgroupCounts {
  return {
    line,
    sections: ["I", "B", "D", "N", "P", "Y", "H", "F"].map((code, i) => ({
      code,
      subgroups: code === "B" ? subgroups : 20 + i,
      candidates: code === "B" ? 40 : i * 3,
    })),
  };
}
