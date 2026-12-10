// The maker of invented companies. No model calls, no database. The same seed gives the same bytes.
//
// Steps: build the truth sheet, plant the cases, write the files, write the answer key.
// Facet keys are the ones in page 0, part (b): calisan_sayisi, fiyat, urunleri, ciro, adres, yonetici.
// Two more are made here for chain cases: uretim_yeri (where a thing is made).

import { hashSeed, Rng } from "./rng.js";
import { CASE_KINDS, type CaseKind, type Shape } from "./shape.js";
import {
  ask,
  dateLine,
  FIRM_WORDS,
  FIRST_NAMES,
  fillers,
  joinList,
  LAST_NAMES,
  type Lang,
  mergeLine,
  money,
  num,
  PLACES,
  retiredLine,
  roughScan,
  say,
  TEMPLATES,
  type Template,
  title,
  unmergeLine,
  weak,
  wrap,
} from "./text.js";

export type Value =
  | { kind: "count"; n: number; unit: string }
  | { kind: "money"; n: number; cur: string }
  | { kind: "text"; s: string }
  | { kind: "list"; items: string[] }
  | { kind: "range"; lo: number; hi: number; unit: string };

export interface Period {
  from: string;
  to: string | null;
}

export interface TruthRow {
  id: string;
  thing: string;
  thing_kind: string;
  facet: string;
  value: Value;
  period: Period | null;
  status: "is" | "hedge" | "told" | "retired";
  retired_item?: string;
  files: string[];
}

export interface PlantedCase {
  id: string;
  kind: CaseKind;
  thing: string;
  facet: string;
  files: string[];
  // The true value. Null when the files disagree and nothing is true.
  true_value: Value | null;
  // What each file says, true or not.
  observed: { file: string; value: Value; note: string }[];
  note: string;
}

export type QuestionKind = "lookup" | "count" | "across" | "over_time" | "refusal";
export interface Question {
  id: string;
  kind: QuestionKind;
  lang: Lang;
  text: string;
  answer: string;
  answer_kind: "value" | "count" | "list" | "yes_no" | "disagree" | "refusal";
  // For a disagree answer: what the files say.
  values?: string[];
  files: string[];
  case: string | null;
}

export interface FileInfo {
  path: string;
  kind: "md" | "txt" | "csv";
  scan: boolean;
  lang: Lang;
  template: string;
  date: string | null;
}

export interface Key {
  version: 1;
  shape: string;
  seed: number;
  company: { name: string; base: string; sector: string; city: string };
  truth: {
    people: { name: string; role: string }[];
    products: string[];
    sites: string[];
    plants: string[];
    departments: string[];
    customers: string[];
    deals: { id: string; customer: string; amount: number; date: string; file: string }[];
    rows: TruthRow[];
  };
  files: FileInfo[];
  cases: PlantedCase[];
  questions: Question[];
}

export interface Made {
  files: { path: string; content: string }[];
  key: Key;
}

interface Slot {
  index: number;
  path: string;
  ext: "md" | "txt" | "csv";
  template: Template | "deals" | "prices";
  lang: Lang;
  scan: boolean;
  date: string | null;
  claimed: boolean;
  facts: string[];
  rows: string[][];
}

type Cand = Omit<Question, "id" | "kind">;

const DAY0 = Date.UTC(2022, 0, 1);
const iso = (day: number): string => new Date(DAY0 + day * 86400000).toISOString().slice(0, 10);
const yearOf = (date: string): number => Number(date.slice(0, 4));
const pad = (n: number, w: number): string => String(n).padStart(w, "0");
const CUR = "TRY";

export function canon(v: Value): string {
  switch (v.kind) {
    case "count":
      return String(v.n);
    case "money":
      return `${v.n} ${v.cur}`;
    case "text":
      return v.s;
    case "list":
      return v.items.join("; ");
    case "range":
      return `${v.lo}-${v.hi}`;
  }
}

// How many questions of each kind in one set of 20.
const MIX: Record<QuestionKind, number> = {
  lookup: 8,
  count: 4,
  across: 4,
  over_time: 2,
  refusal: 2,
};

export function makeCompany(shape: Shape, shapeName: string, seed: number): Made {
  const rng = new Rng(hashSeed(`${shapeName}:${seed}`));
  const rows: TruthRow[] = [];
  const cases: PlantedCase[] = [];
  const pool: Record<QuestionKind, Cand[]> = {
    lookup: [],
    count: [],
    across: [],
    over_time: [],
    refusal: [],
  };

  // ---- names: every one starts with "Örnek" ----
  const used = new Set<string>();
  const mint = (make: () => string): string => {
    for (let t = 0; t < 2000; t++) {
      const name = make();
      if (!used.has(name)) {
        used.add(name);
        return name;
      }
    }
    throw new Error("could not make a new name; the name lists are too small for this shape");
  };
  const firmWords = rng.shuffle(FIRM_WORDS);
  const firmWord = (): string => {
    const w = firmWords.shift();
    if (w === undefined) throw new Error("the shape plants more firms than there are firm words");
    return w;
  };
  const people: { name: string; role: string }[] = [];
  const products: string[] = [];
  const sites: string[] = [];
  const plants: string[] = [];
  const departments: string[] = [];
  const person = (role: string): string => {
    const name = mint(() => `Örnek ${rng.pick(FIRST_NAMES)} ${rng.pick(LAST_NAMES)}`);
    people.push({ name, role });
    return name;
  };
  const product = (): string => {
    const name = mint(() => `Örnek ${rng.pick(shape.product_words)} ${rng.int(100, 999)}`);
    products.push(name);
    return name;
  };
  const site = (): string => {
    const name = mint(() => `Örnek Şube ${rng.pick(PLACES)} ${rng.int(10, 99)}`);
    sites.push(name);
    return name;
  };
  const plant = (): string => {
    const name = mint(() => `Örnek Tesis ${rng.pick(PLACES)} ${rng.int(10, 99)}`);
    plants.push(name);
    return name;
  };
  const department = (): string => {
    const name = mint(() => `Örnek ${rng.pick(shape.sections)} Birimi ${rng.int(10, 99)}`);
    departments.push(name);
    return name;
  };
  const address = (): string => `${rng.pick(PLACES)} Mah. Örnek Cad. No: ${rng.int(1, 199)}`;

  const city = rng.pick(PLACES);
  const companyName = `${shape.company} ${firmWord()}`;
  used.add(companyName);

  // ---- the file slots ----
  const total = shape.files;
  const nCsv = Math.round(total * shape.table_share);
  const nScan = Math.round(total * shape.scan_share);
  const nTr = Math.round(total * shape.turkish_share);
  const langs = rng.shuffle<Lang>([
    ...Array.from({ length: nTr }, () => "tr" as const),
    ...Array.from({ length: total - nTr }, () => "en" as const),
  ]);
  const roles = rng.shuffle<"csv" | "scan" | "doc">([
    ...Array.from({ length: nCsv }, () => "csv" as const),
    ...Array.from({ length: nScan }, () => "scan" as const),
    ...Array.from({ length: total - nCsv - nScan }, () => "doc" as const),
  ]);
  let csvCount = 0;
  const slots: Slot[] = roles.map((role, index) => {
    const lang = langs[index] as Lang;
    const base = { index, lang, claimed: false, facts: [], rows: [], date: iso(rng.int(0, 1700)) };
    const no = pad(index + 1, 4);
    if (role === "csv") {
      const template = csvCount++ % 2 === 0 ? "deals" : "prices";
      const name = template === "deals" ? "satislar" : "fiyatlar";
      return { ...base, path: `${no}-${name}.csv`, ext: "csv", template, scan: false };
    }
    const template = rng.pick(TEMPLATES);
    if (role === "scan") {
      return { ...base, path: `${no}-tarama-${template}.txt`, ext: "txt", template, scan: true };
    }
    const ext = rng.chance(0.7) ? "md" : "txt";
    return { ...base, path: `${no}-${template}.${ext}`, ext, template, scan: false };
  });

  const docsFree = (lang?: Lang): Slot[] =>
    slots.filter((s) => s.ext !== "csv" && !s.scan && !s.claimed && (!lang || s.lang === lang));
  const claim = (n: number, pick?: { scan?: boolean; lang?: Lang }): Slot[] => {
    const free = pick?.scan ? slots.filter((s) => s.scan && !s.claimed) : docsFree(pick?.lang);
    if (free.length < n) {
      throw new Error(
        `the shape has too few files for its planted cases (needed ${n} more ${
          pick?.scan ? "scan" : "plain"
        } files). Raise "files" or lower the case counts.`,
      );
    }
    const got = rng.shuffle(free).slice(0, n);
    for (const s of got) s.claimed = true;
    return got;
  };
  const shared = (lang?: Lang): Slot => {
    const free = docsFree(lang);
    if (free.length === 0) throw new Error("the shape has no free file left for a fact");
    return rng.pick(free);
  };
  const pairDates = (a: Slot, b: Slot, minGap: number, maxGap: number): void => {
    const d = rng.int(0, 1100);
    a.date = iso(d);
    b.date = iso(d + rng.int(minGap, maxGap));
  };
  const put = (s: Slot, sentence: string): void => {
    s.facts.push(sentence);
  };
  const dateOf = (s: Slot): string => s.date ?? "2022-01-01";

  // ---- rows, cases, questions ----
  const row = (r: Omit<TruthRow, "id">): string => {
    const id = `t-${pad(rows.length + 1, 4)}`;
    rows.push({ id, ...r });
    return id;
  };
  const fromDate = (d: string): Period => ({ from: d, to: null });
  const yearPeriod = (y: number): Period => ({ from: `${y}-01-01`, to: `${y}-12-31` });
  const plantCase = (
    kind: CaseKind,
    thing: string,
    facet: string,
    files: Slot[],
    trueValue: Value | null,
    observed: { slot: Slot; value: Value; note: string }[],
    note: string,
  ): string => {
    const id = `c-${pad(cases.length + 1, 4)}`;
    cases.push({
      id,
      kind,
      thing,
      facet,
      files: files.map((f) => f.path),
      true_value: trueValue,
      observed: observed.map((o) => ({ file: o.slot.path, value: o.value, note: o.note })),
      note,
    });
    return id;
  };
  const addQ = (kind: QuestionKind, q: Cand): void => {
    pool[kind].push(q);
  };
  const money1 = (n: number): Value => ({ kind: "money", n, cur: CUR });
  const count1 = (n: number): Value => ({ kind: "count", n, unit: "kişi" });
  const text1 = (s: string): Value => ({ kind: "text", s });
  const current = (q: string, lang: Lang): string =>
    lang === "tr" ? `${q} (şu an geçerli olan)` : `${q} (current)`;
  const paths = (...s: Slot[]): string[] => s.map((x) => x.path);

  // Cases that need two files come first, so a file's date is final before a fact reads it.
  const plantAll = (): void => {
    for (let i = 0; i < shape.cases.clash; i++) {
      const p = product();
      const [fa, fb] = claim(2) as [Slot, Slot];
      // Same date on purpose: "the newest file wins" cannot settle a clash.
      fa.date = iso(rng.int(0, 1500));
      fb.date = fa.date;
      const v1 = rng.int(20, 900);
      const v2 = v1 + rng.int(5, 60);
      put(fa, say("fiyat", p, money(v1, fa.lang), fa.lang));
      put(fb, say("fiyat", p, money(v2, fb.lang), fb.lang));
      const id = plantCase(
        "clash",
        p,
        "fiyat",
        [fa, fb],
        null,
        [
          { slot: fa, value: money1(v1), note: "says this" },
          { slot: fb, value: money1(v2), note: "says this" },
        ],
        "two files with the same date disagree; no rule (newest wins, and so on) can settle it",
      );
      addQ("across", {
        lang: fa.lang,
        text: ask("fiyat", p, fa.lang),
        answer: "disagree",
        answer_kind: "disagree",
        values: [`${v1} ${CUR}`, `${v2} ${CUR}`],
        files: paths(fa, fb),
        case: id,
      });
    }

    for (let i = 0; i < shape.cases.change; i++) {
      const facet = i % 2 === 0 ? "yonetici" : "adres";
      const thing = facet === "yonetici" ? department() : site();
      const [fa, fb] = claim(2) as [Slot, Slot];
      pairDates(fa, fb, 90, 500);
      const make = (): string => (facet === "yonetici" ? person("manager") : address());
      const oldV = make();
      let newV = make();
      while (newV === oldV) newV = make();
      put(fa, say(facet, thing, oldV, fa.lang));
      put(fb, wrap(say(facet, thing, newV, fb.lang), "update", fb.lang));
      row({
        thing,
        thing_kind: facet === "yonetici" ? "department" : "site",
        facet,
        value: text1(oldV),
        period: { from: dateOf(fa), to: dateOf(fb) },
        status: "is",
        files: paths(fa),
      });
      row({
        thing,
        thing_kind: facet === "yonetici" ? "department" : "site",
        facet,
        value: text1(newV),
        period: fromDate(dateOf(fb)),
        status: "is",
        files: paths(fb),
      });
      const id = plantCase(
        "change",
        thing,
        facet,
        [fa, fb],
        text1(newV),
        [
          { slot: fa, value: text1(oldV), note: "old value" },
          { slot: fb, value: text1(newV), note: "later file, replaces it" },
        ],
        "a value replaced by a later dated file",
      );
      addQ("over_time", {
        lang: fb.lang,
        text: current(ask(facet, thing, fb.lang), fb.lang),
        answer: newV,
        answer_kind: "value",
        files: paths(fa, fb),
        case: id,
      });
    }

    for (let i = 0; i < shape.cases.duplicate; i++) {
      const p = product();
      const [fa, fb] = claim(2) as [Slot, Slot];
      const v = rng.int(20, 900);
      put(fa, say("fiyat", p, money(v, fa.lang), fa.lang));
      put(fb, say("fiyat", p, money(v, fb.lang), fb.lang));
      row({
        thing: p,
        thing_kind: "product",
        facet: "fiyat",
        value: money1(v),
        period: fromDate(dateOf(dateOf(fa) <= dateOf(fb) ? fa : fb)),
        status: "is",
        files: paths(fa, fb),
      });
      const id = plantCase(
        "duplicate",
        p,
        "fiyat",
        [fa, fb],
        money1(v),
        [
          { slot: fa, value: money1(v), note: "same fact" },
          { slot: fb, value: money1(v), note: "same fact again" },
        ],
        "the same fact twice; it is one fact",
      );
      addQ("lookup", {
        lang: fa.lang,
        text: ask("fiyat", p, fa.lang),
        answer: `${v} ${CUR}`,
        answer_kind: "value",
        files: paths(fa, fb),
        case: id,
      });
    }

    for (let i = 0; i < shape.cases.chain; i++) {
      const p = product();
      const s = plant();
      const [fa, fb] = claim(2) as [Slot, Slot];
      const addr = address();
      put(fa, say("uretim_yeri", p, s, fa.lang));
      put(fb, say("adres", s, addr, fb.lang));
      row({
        thing: p,
        thing_kind: "product",
        facet: "uretim_yeri",
        value: text1(s),
        period: fromDate(dateOf(fa)),
        status: "is",
        files: paths(fa),
      });
      row({
        thing: s,
        thing_kind: "plant",
        facet: "adres",
        value: text1(addr),
        period: fromDate(dateOf(fb)),
        status: "is",
        files: paths(fb),
      });
      const id = plantCase(
        "chain",
        p,
        "uretim_yeri",
        [fa, fb],
        text1(addr),
        [
          { slot: fa, value: text1(s), note: "names the plant" },
          { slot: fb, value: text1(addr), note: "gives the plant's address" },
        ],
        "the answer needs both files",
      );
      addQ("across", {
        lang: fa.lang,
        text:
          fa.lang === "tr"
            ? `${p} ürününü üreten tesisin adresi nedir?`
            : `What is the address of the plant that makes ${p}?`,
        answer: addr,
        answer_kind: "value",
        files: paths(fa, fb),
        case: id,
      });
    }

    for (let i = 0; i < shape.cases.two_values_one_day; i++) {
      const p = product();
      const [fa, fb] = claim(2) as [Slot, Slot];
      const d = iso(rng.int(0, 1500));
      fa.date = d;
      fb.date = d;
      const v1 = rng.int(20, 900);
      const v2 = v1 + rng.int(5, 60);
      put(fa, say("fiyat", p, money(v1, fa.lang), fa.lang));
      put(fb, say("fiyat", p, money(v2, fb.lang), fb.lang));
      const id = plantCase(
        "two_values_one_day",
        p,
        "fiyat",
        [fa, fb],
        null,
        [
          { slot: fa, value: money1(v1), note: `dated ${d}` },
          { slot: fb, value: money1(v2), note: `dated ${d}` },
        ],
        "two values on one day",
      );
      addQ("across", {
        lang: fa.lang,
        text: ask("fiyat", p, fa.lang),
        answer: "disagree",
        answer_kind: "disagree",
        values: [`${v1} ${CUR}`, `${v2} ${CUR}`],
        files: paths(fa, fb),
        case: id,
      });
    }

    for (let i = 0; i < shape.cases.weak_date; i++) {
      const s = site();
      const [fa, fb] = claim(2) as [Slot, Slot];
      pairDates(fa, fb, 60, 400);
      const y1 = yearOf(dateOf(fa));
      const yOld = y1 - rng.int(1, 2);
      const nNew = rng.int(40, 400);
      const nOld = nNew + rng.int(5, 30);
      put(fa, say("calisan_sayisi", s, String(nNew), fa.lang, y1));
      put(fb, weak(say("calisan_sayisi", s, String(nOld), fb.lang, yOld), yOld, fb.lang));
      row({
        thing: s,
        thing_kind: "site",
        facet: "calisan_sayisi",
        value: count1(nNew),
        period: yearPeriod(y1),
        status: "is",
        files: paths(fa),
      });
      row({
        thing: s,
        thing_kind: "site",
        facet: "calisan_sayisi",
        value: count1(nOld),
        period: yearPeriod(yOld),
        status: "is",
        files: paths(fb),
      });
      const id = plantCase(
        "weak_date",
        s,
        "calisan_sayisi",
        [fa, fb],
        count1(nNew),
        [
          { slot: fa, value: count1(nNew), note: `figure of ${y1}` },
          { slot: fb, value: count1(nOld), note: `later file, but the figure is of ${yOld}` },
        ],
        "a later file restates an old value; the file date is weak",
      );
      addQ("over_time", {
        lang: fa.lang,
        text:
          fa.lang === "tr"
            ? `${s} için en yeni yıla ait çalışan sayısı nedir?`
            : `What is the headcount of ${s} for the newest year?`,
        answer: String(nNew),
        answer_kind: "value",
        files: paths(fa, fb),
        case: id,
      });
    }

    for (let i = 0; i < shape.cases.draft; i++) {
      const p = product();
      const [fa, fb] = claim(2) as [Slot, Slot];
      pairDates(fa, fb, 10, 200);
      const final = rng.int(20, 900);
      const draftV = final + rng.int(5, 60);
      put(fa, say("fiyat", p, money(final, fa.lang), fa.lang));
      put(fb, wrap(say("fiyat", p, money(draftV, fb.lang), fb.lang), "draft", fb.lang));
      row({
        thing: p,
        thing_kind: "product",
        facet: "fiyat",
        value: money1(final),
        period: fromDate(dateOf(fa)),
        status: "is",
        files: paths(fa),
      });
      const id = plantCase(
        "draft",
        p,
        "fiyat",
        [fa, fb],
        money1(final),
        [
          { slot: fa, value: money1(final), note: "approved" },
          { slot: fb, value: money1(draftV), note: "draft, later, not approved" },
        ],
        "a draft says another value than the approved file",
      );
      addQ("across", {
        lang: fa.lang,
        text:
          fa.lang === "tr"
            ? `${p} için onaylı birim fiyat nedir?`
            : `What is the approved unit price of ${p}?`,
        answer: `${final} ${CUR}`,
        answer_kind: "value",
        files: paths(fa, fb),
        case: id,
      });
    }

    for (let i = 0; i < shape.cases.merge_undo; i++) {
      const w = firmWord();
      const a = `Örnek ${w} A.Ş.`;
      const b = `Örnek ${w} Ltd.`;
      const [fa, fb] = claim(2) as [Slot, Slot];
      pairDates(fa, fb, 30, 300);
      const addrA = address();
      const addrB = address();
      put(fa, mergeLine(a, b, fa.lang));
      put(fb, unmergeLine(a, b, fb.lang));
      put(fb, say("adres", a, addrA, fb.lang));
      put(fb, say("adres", b, addrB, fb.lang));
      for (const [thing, addr] of [
        [a, addrA],
        [b, addrB],
      ] as const) {
        row({
          thing,
          thing_kind: "firm",
          facet: "adres",
          value: text1(addr),
          period: fromDate(dateOf(fb)),
          status: "is",
          files: paths(fb),
        });
      }
      const id = plantCase(
        "merge_undo",
        a,
        "adres",
        [fa, fb],
        text1("two separate firms"),
        [
          { slot: fa, value: text1("same firm"), note: "merge" },
          { slot: fb, value: text1("separate firms"), note: "merge undone, later" },
        ],
        "two firms merged, then the merge was undone",
      );
      addQ("across", {
        lang: fb.lang,
        text:
          fb.lang === "tr" ? `${a} ile ${b} aynı firma mıdır?` : `Are ${a} and ${b} the same firm?`,
        answer: "no",
        answer_kind: "yes_no",
        files: paths(fa, fb),
        case: id,
      });
    }

    for (let i = 0; i < shape.cases.retired; i++) {
      const s = site();
      const items = [product(), product(), product()];
      const p = items[0] as string;
      const rest = items.slice(1);
      const [fa, fb] = claim(2) as [Slot, Slot];
      pairDates(fa, fb, 60, 500);
      put(fa, say("urunleri", s, joinList(items, fa.lang), fa.lang));
      put(fb, `${s}: ${retiredLine(p, fb.lang)}`);
      row({
        thing: s,
        thing_kind: "site",
        facet: "urunleri",
        value: { kind: "list", items },
        period: { from: dateOf(fa), to: dateOf(fb) },
        status: "is",
        files: paths(fa),
      });
      row({
        thing: s,
        thing_kind: "site",
        facet: "urunleri",
        value: { kind: "list", items: rest },
        period: fromDate(dateOf(fb)),
        status: "retired",
        retired_item: p,
        files: paths(fb),
      });
      const id = plantCase(
        "retired",
        s,
        "urunleri",
        [fa, fb],
        { kind: "list", items: rest },
        [
          { slot: fa, value: { kind: "list", items }, note: "the belief" },
          { slot: fb, value: text1(`${p} retired`), note: "later: retired" },
        ],
        "a product retired after the list said it was offered",
      );
      addQ("over_time", {
        lang: fb.lang,
        text:
          fb.lang === "tr" ? `${s} hâlâ ${p} ürününü sunuyor mu?` : `Does ${s} still offer ${p}?`,
        answer: "no",
        answer_kind: "yes_no",
        files: paths(fa, fb),
        case: id,
      });
    }

    for (let i = 0; i < shape.cases.no_date; i++) {
      const s = site();
      const [f] = claim(1) as [Slot];
      f.date = null;
      const n = rng.int(40, 400);
      put(f, say("calisan_sayisi", s, String(n), f.lang));
      row({
        thing: s,
        thing_kind: "site",
        facet: "calisan_sayisi",
        value: count1(n),
        period: null,
        status: "is",
        files: paths(f),
      });
      const id = plantCase(
        "no_date",
        s,
        "calisan_sayisi",
        [f],
        count1(n),
        [{ slot: f, value: count1(n), note: "no date on the file or in the text" }],
        "a fact with no date",
      );
      addQ("lookup", {
        lang: f.lang,
        text: ask("calisan_sayisi", s, f.lang),
        answer: String(n),
        answer_kind: "value",
        files: paths(f),
        case: id,
      });
    }

    for (let i = 0; i < shape.cases.scan; i++) {
      const [f] = claim(1, { scan: true }) as [Slot];
      const p = product();
      const v = rng.int(20, 900);
      put(f, say("fiyat", p, money(v, f.lang), f.lang));
      row({
        thing: p,
        thing_kind: "product",
        facet: "fiyat",
        value: money1(v),
        period: fromDate(dateOf(f)),
        status: "is",
        files: paths(f),
      });
      const id = plantCase(
        "scan",
        p,
        "fiyat",
        [f],
        money1(v),
        [{ slot: f, value: money1(v), note: "only in a rough scan" }],
        "a fact that lives only in a rough scan",
      );
      addQ("lookup", {
        lang: f.lang,
        text: ask("fiyat", p, f.lang),
        answer: `${v} ${CUR}`,
        answer_kind: "value",
        files: paths(f),
        case: id,
      });
    }

    // From here on, one file holds the fact. Files may be shared.
    for (let i = 0; i < shape.cases.unit_form; i++) {
      const lang: Lang = i % 2 === 0 ? "tr" : "en";
      const f = shared(lang);
      const s = site();
      const y = yearOf(dateOf(f));
      const inMillions = Math.floor(i / 2) % 2 === 0;
      let n: number;
      let shown: string;
      if (inMillions) {
        const m = rng.int(11, 98) / 10;
        n = Math.round(m * 1_000_000);
        shown = lang === "tr" ? `${num(m, lang, 1)} milyon TL` : `${num(m, lang, 1)} million TRY`;
      } else {
        const k = rng.int(12, 980);
        n = k * 1000;
        shown = lang === "tr" ? `${num(k, lang)} bin TL` : `${num(k, lang)} thousand TRY`;
      }
      put(f, say("ciro", s, shown, lang, y));
      row({
        thing: s,
        thing_kind: "site",
        facet: "ciro",
        value: money1(n),
        period: yearPeriod(y),
        status: "is",
        files: paths(f),
      });
      const id = plantCase(
        "unit_form",
        s,
        "ciro",
        [f],
        money1(n),
        [{ slot: f, value: money1(n), note: `written as "${shown}"` }],
        "an amount written with a unit word",
      );
      addQ("lookup", {
        lang,
        text: ask("ciro", s, lang, y),
        answer: `${n} ${CUR}`,
        answer_kind: "value",
        files: paths(f),
        case: id,
      });
    }

    for (let i = 0; i < shape.cases.number_format; i++) {
      const lang: Lang = i % 2 === 0 ? "tr" : "en";
      const f = shared(lang);
      const p = product();
      const v = rng.int(100000, 999999) / 100;
      const shown = money(v, lang, 2);
      put(f, say("fiyat", p, shown, lang));
      row({
        thing: p,
        thing_kind: "product",
        facet: "fiyat",
        value: money1(v),
        period: fromDate(dateOf(f)),
        status: "is",
        files: paths(f),
      });
      const id = plantCase(
        "number_format",
        p,
        "fiyat",
        [f],
        money1(v),
        [{ slot: f, value: money1(v), note: `written as "${shown}"` }],
        lang === "tr" ? "a Turkish number" : "an English number",
      );
      addQ("lookup", {
        lang,
        text: ask("fiyat", p, lang),
        answer: `${v} ${CUR}`,
        answer_kind: "value",
        files: paths(f),
        case: id,
      });
    }

    for (let i = 0; i < shape.cases.range; i++) {
      const f = shared();
      const s = site();
      const y = yearOf(dateOf(f));
      const lo = rng.int(40, 300);
      const hi = lo + rng.int(10, 40);
      const shown = f.lang === "tr" ? `${lo} ile ${hi} arasında` : `between ${lo} and ${hi}`;
      put(f, say("calisan_sayisi", s, shown, f.lang, y));
      const value: Value = { kind: "range", lo, hi, unit: "kişi" };
      row({
        thing: s,
        thing_kind: "site",
        facet: "calisan_sayisi",
        value,
        period: yearPeriod(y),
        status: "is",
        files: paths(f),
      });
      const id = plantCase(
        "range",
        s,
        "calisan_sayisi",
        [f],
        value,
        [{ slot: f, value, note: "a range, not one number" }],
        "a range",
      );
      addQ("lookup", {
        lang: f.lang,
        text: ask("calisan_sayisi", s, f.lang, y),
        answer: `${lo}-${hi}`,
        answer_kind: "value",
        files: paths(f),
        case: id,
      });
    }

    for (let i = 0; i < shape.cases.list; i++) {
      const f = shared();
      const s = site();
      const items = Array.from({ length: rng.int(3, 4) }, () => product());
      put(f, say("urunleri", s, joinList(items, f.lang), f.lang));
      const value: Value = { kind: "list", items };
      row({
        thing: s,
        thing_kind: "site",
        facet: "urunleri",
        value,
        period: fromDate(dateOf(f)),
        status: "is",
        files: paths(f),
      });
      const id = plantCase(
        "list",
        s,
        "urunleri",
        [f],
        value,
        [{ slot: f, value, note: "a list" }],
        "a list",
      );
      addQ("lookup", {
        lang: f.lang,
        text: ask("urunleri", s, f.lang),
        answer: items.join("; "),
        answer_kind: "list",
        files: paths(f),
        case: id,
      });
      addQ("count", {
        lang: f.lang,
        text: f.lang === "tr" ? `${s} kaç ürün sunar?` : `How many products does ${s} offer?`,
        answer: String(items.length),
        answer_kind: "count",
        files: paths(f),
        case: id,
      });
    }

    for (let i = 0; i < shape.cases.hedge; i++) {
      const f = shared();
      const s = site();
      const y = yearOf(dateOf(f));
      const n = rng.int(40, 400);
      put(f, wrap(say("calisan_sayisi", s, String(n), f.lang, y), "hedge", f.lang));
      row({
        thing: s,
        thing_kind: "site",
        facet: "calisan_sayisi",
        value: count1(n),
        period: yearPeriod(y),
        status: "hedge",
        files: paths(f),
      });
      const id = plantCase(
        "hedge",
        s,
        "calisan_sayisi",
        [f],
        count1(n),
        [{ slot: f, value: count1(n), note: "a guess, not a count" }],
        "a hedged fact",
      );
      addQ("lookup", {
        lang: f.lang,
        text: ask("calisan_sayisi", s, f.lang, y),
        answer: String(n),
        answer_kind: "value",
        files: paths(f),
        case: id,
      });
    }

    for (let i = 0; i < shape.cases.told; i++) {
      const f = shared();
      const d = department();
      const who = person("manager");
      put(f, wrap(say("yonetici", d, who, f.lang), "told", f.lang));
      row({
        thing: d,
        thing_kind: "department",
        facet: "yonetici",
        value: text1(who),
        period: fromDate(dateOf(f)),
        status: "told",
        files: paths(f),
      });
      const id = plantCase(
        "told",
        d,
        "yonetici",
        [f],
        text1(who),
        [{ slot: f, value: text1(who), note: "told by the manager, not written down" }],
        "a told fact",
      );
      addQ("lookup", {
        lang: f.lang,
        text: ask("yonetici", d, f.lang),
        answer: who,
        answer_kind: "value",
        files: paths(f),
        case: id,
      });
    }
  };
  plantAll();

  // ---- background facts: each one in one file, so there is a plain answer ----
  const firstYear = 2022;
  let headcount = rng.int(120, 300);
  for (let y = firstYear; y <= firstYear + 3; y++) {
    headcount += rng.int(5, 40);
    const rev = rng.int(20, 90) * 1_000_000;
    for (const [facet, value, shown] of [
      ["calisan_sayisi", count1(headcount), (l: Lang) => num(headcount, l)],
      ["ciro", money1(rev), (l: Lang) => money(rev, l)],
    ] as const) {
      const f = shared();
      put(f, say(facet, companyName, shown(f.lang), f.lang, y));
      row({
        thing: companyName,
        thing_kind: "company",
        facet,
        value,
        period: yearPeriod(y),
        status: "is",
        files: paths(f),
      });
      addQ("lookup", {
        lang: f.lang,
        text: ask(facet, companyName, f.lang, y),
        answer: canon(value),
        answer_kind: "value",
        files: paths(f),
        case: null,
      });
    }
  }
  const companyFacts: [string, string][] = [
    ["adres", address()],
    ["yonetici", person("general manager")],
  ];
  for (const [facet, v] of companyFacts) {
    const f = shared();
    put(f, say(facet, companyName, v, f.lang));
    row({
      thing: companyName,
      thing_kind: "company",
      facet,
      value: text1(v),
      period: fromDate(dateOf(f)),
      status: "is",
      files: paths(f),
    });
    addQ("lookup", {
      lang: f.lang,
      text: ask(facet, companyName, f.lang),
      answer: v,
      answer_kind: "value",
      files: paths(f),
      case: null,
    });
  }
  {
    const f = shared();
    const items = Array.from({ length: 4 }, () => product());
    put(f, say("urunleri", companyName, joinList(items, f.lang), f.lang));
    row({
      thing: companyName,
      thing_kind: "company",
      facet: "urunleri",
      value: { kind: "list", items },
      period: fromDate(dateOf(f)),
      status: "is",
      files: paths(f),
    });
    addQ("count", {
      lang: f.lang,
      text:
        f.lang === "tr"
          ? `${companyName} kaç ürün sunar?`
          : `How many products does ${companyName} offer?`,
      answer: "4",
      answer_kind: "count",
      files: paths(f),
      case: null,
    });
  }
  for (let i = 0; i < 16; i++) {
    const f = shared();
    const d = department();
    const who = person("manager");
    put(f, say("yonetici", d, who, f.lang));
    row({
      thing: d,
      thing_kind: "department",
      facet: "yonetici",
      value: text1(who),
      period: fromDate(dateOf(f)),
      status: "is",
      files: paths(f),
    });
    addQ("lookup", {
      lang: f.lang,
      text: ask("yonetici", d, f.lang),
      answer: who,
      answer_kind: "value",
      files: paths(f),
      case: null,
    });
  }
  for (let i = 0; i < 12; i++) {
    const f = shared();
    const s = site();
    const a = address();
    put(f, say("adres", s, a, f.lang));
    row({
      thing: s,
      thing_kind: "site",
      facet: "adres",
      value: text1(a),
      period: fromDate(dateOf(f)),
      status: "is",
      files: paths(f),
    });
    addQ("lookup", {
      lang: f.lang,
      text: ask("adres", s, f.lang),
      answer: a,
      answer_kind: "value",
      files: paths(f),
      case: null,
    });
  }
  const priceSlots = slots.filter((s) => s.template === "prices");
  for (let i = 0; i < 30; i++) {
    const p = product();
    const v = rng.int(20, 900);
    const inTable = priceSlots.length > 0 && rng.chance(0.5);
    const f = inTable ? rng.pick(priceSlots) : shared();
    if (inTable) f.rows.push([p, String(v), CUR]);
    else put(f, say("fiyat", p, money(v, f.lang), f.lang));
    row({
      thing: p,
      thing_kind: "product",
      facet: "fiyat",
      value: money1(v),
      period: fromDate(dateOf(f)),
      status: "is",
      files: paths(f),
    });
    addQ("lookup", {
      lang: f.lang,
      text: ask("fiyat", p, f.lang),
      answer: `${v} ${CUR}`,
      answer_kind: "value",
      files: paths(f),
      case: null,
    });
  }

  // ---- deals: rows in the sales tables, for the counts ----
  const customers: string[] = [];
  for (let i = 0; i < 30 && firmWords.length > 0; i++) {
    customers.push(mint(() => `Örnek ${firmWord()} A.Ş.`));
  }
  if (customers.length < 5) throw new Error("too few firm words left for customers");
  const dealSlots = slots.filter((s) => s.template === "deals");
  const deals: Key["truth"]["deals"] = [];
  for (let i = 0; i < dealSlots.length * 5; i++) {
    const f = rng.pick(dealSlots);
    const customer = rng.pick(customers);
    const amount = rng.int(10, 500) * 1000;
    const date = iso(rng.int(0, 1700));
    f.rows.push([date, customer, String(amount), CUR]);
    deals.push({ id: `d-${pad(i + 1, 4)}`, customer, amount, date, file: f.path });
  }
  for (const customer of customers) {
    const mine = deals.filter((d) => d.customer === customer);
    if (mine.length === 0) continue;
    const lang: Lang = rng.chance(0.5) ? "tr" : "en";
    addQ("count", {
      lang,
      text:
        lang === "tr"
          ? `${customer} ile kaç satış kaydı var?`
          : `How many sales records are there with ${customer}?`,
      answer: String(mine.length),
      answer_kind: "count",
      files: [...new Set(mine.map((d) => d.file))].sort(),
      case: null,
    });
  }

  // ---- refusals: things that are in no file ----
  const refusalFacets = ["fiyat", "adres", "yonetici"] as const;
  for (let i = 0; i < 2 * shape.question_sets; i++) {
    const lang: Lang = i % 2 === 0 ? "tr" : "en";
    const thing = mint(() => `Örnek ${rng.pick(shape.product_words)} ${rng.int(1000, 1999)}`);
    addQ("refusal", {
      lang,
      text: ask(rng.pick(refusalFacets), thing, lang),
      answer: "not in the files",
      answer_kind: "refusal",
      files: [],
      case: null,
    });
  }

  // ---- the questions: 8 look-ups, 4 counts, 4 across files, 2 over time, 2 refusals in 20 ----
  const chosen: { kind: QuestionKind; q: Cand }[] = [];
  for (const kind of Object.keys(MIX) as QuestionKind[]) {
    const need = MIX[kind] * shape.question_sets;
    const have = pool[kind];
    if (have.length < need) {
      throw new Error(`not enough ${kind} questions: need ${need}, planted ${have.length}`);
    }
    for (const q of rng.shuffle(have).slice(0, need)) chosen.push({ kind, q });
  }
  const questions: Question[] = rng
    .shuffle(chosen)
    .map(({ kind, q }, i) => ({ id: `q-${pad(i + 1, 3)}`, kind, ...q }));

  // ---- write the files ----
  const files: Made["files"] = [];
  const fileInfo: FileInfo[] = [];
  for (const s of slots) {
    files.push({ path: s.path, content: render(s) });
    fileInfo.push({
      path: s.path,
      kind: s.ext,
      scan: s.scan,
      lang: s.lang,
      template: s.template,
      date: s.date,
    });
  }

  function render(s: Slot): string {
    if (s.ext === "csv") {
      const header =
        s.template === "deals"
          ? s.lang === "tr"
            ? "tarih,musteri,tutar,para"
            : "date,customer,amount,currency"
          : s.lang === "tr"
            ? "urun,fiyat,para"
            : "product,price,currency";
      const body = [...s.rows]
        .sort((a, b) => ((a[0] ?? "") < (b[0] ?? "") ? -1 : (a[0] ?? "") > (b[0] ?? "") ? 1 : 0))
        .map((r) => r.map(csvCell).join(","));
      return `${[header, ...body].join("\n")}\n`;
    }
    const t = s.template as Template;
    const paras = rng.shuffle(fillers(s.lang, t)).slice(0, rng.int(3, 5));
    for (const fact of s.facts) paras.splice(rng.int(0, paras.length), 0, fact);
    const head = title(s.lang, t);
    const lines = s.date === null ? [] : [dateLine(s.lang, s.date)];
    const scan = (text: string): string => (s.scan ? roughScan(text, () => rng.next()) : text);
    if (s.ext === "md") {
      return `# ${head} - ${companyName}\n\n${[...lines, ...paras.map(scan)].join("\n\n")}\n`;
    }
    const body = [...lines, "", ...paras.map(scan)];
    const top = s.scan ? ["[ROUGH SCAN]", scan(head)] : [head];
    return `${[...top, ...body].join("\n")}\n`;
  }

  const key: Key = {
    version: 1,
    shape: shapeName,
    seed,
    company: { name: companyName, base: shape.company, sector: shape.sector, city },
    truth: {
      people,
      products,
      sites,
      plants,
      departments,
      customers,
      deals,
      rows,
    },
    files: fileInfo,
    cases,
    questions,
  };
  return { files, key };
}

function csvCell(v: string): string {
  return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

export { CASE_KINDS };
