// R7: the Answerer's search scores a fact by the question's words it holds, each word weighted by
// how rare it is among the facts the asker may see. Made-up "Örnek" text only. Each test fails
// when its rule is taken out of src/data/answer.ts.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createData, type Data } from "../../src/data/index.js";
import { nodePool } from "../../src/platform/node.js";
import { ACCESS_URL, asOwner, unique } from "./support.js";

type Opts = {
  about?: string | null;
  section?: string;
  stated?: number;
  from?: string | null;
  id?: string;
  kind?: string;
  to?: string | null;
  writtenDaysAgo?: number;
};

describe("the search scores by matched words (R7)", () => {
  let data: Data;
  let pool: ReturnType<typeof nodePool>;
  let brain = "";
  let record = "";
  let seq = 0;
  const view = { level: 2, sections: ["B"] };

  async function fact(statement: string, o: Opts = {}) {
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
        `insert into claim (id, brain_id, kind, about_id, to_id, section_code, short, body, origin, record_id,
                            passage_id, worker, worker_version, quote, trust, state, check_verdict,
                            checked_by_worker, checked_by_version, checked_at, created_at, relation,
                            true_from, sensitivity_stated)
         values (coalesce($8::uuid, gen_random_uuid()), $1, $12::text, $2, $13::uuid, $9, $3, $4, 'worker', $5, $6,
                 'ornek-reader', 1, $4, 'checked', 'live', 'holds', 'ornek-checker', 1, now(),
                 now() - make_interval(days => $7::int), case when $12 = 'relation' then 'part_of' end, $10::date, $11::smallint)
         returning id::text`,
        [
          brain,
          o.about ?? null,
          statement.slice(0, 40),
          statement,
          record,
          passage,
          o.writtenDaysAgo ?? 0,
          o.id ?? null,
          o.section ?? "B",
          o.from ?? null,
          o.stated ?? null,
          o.kind ?? "fact",
          o.to ?? null,
        ],
        true,
      )
    )[0]?.id as string;
  }
  async function thing(name: string) {
    return (
      await asOwner<{ id: string }>(
        `insert into thing (brain_id, kind, name, section_code)
         values ($1, 'company', $2, 'B') returning id::text`,
        [brain, name],
        true,
      )
    )[0]?.id as string;
  }
  const find = async (words: string[], names: string[] = []) =>
    (await data.findFacts(brain, view, { names, words })).facts;

  async function newBrain() {
    brain =
      (
        await asOwner<{ id: string }>(
          "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Şirket') returning id::text",
          [unique("ornek-score")],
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
  }

  beforeAll(() => {
    pool = nodePool(ACCESS_URL, () => {});
    data = createData(pool);
  });
  afterAll(() => pool?.end());

  it("the one fact that holds all three words is in the first 40, among 60 that hold one common word", async () => {
    await newBrain();
    const holding = await thing("Örnek Holding");
    for (let i = 0; i < 60; i++) {
      await fact(`Örnek Holding sözleşme ${i} kaydı.`, { about: holding, from: "2026-03-01" });
    }
    const target = await fact("Bu sözleşme için teminat mektubu limiti belirlendi.", {
      from: "2020-01-01",
    });
    const found = await find(["sözleşme", "teminat", "limit"], ["Örnek Holding"]);
    expect(found.slice(0, 40).map((f) => f.id)).toContain(target);
    expect(found[0]?.id).toBe(target);
  }, 15_000);

  it("a name hit alone does not outrank a fact that holds most of the words", async () => {
    await newBrain();
    const holding = await thing("Örnek Holding");
    for (let i = 0; i < 5; i++) await fact(`Örnek Holding genel not ${i}.`, { about: holding });
    const most = await fact("Hisse devri ve teminat konuşuldu.", { from: "2019-01-01" });
    const found = await find(["hisse", "devri", "teminat"], ["Örnek Holding"]);
    expect(found[0]?.id).toBe(most);
  });

  it.each([
    ["exact", "Yeni şirket kayıt açıldı burada."],
    ["only without Turkish letters", "Yeni sirket kayit acildi burada."],
  ])(
    "a bare majority of the words (%s) beats a name alone and a name with a link",
    async (_how, text) => {
      await newBrain();
      const holding = await thing("Örnek Holding");
      const other = await thing("Örnek Iştirak");
      for (let i = 0; i < 5; i++) await fact(`Örnek Holding genel not ${i}.`, { about: holding });
      await fact("Örnek Holding ve Örnek Iştirak bağlıdır.", {
        about: holding,
        to: other,
        kind: "relation",
      });
      for (let i = 0; i < 4; i++) await fact(`Eski şirket kayıt ${i} tutuldu.`);
      await fact("Teminat mektubu ayrı verildi.");
      const target = await fact(text, { from: "2019-01-01" });
      const found = await find(["şirket", "kayıt", "teminat"], ["Örnek Holding"]);
      const score = (id: string) => found.find((f) => f.id === id)?.score ?? 0;
      const named = found.filter((f) => /Örnek Holding/.test(f.statement));
      expect(named.length).toBe(6);
      for (const n of named) expect(score(target)).toBeGreaterThan(n.score);
    },
  );

  it("a rarer word outweighs a common one", async () => {
    await newBrain();
    for (let i = 0; i < 10; i++) await fact(`Kayıt ${i}: ortak konu görüşüldü.`);
    const common = await fact("Ortak konu bu kayıtta da var.", { from: "2026-05-01" });
    const rare = await fact("Nadir kelime yalnız burada geçer.", { from: "2020-05-01" });
    const found = await find(["ortak", "nadir"]);
    const ids = found.map((f) => f.id);
    expect(ids.indexOf(rare)).toBeLessThan(ids.indexOf(common));
    expect(found.find((f) => f.id === rare)?.score).toBeGreaterThan(
      found.find((f) => f.id === common)?.score ?? 0,
    );
  });

  it("facts the asker may not see never change the order or the scores", async () => {
    await newBrain();
    for (let i = 0; i < 10; i++) await fact(`Kayıt ${i}: ortak konu görüşüldü.`);
    const common = await fact("Ortak konu bu kayıtta da var.", { from: "2026-05-01" });
    const rare = await fact("Nadir kelime yalnız burada geçer.", { from: "2020-05-01" });
    const before = await find(["ortak", "nadir"]);
    // The rare word, many times, above the asker's level and in an area the asker cannot see.
    for (let i = 0; i < 60; i++) await fact(`Gizli nadir kelime ${i}.`, { stated: 4 });
    for (let i = 0; i < 60; i++) await fact(`Başka alan nadir kelime ${i}.`, { section: "D" });
    const after = await find(["ortak", "nadir"]);
    expect(after.map((f) => [f.id, f.score])).toEqual(before.map((f) => [f.id, f.score]));
    expect(after[0]?.id).toBe(rare);
    expect(after.map((f) => f.id)).toContain(common);
  }, 30_000);

  it("equal scores and no dates: the order is by id, not by when they were written", async () => {
    await newBrain();
    const hi = "ffffffff-0000-4000-8000-000000000001";
    const lo = "00000000-0000-4000-8000-000000000001";
    // The one with the higher id was written first, and a day earlier.
    await fact("Tekil kelime burada.", { id: hi, writtenDaysAgo: 2 });
    await fact("Tekil kelime orada.", { id: lo, writtenDaysAgo: 0 });
    const found = await find(["tekil"]);
    expect(found.map((f) => f.id)).toEqual([lo, hi]);
    // And the other way round: the order does not follow the write time either way.
    await newBrain();
    const hi2 = "ffffffff-0000-4000-8000-000000000003";
    const lo2 = "00000000-0000-4000-8000-000000000003";
    await fact("Tekil kelime burada.", { id: hi2, writtenDaysAgo: 0 });
    await fact("Tekil kelime orada.", { id: lo2, writtenDaysAgo: 2 });
    expect((await find(["tekil"])).map((f) => f.id)).toEqual([lo2, hi2]);
  });

  it("a dated fact is not pushed below an undated one of the same score", async () => {
    await newBrain();
    const dated = await fact("Tekil kelime tarihli.", {
      from: "2018-01-01",
      id: "ffffffff-0000-4000-8000-000000000002",
    });
    const undated = await fact("Tekil kelime tarihsiz.", {
      id: "00000000-0000-4000-8000-000000000002",
    });
    const newer = await fact("Tekil kelime daha yeni.", { from: "2024-01-01" });
    expect((await find(["tekil"])).map((f) => f.id)).toEqual([newer, dated, undated]);
  });
});
