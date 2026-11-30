// B3b: one title fact for each passages-only record, made by code. Made-up "Örnek" text only.
// Each test fails when its rule is taken out of src/data/title-facts.ts or src/load/title-facts.ts.

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createData, type Data } from "../../src/data/index.js";
import { titleLine } from "../../src/data/title-facts.js";
import { loadTitleFacts } from "../../src/load/title-facts.js";
import { nodePool } from "../../src/platform/node.js";
import { ACCESS_URL, asOwner, unique } from "./support.js";

describe("a title fact for each passages-only record (B3b)", () => {
  let pool: ReturnType<typeof nodePool>;
  let data: Data;
  let brain = "";
  let seq = 0;

  async function record(
    level: number,
    bulk: boolean,
    passages: { page: number; at: number; body: string }[],
  ) {
    const id = (
      await asOwner<{ id: string }>(
        `insert into record (brain_id, kind, origin, title, state, sensitivity, meta)
         values ($1, 'note', 'typed', $2, 'parsed', $3, $4::jsonb) returning id::text`,
        [
          brain,
          `Örnek belge ${seq++}`,
          level,
          JSON.stringify(bulk ? { passages_only: "yes" } : {}),
        ],
        true,
      )
    )[0]?.id as string;
    // The first passage gets the HIGHEST id, so it is not the first by id: only its page makes it first.
    for (const [n, p] of passages.entries()) {
      const pid = `${String(passages.length - n).padStart(8, "0")}-0000-4000-8000-${String(seq).padStart(12, "0")}`;
      await asOwner(
        `insert into passage (id, record_id, brain_id, page, start_char, end_char, body, sensitivity)
         values ($8::uuid, $1, $2, $3, $4, $5, $6, $7)`,
        [id, brain, p.page, p.at, p.at + p.body.length, p.body, level, pid],
        true,
      );
    }
    return id;
  }
  const factsOf = (recordId: string) =>
    asOwner<{
      kind: string;
      origin: string;
      body: string;
      quote: string;
      short: string;
      sensitivity: number;
      passage_body: string;
      section_code: string;
    }>(
      `select c.kind, c.origin, c.body, c.quote, c.short, c.sensitivity, p.body as passage_body, c.section_code
         from claim c join passage p on p.id = c.passage_id where c.record_id = $1`,
      [recordId],
      true,
    );
  const run = () => loadTitleFacts({ data, brainId: brain, say: () => {} });

  beforeAll(async () => {
    pool = nodePool(ACCESS_URL, () => {});
    data = createData(pool);
    brain = (
      await asOwner<{ id: string }>(
        "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Şirket') returning id::text",
        [unique("ornek-title")],
      )
    )[0]?.id as string;
  });
  afterAll(() => pool?.end());

  it("the title line is a piece of the passage, word for word", () => {
    expect(titleLine("\n# Örnek Başlık Satırı\n\nGövde.")).toBe("Örnek Başlık Satırı");
    expect(titleLine("---\n***\nİlk satır burada\nikinci")).toBe("İlk satır burada");
    expect(titleLine("... ---")).toBeNull();
    const long = `Örnek ${"uzun ".repeat(60)}`;
    expect(long.includes(titleLine(long) as string)).toBe(true);
  });

  it("writes ONE fact for a record, quoted word for word from its first passage (not the first by id)", async () => {
    const id = await record(3, true, [
      { page: 1, at: 0, body: "# Örnek Başlık Satırı\n\nİlk paragraf burada." },
      { page: 2, at: 50, body: "# Başka bir başlık\n\nİkinci sayfa." },
      { page: 3, at: 90, body: "Üçüncü sayfa." },
    ]);
    const done = await run();
    expect(done.written).toBeGreaterThanOrEqual(1);
    const facts = await factsOf(id);
    expect(facts).toHaveLength(1);
    expect(facts[0]).toMatchObject({
      kind: "fact",
      origin: "import",
      body: "Örnek Başlık Satırı",
      quote: "Örnek Başlık Satırı",
      short: "Örnek Başlık Satırı",
    });
    expect(facts[0]?.passage_body.includes(facts[0]?.quote ?? "!")).toBe(true);
    expect(facts[0]?.passage_body.startsWith("# Örnek Başlık Satırı")).toBe(true);
    // The record's level is the fact's level.
    expect(facts[0]?.sensitivity).toBe(3);
  });

  it("a second run writes nothing more, and a record not kept passages-only gets no fact", async () => {
    const plain = await record(3, false, [{ page: 1, at: 0, body: "# Örnek düz belge\n\nmetin" }]);
    const bulk = await record(3, true, [{ page: 1, at: 0, body: "# Örnek toplu belge\n\nmetin" }]);
    expect((await run()).written).toBe(1);
    expect((await run()).written).toBe(0);
    expect(await factsOf(plain)).toEqual([]);
    expect(await factsOf(bulk)).toHaveLength(1);
  });

  it("a record with no title line gets no fact", async () => {
    const id = await record(3, true, [{ page: 1, at: 0, body: "... --- ***" }]);
    const done = await run();
    expect(done.noTitle).toBeGreaterThanOrEqual(1);
    expect(await factsOf(id)).toEqual([]);
  });

  it("the rule for who sees a passage shows the record, and a record at a hidden level stays hidden from a lower asker", async () => {
    brain = (
      await asOwner<{ id: string }>(
        "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Şirket') returning id::text",
        [unique("ornek-title")],
      )
    )[0]?.id as string;
    await record(1, true, [{ page: 1, at: 0, body: "# Örnek açık belge\n\nherkes görür" }]);
    await record(3, true, [{ page: 1, at: 0, body: "# Örnek gizli belge\n\nkişisel veri" }]);
    const view = (level: number) => ({ level, sections: ["I"] });
    expect((await data.countPassages(brain, view(4))).visible).toBe(0);
    await run();
    expect((await data.countPassages(brain, view(2))).visible).toBe(1);
    expect((await data.countPassages(brain, view(3))).visible).toBe(2);
    expect((await data.countPassages(brain, view(1))).visible).toBe(1);
    const found = await data.findPassages(brain, view(2), { words: ["belge"] });
    expect(found.passages.map((p) => p.body)).toEqual(["# Örnek açık belge\n\nherkes görür"]);
  });

  it("makes no model call: no request leaves the process and no step is written", async () => {
    await record(1, true, [{ page: 1, at: 0, body: "# Örnek sessiz belge\n\nmetin" }]);
    const steps = () => asOwner<{ n: number }>("select count(*)::int as n from run_step", [], true);
    const before = (await steps())[0]?.n;
    const fetcher = vi.spyOn(globalThis, "fetch");
    expect((await run()).written).toBe(1);
    expect(fetcher).not.toHaveBeenCalled();
    fetcher.mockRestore();
    expect((await steps())[0]?.n).toBe(before);
  });
});
