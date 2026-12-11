// L1: the load test's own rules, on a small run (2,000 facts, 3 planted). No timing number is
// fixed here: the test shows that the measure is sound, not how fast the search is.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createLoadTestData, type LoadTestData } from "../../src/data/load-test.js";
import { type Loaded, load, type Options, sealCheck, timeBrain } from "../../src/load-test/run.js";
import { ASKER, factText, makeFact, makePlanted, shapesOf } from "../../src/load-test/spread.js";
import { nodePool } from "../../src/platform/node.js";
import { ACCESS_URL, unique } from "./support.js";

// Twenty searches in one test, or a whole question set in two Brains, beside the other files of the run: more than the
// default 5 s on a loaded runner (CI, 11 Dec, twice). The test fixes no speed; the limit only ends a hung one.
const LIMIT = 60_000;

describe("the load test measures soundly (L1)", () => {
  const pool = nodePool(ACCESS_URL, () => {});
  const data: LoadTestData = createLoadTestData(pool);
  const o: Options = {
    facts: 2000,
    smallFacts: 300,
    planted: 20,
    noMatch: 2,
    runs: 1,
    cutMs: 60_000,
    seed: 7,
    tag: unique("l1"),
    log: () => {},
  };
  let loaded: Loaded;
  beforeAll(async () => {
    loaded = await load(data, o);
  });
  afterAll(() => pool.end());

  it("the seed makes the same facts twice, and another seed other facts", () => {
    const { big } = shapesOf(2000, 300, 7);
    const a = Array.from({ length: 50 }, (_, i) => makeFact(big, i));
    const b = Array.from({ length: 50 }, (_, i) => makeFact(big, i));
    expect(a).toEqual(b);
    // The words are in factText, not in makeFact: compare them too.
    const text = (shape: typeof big) =>
      Array.from({ length: 50 }, (_, i) =>
        factText(shape, i, i % 3 === 0 ? "Örnek Holding" : null),
      );
    expect(text(big)).toEqual(text(big));
    expect(text(big).every((t) => t.statement.length > 10 && t.quote.length > 5)).toBe(true);
    expect(text(shapesOf(2000, 300, 8).big)).not.toEqual(text(big));
    expect(makePlanted(big, 3)).toEqual(makePlanted(big, 3));
    const other = shapesOf(2000, 300, 8).big;
    expect(Array.from({ length: 50 }, (_, i) => makeFact(other, i))).not.toEqual(a);
  });

  it(
    "the asker can get every planted fact for its own question",
    async () => {
      // Without moveOutOfP, planted 15 of this seed sits under a thing of area P: level 3, hidden.
      for (const [i, p] of loaded.planted.entries()) {
        const got = await data.find(loaded.bigId, ASKER, p.search, o.cutMs);
        expect(got.over).toBe(false);
        expect(
          got.facts.map((f) => f.id),
          `planted ${i + 1}`,
        ).toContain(loaded.plantedIds[i]);
      }
    },
    LIMIT,
  );

  it("the planted facts exist in the big Brain and in no other", async () => {
    expect(await data.countOf(loaded.bigId, loaded.plantedIds)).toBe(20);
    expect(await data.countOf(loaded.smallId, loaded.plantedIds)).toBe(0);
    expect(await data.countFacts(loaded.bigId)).toBe(2020);
  });

  it(
    "the small Brain's search never returns a fact of the big one",
    async () => {
      const small = await timeBrain(data, loaded.smallId, loaded.questions, o);
      expect(small.some((t) => t.ids.length > 0)).toBe(true);
      const seal = await sealCheck(data, loaded, small);
      expect(seal).toMatchObject({ smallNotSmall: 0, smallInBig: 0, bigPlantedInSmall: 0 });
      // The wall is real: asked in the big Brain, the same ids are not "its own" from the small one.
      const big = await timeBrain(data, loaded.bigId, loaded.questions, o);
      const bigIds = big.flatMap((t) => t.ids);
      expect(bigIds.length).toBeGreaterThan(0);
      expect(await data.countOf(loaded.smallId, bigIds)).toBe(0);
    },
    LIMIT,
  );

  it("the timer reports 'over' on a forced short cut", async () => {
    const q = loaded.questions[0];
    if (!q) throw new Error("no question");
    const got = await data.find(loaded.bigId, ASKER, q.search, 1);
    expect(got.over).toBe(true);
    expect(got.facts).toEqual([]);
    const timed = await timeBrain(data, loaded.bigId, [q], { runs: 2, cutMs: 1, log: () => {} });
    expect(timed[0]?.anyOver).toBe(true);
  });
});
