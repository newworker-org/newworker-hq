// Task S4: the paid command's money path, with stubs. No database, no model: a stand-in provider that fails the test if
// it is ever called, and a queue that records what was asked of it. Made-up "Örnek" text only.
// Each test fails when its gate is taken out of src/measure/resort.ts or src/work/run.ts.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dump, load } from "js-yaml";
import { describe, expect, it } from "vitest";
import { resort, samplePathOf, stageOneSetting, wouldPassCap } from "../src/measure/resort.js";
import { fakeMeaning } from "../src/model/meaning.js";
import { refuseWithoutRun } from "../src/work/run.js";

const cardOf = (name: string) =>
  load(
    readFileSync(join(import.meta.dirname, "..", "..", "..", "workers", `${name}.yaml`), "utf8"),
  );

function setup(opts: { questions?: number; runOpen?: boolean } = {}) {
  const dir = join(mkdtempSync(join(tmpdir(), "s4-run-")), "exam");
  mkdirSync(dir);
  const file = join(dir, "q.yaml");
  const n = opts.questions ?? 3;
  const questions = Array.from({ length: n }, (_, i) => ({
    id: `q${i}`,
    question: `Örnek soru ${i} kaynak`,
    mode: "own_words",
    fact: `f${i}`,
    record: "r1",
    file: "a.pdf",
    file_hash: null,
    quote: "Örnek alıntı",
    seed: 1,
  }));
  writeFileSync(
    file,
    dump({
      seed: 1,
      brain: "ornek",
      asker: { level: 4, sections: ["B"] },
      count_asked: n,
      per_file: 1,
      drawn: n,
      skipped: {},
      cost_usd: "0",
      questions,
    }),
  );
  const calls = { lineRead: 0, queue: 0, search: 0, provider: 0, sampleWasThereAtQueue: false };
  const parts = {
    data: {
      brainBySlug: async () => ({ id: "b1", state: "open" }),
      currentCard: async (w: string) => ({ card: cardOf(w), n: 1 }),
      openRun: async () => null,
      passagesForLine: async (_b: string, o: { ids: string[] }) => {
        calls.lineRead += 1;
        return o.ids.map((id) => ({
          id,
          title: "Örnek Sözleşme",
          context: "Örnek Sözleşme > Madde 4",
          firstBody: null,
          docDate: null,
          dateBasis: null,
        }));
      },
      findPassages: async () => {
        calls.search += 1;
        return { passages: [{ id: "s", body: "Örnek metin", via: [] }] };
      },
    },
    measure: {
      details: async (_b: string, facts: string[]) => facts.map((id) => ({ id, passage_id: "s" })),
      queue: async () => {
        calls.queue += 1;
        calls.sampleWasThereAtQueue = existsSync(samplePathOf(file));
        throw new Error("QUEUED");
      },
      meaningRefusal: async () => null,
      recordsOfPassages: async () => new Map(),
      cost: async () => "0",
    },
  } as never;
  const loop = {
    data: {},
    provider: {
      send: async () => {
        calls.provider += 1;
        throw new Error("a model call was made");
      },
    },
    clock: {},
    log: () => {},
    handlers: {},
    meaning: null,
    search: {},
  } as never;
  const say: string[] = [];
  const input = (over: Record<string, unknown> = {}) => ({
    slug: "ornek",
    file,
    stage: 1 as const,
    depth: 50,
    cutChars: 0,
    cap: 5,
    go: false,
    ...over,
  });
  const run = (over: Record<string, unknown> = {}) =>
    resort(parts, loop, fakeMeaning(), input(over), (l) => say.push(l));
  return { file, calls, say, run };
}

describe("without --go", () => {
  it("prints the estimate and asks nothing: no task is queued, no model is called", async () => {
    const t = setup();
    expect(await t.run()).toBe(0);
    expect(t.say.join("\n")).toMatch(/Estimate \(before any call\)/);
    expect(t.say.join("\n")).toMatch(/No call was made/);
    expect(t.calls.queue).toBe(0);
    expect(t.calls.provider).toBe(0);
  });
});

describe("the flags file (--flags-from)", () => {
  it("one id missing: refused before any search, line read or model call", async () => {
    const t = setup();
    const flags = new Map([
      ["q0", true],
      ["q1", false],
    ]);
    expect(await t.run({ flags })).toBe(1);
    expect(t.say.join("\n")).toMatch(/no flag for 1 of the 3/);
    expect(t.calls.search + t.calls.lineRead + t.calls.queue + t.calls.provider).toBe(0);
    expect(existsSync(samplePathOf(t.file))).toBe(false);
  });
  it("a full file passes the check", async () => {
    const t = setup();
    const flags = new Map([
      ["q0", true],
      ["q1", false],
      ["q2", false],
    ]);
    expect(await t.run({ flags })).toBe(0);
    expect(t.say.join("\n")).not.toMatch(/no flag for/);
  });
});

describe("the estimate against the cap", () => {
  it("over the cap: nothing is queued or called, and it says so", async () => {
    const t = setup();
    expect(await t.run({ cap: 0.0000001, go: true })).toBe(1);
    expect(t.say.join("\n")).toMatch(/over the cap/);
    expect(t.calls.queue).toBe(0);
    expect(t.calls.provider).toBe(0);
  });
  it("the own cap stops before the call that would pass it, by that call's estimate", () => {
    expect(wouldPassCap(0.4, 0.004, 0.6)).toBe(false);
    expect(wouldPassCap(0.598, 0.004, 0.6)).toBe(true);
    expect(wouldPassCap(0.6, 0, 0.6)).toBe(false);
  });
});

describe("with --go", () => {
  it("reaches the queue only with --go, and by then the sample file is already written", async () => {
    const t = setup();
    await expect(t.run({ go: true })).rejects.toThrow("QUEUED");
    expect(t.calls.queue).toBe(1);
    expect(t.calls.sampleWasThereAtQueue).toBe(true);
    const sample = load(readFileSync(samplePathOf(t.file), "utf8")) as {
      seed: number;
      ids: string[];
    };
    expect(sample.seed).toBe(20261201);
    expect(sample.ids).toEqual(["q0", "q1", "q2"]);
  });
  it("a run is refused when no run is open, with nothing queued", async () => {
    const said: string[] = [];
    expect(
      await refuseWithoutRun({ openRun: async () => null } as never, (l) => said.push(l), false),
    ).toBe(true);
    expect(said.join("\n")).toMatch(/Nothing was queued/);
    expect(await refuseWithoutRun({ openRun: async () => ({}) } as never, () => {}, false)).toBe(
      false,
    );
  });
});

describe("--line", () => {
  it("reads the lines only when asked, and the estimate then holds them", async () => {
    const off = setup();
    await off.run();
    expect(off.calls.lineRead).toBe(0);
    const on = setup();
    await on.run({ line: true });
    expect(on.calls.lineRead).toBe(3);
    const tokens = (said: string[]) => Number(/about (\d+) tokens in/.exec(said.join("\n"))?.[1]);
    expect(tokens(on.say)).toBeGreaterThan(tokens(off.say));
    expect(on.say.join("\n")).toMatch(/line of context on/);
    expect(off.say.join("\n")).toMatch(/line of context off/);
  });
});

describe("the sample and the stages", () => {
  it("a sample file that holds other ids stops the run before any search", async () => {
    const t = setup();
    writeFileSync(samplePathOf(t.file), dump({ seed: 20261201, count: 1, ids: ["zzz"] }));
    expect(await t.run()).toBe(1);
    expect(t.say.join("\n")).toMatch(/never changed/);
    expect(t.calls.search).toBe(0);
  });
  it("the sample file is the same for another Brain: a second run on the same questions file keeps it", async () => {
    const t = setup();
    expect(await t.run({ slug: "ornek" })).toBe(0);
    const first = readFileSync(samplePathOf(t.file), "utf8");
    expect(await t.run({ slug: "baska" })).toBe(0);
    expect(readFileSync(samplePathOf(t.file), "utf8")).toBe(first);
  });
  it("a failed stage 1 blocks stage 2 before any search", async () => {
    const t = setup();
    const stop = join(join(t.file, ".."), "r1.yaml");
    writeFileSync(stop, dump({ stage: 1, verdict: "stop", depth: 100, cut_chars: 0 }));
    expect(await t.run({ stage: 2, after: stop })).toBe(1);
    expect(t.say.join("\n")).toMatch(/did not pass/);
    expect(t.calls.search).toBe(0);
    expect(await t.run({ stage: 2 })).toBe(1);
    expect(t.calls.search).toBe(0);
  });
  it("records the stage-1 setting plainly (a later run may differ, e.g. depth 50)", () => {
    const dir = mkdtempSync(join(tmpdir(), "s4-st-"));
    const p = join(dir, "r.yaml");
    writeFileSync(
      p,
      dump({ stage: 1, verdict: "pass", depth: 100, cut_chars: 0, questions_file: "/x/q.yaml" }),
    );
    expect(stageOneSetting(p)).toEqual({
      file: p,
      depth: 100,
      cut_chars: 0,
      questions_file: "/x/q.yaml",
    });
    expect(stageOneSetting(undefined)).toBeNull();
  });
});
