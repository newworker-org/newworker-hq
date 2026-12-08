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
  ["MİLLÎ", "millî"],
  ["MAHKÛM", "mahkûm"],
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
  ["öğretmen", "ogretmen"],
  ["üretim", "uretim"],
  ["çalışanların", "calisanlarin"],
  ["millî", "milli"],
  ["mahkûm", "mahkum"],
  ["âli", "ali"],
];

const upper = (w: string) => w.toLocaleUpperCase("tr");

describe("the Answerer's search folds Turkish case in the database (F1)", () => {
  let data: Data;
  let pool: ReturnType<typeof nodePool>;
  let brain = "";
  let record = "";
  let seq = 0;
  const view = { level: 2, sections: ["B"] };

  async function fact(statement: string, about: string | null = null, daysAgo = 0) {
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
                            checked_by_worker, checked_by_version, checked_at, created_at)
         values ($1, 'fact', $2, 'B', $3, $4, 'worker', $5, $6, 'ornek-reader', 1, $4, 'checked',
                 'live', 'holds', 'ornek-checker', 1, now(), now() - make_interval(days => $7::int))
         returning id::text`,
        [brain, about, statement.slice(0, 40), statement, record, passage, daysAgo],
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
    // Every form's two facts in one statement on one connection (was two sign-ins a fact, about
    // 200 in a row, which crossed the 10 s hook timeout under load). Same rows as fact() writes:
    // passage n at n * 1000, the claim's short its first 40 letters, created now.
    const keys = [...forms].flatMap((w) => [`C:${w}`, `L:${w}`]);
    const bodies = [...forms].flatMap((w) => [`Kayıt: ${upper(w)}`, `Kayıt: ${fold(w)}`]);
    const planted = await asOwner<{ key: string; id: string }>(
      `with input as (
         select key, body, (n - 1 + $5::int) * 1000 as at
         from unnest($3::text[], $4::text[]) with ordinality as t(key, body, n)
       ), p as (
         insert into passage (record_id, brain_id, page, start_char, end_char, body, sensitivity)
         select $1, $2, 1, at, at + char_length(body), body, 1 from input order by at
         returning id, start_char
       ), c as (
         insert into claim (brain_id, kind, about_id, section_code, short, body, origin, record_id,
                            passage_id, worker, worker_version, quote, trust, state, check_verdict,
                            checked_by_worker, checked_by_version, checked_at, created_at)
         select $2, 'fact', null, 'B', left(i.body, 40), i.body, 'worker', $1, p.id, 'ornek-reader',
                1, i.body, 'checked', 'live', 'holds', 'ornek-checker', 1, now(), now()
         from input i join p on p.start_char = i.at
         order by i.at
         returning id, passage_id
       )
       select i.key, c.id::text as id from input i
       join p on p.start_char = i.at join c on c.passage_id = p.id`,
      [record, brain, keys, bodies, seq],
      true,
    );
    seq += keys.length;
    for (const row of planted) stored.set(row.key, row.id);
    expect(stored.size).toBe(keys.length);
  });
  afterAll(() => pool?.end());

  describe("curly and angle quote marks are spaces, on both sides (M2)", () => {
    it("a fact “Örnek kelime” is found by Örnek, and by “Örnek” in the question", async () => {
      const id = await fact("Belge “Mümtazkelime sözcüğü” dedi");
      const two = await fact("Belge «Zeybekotu» ve Mümtaz’ın işi");
      expect(await byWords("mümtazkelime")).toContain(id);
      expect(await byWords("“Mümtazkelime”")).toContain(id);
      expect(await byWords("sözcüğü”")).toContain(id);
      expect(await byWords("zeybekotu")).toContain(two);
      expect(await byWords("mümtaz")).toContain(two);
      expect(await byWords("‘Mümtaz’in")).toContain(two);
    });
  });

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
    it("the word is searched in its decomposed form (NFC in code)", async () => {
      const f = await fact("Kayıt: yeni şubeler açıldı.");
      expect(await byWords("şube".normalize("NFD"))).toContain(f);
      expect(await byWords("İZMİR".normalize("NFD"))).toContain(stored.get("L:İZMİR"));
    });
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

  describe("a fact found only by the plain-letter road ranks below an exact hit", () => {
    const top40 = async (words: string[]) =>
      (await data.findFacts(brain, view, { names: [], words })).facts.slice(0, 40);
    it("the real fact of ölüm stays in the top 40 with 45 newer facts that say oldu", async () => {
      const real = await fact("Bey'in ölümü kayda geçti.", null, 30);
      for (let i = 0; i < 45; i++) await fact(`Toplantı ${i} sorunsuz oldu.`, null, 1);
      const top = await top40(["ölüm"]);
      expect(top.map((f) => f.id)).toContain(real);
      expect(top.find((f) => f.id === real)?.score).toBeGreaterThan(0);
      expect(top[0]?.id).toBe(real);
    }, 10_000);
    it("the real fact of dış stays in the top 40 with 45 newer facts that say diş", async () => {
      const real = await fact("Dış ticaret kaydı.", null, 30);
      for (let i = 0; i < 45; i++) await fact(`Diş kliniği ${i}.`, null, 1);
      const top = await top40(["dış"]);
      expect(top.map((f) => f.id)).toContain(real);
      expect(top.find((f) => f.id === real)?.score).toBeGreaterThan(0);
      expect(top[0]?.id).toBe(real);
    }, 10_000);
    it("a plain-letter hit alone scores half of a Turkish hit", async () => {
      const plain = await fact("Kayıt: yeni sirket kuruldu.");
      const turkish = await fact("Kayıt: yeni şirket kuruldu.");
      const found = (await data.findFacts(brain, view, { names: [], words: ["şirket"] })).facts;
      const plainScore = found.find((f) => f.id === plain)?.score ?? 0;
      const turkishScore = found.find((f) => f.id === turkish)?.score ?? 0;
      expect(plainScore).toBeGreaterThan(0);
      expect(turkishScore).toBeCloseTo(plainScore * 2, 4);
    });
  });

  describe("names", () => {
    it("whole names in plain capitals are found by their plain form, both ways", async () => {
      const t = await thing("ORNEK BILISIM");
      const u = await thing("ORNEK KIMYA");
      const a = await fact("Kayıt bilişim.", t);
      const b = await fact("Kayıt kimya.", u);
      expect(await byNames("ornek bilisim")).toContain(a);
      expect(await byNames("Örnek Kimya")).toContain(b);
      expect(await byNames("örnek bilişim")).toContain(a);
    });
    it("only whole names: a near name is not pulled in by the plain form", async () => {
      const t = await thing("ORNEK MERKEZ ANONIM");
      const f = await fact("Kayıt merkez.", t);
      expect(await byNames("Örnek Uzak Anonim")).not.toContain(f);
    });
    it("a name stored decomposed (NFD) is found", async () => {
      const t = await thing("ÇÖĞÜŞ ŞİRKET".normalize("NFD"));
      const f = await fact("Kayıt nfd ad.", t);
      expect(await byNames("çöğüş şirket")).toContain(f);
    });
    it("an other name in Turkish capitals is found by small letters and by capitals", async () => {
      const t = await thing("Örnek Ana Ad", ["ÇÖĞÜŞ IŞIK"]);
      const f = await fact("Kayıt takma ad.", t);
      expect(await byNames("çöğüş ışık")).toContain(f);
      expect(await byNames("ÇÖĞÜŞ IŞIK")).toContain(f);
    });
    it("a name is found by a near name once the Turkish capitals are folded", async () => {
      const t = await thing("ÖRNEK İZMİR DEPOSU");
      const f = await fact("Kayıt depo.", t);
      expect(await byNames("örnek izmir depo")).toContain(f);
    });
    it("an other name is found by a near name once the Turkish capitals are folded", async () => {
      const t = await thing("Örnek Ana Bir", ["ÖRNEK İZMİR AMBARI"]);
      const f = await fact("Kayıt ambar.", t);
      expect(await byNames("örnek izmir ambar")).toContain(f);
    });
    it("an other name made of plain capitals is found by its plain form (I-heavy)", async () => {
      const t = await thing("Örnek Ana İki", ["ORNEK BILISIM"]);
      const f = await fact("Kayıt ikinci bilişim.", t);
      expect(await byNames("ornek bilisim")).toContain(f);
    });
    it("an other name in plain capitals is found by its plain form", async () => {
      const t = await thing("Örnek Başka Ad", ["ORNEK SIRKET"]);
      const f = await fact("Kayıt başka ad.", t);
      expect(await byNames("ornek sirket")).toContain(f);
    });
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
    it("a statement stored decomposed (NFD) is found like the composed one", async () => {
      const f = await fact("Kayıt: İZMİR'DEKİ ŞUBE açıldı.".normalize("NFD"));
      const g = await fact("Kayıt: yeni şubeler açıldı.".normalize("NFD"));
      expect(await byWords("izmir")).toContain(f);
      expect(await byWords("şube")).toContain(g);
    });
    it("fold in code makes decomposed text composed", () => {
      expect(fold("İZMİR".normalize("NFD"))).toBe("izmir");
      expect(fold("ŞUBE".normalize("NFD"))).toBe("şube");
    });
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
    }, 10_000);
  });
});
