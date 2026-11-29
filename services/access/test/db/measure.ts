// Task Q1: `make`, `found` and `used` against a real database, with the fake model and made-up
// "Örnek" data. Not a test file of its own (its model calls write steps with a cost, and the
// month's cap is owned by model.test.ts, which calls measureTests() near its end).

import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { load } from "js-yaml";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { workersSync } from "../../src/cli/workers-sync.js";
import { createData, type Data } from "../../src/data/index.js";
import { createMeasureData } from "../../src/data/measure.js";
import { readQuestions, resultsPathOf } from "../../src/measure/file.js";
import { found, make, type Parts, used } from "../../src/measure/run.js";
import { createMeaning, type MeaningProvider } from "../../src/model/meaning.js";
import { nodePool } from "../../src/platform/node.js";
import { createHandlers } from "../../src/work/handlers.js";
import { fillMeanings } from "../../src/work/meaning-fill.js";
import type { LoopDeps } from "../../src/work/run.js";
import { FakeModel, fakeCards } from "../support/model.js";
import { TestClock } from "../support/platform.js";
import { ACCESS_URL, asOwner, unique } from "./support.js";

const STATEMENTS = [
  ["Örnek Yapı A.Ş.", "Örnek Yapı A.Ş. Ankara'da depo açtı."],
  ["Örnek Yapı A.Ş.", "Örnek Yapı A.Ş. Bursa'da ofis kiraladı."],
  ["Örnek Yapı A.Ş.", "Örnek Yapı A.Ş. İzmir'de şube kapattı."],
  ["Örnek Kuruluş A.Ş.", "Örnek Kuruluş A.Ş. Adana'da fabrika kurdu."],
  ["Örnek Kuruluş A.Ş.", "Örnek Kuruluş A.Ş. Mersin'de liman işletti."],
  ["Örnek Kuruluş A.Ş.", "Örnek Kuruluş A.Ş. Konya'da depo yaptı."],
] as const;

export function measureTests() {
  describe("the question measure (Q1)", () => {
    let pool: ReturnType<typeof nodePool>;
    let data: Data;
    let parts: Parts;
    let deps: LoopDeps;
    let fake: FakeModel;
    const clock = new TestClock();
    const dir = join(mkdtempSync(join(tmpdir(), "q1-")), "exam");
    const file = join(dir, "q1.yaml");
    const user = (r: { messages: { content: unknown }[] }) => String(r.messages[0]?.content ?? "");
    const block = (t: string) => JSON.parse(t.slice(t.indexOf("<data>") + 6, t.indexOf("</data>")));
    const sent = (kind: string) => fake.sent.map(user).filter((t) => t.startsWith(`${kind}:`));
    /** What the fake check says about every sentence. */
    let checkSays = true;

    /** The same six facts in a new Brain: new ids, the same files and quotes. */
    async function newBrain(base = 1) {
      const slug = unique("ornek-measure");
      const brain = (
        await asOwner<{ id: string }>(
          "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Şirket') returning id::text",
          [slug],
        )
      )[0]?.id as string;
      const things = new Map<string, string>();
      const records: string[] = [];
      for (let r = 0; r < 3; r++) {
        records.push(
          (
            await asOwner<{ id: string }>(
              `insert into record (brain_id, kind, origin, title, state, sensitivity, sha256)
               values ($1, 'note', 'typed', $2, 'parsed', 1, $3) returning id::text`,
              [brain, `Örnek belge ${r + 1}.pdf`, `hash-${r + 1}`],
              true,
            )
          )[0]?.id as string,
        );
      }
      for (const [i, [name, statement]] of STATEMENTS.entries()) {
        if (!things.has(name)) {
          things.set(
            name,
            (
              await asOwner<{ id: string }>(
                "insert into thing (brain_id, kind, name, section_code) values ($1, 'company', $2, 'B') returning id::text",
                [brain, name],
                true,
              )
            )[0]?.id as string,
          );
        }
        const rec = records[i % 3] as string;
        const passage = (
          await asOwner<{ id: string }>(
            `insert into passage (record_id, brain_id, page, start_char, end_char, body, sensitivity)
             values ($1, $2, 1, $3, $4, $5, 1) returning id::text`,
            [rec, brain, i * 1000, i * 1000 + statement.length, statement],
            true,
          )
        )[0]?.id as string;
        await asOwner(
          `insert into claim (id, brain_id, kind, about_id, section_code, short, body, origin, record_id,
                              passage_id, worker, worker_version, quote, trust, state, check_verdict,
                              checked_by_worker, checked_by_version, checked_at)
           values ($7::uuid, $1, 'fact', $2, 'B', $3, $4, 'worker', $5, $6, 'ornek-reader', 1, $4, 'checked',
                   'live', 'holds', 'ornek-checker', 1, now())`,
          [
            brain,
            things.get(name),
            statement.slice(0, 40),
            statement,
            rec,
            passage,
            // Fixed ids: the draw sorts by id, so which facts are reworded is the same every run.
            `00000000-0000-4000-8000-${String(base * 100 + i).padStart(12, "0")}`,
          ],
          true,
        );
      }
      return slug;
    }

    beforeAll(async () => {
      pool = nodePool(ACCESS_URL, () => {});
      data = createData(pool);
      parts = { data, measure: createMeasureData(pool) };
      fake = new FakeModel(clock);
      deps = {
        data,
        provider: fake,
        clock,
        log: () => {},
        handlers: createHandlers(data),
        settleMs: 2_000,
        stepRetryMs: [0, 0],
      };
      await asOwner(
        "insert into budget (scope, usd) values ('month', '1000') on conflict (scope) do update set usd = excluded.usd",
      );
      expect(await workersSync({ ACCESS_DATABASE_URL: ACCESS_URL }, () => {})).toBe(0);
      fake.script = (req) => {
        const t = user(req);
        const b = block(t);
        if (t.startsWith("QUESTION:")) {
          const stmt: string = b.fact.statement;
          if (b.mode === "own_words") {
            return JSON.stringify({ question: `${stmt.replace(/\.$/, "")} mı?`, answer: "evet" });
          }
          // Reworded: the Kuruluş facts are always written with words of the fact, so code refuses them.
          return JSON.stringify({
            question: stmt.includes("Kuruluş")
              ? "Örnek Kuruluş ne yaptı?"
              : "Şirketin başkentteki tesisi hakkında ne söylenir?",
            answer: "evet",
          });
        }
        if (t.startsWith("SORT:")) {
          // A question in the fact's own words names its thing; a reworded one names nothing there is.
          const q: string = b.question;
          return JSON.stringify({
            names: [
              q.includes("Örnek Yapı A.Ş.")
                ? "Örnek Yapı A.Ş."
                : q.includes("Örnek Kuruluş A.Ş.")
                  ? "Örnek Kuruluş A.Ş."
                  : "Zeytin Limanı",
            ],
            words: [],
            kind: "lookup",
          });
        }
        if (t.startsWith("ANSWER:")) {
          const hit = (b.facts as { ref: string; statement: string }[]).find((f) =>
            (b.question as string).includes(f.statement.replace(/\.$/, "")),
          );
          return JSON.stringify({
            known: hit ? [{ sentence: hit.statement, facts: [hit.ref] }] : [],
            thinking: "",
          });
        }
        const items = (b as { items: { n: number; facts: { ref: string }[] }[] }).items;
        return JSON.stringify({
          results: items.map((i) => ({
            n: i.n,
            says: checkSays,
            facts: i.facts.map((f) => ({ ref: f.ref, says: checkSays })),
          })),
        });
      };
    });
    afterAll(() => pool.end());

    const slug = { current: "" };
    const room = { level: 2, sections: ["B"] };

    it("make: refuses a path outside a never-load folder and writes nothing", async () => {
      slug.current = await newBrain();
      const bad = join(dirname2(dir), "notes", "q1.yaml");
      const say: string[] = [];
      expect(
        await make(parts, deps, { slug: slug.current, out: bad, seed: 3, ...room }, (l) =>
          say.push(l),
        ),
      ).toBe(1);
      expect(existsSync(bad)).toBe(false);
      expect(sent("QUESTION")).toHaveLength(0);
    });

    it("make: a question for each fact, a refused reword counted and skipped, the file complete", async () => {
      const say: string[] = [];
      expect(
        await make(
          parts,
          deps,
          { slug: slug.current, out: file, seed: 11, count: 6, ...room },
          (l) => say.push(l),
        ),
      ).toBe(0);
      const q = readQuestions(file);
      expect(q.seed).toBe(11);
      expect(q.drawn).toBe(6);
      const kurulusWords = q.questions.filter(
        (x) => x.mode === "reworded" && x.question.includes("Kuruluş"),
      );
      expect(kurulusWords).toHaveLength(0);
      expect(q.skipped.shares_word ?? 0).toBeGreaterThan(0);
      expect(q.questions.length + Object.values(q.skipped).reduce((a, b) => a + b, 0)).toBe(6);
      for (const x of q.questions) {
        expect(x).toMatchObject({ seed: 11 });
        expect(x.file).toMatch(/^Örnek belge \d\.pdf$/);
        expect(x.file_hash).toMatch(/^hash-\d$/);
        expect(x.quote).toContain("Örnek");
      }
      // Two tries for each refused fact: asked twice.
      expect(sent("QUESTION").length).toBe(6 + (q.skipped.shares_word ?? 0));
      expect(say.join("\n")).toMatch(/Money spent: \$0\.\d+/);
      // The writer's tasks are the only ones that spent money, and the cost is in the file.
      expect(Number(q.cost_usd)).toBeGreaterThan(0);
      expect(q.questions.some((x) => x.mode === "own_words")).toBe(true);
      expect(q.questions.some((x) => x.mode === "reworded")).toBe(true);
    });

    it("make: a file that is there is not written over", async () => {
      const r = await make(
        parts,
        deps,
        { slug: slug.current, out: file, seed: 12, count: 6, ...room },
        () => {},
      );
      expect(r).toBe(1);
      expect(readQuestions(file).seed).toBe(11);
    });

    it("found: own words are found, reworded ones missed; the writer is not called", async () => {
      const writes = sent("QUESTION").length;
      const say: string[] = [];
      expect(
        await found(parts, deps, { slug: slug.current, file, ...room }, (l) => say.push(l)),
      ).toBe(0);
      expect(sent("QUESTION")).toHaveLength(writes);
      const q = readQuestions(file);
      const own = q.questions.filter((x) => x.mode === "own_words").length;
      const re = q.questions.length - own;
      const out = load(readFileSync(resultsPathOf(file), "utf8")) as {
        found: {
          summary: Record<string, { of: number; hit: number }>;
          results: { rank: number | null }[];
        };
      };
      expect(out.found.summary.own_words).toEqual({ of: own, hit: own });
      expect(out.found.summary.reworded).toEqual({ of: re, hit: 0 });
      // S1: passage found is its own count, and "either" a third, never merged into the first.
      const sum = out.found.summary as unknown as Record<
        string,
        Record<string, { of: number; hit: number }>
      >;
      expect(sum.passage_found?.own_words).toEqual({ of: own, hit: own });
      expect(sum.passage_found?.reworded).toEqual({ of: re, hit: 0 });
      expect(sum.either_found?.together).toEqual({ of: own + re, hit: own });
      expect(say.join("\n")).toContain(`Passage found`);
      expect(out.found.results.filter((r) => r.rank === null)).toHaveLength(re);
      expect(say.join("\n")).toContain(`own words ${own} of ${own}`);
      // Meaning is not set up here: the file says so, and the facts were found by their words.
      const sum2 = out.found.summary as unknown as Record<string, unknown>;
      expect(sum2.meaning_on).toBe(false);
      expect(sum2.meaning_questions).toBe(0);
      expect(say.join("\n")).toContain("Search by meaning: on for 0 of");
    });

    it("found: with search by meaning on, the question's meaning goes to the search and the file says what found each hit", async () => {
      // One point for every text: every fact is as near as any other, so the nearest facts are the whole Brain.
      const point: MeaningProvider = {
        embed: async (texts) => ({
          tokens: texts.length,
          vectors: texts.map(() => {
            const v = new Array<number>(1024).fill(0);
            v[0] = 1;
            return v;
          }),
        }),
      };
      // The meaning model's price starts on 2026-11-29, a day after the usual clock.
      const meaningDay = new TestClock(Date.parse("2026-11-29T09:00:00Z"));
      const brain = (
        await asOwner<{ id: string }>("select id::text from brain where slug = $1", [slug.current])
      )[0]?.id as string;
      const fillTask = await data.startTask({
        brainId: brain,
        worker: "ornek-fill",
        kind: "manual",
        trigger: "hand",
        askedBy: null,
        budgetUsd: "1",
        dryRun: false,
      });
      const filled = await fillMeanings({
        data,
        meaning: createMeaning({
          data,
          provider: point,
          cards: fakeCards({}),
          clock: meaningDay,
          log: () => {},
        }),
        brainId: brain,
        task: { id: fillTask, worker: "ornek-fill" },
        say: () => {},
      });
      expect(filled.ok).toBe(true);
      const q = readQuestions(file);
      const own = q.questions.filter((x) => x.mode === "own_words").length;
      const re = q.questions.length - own;
      const say: string[] = [];
      expect(
        await found(
          parts,
          { ...deps, clock: meaningDay, meaning: point },
          { slug: slug.current, file, ...room },
          (l) => say.push(l),
        ),
      ).toBe(0);
      const out = load(readFileSync(resultsPathOf(file), "utf8")) as {
        found: {
          summary: Record<string, unknown> & {
            reworded: { of: number; hit: number };
            found_by: Record<string, number>;
          };
          results: { meaning_used: boolean; via: string | null; mode: string }[];
        };
      };
      // Words alone miss every reworded question (the test above). With the meaning in the search, they are found.
      expect(out.found.summary.meaning_on).toBe(true);
      expect(out.found.summary.reworded).toEqual({ of: re, hit: re });
      expect(out.found.results.every((r) => r.meaning_used)).toBe(true);
      expect(
        out.found.results.filter((r) => r.mode === "reworded").every((r) => r.via === "meaning"),
      ).toBe(true);
      expect(out.found.summary.found_by.meaning).toBe(re);
      expect(out.found.summary.found_by.both).toBe(own);
      expect(say.join("\n")).toContain("Search by meaning: on.");
    });

    it("found: the same file scored on a Brain read anew (new ids) still finds the sources", async () => {
      const again = await newBrain(2);
      expect(await found(parts, deps, { slug: again, file, ...room }, () => {})).toBe(0);
      const q = readQuestions(file);
      const own = q.questions.filter((x) => x.mode === "own_words").length;
      const out = load(readFileSync(resultsPathOf(file), "utf8")) as {
        found: {
          summary: Record<string, { of: number; hit: number }>;
          results: { how: string | null }[];
        };
      };
      expect(out.found.summary.own_words).toEqual({ of: own, hit: own });
      expect(out.found.results.filter((r) => r.how === "same_file_quote")).toHaveLength(own);
      // The source is no fact of this Brain, so its passage cannot be asked for: counted apart.
      const sum = out.found.summary as unknown as Record<string, unknown>;
      expect(sum.passage_not_scorable).toBe(q.questions.length);
      expect(sum.passage_found).toMatchObject({ together: { of: 0, hit: 0 } });
    });

    it("found: on a Brain read anew, every hit still says what found it (by place, not by id)", async () => {
      const point: MeaningProvider = {
        embed: async (texts) => ({
          tokens: texts.length,
          vectors: texts.map(() => {
            const v = new Array<number>(1024).fill(0);
            v[0] = 1;
            return v;
          }),
        }),
      };
      const meaningDay = new TestClock(Date.parse("2026-11-29T09:00:00Z"));
      const again = await newBrain(3);
      const brain = (
        await asOwner<{ id: string }>("select id::text from brain where slug = $1", [again])
      )[0]?.id as string;
      const fillTask = await data.startTask({
        brainId: brain,
        worker: "ornek-fill",
        kind: "manual",
        trigger: "hand",
        askedBy: null,
        budgetUsd: "1",
        dryRun: false,
      });
      const filled = await fillMeanings({
        data,
        meaning: createMeaning({
          data,
          provider: point,
          cards: fakeCards({}),
          clock: meaningDay,
          log: () => {},
        }),
        brainId: brain,
        task: { id: fillTask, worker: "ornek-fill" },
        say: () => {},
      });
      expect(filled.ok).toBe(true);
      expect(
        await found(
          parts,
          { ...deps, clock: meaningDay, meaning: point },
          { slug: again, file, ...room },
          () => {},
        ),
      ).toBe(0);
      const out = load(readFileSync(resultsPathOf(file), "utf8")) as {
        found: {
          summary: { found_by: Record<string, number> };
          results: { hit: boolean; how: string | null; via: string | null }[];
        };
      };
      const hits = out.found.results.filter((r) => r.hit);
      expect(hits.some((r) => r.how === "same_file_quote")).toBe(true);
      expect(hits.every((r) => r.via !== null)).toBe(true);
      const by = out.found.summary.found_by;
      expect(Object.values(by).reduce((a, b) => a + b, 0)).toBe(hits.length);
    });

    it("found: a refused meaning call stops the measure with a plain line and exit 1, and scores nothing on words", async () => {
      const point: MeaningProvider = {
        embed: async (texts) => ({
          tokens: texts.length,
          vectors: texts.map(() => [1, ...new Array<number>(1023).fill(0)]),
        }),
      };
      const meaningDay = new TestClock(Date.parse("2026-11-29T09:00:00Z"));
      const say: string[] = [];
      await asOwner("delete from model_route where job = 'meaning'");
      try {
        expect(
          await found(
            parts,
            { ...deps, clock: meaningDay, meaning: point },
            { slug: slug.current, file, ...room },
            (l) => say.push(l),
          ),
        ).toBe(1);
      } finally {
        await asOwner(
          "insert into model_route (job, model) values ('meaning', 'bge-m3') on conflict (job) do nothing",
        );
      }
      expect(say.join("\n")).toMatch(/stopped, the meaning call was not made \(no model is routed/);
      const out = load(readFileSync(resultsPathOf(file), "utf8")) as {
        found: {
          stopped_meaning: { answered: number };
          results: { hit: boolean | null; error?: string }[];
        };
      };
      expect(out.found.stopped_meaning.answered).toBe(0);
      expect(out.found.results.every((r) => r.hit === null)).toBe(true);
    });

    it("used: a source named under a Known sentence counts", async () => {
      checkSays = true;
      expect(await used(parts, deps, { slug: slug.current, file, n: 4, ...room }, () => {})).toBe(
        0,
      );
      const q = readQuestions(file);
      const out = load(readFileSync(resultsPathOf(file), "utf8")) as {
        found: unknown;
        used: {
          asked: number;
          summary: { together: { of: number; hit: number }; said_something: number };
        };
      };
      expect(out.found).toBeDefined(); // the earlier results are kept
      const own = Math.min(2, q.questions.filter((x) => x.mode === "own_words").length);
      expect(out.used.summary.together.of).toBe(out.used.asked);
      expect(out.used.summary.together.hit).toBe(own);
      expect(out.used.summary.said_something).toBe(own);
    });

    it("used: a sentence the check refuses is not Known, so the source is not used", async () => {
      checkSays = false;
      expect(await used(parts, deps, { slug: slug.current, file, n: 4, ...room }, () => {})).toBe(
        0,
      );
      const out = load(readFileSync(resultsPathOf(file), "utf8")) as {
        used: { summary: { together: { of: number; hit: number }; said_something: number } };
      };
      expect(out.used.summary.together.hit).toBe(0);
      expect(out.used.summary.said_something).toBe(0);
      expect(out.used.summary.together.of).toBeGreaterThan(0);
    });

    describe("the run's cap and its end stop the measures (N1)", () => {
      const markFull = (name: string) =>
        asOwner("insert into audit (action, object, detail) values ('run.full', $1, '{}')", [
          `run:${name}`,
        ]);
      /** Opens a run, then lets "react" happen once, during the first model call. */
      async function underRun(
        react: (name: string) => Promise<unknown>,
        go: () => Promise<number>,
      ) {
        const name = unique("ornek-n1");
        const opened = await data.startRun({
          name,
          capUsd: "50",
          personId: null,
          lockWaitMs: 5_000,
        });
        if (opened.kind !== "opened") throw new Error("no run");
        fake.during = async () => {
          fake.during = null;
          await react(name);
        };
        try {
          return await go();
        } finally {
          fake.during = null;
          await data.stopRun({ personId: null, lockWaitMs: 5_000 });
        }
      }

      it("found stops taking questions after the first refusal and exits 1", async () => {
        const before = sent("SORT").length;
        const say: string[] = [];
        const code = await underRun(markFull, () =>
          found(parts, deps, { slug: slug.current, file, ...room }, (l) => say.push(l)),
        );
        expect(code).toBe(1);
        expect(sent("SORT").length - before).toBe(1);
        const total = readQuestions(file).questions.length;
        expect(say).toContain(`stopped at the run's cap: 1 of ${total} answered`);
      });

      it("make stops taking facts after the first refusal, exits 1 and says so", async () => {
        const before = sent("QUESTION").length;
        const say: string[] = [];
        const out = join(dir, `make-cut-${unique("n")}.yaml`);
        const code = await underRun(markFull, () =>
          make(parts, deps, { slug: slug.current, out, seed: 1, count: 4, ...room }, (l) =>
            say.push(l),
          ),
        );
        expect(code).toBe(1);
        expect(sent("QUESTION").length - before).toBe(1);
        expect(say.join("\n")).toMatch(/stopped at the run's cap: 1 of \d+ answered/);
      });

      it("used stops after the first refusal and exits 1", async () => {
        const before = fake.sent.length;
        const say: string[] = [];
        const code = await underRun(markFull, () =>
          used(parts, deps, { slug: slug.current, file, n: 4, ...room }, (l) => say.push(l)),
        );
        expect(code).toBe(1);
        expect(fake.sent.length - before).toBe(1);
        expect(say.join("\n")).toMatch(/stopped at the run's cap: \d of 4 answered/);
      });

      it("found stops the same way when its run is closed while it goes, and says so", async () => {
        const before = sent("SORT").length;
        const say: string[] = [];
        const code = await underRun(
          () => data.stopRun({ personId: null, lockWaitMs: 5_000 }),
          () => found(parts, deps, { slug: slug.current, file, ...room }, (l) => say.push(l)),
        );
        expect(code).toBe(1);
        expect(sent("SORT").length - before).toBe(1);
        expect(say.join("\n")).toMatch(/stopped, the run was closed: 1 of \d+ answered/);
      });
    });
  });
}

const dirname2 = (p: string) => p.slice(0, p.lastIndexOf("/"));
