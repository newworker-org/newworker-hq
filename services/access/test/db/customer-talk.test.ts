// One talk of a customer's run (src/case-run/loop.ts, tools.ts): from its order to the work it hands in, through the real
// database and the real money wrapper. The model, the search service and the pages are made up, and so is every name.
// Own database (vitest.config.ts): any run there is may be taken, and the list of sites is one for all.

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { type ClaimsJob, claimsWork } from "../../src/case-run/claims.js";
import { readCaseRunConfig } from "../../src/case-run/config.js";
import { converse, type Runner, type Talking } from "../../src/case-run/loop.js";
import type { Web } from "../../src/case-run/tools.js";
import type { SourcesFile } from "../../src/customer/forms.js";
import { customers, type TakenRun } from "../../src/data/customer/index.js";
import { createData } from "../../src/data/index.js";
import { createModel } from "../../src/model/index.js";
import type { ModelRequest, ModelTool } from "../../src/model/provider.js";
import type { Look } from "../../src/pages/types.js";
import { nodePool } from "../../src/platform/node.js";
import { json, version } from "../customer/sample.js";
import {
  does,
  makeWorld,
  page,
  SITE,
  type Turn,
  type World,
  wordsOf,
} from "../support/case-world.js";
import { fakeCards, providerError } from "../support/model.js";
import { makeCustomer } from "./customer-support.js";
import { ACCESS_URL, asOwner } from "./support.js";

const pool = nodePool(ACCESS_URL, () => {});
const clock = { now: () => new Date() };
const db = customers(pool, clock);
const owner = (sql: string, values: unknown[] = []) => asOwner(sql, values, true);
const config = readCaseRunConfig();
const MODEL = "ornek-model-is";

beforeAll(async () => {
  // A dollar for a million tokens, in and out.
  await asOwner(
    `insert into model_price (model, valid_from, usd_in, usd_out, usd_cache_read, usd_cache_write, usd_cache_write_1h)
     values ($1, '2020-01-01', 1, 1, 1, 1, 1)`,
    [MODEL],
  );
  await asOwner("update budget set usd = 100000 where scope = 'month'");
});
afterAll(() => pool.end());

// ---------- what there is to read ----------
const HOME = page(`${SITE}/`, {
  ...{ title: "Örnek Ambalaj", text: "Örnek Holding çatısı altında cam kavanoz üretiyoruz." },
  links: [{ words: "Basın", address: `${SITE}/basin` }],
});
const PRESS = page(`${SITE}/basin`, {
  ...{ title: "Fiyatlar", date: "2026-12-02" },
  text: "Örnek Ambalaj, 1 Aralık itibarıyla fiyatlarını yüzde 12 artırdı.",
});
let w: World;
let fake: World["fake"];

beforeEach(async () => {
  w = makeWorld(HOME, PRESS);
  fake = w.fake;
  for (const { id } of await owner("select id from case_run where ended_at is null"))
    await db.stopRun(String(id), "rule:test");
  await asOwner("delete from worker_switch where worker = 'case-run'");
});

// ---------- a run and its talk ----------
let sitesLoaded = false;
async function ordered(limitUsd = "100") {
  const mine = await makeCustomer(db);
  if (!sitesLoaded) await db.loadSites({ file: json("sources.json") as SourcesFile, who: mine.by });
  sitesLoaded = true;
  const caseId = await mine.newCase("Örnek Ambalaj", SITE);
  await db.orderRun({
    ...{ caseId, goal: "card", limitUsd, who: mine.by },
    models: { gather: MODEL, check: MODEL, write: MODEL },
    ...{ depth: "quick", lookups: 10, searchPriced: "2026-12-25" },
  });
  const run = await taken();
  return { mine, caseId, run };
}
async function taken() {
  await owner("update case_run set wake_at = now() where state = 'waiting'");
  const run = await db.takeRun(600);
  if (!run) throw new Error("no run waits");
  return run;
}
const running = (more: Partial<Runner> = {}): Runner => ({
  ...{ db, config, stops: new AbortController().signal, cut: new AbortController().signal },
  modelOf: (data, signal) =>
    createModel({
      ...{ data, signal, provider: fake, cards: fakeCards({}), clock, log: () => {} },
      stepRetryMs: [0, 0],
    }),
  ...more,
});
const webOf = (): Web => ({
  ...{ reader: w.reader, fetch: w.fetch, searchKey: "ornek-anahtar" },
  doors: {
    ...{ closed: ["instagram.com"], own: ["ornek-ambalaj.example"], listId: null },
    sites: (json("sources.json") as SourcesFile).sources,
  },
  brand: { names: ["Örnek Ambalaj"], address: SITE },
  customer: { names: ["Örnek Mutfak"], site: "https://ornek-mutfak.example" },
  searchPages: [
    { key: "dergi", name: "Dergi", address: "https://ornek-dergi.example/ara?q={words}" },
  ],
});
/** A claims job as the runner makes it, for a case that holds nothing yet. */
const jobOf = (run: TakenRun, address = SITE): ClaimsJob => ({
  ...{ version: version(), stage: "card", depth: "quick", mode: "list", clock, case: address },
  ...{ by: { agent: "researcher", model: MODEL }, absentNeeds: config.absentNeedsChars },
  ...{ before: new Map(), has: new Set(), said: new Set(), people: [], company: [] },
  words: async (p) => (await db.pageWords(run, p.id)) ?? [],
});
const talking = (run: TakenRun, more: Partial<Talking> = {}): Talking => ({
  ...{ run, part: "gather", talk: 1, who: "agent:researcher", model: MODEL, effort: "medium" },
  ...{ web: webOf(), lookups: 5, work: claimsWork(jobOf(run)) },
  order: () => ({
    system: "Sen araştırmacısın.",
    text: "Örnek Ambalaj'a bak.",
    knows: [`${SITE}/`],
  }),
  ...more,
});
const stepsOf = (run: TakenRun) =>
  owner(
    "select kind, state, cost_usd::float as usd, message from case_step where run_id = $1 order by n",
    [run.id],
  );
const kinds = async (run: TakenRun) => (await stepsOf(run)).map((s) => s.kind);
const state = async (run: TakenRun) =>
  (await owner("select state, reason, detail from case_run where id = $1", [run.id]))[0];
const claims = async (caseId: string) =>
  (
    await owner("select question, mark from case_claim where case_id = $1 order by no", [caseId])
  ).map((c) => `${c.question}/${c.mark}`);

const OPEN_HOME = does("open", { address: `${SITE}/` });
const OPEN_PRESS = does("open", { address: "/basin" });
const FIRST = does("hand_in", {
  claims: [
    {
      ...{ key: "a", question: "owner", mark: "sourced", page: 1, value: "Örnek Holding" },
      ...{ text: "Cam kavanoz üretiyor.", quote: "Örnek Holding çatısı altında cam kavanoz" },
    },
  ],
});
const LAST = does("hand_in", {
  claims: [
    {
      ...{ key: "b", question: "changed", mark: "sourced", page: 2, event: "price_rise" },
      ...{ happened_on: "2026-12-01", text: "Zam yaptı.", quote: "fiyatlarını yüzde 12 artırdı" },
    },
    {
      ...{
        key: "c",
        question: "buyer",
        mark: "unknown",
        looked_at: [1],
        searched: ["satış müdürü"],
      },
      text: "Satışı kimin yürüttüğü bulunamadı.",
    },
    {
      ...{ key: "d", question: "trouble", mark: "sourced", absent: true, value: "no" },
      ...{ text: "Bu sayfada iflas kaydı yok.", looked_at: [2] },
    },
  ],
  signals: [
    { signal: "steady", answer: "full", claims: ["d"], why: "Evet: kayıt yok." },
    { signal: "recent_change", answer: "full", claims: ["b"], why: "Evet: zam yaptı." },
  ],
  stops: [
    { rule: "bankrupt", answer: "no", claims: ["d"], why: "Hayır: kayıt yok." },
    { rule: "nothing_new", answer: "no", claims: ["b"], why: "Hayır: zam yeni." },
  ],
  done: true,
});
const SEARCH = does("search", { words: ["örnek ambalaj zam"], where: "web" });
const ALL = [SEARCH, OPEN_HOME, OPEN_PRESS, FIRST, LAST];
const HANDED = ["owner/sourced", "changed/sourced", "buyer/unknown", "trouble/sourced"];

describe("a talk", () => {
  it("goes from its order to the case, one step for each thing, and only ever grows", async () => {
    const { run, caseId } = await ordered();
    w.plays(...ALL);
    expect(await converse(running(), talking(run))).toBe("done");
    expect(await kinds(run)).toEqual([
      ...["order", "model", "search", "model", "page", "model", "page"],
      ...["model", "hand_in", "model", "hand_in"],
    ]);
    expect(await claims(caseId)).toEqual(HANDED);
    expect(await state(run)).toMatchObject({ state: "running" });
    expect(fake.sent).toHaveLength(5);
    for (const [i, r] of fake.sent.entries()) {
      expect(r).toMatchObject({ system: fake.sent[0]?.system, tools: fake.sent[0]?.tools });
      const before = i === 0 ? [] : wordsOf(fake.sent[i - 1] as ModelRequest);
      expect(wordsOf(r).slice(0, before.length)).toEqual(before);
    }
    expect(fake.sent[0]).toMatchObject({ max_tokens: 6000, output_config: { effort: "medium" } });
    // Asked again when it is over, it says so and asks nobody.
    expect(await converse(running(), talking(run))).toBe("done");
    expect(fake.sent).toHaveLength(5);
  });

  it.each([1, 2, 3, 4, 5])(
    "stopped at its call %i, goes on as if it had not, and pays for no step twice",
    async (at) => {
      const { run, caseId } = await ordered();
      const stop = new AbortController();
      const rest = w.plays(...ALL);
      fake.during = async () => {
        if (fake.sent.length === at) stop.abort();
      };
      expect(await converse(running({ stops: stop.signal }), talking(run))).toBe("left");
      expect(await state(run)).toEqual({ state: "waiting", reason: null, detail: null });
      expect(rest).toHaveLength(5 - at);
      fake.during = null;
      const again = await taken();
      expect(await converse(running(), talking(again))).toBe("done");
      expect(fake.sent).toHaveLength(5);
      for (const i of [1, 2, 3, 4])
        expect(wordsOf(fake.sent[i] as ModelRequest).slice(0, 2 * i - 1)).toEqual(
          wordsOf(fake.sent[i - 1] as ModelRequest),
        );
      expect(await claims(caseId)).toEqual(HANDED);
      expect([w.opened.length, w.asked.length]).toEqual([2, 1]);
    },
  );

  it("calls a file what the link to it said, and not what the file says of itself", async () => {
    const { run, caseId } = await ordered();
    const at = (name: string) => `${SITE}/rapor/${name}.pdf`;
    const file = (name: string) =>
      page(at(name), { title: "30.06.2022", text: "Reklam gideri arttı.", file: true });
    const links = [
      { words: "Eylül 2026 raporu", address: at("a") },
      { words: "İndir", address: at("b") },
      { words: "", row: "Haziran 2026 raporu", address: at("c") },
    ];
    w.web[`${SITE}/`] = page(`${SITE}/`, { title: "Örnek", text: "Raporlar", links });
    for (const name of ["a", "b", "c"]) w.web[at(name)] = file(name);
    w.plays(
      OPEN_HOME,
      does("open", { address: at("a") }),
      does("open", { address: at("b") }),
      does("open", { address: at("c") }),
      "cut",
      "cut",
    );
    await converse(running(), talking(run));
    const kept = await owner("select title from case_page where case_id = $1 order by at, id", [
      caseId,
    ]);
    expect(kept.map((p) => p.title).toSorted()).toEqual([
      "30.06.2022",
      "Eylül 2026 raporu",
      "Haziran 2026 raporu",
      "Örnek",
    ]);
    const said = (await stepsOf(run)).filter((s) => s.kind === "page").map((s) => s.message);
    expect(said[1]).toMatchObject({ page: { title: "Eylül 2026 raporu" } });
    expect((said[1] as { text: string }).text).toContain("Title: Eylül 2026 raporu");
  });

  it("whose program has no time left breaks off its call, counts it, and asks again later", async () => {
    const { run, caseId } = await ordered();
    const cut = new AbortController();
    w.plays(SEARCH, OPEN_HOME);
    let ended = false;
    fake.during = async () => {
      if (fake.sent.length < 2) return;
      cut.abort();
      await new Promise((done) => setTimeout(done, 500));
      ended = true;
    };
    expect(await converse(running({ cut: cut.signal }), talking(run))).toBe("left");
    expect(ended).toBe(false);
    expect(await state(run)).toEqual({ state: "waiting", reason: null, detail: null });
    const calls = await owner(
      "select cost_usd::float as usd from case_step where run_id = $1 and kind = 'model' order by n",
      [run.id],
    );
    expect(calls).toHaveLength(2);
    expect(Number(calls[1]?.usd)).toBeGreaterThan(Number(calls[0]?.usd));
    fake.during = null;
    w.plays(OPEN_HOME, OPEN_PRESS, FIRST, LAST);
    expect(await converse(running(), talking(await taken()))).toBe("done");
    expect(wordsOf(fake.sent[2] as ModelRequest)).toEqual(wordsOf(fake.sent[1] as ModelRequest));
    expect(await claims(caseId)).toEqual(HANDED);
  });

  it("writes nothing more once another runner has it, and nothing stands in the case", async () => {
    const { run, caseId } = await ordered();
    w.plays(...ALL);
    fake.during = async () => {
      if (fake.sent.length < 5) return;
      await owner("update case_run set lease_until = now() - interval '1 second' where id = $1", [
        run.id,
      ]);
      await db.takeRun(600);
    };
    expect(await converse(running(), talking(run))).toBe("left");
    expect(await claims(caseId)).toEqual([]);
    expect(await state(run)).toMatchObject({ state: "running" });
    // The one that has it hands the same work in, once.
    fake.during = null;
    w.plays(LAST);
    expect(await converse(running(), talking({ ...run, tries: run.tries + 1 }))).toBe("done");
    expect(await claims(caseId)).toEqual(HANDED);
  });

  it("stops at its limit, and goes on where it stood when a person raises it", async () => {
    // A call holds at most 110 tokens in and 6,000 out, 0.00611 dollars, and costs 0.0002.
    const { run, caseId, mine } = await ordered("0.0063");
    w.plays(OPEN_HOME, OPEN_PRESS, FIRST, LAST);
    expect(await converse(running(), talking(run))).toBe("left");
    expect(await state(run)).toEqual({ state: "stopped", reason: "money", detail: "run" });
    const sent = fake.sent.length;
    expect(sent).toBeLessThan(4);
    await db.goOnRun(run.id, mine.by, "1");
    expect(await converse(running(), talking(await taken()))).toBe("done");
    expect(fake.sent).toHaveLength(4);
    expect(await claims(caseId)).toEqual(HANDED);
  });
});

describe("HQ's switch", () => {
  it("lets a talk wait where it stands", async () => {
    const { run, mine } = await ordered();
    const data = createData(pool);
    w.plays(...ALL);
    fake.during = async () => {
      if (fake.sent.length === 2) await data.switches.set("case-run", true, mine.by.slice(5));
    };
    expect(await converse(running(), talking(run))).toBe("left");
    expect(fake.sent).toHaveLength(2);
    expect(await state(run)).toEqual({ state: "waiting", reason: null, detail: null });
    fake.during = null;
    await data.switches.set("case-run", false, mine.by.slice(5));
    expect(await converse(running(), talking(await taken()))).toBe("done");
    expect(fake.sent).toHaveLength(5);
  });
});

describe("a model that does not do its part", () => {
  const end = async (...turns: Turn[]) => {
    const { run } = await ordered();
    w.plays(...turns);
    expect(await converse(running(), talking(run))).toBe("left");
    return { run, state: await state(run) };
  };
  const broken = (detail: string) => ({ state: "failed", reason: "broken", detail });

  it("is asked once more with more room when its answer is cut off", async () => {
    const { state } = await end("cut", "cut");
    expect(fake.sent.map((r) => r.max_tokens)).toEqual([6000, 16000]);
    expect(state).toEqual(broken("cut_twice"));
  });
  it("is told once to hand in when it only talks", async () => {
    const { state } = await end(OPEN_HOME, "talks", "talks");
    expect(state).toEqual(broken("nothing_handed_in"));
    expect(JSON.stringify(wordsOf(fake.sent[2] as ModelRequest).at(-1))).toContain(
      "not handed in yet",
    );
  });
  it("ends the run when it declines, and when it goes round in circles", async () => {
    expect((await end("refuses")).state).toEqual({
      state: "failed",
      reason: "declined",
      detail: null,
    });
    const many = Array.from({ length: 36 }, () => does("open", { page: 9 }));
    expect((await end(...many)).state).toEqual(broken("too_many_turns"));
    expect(fake.sent).toHaveLength(36);
  });
  it("is waited for when it is down, a little longer each time", async () => {
    const { run, state: first } = await end(providerError(529));
    expect(first).toEqual({ state: "waiting", reason: "model_down", detail: null });
    const wait = async () =>
      Number(
        (
          await owner(
            "select extract(epoch from wake_at - now())::float as s from case_run where id = $1",
            [run.id],
          )
        )[0]?.s,
      );
    expect(await wait()).toBeGreaterThan(40);
    expect(await wait()).toBeLessThan(75);
    w.plays(providerError(529));
    await converse(running(), talking(await taken()));
    expect(await wait()).toBeGreaterThan(90);
    w.plays(...ALL);
    expect(await converse(running(), talking(await taken()))).toBe("done");
  });
  it("ends the run when its request is wrong, for it would be wrong again", async () => {
    const { state } = await end(providerError(400, "messages.3: bad", "invalid_request_error"));
    expect(state).toMatchObject({ state: "failed", reason: "broken" });
  });
  it("hears once why the case doesn't take its work, and the second time the run ends", async () => {
    const { run } = await ordered();
    // The case stands under another address than the work says, which only the database knows.
    const work = claimsWork(jobOf(run, "https://baska.example"));
    w.plays(OPEN_HOME, OPEN_PRESS, FIRST, LAST, does("hand_in", { done: true }));
    expect(await converse(running(), talking(run, { work }))).toBe("left");
    expect(await state(run)).toEqual({ state: "failed", reason: "refused_twice", detail: null });
    expect(JSON.stringify(wordsOf(fake.sent[4] as ModelRequest).at(-1))).toContain(
      "The work was not taken",
    );
  });
});

describe("a search", () => {
  const one = async (input: unknown, more: Partial<Talking> = {}) => {
    const { run } = await ordered();
    w.plays(does("search", input), "talks", "talks");
    await converse(running(), talking(run, more));
    const steps = await stepsOf(run);
    return { run, step: steps[2], text: String((steps[2]?.message as { text?: string })?.text) };
  };

  it("stays on the sites our list marks open, or takes the whole web", async () => {
    await one({ words: ["örnek zam", "örnek fiyat"], where: "our_sites" });
    const { step, text } = await one({ words: ["örnek zam"], where: "web" });
    expect(w.asked).toEqual([
      { words: ["örnek zam", "örnek fiyat"], sites: ["ornek-dergi.example"] },
      { words: ["örnek zam"] },
    ]);
    expect(step).toMatchObject({ kind: "search", state: "ok", usd: 0.005 });
    expect(step?.message).toMatchObject({
      lookup: 1,
      knows: { "https://ornek-dergi.example/zam": "https://ornek-dergi.example/zam" },
    });
    expect(text).toContain("We may not open this site.");
    expect(text).toMatch(/Lookups left: 4\. Must questions without a claim: owner, buyer/);
  });
  it("is not made for a telephone number, without words, or when no lookup is left", async () => {
    const phone = await one({ words: ["0532 000 00 00 kimin"], where: "web" });
    expect(phone.text).toMatch(/Leave out telephone numbers/);
    expect((await one({ words: [], where: "web" })).text).toMatch(/Nothing was searched/);
    expect((await one({ words: ["örnek"], where: "web" }, { lookups: 0 })).text).toMatch(
      /no lookups left/,
    );
    expect(w.asked).toEqual([]);
  });
  it("is not made with the customer's name in it, and neither is a search on a site's own page", async () => {
    const { text } = await one({
      words: ["örnek ambalaj", "Örnek Mutfak tedarikçi"],
      where: "web",
    });
    expect(text).toMatch(/Leave out the customer's name/);
    expect(w.asked).toEqual([]);
    const { run } = await ordered();
    const on = (words: string) =>
      does("open", { address: `https://ornek-dergi.example/ara?q=${words}` });
    w.plays(on("örnek mutfak"), on("örnek ambalaj"), "talks", "talks");
    await converse(running(), talking(run));
    expect(w.opened).toEqual(["https://ornek-dergi.example/ara?q=%C3%B6rnek%20ambalaj"]);
  });
  it("tells the agent when its words were refused, and waits when the service is down", async () => {
    w.searchFails = 422;
    expect((await one({ words: ["örnek"], where: "web" })).run).toBeDefined();
    const { run } = await ordered();
    w.plays(...ALL);
    w.searchFails = 503;
    expect(await converse(running(), talking(run))).toBe("left");
    expect(await state(run)).toMatchObject({ state: "waiting", reason: "search_down" });
    w.searchFails = null;
    expect(await converse(running(), talking(await taken()))).toBe("done");
    expect(fake.sent.length).toBe(3 + 5);
  });
});

describe("a page", () => {
  const after = async (...turns: Turn[]) => {
    const { run } = await ordered();
    w.plays(...turns, does("hand_in", {}), "talks", "talks");
    await converse(running(), talking(run));
    const steps = await stepsOf(run);
    return { run, texts: steps.map((s) => String((s.message as { text?: string } | null)?.text)) };
  };

  it("is opened by an address the agent was given, short or in full, and once", async () => {
    const { texts } = await after(
      ...[does("open", { address: "https://uydurma.example/?q=gizli" }), OPEN_PRESS],
      ...[OPEN_HOME, OPEN_PRESS, does("open", { address: `${SITE}/basin` })],
    );
    expect(w.opened).toEqual([`${SITE}/`, `${SITE}/basin`]);
    expect(texts[2]).toContain("You were not given this address");
    expect(texts[4]).toContain("You were not given this address");
    expect(texts[6]).toMatch(/^Page 1: it opened\.[\s\S]*- Basın: \/basin[\s\S]*Lookups left: 4\./);
    expect(texts[8]).toMatch(/^Page 2:[\s\S]*Lookups left: 3\./);
    expect(texts[10]).toContain("it is page 2");
  });
  it("may be asked for beside others in one answer, and the agent is told to", async () => {
    const { run } = await ordered();
    type Calls = Exclude<Turn, string | Error>;
    w.plays(
      [...(OPEN_HOME as Calls), ...(OPEN_PRESS as Calls)],
      does("hand_in", {}),
      "talks",
      "talks",
    );
    await converse(running(), talking(run));
    expect(w.opened).toEqual([`${SITE}/`, `${SITE}/basin`]);
    // Both answers go back in one message, so the talk is read once and not twice.
    const last = wordsOf(fake.sent[1] as ModelRequest).at(-1) as { content: { type: string }[] };
    expect(last.content.map((b) => b.type)).toEqual(["tool_result", "tool_result"]);
    expect(JSON.stringify(last)).toMatch(/Lookups left: 4\..*Lookups left: 3\./);
    for (const { name, description } of (fake.sent[0] as ModelRequest).tools as ModelTool[])
      if (name !== "hand_in") expect(description).toContain("in one answer");
  });
  it("gives its next part without a lookup", async () => {
    const long = Array.from({ length: 3000 }, (_, i) => `kelime${i}`).join(" ");
    w.web[HOME.address] = page(HOME.address, { title: "Uzun", text: long });
    const { texts } = await after(
      OPEN_HOME,
      does("open", { page: 1, part: 2 }),
      does("open", { page: 1, part: 99 }),
    );
    expect(texts[2]).toContain('open {"page": 1, "part": 2}');
    expect(texts[4]).toMatch(
      /^Page 1:\n<page>\nkelime\d+ [\s\S]*This is part 2 of 3[\s\S]*Lookups left: 4\./,
    );
    expect(texts[6]).toContain("Page 1 has no part 99");
    expect(w.opened).toHaveLength(1);
  });
  it("costs no lookup when we stay out, and says how it went", async () => {
    w.web[HOME.address] = {
      ...{ address: HOME.address, at: HOME.at },
      opened: "shut",
      why: "robots",
    };
    const { texts, run } = await after(OPEN_HOME);
    expect(texts[2]).toMatch(/^Page 1: we didn't open it\.[\s\S]*Lookups left: 5\./);
    expect(await kinds(run)).toContain("page");
  });
  it("shows nothing missing when it has a few words of its own", async () => {
    w.web[PRESS.address] = { ...PRESS, own: 40 } as Look;
    const { run, caseId } = await ordered();
    w.plays(OPEN_HOME, OPEN_PRESS, FIRST, LAST, does("hand_in", { done: true }));
    expect(await converse(running(), talking(run))).toBe("done");
    const steps = await stepsOf(run);
    const texts = steps.map((s) => String((s.message as { text?: string }).text));
    expect(texts.join("\n")).toMatch(/It has only 40 letters of its own\./);
    expect(texts.join("\n")).toMatch(/d: page 2 has only 40 letters of its own/);
    // The question was asked and stays open: an unknown, and no "there is no such record".
    expect(await claims(caseId)).toContain("trouble/unknown");
  });
  it("is not opened when no lookup is left", async () => {
    const { run } = await ordered();
    w.plays(OPEN_HOME, OPEN_PRESS, "talks", "talks");
    await converse(running(), talking(run, { lookups: 1 }));
    expect(w.opened).toEqual([`${SITE}/`]);
    expect(JSON.stringify(wordsOf(fake.sent[2] as ModelRequest).at(-1))).toContain(
      "no lookups left",
    );
  });
});
