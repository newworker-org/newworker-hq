// F1: the Answerer's word search and name search find Turkish capitals, whatever the database's
// language setting (the test database has none: there only A to Z change case). Made-up "Örnek"
// text only. Each test below fails when the fold is taken out of the SQL in src/data/answer.ts.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createData, type Data } from "../../src/data/index.js";
import { nodePool } from "../../src/platform/node.js";
import { CAPITALS, fold, foldSql, SMALLS } from "../../src/work/fold.js";
import { ACCESS_URL, asOwner, unique } from "./support.js";

/** [stored, searched for, ends the word with a Turkish ending]. Each is also tried the other way round. */
const TABLE: [string, string][] = [
  ["İZMİR", "izmir"],
  ["IŞIK", "ışık"],
  ["ISPARTA", "ısparta"],
  ["İSTANBUL", "istanbul"],
  ["SÖZLEŞMELERİ", "sözleşmeleri"],
  ["ĞÜÇÖŞ", "ğüçöş"],
  ["ÖRNEK A.Ş.'NİN", "örnek"],
  ["İZMİR'DEKİ", "izmir"],
  ["ŞİRKETLERİMİZİN", "şirket"],
  ["ÇALIŞANLARIN", "çalışanların"],
  ["ÜRETİM", "üretim"],
  ["ÖĞRETMEN", "öğretmen"],
  ["IŞIKLARIMIZ", "ışık"],
  ["KURULUŞLARIMIZIN", "kuruluş"],
  ["GÖRÜŞMELER", "görüşme"],
  ["ÂLİ", "âli"],
  ["DENİZLİ", "denizli"],
  ["BURSA'DAKİ", "bursa"],
  ["ŞANLIURFA", "şanlıurfa"],
  ["ÇANAKKALE", "çanakkale"],
];

/** People type without Turkish letters too: search is generous there (the quote check is not). */
const PLAIN: [string, string][] = [
  ["ışık", "isik"],
  ["IŞIK", "isik"],
  ["şirket", "sirket"],
  ["ŞİRKETLERİMİZİN", "sirket"],
  ["sözleşmeleri", "sozlesme"],
  ["İzmir", "IZMIR"],
  ["ISPARTA", "isparta"],
];

const upper = (w: string) => w.toLocaleUpperCase("tr");

describe("the Answerer's search folds Turkish case in the database (F1)", () => {
  let data: Data;
  let pool: ReturnType<typeof nodePool>;
  let brain = "";
  let record = "";
  let seq = 0;
  const view = { level: 2, sections: ["B"] };

  async function fact(statement: string, about: string | null = null) {
    const passage = (
      await asOwner<{ id: string }>(
        `insert into passage (record_id, brain_id, page, start_char, end_char, body, sensitivity)
         values ($1, $2, 1, $3, $4, $5, 1) returning id::text`,
        [record, brain, seq * 1000, seq++ * 1000 + statement.length, statement],
        true,
      )
    )[0]?.id;
    return (
      await asOwner<{ id: string }>(
        `insert into claim (brain_id, kind, about_id, section_code, short, body, origin, record_id,
                            passage_id, worker, worker_version, quote, trust, state, check_verdict,
                            checked_by_worker, checked_by_version, checked_at)
         values ($1, 'fact', $2, 'B', $3, $4, 'worker', $5, $6, 'ornek-reader', 1, $4, 'checked',
                 'live', 'holds', 'ornek-checker', 1, now())
         returning id::text`,
        [brain, about, statement.slice(0, 40), statement, record, passage],
        true,
      )
    )[0]?.id as string;
  }
  async function thing(name: string, aliases: string[] = []) {
    return (
      await asOwner<{ id: string }>(
        `insert into thing (brain_id, kind, name, aliases, section_code)
         values ($1, 'company', $2, $3::text[], 'B') returning id::text`,
        [brain, name, aliases],
        true,
      )
    )[0]?.id as string;
  }
  const byWords = async (...words: string[]) =>
    (await data.findFacts(brain, view, { names: [], words })).facts.map((f) => f.id);
  const byNames = async (...names: string[]) =>
    (await data.findFacts(brain, view, { names, words: [] })).facts.map((f) => f.id);

  // A fact for every stored form, in capitals and in small letters.
  const stored = new Map<string, string>();
  beforeAll(async () => {
    pool = nodePool(ACCESS_URL, () => {});
    data = createData(pool);
    brain =
      (
        await asOwner<{ id: string }>(
          "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Şirket') returning id::text",
          [unique("ornek-fold")],
        )
      )[0]?.id ?? "";
    record =
      (
        await asOwner<{ id: string }>(
          `insert into record (brain_id, kind, origin, title, state, sensitivity)
           values ($1, 'note', 'typed', 'Örnek belge', 'parsed', 1) returning id::text`,
          [brain],
          true,
        )
      )[0]?.id ?? "";
    const forms = new Set<string>();
    for (const [a, b] of [...TABLE, ...PLAIN]) {
      forms.add(a);
      forms.add(b);
    }
    for (const w of forms) {
      stored.set(`C:${w}`, await fact(`Örnek metin: ${upper(w)}`));
      stored.set(`L:${w}`, await fact(`Örnek metin: ${fold(w)}`));
    }
  });
  afterAll(() => pool?.end());

  describe("words, both ways", () => {
    it.each(TABLE)("capitals %s are found by %s", async (capital, small) => {
      expect(await byWords(small)).toContain(stored.get(`C:${capital}`));
      expect(await byWords(small)).toContain(stored.get(`L:${capital}`));
    });
    it.each(TABLE)(
      "the word %s is found by its capitals, and by itself",
      async (capital, small) => {
        expect(await byWords(upper(small))).toContain(stored.get(`L:${small}`));
        expect(await byWords(capital)).toContain(stored.get(`C:${capital}`));
      },
    );
    it("a capital I is ı: ISPARTA finds ısparta", async () => {
      expect(await byWords("ISPARTA")).toContain(stored.get("L:ısparta"));
    });
  });

  describe("words typed without Turkish letters", () => {
    it.each(PLAIN)("%s is found by %s", async (text, typed) => {
      expect(await byWords(typed)).toContain(stored.get(`L:${text}`));
      expect(await byWords(typed)).toContain(stored.get(`C:${text}`));
    });
  });

  describe("names", () => {
    it("Örnek Şirketi is found by its small and by its capital letters", async () => {
      const t = await thing("Örnek Şirketi");
      const f = await fact("Örnek Şirketi İzmir'de çalışır.", t);
      expect(await byNames("örnek şirketi")).toContain(f);
      expect(await byNames("ÖRNEK ŞİRKETİ")).toContain(f);
    });
    it("a name in capitals is found by small letters, and by an other name", async () => {
      const t = await thing("ÖRNEK IŞIK LTD. ŞTİ.", ["ÖRNEK İNŞAAT"]);
      const f = await fact("Örnek ışık kaydı.", t);
      expect(await byNames("örnek ışık ltd. şti.")).toContain(f);
      expect(await byNames("Örnek İnşaat")).toContain(f);
      expect(await byNames("örnek inşaat")).toContain(f);
    });
    it("a name with a dotted İ is found by i, and a dotless I by ı", async () => {
      const t = await thing("ÖRNEK İZMİR YAPI");
      const u = await thing("ÖRNEK ISPARTA YAPI");
      const f = await fact("Örnek yapı kaydı bir.", t);
      const g = await fact("Örnek yapı kaydı iki.", u);
      expect(await byNames("örnek izmir yapı")).toContain(f);
      expect(await byNames("örnek ısparta yapı")).toContain(g);
    });
  });

  describe("names that are mostly Turkish letters (no help from the plain letters)", () => {
    it.each([
      ["İZMİR", "izmir"],
      ["IŞIK", "ışık"],
      ["ÇÖĞÜŞ", "çöğüş"],
      ["ÖĞÜŞ", "öğüş"],
    ])("a thing called %s is found by %s, and by its capitals", async (name, small) => {
      const t = await thing(name);
      const f = await fact(`Örnek kayıt: ${name} için not.`, t);
      expect(await byNames(small)).toContain(f);
      expect(await byNames(upper(small))).toContain(f);
    });
    it("a small-letter name is found by capitals, through an other name too", async () => {
      const t = await thing("çöğüş yapı", ["şüçöğ ışık"]);
      const f = await fact("Örnek yapı kaydı üç.", t);
      expect(await byNames("ÇÖĞÜŞ YAPI")).toContain(f);
      expect(await byNames("ŞÜÇÖĞ IŞIK")).toContain(f);
    });
  });

  describe("the fold in code and in SQL", () => {
    it("give the same text for every word of the table", async () => {
      const words = [...TABLE, ...PLAIN].flatMap(([a, b]) => [a, b, upper(a), upper(b)]);
      for (const w of words) {
        const row = (
          await asOwner<{ t: string }>(`select ${foldSql("$1::text", 2, 3)} as t`, [
            w,
            CAPITALS,
            SMALLS,
          ])
        )[0];
        expect(row?.t, w).toBe(fold(w));
      }
      // The pair that decides it: a capital I is ı in Turkish, never i.
      const dotless = await asOwner<{ t: string }>(`select ${foldSql("$1::text", 2, 3)} as t`, [
        "ISPARTA İZMİR",
        CAPITALS,
        SMALLS,
      ]);
      expect(dotless[0]?.t).toBe("ısparta izmir");
    });
  });
});
