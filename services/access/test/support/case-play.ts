// The made-up run that goes all the way: its pages, and what the three models answer, turn by turn. Every name is invented.

import type { SourcesFile } from "../../src/customer/forms.js";
import { json } from "../customer/sample.js";
import { does, page, SITE, type Turn } from "./case-world.js";

export const ZAM = "https://ornek-dergi.example/zam";

export const HOME = page(`${SITE}/`, {
  title: "Örnek Ambalaj",
  text: "Örnek Holding çatısı altında cam kavanoz üretiyoruz. Bursa ve İzmir'de iki tesisimiz var.",
  links: [{ words: "Basın", address: `${SITE}/basin` }],
});
export const PRESS = page(`${SITE}/basin`, {
  ...{ title: "Fiyatlar", date: "2026-12-02" },
  text: "Örnek Ambalaj, 1 Aralık itibarıyla fiyatlarını yüzde 12 artırdı.",
});
export const NEWS = page(ZAM, {
  title: "Dergi",
  text: "Örnek Ambalaj'ın üç tesisi olduğu söyleniyor.",
});
/** The example's list of sites, and the brand's own site on it. */
export function siteList(): SourcesFile {
  const file = json("sources.json") as SourcesFile;
  const line = {
    ...file.sources[0],
    host: "ornek-ambalaj.example",
  } as (typeof file.sources)[number];
  return { ...file, sources: [...file.sources, line] };
}

// ---------- what the models do ----------
export const open = (address: string) => does("open", { address });
export const hand = (input: object) => does("hand_in", input);
export const OWNER = {
  ...{ key: "a", question: "owner", mark: "sourced", page: 1, value: "Örnek Holding" },
  ...{ text: "Cam kavanoz üretiyor.", quote: "Örnek Holding çatısı altında cam kavanoz" },
};
export const QUICK_WORK = {
  claims: [
    OWNER,
    {
      ...{ key: "b", question: "changed", mark: "sourced", page: 2, event: "price_rise" },
      ...{ happened_on: "2026-12-01", text: "Zam yaptı.", quote: "fiyatlarını yüzde 12 artırdı" },
    },
    {
      ...{
        key: "c",
        question: "buyer",
        mark: "unknown",
        looked_at: [1],
        searched: ["satış müdürü"],
      },
      text: "Satışı kimin yürüttüğü bulunamadı.",
    },
    {
      ...{ key: "d", question: "trouble", mark: "sourced", absent: true, value: "no" },
      ...{ text: "Bu sayfada iflas kaydı yok.", looked_at: [2] },
    },
  ],
  signals: [
    { signal: "steady", answer: "full", claims: ["d"], why: "Evet: kayıt yok." },
    { signal: "recent_change", answer: "full", claims: ["b"], why: "Evet: zam yaptı." },
  ],
  stops: [{ rule: "bankrupt", answer: "no", claims: ["d"], why: "Hayır: kayıt yok." }],
  done: true,
};
export const QUICK = [open(`${SITE}`), open("/basin"), hand(QUICK_WORK)];
export const plants = (key: string, page: number, quote: string) => ({
  ...{ key, question: "second_plant", mark: "sourced", page, quote, value: "2" },
  text: "Birden fazla tesisi var.",
});
export const PLANT = { signal: "backup_plant", answer: "full", why: "Evet: iki tesis." };
export const GATHER = [
  does("search", { words: ["örnek ambalaj tesis"], where: "our_sites" }),
  open(ZAM),
  hand({
    claims: [
      plants("e", 3, "üç tesisi olduğu söyleniyor"),
      {
        ...{ key: "g", question: "owner", mark: "guess", text: "Kavanozu kendisi yapıyor." },
        basis: "Sitesinde öyle duruyor.",
      },
    ],
    ties: [{ from: "g", to: 1, kind: "rests_on" }],
    signals: [{ ...PLANT, claims: ["e"] }],
    done: true,
  }),
];
export const says = (verdict: string, ...numbers: number[]) =>
  numbers.map((claim) => ({ claim, verdict, saw: "Sayfada böyle." }));
export const CHECK = [
  ...[open(`${SITE}/`), open(`${SITE}/basin`), open(ZAM)],
  hand({ checks: [...says("holds", 1, 2, 4), ...says("does_not_hold", 5)], done: true }),
  // The conclusion has a talk of its own, once what it rests on was seen.
  hand({ checks: says("holds", 6), done: true }),
];
export const REPAIR = [
  hand({
    claims: [plants("h", 1, "Bursa ve İzmir'de iki tesisimiz var")],
    signals: [{ ...PLANT, claims: ["h"] }],
    done: true,
  }),
];
export const RECHECK = [open(`${SITE}/`), hand({ checks: says("holds", 7), done: true })];
export const WRITE = [
  hand({
    lines: [
      {
        ...{ about: "idea", text: "Teslim süresini konuşun.", because: "Fiyat arttı." },
        ...{ claims: [2], profile: ["price-first"] },
      },
      {
        ...{ about: "first_words", text: "Yeni fiyatlarınızı gördük." },
        ...{ because: "Zam taze.", claims: [2] },
      },
    ],
    done: true,
  }),
];
/** The checker on the writer's lines: the second one says more than its claim does. */
export const READ = [
  hand({ checks: [...says("holds", 8), ...says("does_not_hold", 9)], done: true }),
];
const TO_THE_LINES = [...QUICK, ...GATHER, ...CHECK, ...REPAIR, ...RECHECK, ...WRITE];
export const ALL: Turn[] = [...TO_THE_LINES, ...READ];
export const FOUND = [
  ...["1 owner sourced holds", "2 changed sourced holds", "3 buyer unknown "],
  ...["4 trouble sourced holds", "5 second_plant sourced does_not_hold", "6 owner guess holds"],
  "7 second_plant sourced holds",
];
export const LINES = ["8 reading_idea guess holds", "9 reading_first_words guess does_not_hold"];
