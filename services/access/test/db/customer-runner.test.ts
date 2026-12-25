// From a typed order to the finished file, through the two programs as they are started: the commands of a customer
// (src/cli/customer.ts) and the one that works on the runs (src/cli/case-runner.ts). Models, search and pages are made up.
// Own database (vitest.config.ts): any run there is may be taken, and the list of sites is one for all.

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { readCaseRunConfig } from "../../src/case-run/config.js";
import { caseRunner } from "../../src/cli/case-runner.js";
import { customerCommand } from "../../src/cli/customer.js";
import { customers } from "../../src/data/customer/index.js";
import { nodePool } from "../../src/platform/node.js";
import { ALL, HOME, NEWS, PRESS, siteList } from "../support/case-play.js";
import { makeWorld, SITE, type World } from "../support/case-world.js";
import { makeCustomer } from "./customer-support.js";
import { ACCESS_URL, asOwner } from "./support.js";

const pool = nodePool(ACCESS_URL, () => {});
const db = customers(pool, { now: () => new Date() });
const owner = (sql: string, values: unknown[] = []) => asOwner(sql, values, true);
const KEYS = { ANTHROPIC_API_KEY: "ornek-a", PARALLEL_API_KEY: "ornek-p" };
const { setups } = readCaseRunConfig();
let w: World;

beforeAll(async () => {
  for (const model of new Set(Object.values(setups).flatMap((x) => Object.values(x))))
    await owner(
      `insert into model_price (model, valid_from, usd_in, usd_out, usd_cache_read, usd_cache_write, usd_cache_write_1h)
       values ($1, '2020-01-01', 1, 1, 1, 1, 1) on conflict do nothing`,
      [model],
    );
  await asOwner("update budget set usd = 100000 where scope = 'month'");
  const { by } = await makeCustomer(db);
  await db.loadSites({ file: siteList(), who: by });
});
afterAll(() => pool.end());
beforeEach(async () => {
  w = makeWorld(HOME, PRESS, NEWS);
  for (const { id } of await owner("select id from case_run where ended_at is null"))
    await db.stopRun(String(id), "rule:test");
});

async function types(...args: string[]) {
  const lines: string[] = [];
  const env = { ACCESS_DATABASE_URL: ACCESS_URL };
  const status = await customerCommand(args, env, (l) => lines.push(l));
  return { status, out: lines.join("\n") };
}
async function works(env: NodeJS.ProcessEnv = KEYS, more: Parameters<typeof caseRunner>[3] = {}) {
  const lines: string[] = [];
  const status = await caseRunner(
    { ACCESS_DATABASE_URL: ACCESS_URL, ...env },
    ["--until-idle"],
    (l) => lines.push(l),
    { provider: () => w.fake, reader: w.reader, fetch: w.fetch, ...more },
  );
  return { status, out: lines.join("\n") };
}
async function opened() {
  const mine = await makeCustomer(db);
  return { mine, caseId: await mine.newCase("Örnek Ambalaj", SITE) };
}
const idIn = (out: string) => /run ([0-9a-f-]{36})/.exec(out)?.[1] ?? "";

describe("an order that is typed", () => {
  it("is worked on by the program, all the way to the file, and nobody's name is printed", async () => {
    const { mine, caseId } = await opened();
    const order = ["case:run", caseId, "--setup", "a", "--limit", "4", "--by", mine.by];
    const planned = await types(...order, "--dry");
    expect(planned.status).toBe(0);
    expect(planned.out).toMatch(/Nothing was ordered/);
    expect(await owner("select 1 from case_run where case_id = $1", [caseId])).toEqual([]);
    const quick = await types(...order, "--goal", "card", "--dry");
    expect(quick.out).toMatch(/only the quick look was ordered, so the run ends after it/);

    const ordered = await types(...order);
    expect(ordered.status).toBe(0);
    expect(ordered.out).toMatch(
      /set-up a, depth standard: \d+ questions, 40 lookups, at most 4 dollars/,
    );
    // The example's way of starting a case from a list lets the quick look end the run.
    expect(ordered.out).toMatch(
      /mode list: the run ends after the quick look, without a file, when that says one_answer or under_line/,
    );
    const id = idIn(ordered.out);
    expect((await types("run:show", id)).out).toMatch(/waiting/);

    w.plays(...ALL);
    const done = await works();
    expect(done).toMatchObject({ status: 0 });
    expect(done.out).toContain(`${id}: done`);
    const shown = (await types("run:show", id)).out;
    expect(shown).toMatch(
      new RegExp(`run ${id}: done. ${ALL.length} calls, 8 lookups, 0\\.0\\d+ of 4 dollars`),
    );
    expect(new Set(w.fake.sent.map((r) => r.model))).toEqual(
      new Set(Object.values(setups.a ?? {})),
    );
    for (const out of [planned.out, ordered.out, done.out, shown])
      expect(out).not.toMatch(/Ambalaj|ornek-|Holding/);
  });

  it("is refused without a limit, with a set-up nobody wrote down, and with a limit that is no amount", async () => {
    const { mine, caseId } = await opened();
    const by = ["--by", mine.by];
    expect(await types("case:run", caseId, "--setup", "a", ...by)).toMatchObject({
      ...{ status: 2, out: expect.stringContaining("--limit") },
    });
    expect(await types("case:run", caseId, "--setup", "z", "--limit", "4", ...by)).toMatchObject({
      ...{ status: 2, out: "--setup is one of a, b" },
    });
    for (const limit of ["0", "four", "4,5", "1000"])
      expect(
        await types("case:run", caseId, "--setup", "a", "--limit", limit, ...by),
      ).toMatchObject({ status: 2, out: expect.stringContaining("--limit is dollars") });
  });

  it("stops for a person, and goes on with a higher limit", async () => {
    const { mine, caseId } = await opened();
    const order = ["case:run", caseId, "--setup", "b", "--limit", "0.0001", "--by", mine.by];
    const id = idIn((await types(...order)).out);
    w.plays(...ALL);
    await works();
    expect((await types("run:show", id)).out).toMatch(/stopped, money/);
    expect(w.fake.sent).toEqual([]);
    expect((await types("run:go-on", id, "--limit", "4", "--by", mine.by)).out).toMatch(/waiting/);
    expect((await types("run:stop", id, "--by", mine.by)).out).toMatch(/stopped, person/);
    expect(await types("run:stop", id, "--by", mine.by)).toMatchObject({ status: 1 });
  });
});

describe("the program", () => {
  it("takes no run without its two keys, and says which one is missing", async () => {
    const { mine, caseId } = await opened();
    await types("case:run", caseId, "--setup", "a", "--limit", "4", "--by", mine.by);
    for (const [env, says] of [
      [{ ...KEYS, ANTHROPIC_API_KEY: "" }, /ANTHROPIC_API_KEY/],
      [{ ...KEYS, PARALLEL_API_KEY: "" }, /PARALLEL_API_KEY is not set/],
      [{ ...KEYS, PARALLEL_API_KEY: "ornek-parallel-key-not-real" }, /still the fake value/],
    ] as const) {
      const { status, out } = await works(env);
      expect(status).toBe(0);
      expect(out).toMatch(says);
      expect(out).toMatch(/No run is taken/);
    }
    expect(w.fake.sent).toEqual([]);
  });

  it("goes on when a run breaks in a way nobody foresaw, and says where without saying what", async () => {
    const { mine, caseId } = await opened();
    await types("case:run", caseId, "--setup", "a", "--limit", "4", "--by", mine.by);
    w.plays(...ALL);
    const reader = {
      open: () => Promise.reject(new Error("Örnek Ambalaj: ornek-ambalaj.example")),
      terms: () => Promise.reject(new Error("Örnek Ambalaj: ornek-ambalaj.example")),
    };
    const { status, out } = await works(KEYS, { reader });
    expect(status).toBe(0);
    expect(out).toMatch(/broke off \(Error at .*:\d+\)/);
    expect(out).not.toMatch(/Ambalaj/);
  });
});
