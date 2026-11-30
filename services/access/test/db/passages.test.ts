// S1a: who may see a passage, and how passages are scored. Made-up "Örnek" text only. Each test
// fails when its rule is taken out of src/data/passages.ts.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createData, type Data } from "../../src/data/index.js";
import { PASSAGE_FETCH_CAP } from "../../src/data/passages.js";
import { nodePool } from "../../src/platform/node.js";
import { ACCESS_URL, asOwner, unique } from "./support.js";

describe("passages: who sees them, and the search", () => {
  let data: Data;
  let pool: ReturnType<typeof nodePool>;
  let brain = "";
  let seq = 0;

  async function newBrain() {
    return (
      (
        await asOwner<{ id: string }>(
          "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Şirket') returning id::text",
          [unique("ornek-passage")],
        )
      )[0]?.id ?? ""
    );
  }
  /** A record (stated level) and one passage with this text. */
  async function source(text: string, level = 1, inBrain = brain, id: string | null = null) {
    const record = (
      await asOwner<{ id: string }>(
        `insert into record (brain_id, kind, origin, title, state, sensitivity)
         values ($1, 'note', 'typed', $2, 'parsed', $3) returning id::text`,
        [inBrain, `Örnek belge ${seq++}`, level],
        true,
      )
    )[0]?.id as string;
    const passage = (
      await asOwner<{ id: string }>(
        `insert into passage (id, record_id, brain_id, page, start_char, end_char, body, sensitivity)
         values (coalesce($5::uuid, gen_random_uuid()), $1, $2, 1, 0, $3, $4, 1) returning id::text`,
        [record, inBrain, text.length, text, id],
        true,
      )
    )[0]?.id as string;
    return { record, passage };
  }
  async function thing(name: string, section: string, kind = "company") {
    return (
      await asOwner<{ id: string }>(
        "insert into thing (brain_id, kind, name, section_code) values ($1, $2, $3, $4) returning id::text",
        [brain, kind, name, section],
        true,
      )
    )[0]?.id as string;
  }
  /** A fact read from a record's passage. */
  async function factOf(
    s: { record: string; passage: string },
    o: {
      section?: string;
      stated?: number;
      trust?: string;
      state?: string;
      id?: string;
      about?: string;
    } = {},
  ) {
    return (
      await asOwner<{ id: string }>(
        `insert into claim (id, brain_id, kind, section_code, short, body, origin, record_id, passage_id,
                            worker, worker_version, quote, trust, state, sensitivity_stated,
                            check_verdict, checked_by_worker, checked_by_version, checked_at, about_id)
         values (coalesce($8::uuid, gen_random_uuid()), $1, 'fact', $2, 'Örnek', 'Örnek bilgi.', 'worker', $3, $4,
                 'ornek-reader', 1, 'Örnek bilgi.', $5, $6, $7,
                 case when $5 = 'checked' then 'holds' end, case when $5 = 'checked' then 'ornek-checker' end,
                 case when $5 = 'checked' then 1 end, case when $5 = 'checked' then now() end, $9::uuid)
         returning id::text`,
        [
          brain,
          o.section ?? "B",
          s.record,
          s.passage,
          o.trust ?? "checked",
          o.state ?? "live",
          o.stated ?? null,
          o.id ?? null,
          o.about ?? null,
        ],
        true,
      )
    )[0]?.id as string;
  }
  const find = async (level: number, sections: string[], words: string[]) =>
    (await data.findPassages(brain, { level, sections }, { words })).passages;

  beforeAll(() => {
    pool = nodePool(ACCESS_URL, () => {});
    data = createData(pool);
  });
  afterAll(() => pool?.end());

  it("a passage whose record is above the asker's level is never found", async () => {
    brain = await newBrain();
    const s = await source("Örnek kira sözleşmesi bedeli açıklandı.", 3);
    await factOf(s, { stated: 3 });
    expect(await find(2, ["B"], ["kira"])).toEqual([]);
    expect((await find(3, ["B"], ["kira"])).map((p) => p.id)).toEqual([s.passage]);
  });

  it("a record at level 2 with one fact at level 4 hides its passage from a level-2 asker", async () => {
    brain = await newBrain();
    const s = await source("Örnek maaş tablosu burada yazılı.", 2);
    await factOf(s);
    await factOf(s, { stated: 4 });
    expect(await find(2, ["B"], ["maaş"])).toEqual([]);
    expect(await find(4, ["B"], ["maaş"])).toHaveLength(1);
  });

  it("one fact in another area hides the passage", async () => {
    brain = await newBrain();
    const a = await source("Örnek ihale şartnamesi teslim tarihi.", 1);
    await factOf(a);
    await factOf(a, { section: "I" });
    expect(await find(2, ["B"], ["ihale"])).toEqual([]);
    expect(await find(2, ["B", "I"], ["ihale"])).toHaveLength(1);
  });

  it("a fact about a thing the asker may not see (area or level) hides the passage that may name it", async () => {
    brain = await newBrain();
    const area = await thing("Örnek Gizli Ad Ltd.", "I");
    const a = await source("Örnek Gizli Ad Ltd. Bolu'da depo açtı.", 1);
    await factOf(a, { about: area });
    const person = await thing("Örnek Kişi", "B", "role");
    const b = await source("Örnek Kişi Bolu'da depo açtı.", 1);
    await factOf(b, { about: person });
    expect(await find(2, ["B"], ["Bolu'da"])).toEqual([]);
    expect(await find(3, ["B", "I"], ["Bolu'da"])).toHaveLength(2);
  });

  it("a draft or a retired fact outside the view hides the passage too", async () => {
    brain = await newBrain();
    const a = await source("Örnek garanti belgesi süresi uzatıldı.", 1);
    await factOf(a);
    await factOf(a, { section: "I", trust: "draft" });
    const b = await source("Örnek garanti belgesi notu.", 1);
    await factOf(b);
    await factOf(b, { section: "I", state: "rejected" });
    expect(await find(2, ["B"], ["garanti"])).toEqual([]);
  });

  it("a record with no fact is hidden, and the count says how many (level 4, all areas)", async () => {
    brain = await newBrain();
    const seen = await source("Örnek tedarik planı yazıldı.", 1);
    await factOf(seen);
    await source("Örnek tedarik planı eki.", 1);
    await source("Örnek tedarik planı notu.", 2);
    const all = ["B", "I"];
    expect((await find(4, all, ["tedarik"])).map((p) => p.id)).toEqual([seen.passage]);
    expect(await data.countPassages(brain, { level: 4, sections: all })).toEqual({
      all: 3,
      visible: 1,
      hiddenNoFacts: 2,
    });
  });

  it("never returns a passage of another Brain", async () => {
    brain = await newBrain();
    const other = await newBrain();
    const mine = brain;
    brain = other;
    const theirs = await source("Örnek lisans bedeli başka Beyin.", 1);
    await factOf(theirs);
    brain = mine;
    expect(await find(4, ["B"], ["lisans"])).toEqual([]);
  });

  it("scores by rare words: the passage with the rarer word comes first, plain letters count half", async () => {
    brain = await newBrain();
    for (let i = 0; i < 10; i++) {
      const s = await source(`Örnek toplantı notu ${i} sözleşme hakkında.`, 1);
      await factOf(s);
    }
    const rare = await source("Örnek toplantı notu teminat mektubu hakkında.", 1);
    await factOf(rare);
    const plain = await source("Ornek toplanti notu teminat hakkinda.", 1);
    await factOf(plain);
    const found = await find(2, ["B"], ["toplantı", "teminat"]);
    expect(found[0]?.id).toBe(rare.passage);
    expect(found[1]?.id).toBe(plain.passage);
    expect(found[0]?.score).toBeGreaterThan(found[1]?.score ?? 0);
    expect(found[1]?.score).toBeGreaterThan(found[2]?.score ?? 0);
  });

  it("ties go to the newer record date, even against the id order", async () => {
    brain = await newBrain();
    // The older record has the lower id: by id alone it would come first.
    const old = await source(
      "Örnek fatura ödeme günü.",
      1,
      brain,
      "00000000-0000-4000-8000-0000000000a1",
    );
    const fresh = await source(
      "Örnek fatura ödeme günü.",
      1,
      brain,
      "ffffffff-0000-4000-8000-0000000000a2",
    );
    await factOf(old);
    await factOf(fresh);
    await asOwner("update record set doc_date = '2020-01-01' where id = $1", [old.record], true);
    await asOwner("update record set doc_date = '2026-01-01' where id = $1", [fresh.record], true);
    expect((await find(2, ["B"], ["fatura"])).map((p) => p.id)).toEqual([
      fresh.passage,
      old.passage,
    ]);
  });

  it("a record with a date comes before one with none; equal in all, the lower id first", async () => {
    brain = await newBrain();
    const hi = await source(
      "Örnek sipariş teslim notu.",
      1,
      brain,
      "ffffffff-0000-4000-8000-0000000000b1",
    );
    const lo = await source(
      "Örnek sipariş teslim notu.",
      1,
      brain,
      "00000000-0000-4000-8000-0000000000b2",
    );
    const dated = await source(
      "Örnek sipariş teslim notu.",
      1,
      brain,
      "88888888-0000-4000-8000-0000000000b3",
    );
    for (const x of [hi, lo, dated]) await factOf(x);
    await asOwner("update record set doc_date = '2020-01-01' where id = $1", [dated.record], true);
    expect((await find(2, ["B"], ["sipariş"])).map((p) => p.id)).toEqual([
      dated.passage,
      lo.passage,
      hi.passage,
    ]);
  });

  it("a word inside curly quote marks is found, and a question word with marks too", async () => {
    brain = await newBrain();
    const s = await source("Örnek sözleşmede “teminat” ve ‘limit’ yazıyor.", 1);
    await factOf(s);
    expect((await find(2, ["B"], ["teminat"])).map((p) => p.id)).toEqual([s.passage]);
    expect((await find(2, ["B"], ["“limit”"])).map((p) => p.id)).toEqual([s.passage]);
  });

  it("no word found gives nothing", async () => {
    brain = await newBrain();
    const s = await source("Örnek fatura ödeme günü.", 1);
    await factOf(s);
    expect(await find(2, ["B"], ["bulunmayankelime"])).toEqual([]);
    expect(await find(2, ["B"], [])).toEqual([]);
  });

  it("the anchors are every fact of the record, so a later rise of any one moves the answer", async () => {
    brain = await newBrain();
    const s = await source("Örnek abonelik ücreti yenilendi.", 1);
    const a = await factOf(s);
    const b = await factOf(s);
    const c = await factOf(s, { stated: 3 });
    const got = await find(4, ["B"], ["abonelik"]);
    expect([...(got[0]?.anchors ?? [])].sort()).toEqual([a, b, c].sort());
    expect(got[0]?.recordTitle).toMatch(/^Örnek belge/);
    // B rises to level 4 later: the passage is hidden at level 2, and B is one of the anchors.
    await asOwner("update claim set sensitivity_stated = 4 where id = $1", [b], true);
    expect(await find(3, ["B"], ["abonelik"])).toEqual([]);
    expect((await find(4, ["B"], ["abonelik"]))[0]?.anchors).toContain(b);
  });

  it(`hands over at most ${PASSAGE_FETCH_CAP}`, async () => {
    brain = await newBrain();
    for (let i = 0; i < PASSAGE_FETCH_CAP + 5; i++) {
      const s = await source(`Örnek rapor satırı ${i} bütçe.`, 1);
      await factOf(s);
    }
    expect(await find(2, ["B"], ["bütçe"])).toHaveLength(PASSAGE_FETCH_CAP);
  }, 30_000);
});
