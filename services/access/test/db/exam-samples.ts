// Task E6, part 2: the samples and the plain results page, on a Brain made of made-up "Örnek" data.
// Like exam.ts, this is not a test file of its own: model.test.ts calls sampleTests().

import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CORE_SCHEMA, dump, load } from "js-yaml";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { engineResults } from "../../src/cli/engine-results.js";
import { createExamData, type ExamData } from "../../src/data/exam.js";
import { createSampleData, MixedExamRun, type SampleData } from "../../src/data/exam-samples.js";
import { readAims } from "../../src/exam/aims.js";
import { gather, renderPage } from "../../src/exam/results.js";
import { drawSamples, FILES, readFacts, readPairs, readPieces } from "../../src/exam/samples.js";
import { nodePool } from "../../src/platform/node.js";
import { ACCESS_URL, asOwner, unique } from "./support.js";

const WORDS = (n: number, tag: string) =>
  Array.from({ length: n }, (_, i) => `kelime${i % 7}`).join(" ") + ` ${tag}`;

type Made = {
  brain: { id: string; slug: string };
  records: { id: string; passage: string; set: "A" | "B" | "C" }[];
  checked: string[];
  broken: string[];
  /** Facts that are not Checked: one Not sure, one with no verdict yet, in a record under the cap. */
  drafts: string[];
};

async function world(): Promise<Made> {
  const rows = await asOwner<{ id: string; slug: string }>(
    "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Şirket') returning id::text, slug",
    [unique("ornek-samples")],
  );
  const brain = { id: rows[0]?.id ?? "", slug: rows[0]?.slug ?? "" };
  const made: Made = { brain, records: [], checked: [], broken: [], drafts: [] };
  for (let r = 0; r < 9; r++) {
    const set = r < 4 ? "A" : r < 7 ? "B" : "C";
    const rec = await asOwner<{ id: string }>(
      `insert into record (brain_id, kind, origin, title, state, sensitivity, doc_date)
       values ($1, 'note', 'typed', $2, 'parsed', 1, '2026-02-01') returning id::text`,
      [brain.id, `Örnek belge ${r}`],
      true,
    );
    const recordId = rec[0]?.id ?? "";
    const body = `${WORDS(90, `son${r}`)} Örnek Yapı ${r}. şirketi ${r} yeni depo açtı ve bunu mart ayında duyurdu. ${WORDS(60, "bitti")}`;
    const p = await asOwner<{ id: string }>(
      `insert into passage (record_id, brain_id, page, start_char, end_char, body, sensitivity)
       values ($1, $2, 1, 0, $3, $4, 1) returning id::text`,
      [recordId, brain.id, body.length, body],
      true,
    );
    const passage = p[0]?.id ?? "";
    made.records.push({ id: recordId, passage, set });
    await asOwner(
      `insert into task (brain_id, worker, kind, trigger, input, state)
       values ($1, 'reader', 'research', 'hand', jsonb_build_object('record_id', $2::text), 'done')`,
      [brain.id, recordId],
    );
    const thing = await asOwner<{ id: string }>(
      "insert into thing (brain_id, kind, name, section_code) values ($1, 'company', $2, 'B') returning id::text",
      [brain.id, `Örnek Şirket ${r}`],
      true,
    );
    const quote = `Örnek Yapı ${r}. şirketi ${r} yeni depo açtı ve bunu mart ayında duyurdu`;
    for (let k = 0; k < 8; k++) {
      const c = await asOwner<{ id: string }>(
        `insert into claim (brain_id, kind, about_id, section_code, short, body, origin, record_id, passage_id, quote,
                            worker, state, trust, check_verdict, checked_by_worker, checked_at)
         values ($1, 'fact', $2, 'B', 'Örnek', $3, 'worker', $4, $5, $6, 'reader', 'live', 'checked', 'holds', 'checker', now())
         returning id::text`,
        [brain.id, thing[0]?.id, `Örnek bilgi ${r}-${k}: depo açıldı.`, recordId, passage, quote],
        true,
      );
      made.checked.push(c[0]?.id ?? "");
    }
    if (r < 7) {
      const c = await asOwner<{ id: string }>(
        `insert into claim (brain_id, kind, about_id, section_code, short, body, origin, record_id, passage_id, quote,
                            worker, state, trust, check_verdict, checked_by_worker, checked_at, retired_reason)
         values ($1, 'fact', $2, 'B', 'Örnek', $3, 'worker', $4, $5, $6, 'reader', 'rejected', 'draft', 'broken', 'checker', now(), 'quote_does_not_say_it')
         returning id::text`,
        [
          brain.id,
          thing[0]?.id,
          `Örnek yanlış bilgi ${r}: depo kapandı.`,
          recordId,
          passage,
          quote,
        ],
        true,
      );
      made.broken.push(c[0]?.id ?? "");
    }
  }
  // A tenth record in set C with no Checked fact and two Drafts: under the cap, so a pool that
  // took Drafts as Checked would draw them.
  const rec = await asOwner<{ id: string }>(
    `insert into record (brain_id, kind, origin, title, state, sensitivity, doc_date)
     values ($1, 'note', 'typed', 'Örnek taslak belge', 'parsed', 1, '2026-02-01') returning id::text`,
    [brain.id],
    true,
  );
  const recordId = rec[0]?.id ?? "";
  const body = `${WORDS(90, "taslak")} Örnek Taslak şirketi yeni depo açtı ve bunu mart ayında duyurdu. ${WORDS(60, "bitti")}`;
  const p = await asOwner<{ id: string }>(
    `insert into passage (record_id, brain_id, page, start_char, end_char, body, sensitivity)
     values ($1, $2, 1, 0, $3, $4, 1) returning id::text`,
    [recordId, brain.id, body.length, body],
    true,
  );
  made.records.push({ id: recordId, passage: p[0]?.id ?? "", set: "C" });
  for (const verdict of ["not_sure", null]) {
    const c = await asOwner<{ id: string }>(
      `insert into claim (brain_id, kind, section_code, short, body, origin, record_id, passage_id, quote,
                          worker, state, trust, check_verdict, checked_by_worker, checked_at)
       values ($1, 'fact', 'B', 'Örnek', 'Örnek taslak bilgi.', 'worker', $2, $3, 'Örnek Taslak şirketi yeni depo açtı ve bunu mart ayında duyurdu',
               'reader', 'live', 'draft', $4, $5, $6) returning id::text`,
      [
        brain.id,
        recordId,
        p[0]?.id,
        verdict,
        verdict ? "checker" : null,
        verdict ? new Date().toISOString() : null,
      ],
      true,
    );
    made.drafts.push(c[0]?.id ?? "");
  }
  return made;
}

/** Things for the pairs: two merged on a hard key, two suggested, two near names kept apart. */
async function pairsFor(brain: string) {
  const thing = async (name: string) =>
    (
      await asOwner<{ id: string }>(
        "insert into thing (brain_id, kind, name, section_code) values ($1, 'company', $2, 'B') returning id::text",
        [brain, name],
        true,
      )
    )[0]?.id ?? "";
  const match = (a: string, b: string, basis: string, state: string) =>
    asOwner(
      `insert into thing_match (brain_id, a_id, b_id, basis, state, by_worker) values ($1, $2, $3, $4, $5, 'matcher')`,
      [brain, a, b, basis, state],
      true,
    );
  for (let i = 0; i < 2; i++) {
    const a = await thing(`Örnek Anonim ${i}`);
    const b = await thing(`Örnek Anonim Şirketi ${i}`);
    await match(a, b, "hard_key", "merged");
    await asOwner("update thing set merged_into = $2 where id = $1", [b, a], true);
    const c = await thing(`Örnek Liman ${i}`);
    const d = await thing(`Örnek Liman Ltd ${i}`);
    await match(c, d, "suggested", "suggested");
  }
  await thing("Örnek Kargo");
  await thing("Örnek Kargo Taşımacılık");
}

export function sampleTests() {
  describe("the samples and the results page (E6)", () => {
    let pool: ReturnType<typeof nodePool>;
    let exam: ExamData;
    let samples: SampleData;
    let made: Made;
    let setMap: string;
    const out = () => mkdtempSync(join(tmpdir(), "hq-samples-"));
    const shared = new Set<string>();
    const draw = (dir: string, seed?: number) =>
      drawSamples(
        { exam, samples },
        {
          brainId: made.brain.id,
          setMapText: setMap,
          ...(seed === undefined ? {} : { seed }),
          out: dir,
          shared,
        },
      );
    const yamlOf = (file: string) =>
      load(readFileSync(file, "utf8"), { schema: CORE_SCHEMA }) as {
        items: Record<string, unknown>[];
      } & Record<string, unknown>;

    beforeAll(async () => {
      pool = nodePool(ACCESS_URL, () => {});
      exam = createExamData(pool);
      samples = createSampleData(pool);
      made = await world();
      await pairsFor(made.brain.id);
      setMap = dump({ sets: Object.fromEntries(made.records.map((r) => [r.id, r.set])) });
    });
    afterAll(() => pool.end());

    it("draws the facts: at most 5 a source, every Broken fact, 10 Checked and all 7 Broken marked by both", async () => {
      const dir = out();
      const done = await draw(dir);
      expect(done.ok).toBe(true);
      const manifest = yamlOf(join(dir, FILES.factsManifest)) as unknown as {
        items: {
          item: string;
          claim: string;
          record: string;
          kind: string;
          set: string;
          markers: number[];
        }[];
      };
      const checked = manifest.items.filter((i) => i.kind === "checked");
      const per = new Map<string, number>();
      for (const i of checked) per.set(i.record, (per.get(i.record) ?? 0) + 1);
      expect(Math.max(...per.values())).toBe(5);
      expect(checked).toHaveLength(45);
      expect(
        manifest.items
          .filter((i) => i.kind === "broken")
          .map((i) => i.claim)
          .sort(),
      ).toEqual([...made.broken].sort());
      expect(
        manifest.items.filter((i) => i.markers.length === 2 && i.kind === "checked"),
      ).toHaveLength(10);
      expect(
        manifest.items.filter((i) => i.markers.length === 2 && i.kind === "broken"),
      ).toHaveLength(7);
      for (const c of checked) expect(made.checked).toContain(c.claim);
      // Sets by their share: 4 records, 3 records, 2 records of equal size.
      const bySet = (s: string) => checked.filter((i) => i.set === s).length;
      expect([bySet("A"), bySet("B"), bySet("C")]).toEqual([20, 15, 10]);
    });

    it("the same seed writes the same files; another seed writes other ones", async () => {
      const a = out();
      const b = out();
      const c = out();
      await draw(a, 11);
      await draw(b, 11);
      await draw(c, 12);
      for (const f of [FILES.factsManifest, FILES.pairsManifest, FILES.piecesManifest]) {
        expect(readFileSync(join(a, f), "utf8")).toBe(readFileSync(join(b, f), "utf8"));
      }
      expect(readFileSync(join(a, FILES.factsManifest), "utf8")).not.toBe(
        readFileSync(join(c, FILES.factsManifest), "utf8"),
      );
    });

    it("the marker sees the source window and never the Checker's verdict", async () => {
      const dir = out();
      await draw(dir);
      for (const n of [1, 2] as const) {
        const text = readFileSync(join(dir, FILES.marker(n)), "utf8");
        expect(text).toMatch(
          /⟦Örnek Yapı \d\. şirketi \d yeni depo açtı ve bunu mart ayında duyurdu⟧/,
        );
        expect(text).toContain("window:");
        expect(text).not.toMatch(
          /broken|rejected|retired|quote_does_not_say_it|check_verdict|trust|holds|checked/i,
        );
      }
      const pairs = readFileSync(join(dir, FILES.pairsSheet), "utf8");
      expect(pairs).not.toMatch(/merged|suggested|hard_key|apart/i);
    });

    it("no Draft is ever drawn as a Checked fact", async () => {
      const dir = out();
      await draw(dir);
      const manifest = yamlOf(join(dir, FILES.factsManifest)) as unknown as {
        items: { claim: string }[];
      };
      const drawn = manifest.items.map((i) => i.claim);
      for (const d of made.drafts) expect(drawn).not.toContain(d);
      const pool = await samples.factCandidates(made.brain.id, "checked");
      expect(pool.map((c) => c.claim).sort()).toEqual([...made.checked].sort());
    });

    it("a second draw into a folder that holds sheets is refused, and a filled sheet stays", async () => {
      const dir = out();
      expect((await draw(dir)).ok).toBe(true);
      const file = join(dir, FILES.marker(1));
      writeFileSync(file, "marker: 1\nitems: []\n# filled by a person\n");
      const again = await draw(dir);
      expect(again.ok).toBe(false);
      expect(!again.ok && again.problems.join(" ")).toMatch(/already holds/);
      expect(readFileSync(file, "utf8")).toContain("filled by a person");
    });

    it("draws the pairs: merges, suggestions, and the near names kept apart", async () => {
      const dir = out();
      const done = await draw(dir);
      expect(done.ok && done.summary.pairs).toEqual({
        merged: 2,
        suggested: 2,
        apart: expect.any(Number),
      });
      const manifest = yamlOf(join(dir, FILES.pairsManifest)) as unknown as {
        items: { call: string }[];
      };
      expect(manifest.items.filter((i) => i.call === "apart").length).toBeGreaterThanOrEqual(1);
      expect(manifest.items.length).toBe(4 + (done.ok ? done.summary.pairs.apart : 0));
    });

    it("draws 9 pieces from the 9 sources the Reader finished", async () => {
      const dir = out();
      const done = await draw(dir);
      expect(done.ok && done.summary.pieces).toBe(9);
      const sheet = yamlOf(join(dir, FILES.piecesSheet));
      expect(sheet.items).toHaveLength(9);
      expect((sheet.items[0] as { engine_facts: string[] }).engine_facts.length).toBeGreaterThan(0);
    });

    it("refuses a set map that is not in the form", async () => {
      const bad = await drawSamples(
        { exam, samples },
        { brainId: made.brain.id, setMapText: "sets: {x: A}", out: out(), shared },
      );
      expect(bad.ok).toBe(false);
    });

    it("the page reads the filled sheets and the database, and every number is theirs", async () => {
      const dir = out();
      await draw(dir);
      // --- the people fill the sheets
      const manifest = yamlOf(join(dir, FILES.factsManifest)) as unknown as {
        items: { item: string; kind: string; markers: number[] }[];
      };
      const wrongChecked = new Set(
        manifest.items
          .filter((i) => i.kind === "checked" && i.markers.length === 1)
          .slice(0, 4)
          .map((i) => i.item),
      );
      const killedTrue = new Set(
        manifest.items
          .filter((i) => i.kind === "broken")
          .slice(0, 2)
          .map((i) => i.item),
      );
      const bothChecked = manifest.items.filter(
        (i) => i.kind === "checked" && i.markers.length === 2,
      );
      const disagree = bothChecked[0]?.item ?? "";
      for (const n of [1, 2] as const) {
        const file = join(dir, FILES.marker(n));
        const sheet = yamlOf(file);
        for (const it of sheet.items as { item: string; mark: string }[]) {
          const kind = manifest.items.find((m) => m.item === it.item)?.kind;
          it.mark =
            kind === "broken"
              ? killedTrue.has(it.item)
                ? "right"
                : "wrong"
              : wrongChecked.has(it.item) || (n === 2 && it.item === disagree)
                ? "wrong"
                : "right";
        }
        writeFileSync(file, dump(sheet));
      }
      const pairsManifest = yamlOf(join(dir, FILES.pairsManifest)) as unknown as {
        items: { item: string; call: string }[];
      };
      const pairSheet = yamlOf(join(dir, FILES.pairsSheet));
      let flipped = 0;
      for (const it of pairSheet.items as { item: string; answer: string }[]) {
        const call = pairsManifest.items.find((p) => p.item === it.item)?.call;
        const agree = call === "apart" ? "different" : "same";
        // One suggestion the person calls different.
        const flip = call === "suggested" && flipped === 0;
        if (flip) flipped += 1;
        it.answer = flip ? "different" : agree;
      }
      writeFileSync(join(dir, FILES.pairsSheet), dump(pairSheet));
      const pieceSheet = yamlOf(join(dir, FILES.piecesSheet));
      (pieceSheet.items as { facts: { fact: string; caught: string }[]; done: boolean }[]).forEach(
        (p, i) => {
          p.facts = [
            { fact: "Örnek depo açıldı.", caught: "yes" },
            { fact: "Örnek ikinci bilgi.", caught: i === 0 ? "no" : "yes" },
          ];
          p.done = true;
        },
      );
      writeFileSync(join(dir, FILES.piecesSheet), dump(pieceSheet));

      // --- the exam's marks, in the database: 2 made-up answers fail it
      const run = await asOwner<{ id: string }>(
        "insert into exam_run (brain_id) values ($1) returning id::text",
        [made.brain.id],
        true,
      );
      const person = await asOwner<{ id: string }>(
        "insert into person (email, name) values ($1, 'Örnek Kişi') returning id::text",
        [`${unique()}@example.com`],
      );
      for (const [i, mark] of ["right", "partly", "missed", "right"].entries()) {
        const q = await asOwner<{ id: string }>(
          `insert into exam_question (brain_id, exam, kind, body, true_answer, true_by, asked_as_level, asked_as_sections, sensitivity_stated)
           values ($1, 'brain', 'lookup', $2, 'Örnek cevap', $3, 2, '{B}', 2) returning id::text`,
          [made.brain.id, `Örnek soru ${i}?`, person[0]?.id],
          true,
        );
        await asOwner(
          `insert into exam_mark (brain_id, run_id, question_id, mark, made_up, marked_by, marked_at)
           values ($1, $2, $3, $4, $5, $6, now())`,
          [made.brain.id, run[0]?.id, q[0]?.id, mark, i === 3, person[0]?.id],
          true,
        );
      }

      // --- steps, for cost and time
      const task = async (worker: string) =>
        (
          await asOwner<{ id: string }>(
            `insert into task (brain_id, worker, kind, trigger, state) values ($1, $2, 'research', 'hand', 'done') returning id::text`,
            [made.brain.id, worker],
          )
        )[0]?.id ?? "";
      const step = (t: string, n: number, worker: string, cost: string, ms: number, at: string) =>
        asOwner(
          `insert into run_step (task_id, n, brain_id, worker, kind, verb, cost_usd, ms, at) values ($1, $2, $3, $4, 'model', 'asked', $5::numeric, $6, $7::timestamptz)`,
          [t, n, made.brain.id, worker, cost, ms, at],
        );
      const reader = await task("reader");
      const checker = await task("checker");
      await step(reader, 1, "reader", "1.5", 100, "2026-11-26T10:00:00Z");
      await step(reader, 2, "reader", "0.5", 100, "2026-11-27T10:00:00Z");
      await step(checker, 1, "checker", "1", 100, "2026-11-27T11:00:00Z");
      const asks = [await task("answerer"), await task("answerer"), await task("answerer")];
      for (const [i, t] of asks.entries()) {
        await asOwner(
          `insert into answer (brain_id, task_id, question, known, found, ms_total, sensitivity) values ($1, $2, 'Örnek?', '[]', false, 1, 1)`,
          [made.brain.id, t],
          true,
        );
        await step(
          t,
          1,
          "answerer",
          String(0.01 * (i + 1)),
          1000 * (i + 1) * (i + 1),
          "2026-11-28T09:00:00Z",
        );
      }

      // An answer that never finished (ms_total empty) has steps too: it must not count.
      const unfinished = await task("answerer");
      await asOwner(
        `insert into answer (brain_id, task_id, question, known, found, ms_total, sensitivity) values ($1, $2, 'Örnek?', '[]', false, null, 1)`,
        [made.brain.id, unfinished],
        true,
      );
      await step(unfinished, 1, "answerer", "5", 99000, "2026-11-28T09:30:00Z");

      // --- the page
      const results = await gather(
        { exam, samples },
        { brainId: made.brain.id, slug: made.brain.slug, marks: dir, aims: readAims() },
      );
      const html = renderPage(results, new Date("2026-11-28T12:00:00Z"));

      // The independent count of the same things, from the files and tables read another way.
      const checkedN = manifest.items.filter((i) => i.kind === "checked").length;
      const rightN = checkedN - wrongChecked.size - 1; // one both-marked item the markers split on
      expect(html).toContain(
        `Doğru bilgiler</td><td class="n">${rightN} / ${checkedN} (%${((rightN * 100) / checkedN).toFixed(1).replace(".", ",")})`,
      );
      expect(html).toContain(`Doğrulayıcının yanlışlıkla elediği: 2 / 7`);
      expect(html).toContain(
        `İki işaretleyicinin aynı dediği: ${bothChecked.length + 7 - 1} / ${bothChecked.length + 7}`,
      );
      const pairs = await readPairs(dir);
      expect(pairs).toMatchObject({ marked: pairs?.pairs, wrongMerges: 0 });
      expect(html).toContain(
        `Aynı şey eşleşti</td><td class="n">${(pairs?.pairs ?? 0) - 1} / ${pairs?.pairs} (%`,
      );
      expect(await readPieces(dir)).toMatchObject({ done: 9, listed: 18, caught: 17 });
      expect(html).toContain("%94,4 (17 / 18)");
      // The exam: partly 0,5 + right 1 + right 1 = 2,5 of 4; the made-up answer fails it.
      expect(html).toContain('Beyin sınavı</td><td class="n">2,5 / 4');
      expect(html).toContain(
        "Beyin sınavı kaldı: bir uydurma cevap veya bir sızıntı var, puan ne olursa olsun.",
      );
      expect(html).toContain('Kaçırılan sayısı (Beyin sınavı)</td><td class="n">1<');
      // Cost: reader and checker 3 dollars over the checked facts. Days: 26th reader 1,5; 27th reader 0,5 and checker 1.
      const checkedInDb = await asOwner<{ n: string }>(
        "select count(*)::text n from claim where brain_id = $1 and trust = 'checked'",
        [made.brain.id],
        true,
      );
      const perFact = 3 / Number(checkedInDb[0]?.n);
      expect(html).toContain(
        `${perFact.toLocaleString("tr-TR", { minimumFractionDigits: 4, maximumFractionDigits: 4 })} $ her Kontrol Edilmiş bilgi için`,
      );
      expect(html).toContain('2026-11-26</td><td class="n">1,5000 $');
      expect(html).toContain('2026-11-27</td><td class="n">0,5000 $');
      // Answers: costs 0,01 0,02 0,03; times 1, 4, 9 seconds.
      expect(html).toContain("ortalama 0,0200 $, en pahalı 0,0300 $");
      expect(html).toContain("ortanca 4,0 sn, en yavaş 9,0 sn");
    });

    it("with no marks anywhere the page says so and shows no result", async () => {
      const empty = await world();
      const dir = out();
      const results = await gather(
        { exam, samples },
        { brainId: empty.brain.id, slug: empty.brain.slug, marks: dir, aims: readAims() },
      );
      const html = renderPage(results, new Date("2026-11-28T12:00:00Z"));
      expect(html.match(/henüz işaretlenmedi/g)?.length).toBeGreaterThanOrEqual(5);
      expect(html).not.toContain("kaldı");
      expect(await readFacts(dir)).toBeNull();
    }, 15_000);

    describe("which exam a run is (R6)", () => {
      // A Brain of its own, so the other tests' marks do not count here.
      const setup = async () => {
        const w = await world();
        const person = (
          await asOwner<{ id: string }>(
            "insert into person (email, name) values ($1, 'Örnek Kişi') returning id::text",
            [`${unique()}@example.com`],
          )
        )[0]?.id;
        const question = async (examName: string, n: number) =>
          (
            await asOwner<{ id: string }>(
              `insert into exam_question (brain_id, exam, kind, body, true_answer, true_by, asked_as_level, asked_as_sections, sensitivity_stated)
               values ($1, $2, 'lookup', $3, 'Örnek cevap', $4, 2, '{B}', 2) returning id::text`,
              [w.brain.id, examName, `Örnek ${examName} sorusu ${n}?`, person],
              true,
            )
          )[0]?.id ?? "";
        // One run at the given time, one mark per (question, mark).
        const run = async (at: string, marks: [string, string][]) => {
          const id =
            (
              await asOwner<{ id: string }>(
                "insert into exam_run (brain_id, started_at) values ($1, $2::timestamptz) returning id::text",
                [w.brain.id, at],
                true,
              )
            )[0]?.id ?? "";
          for (const [q, mark] of marks) {
            await asOwner(
              `insert into exam_mark (brain_id, run_id, question_id, mark, marked_by, marked_at)
               values ($1, $2, $3, $4, $5, now())`,
              [w.brain.id, id, q, mark, person],
              true,
            );
          }
          return id;
        };
        return { w, question, run };
      };
      const pageOf = async (w: Made) => {
        const results = await gather(
          { exam, samples },
          { brainId: w.brain.id, slug: w.brain.slug, marks: out(), aims: readAims() },
        );
        return { results, html: renderPage(results, new Date("2026-11-29T10:00:00Z")) };
      };

      it("two exams marked in one Brain both show, each under its name, brain first", async () => {
        const { w, question, run } = await setup();
        const team = await question("team", 1);
        const brain = await question("brain", 1);
        // The team exam was marked last; it must not take the place of the Brain exam.
        await run("2026-11-01T10:00:00Z", [[brain, "right"]]);
        await run("2026-11-02T10:00:00Z", [[team, "wrong"]]);
        const { results, html } = await pageOf(w);
        expect(results.exams.map((e) => e.exam)).toEqual(["brain", "team"]);
        expect(html).toContain('Beyin sınavı</td><td class="n">1,0 / 1');
        expect(html).toContain('Takım sınavı</td><td class="n">0,0 / 1');
        expect(html.indexOf("Beyin sınavı")).toBeLessThan(html.indexOf("Takım sınavı"));
      }, 15_000);

      it("the newer run of an exam wins over its older one", async () => {
        const { w, question, run } = await setup();
        const q = await question("brain", 1);
        const older = await run("2026-11-01T10:00:00Z", [[q, "right"]]);
        const newer = await run("2026-11-03T10:00:00Z", [[q, "wrong"]]);
        const { results } = await pageOf(w);
        expect(results.exams).toHaveLength(1);
        expect(results.exams[0]?.run).toBe(newer);
        expect(results.exams[0]?.run).not.toBe(older);
        expect(results.exams[0]?.marks).toEqual([{ mark: "wrong", made_up: false, leak: false }]);
      }, 15_000);

      it("a run whose marks span two exams is refused, not mixed", async () => {
        const { w, question, run } = await setup();
        const a = await question("brain", 1);
        const b = await question("team", 1);
        const mixed = await run("2026-11-01T10:00:00Z", [
          [a, "right"],
          [b, "right"],
        ]);
        const refused = await samples.markedRunsByExam(w.brain.id).catch((e: unknown) => e);
        expect(refused).toBeInstanceOf(MixedExamRun);
        expect((refused as MixedExamRun).runId).toBe(mixed);

        // The command says it in plain words, exits 1 and writes no page.
        const dir = out();
        const page = join(dir, "sonuc.html");
        const said: string[] = [];
        const status = await engineResults(
          { ACCESS_DATABASE_URL: ACCESS_URL },
          ["--brain", w.brain.slug, "--marks", dir, "--out", page],
          (line) => said.push(line),
        );
        expect(status).toBe(1);
        expect(said.join("\n")).toContain(`Run ${mixed} has marks for more than one exam`);
        expect(existsSync(page)).toBe(false);
      }, 15_000);

      it("one exam only works as before, and an exam with no marked run is left out", async () => {
        const { w, question, run } = await setup();
        const q = await question("brain", 1);
        await question("team", 1); // loaded, never marked
        await run("2026-11-01T10:00:00Z", [[q, "right"]]);
        const { results, html } = await pageOf(w);
        expect(results.exams.map((e) => e.exam)).toEqual(["brain"]);
        expect(html).toContain("Beyin sınavı");
        expect(html).not.toContain("Takım sınavı");
      }, 15_000);
    });
  });
}
