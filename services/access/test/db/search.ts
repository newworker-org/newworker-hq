// Task W3: the searcher (src/search/) and the compare command, with the fake model and a fake
// fetch. Nothing here reaches the network. Made-up names only.
//
// Searches write steps with a cost, and the month's cap is owned by model.test.ts, so like
// named-run.ts this is not a test file of its own: model.test.ts calls searchTests().

import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { searchCompare } from "../../src/cli/search-compare.js";
import { createData, type Data } from "../../src/data/index.js";
import { createModel } from "../../src/model/index.js";
import { nodePool } from "../../src/platform/node.js";
import type { FileStore } from "../../src/platform/types.js";
import {
  readWebSearchConfig,
  toolPricesOf,
  type WebSearchConfig,
} from "../../src/search/config.js";
import { createSearcher } from "../../src/search/index.js";
import { FakeModel, fakeCards, providerError, reply } from "../support/model.js";
import { noFiles, TestClock } from "../support/platform.js";
import { ACCESS_URL, asOwner, unique } from "./support.js";

const MODEL = "ornek-model-search";
const JOB = "coordinate" as const;
const KEY = "ornek-serper-gizli-anahtar";

/** A reply of the search tool: the results, and the count of searches the provider billed. */
function searched(
  urls: string[],
  searches = 1,
  more: { model?: string; input?: number; ran?: string } = {},
) {
  const made = reply(more.model ?? MODEL, {
    input_tokens: more.input ?? 100,
    output_tokens: 10,
    server_tool_use: { web_search_requests: searches, web_fetch_requests: 0 },
  });
  made.content = [
    { type: "text", text: "ok", citations: null },
    {
      type: "server_tool_use",
      id: "srvtoolu_ornek",
      name: "web_search",
      input: { query: more.ran ?? "Örnek Lojistik adres" },
      caller: { type: "direct" },
    },
    {
      type: "web_search_tool_result",
      tool_use_id: "srvtoolu_ornek",
      caller: { type: "direct" },
      content: urls.map((url, i) => ({
        type: "web_search_result",
        title: `Örnek sonuç ${i + 1}`,
        url,
        page_age: i === 0 ? "3 days ago" : null,
        encrypted_content: "SEALED-ORNEK",
      })),
    },
  ] as never;
  return made;
}

export function searchTests() {
  /** The owner, passing the seal: these tests read and write records of many Brains. */
  const owner = <R extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    values: unknown[] = [],
  ) => asOwner<R>(sql, values, true);

  describe("the searcher (W3)", () => {
    let pool: ReturnType<typeof nodePool>;
    let data: Data;
    let fake: FakeModel;
    let logs: string[];
    const clock = new TestClock();
    let brainA: string;
    let brainB: string;
    let config: WebSearchConfig;
    let serperFetch: {
      calls: { url: string; init: RequestInit }[];
      fn: typeof fetch;
      answer: () => Response;
    };

    async function newBrain() {
      const rows = await owner<{ id: string }>(
        "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Şirket') returning id",
        [unique("ornek-search")],
      );
      return rows[0]?.id ?? "";
    }
    const newTask = (budget = "5", brainId: string | null = brainA) =>
      data.startTask({
        brainId,
        worker: "ornek-searcher",
        kind: "research",
        trigger: "hand",
        askedBy: null,
        budgetUsd: budget,
        dryRun: false,
      });
    /** Where the text of a lookup is kept: in memory, key and text. */
    let stored: { key: string; text: string }[];
    const memoryFiles: FileStore = {
      ...noFiles,
      put: async (key: string, body: ReadableStream<Uint8Array>) => {
        stored.push({ key, text: await new Response(body).text() });
      },
    };
    const searcherFor = (
      serperKey: string | null = null,
      files: Parameters<typeof createSearcher>[0]["files"] = memoryFiles,
      using: WebSearchConfig = config,
    ) =>
      createSearcher({
        data,
        model: createModel({
          data,
          provider: fake,
          cards: fakeCards({}),
          clock,
          log: (l) => logs.push(l),
          toolPrices: toolPricesOf(using),
        }),
        config: using,
        serperKey,
        clock,
        log: (l) => logs.push(l),
        fetch: serperFetch.fn,
        files,
      });
    const stepsOf = (taskId: string) =>
      owner<{
        n: number;
        verb: string;
        kind: string;
        state: string;
        target: string | null;
        cost_usd: string;
        model: string | null;
        error: string | null;
      }>(
        "select n, verb, kind, state, target, cost_usd::text, model, error from run_step where task_id = $1 order by n",
        [taskId],
      );
    const monthCap = (usd: string) =>
      owner(
        "insert into budget (scope, usd) values ('month', $1) on conflict (scope) do update set usd = excluded.usd",
        [usd],
      );

    beforeAll(async () => {
      pool = nodePool(ACCESS_URL, () => {});
      data = createData(pool);
      brainA = await newBrain();
      brainB = await newBrain();
      // Prices in these tests are a tenth of a cent a token, so one search's results are held at 100 tokens.
      config = {
        ...readWebSearchConfig(),
        engines: ["claude"],
        claude: { ...readWebSearchConfig().claude, job: JOB, resultTokensMax: 100 },
      };
      await owner(
        "insert into model_route (job, model) values ($1, $2) on conflict (job) do update set model = excluded.model",
        [JOB, MODEL],
      );
      // 1,000 dollars per million tokens: a tenth of a cent a token.
      await owner(
        `insert into model_price (model, valid_from, source, usd_in, usd_out)
         values ($1, '2026-11-01', 'https://ornek.example.com/prices', 1000, 1000)`,
        [MODEL],
      );
      await monthCap("1000");
    });
    afterAll(() => pool.end());
    beforeEach(() => {
      fake = new FakeModel(clock);
      fake.count = 20;
      logs = [];
      stored = [];
      const calls: { url: string; init: RequestInit }[] = [];
      serperFetch = {
        calls,
        answer: () =>
          new Response(
            JSON.stringify({
              organic: [
                {
                  title: "Örnek Lojistik",
                  link: "https://ornek.example.com/",
                  snippet: "Depolama ve taşıma.",
                  date: "3 Kas 2026",
                },
                { title: "Örnek Haber", link: "https://haber.example.com/a", snippet: "Haber." },
              ],
            }),
          ),
        fn: (async (url: string, init: RequestInit) => {
          calls.push({ url, init });
          return serperFetch.answer();
        }) as unknown as typeof fetch,
      };
    });

    describe("the engine claude", () => {
      it("writes one found step with the tokens and one search, and keeps one lookup record", async () => {
        const taskId = await newTask();
        fake.answer = searched(["https://ornek.example.com/", "https://haber.example.com/a"]);
        const out = await searcherFor().search({
          task: { id: taskId, brainId: brainA, worker: "ornek-searcher" },
          query: "Örnek Lojistik adres",
        });
        expect(out.ok).toBe(true);
        if (!out.ok) return;
        // 100 in + 10 out at 0.001 a token is 0.11, and one search at 0.01.
        expect(out.costUsd).toBe("0.12");
        expect(out.results.map((r) => [r.rank, r.title, r.url, r.pageDate, r.snippet])).toEqual([
          [1, "Örnek sonuç 1", "https://ornek.example.com/", "3 days ago", null],
          [2, "Örnek sonuç 2", "https://haber.example.com/a", null, null],
        ]);
        const steps = await stepsOf(taskId);
        expect(steps).toHaveLength(1);
        expect(steps[0]).toMatchObject({
          verb: "found",
          state: "ok",
          target: "Örnek Lojistik adres",
          cost_usd: "0.12",
          model: MODEL,
        });
        const sent = fake.sent[0];
        expect(sent?.tools).toEqual([
          {
            type: "web_search_20250305",
            name: "web_search",
            max_uses: 1,
            user_location: { type: "approximate", country: "TR" },
          },
        ]);
        const records = await owner<{
          id: string;
          kind: string;
          origin: string;
          title: string;
          state: string;
          url: string | null;
          meta: Record<string, unknown>;
        }>(
          "select id, kind, origin, title, state, url, meta from record where brain_id = $1 and origin = 'lookup'",
          [brainA],
        );
        expect(records).toHaveLength(1);
        expect(records[0]).toMatchObject({
          id: out.recordId,
          kind: "web",
          origin: "lookup",
          title: "Örnek Lojistik adres",
          url: null,
        });
        // The tool is sent the country only, so no language is listed; the query it ran is kept.
        expect(records[0]?.meta).toMatchObject({
          engine: "claude",
          country: "tr",
          ran_query: "Örnek Lojistik adres",
          task: taskId,
        });
        expect(records[0]?.meta).not.toHaveProperty("lang");
        expect(JSON.stringify(records[0]?.meta)).not.toContain("SEALED-ORNEK");
        const spent = await owner<{ spent: string }>(
          "select spent_usd::text as spent from task where id = $1",
          [taskId],
        );
        expect(spent[0]?.spent).toBe("0.12");
      });

      it("holds the worst case with the search in it, so a task budget under it is refused before any request", async () => {
        // Worst case: twice 22 counted tokens and 100 for the results in, 256 out at 0.001 each is
        // 0.4, and one search at 0.01.
        const tight = await newTask("0.2");
        const out = await searcherFor().search({
          task: { id: tight, brainId: brainA, worker: "ornek-searcher" },
          query: "Örnek sorgu",
        });
        expect(out).toMatchObject({ ok: false, why: "cap" });
        expect(fake.sent).toHaveLength(0);
        const fits = await newTask("0.41");
        fake.answer = searched(["https://ornek.example.com/"]);
        expect(
          (
            await searcherFor().search({
              task: { id: fits, brainId: brainA, worker: "ornek-searcher" },
              query: "Örnek sorgu",
            })
          ).ok,
        ).toBe(true);
        const over = await newTask("0.409");
        const refused = await searcherFor().search({
          task: { id: over, brainId: brainA, worker: "ornek-searcher" },
          query: "Örnek sorgu",
        });
        expect(refused).toMatchObject({ ok: false, why: "cap" });
      });

      it("over a cap writes one skipped step and a spend item in the Queue, and searches nothing", async () => {
        const taskId = await newTask("0.0001");
        const before = fake.sent.length;
        const out = await searcherFor().search({
          task: { id: taskId, brainId: brainA, worker: "ornek-searcher" },
          query: "Örnek sınır sorgusu",
        });
        expect(out).toMatchObject({ ok: false, why: "cap" });
        expect(fake.sent.length).toBe(before);
        const steps = await stepsOf(taskId);
        expect(steps).toHaveLength(1);
        expect(steps[0]).toMatchObject({ verb: "skipped", state: "skipped", cost_usd: "0" });
        const items = await owner<{ kind: string; brain_id: string }>(
          "select kind, brain_id from queue_item where task_id = $1",
          [taskId],
        );
        expect(items).toEqual([{ kind: "spend", brain_id: brainA }]);
        const records = await owner(
          "select 1 from record where brain_id = $1 and title = 'Örnek sınır sorgusu'",
          [brainA],
        );
        expect(records).toHaveLength(0);
      });

      it("a provider that refused writes a failed step of 0, and keeps no record", async () => {
        const taskId = await newTask();
        fake.fail = providerError(400, "bad request", "invalid_request_error");
        const out = await searcherFor().search({
          task: { id: taskId, brainId: brainA, worker: "ornek-searcher" },
          query: "Örnek reddedilen",
        });
        expect(out).toMatchObject({ ok: false, why: "failed" });
        expect((await stepsOf(taskId))[0]).toMatchObject({
          verb: "found",
          state: "failed",
          cost_usd: "0",
        });
        expect(await owner("select 1 from record where title = 'Örnek reddedilen'")).toHaveLength(
          0,
        );
      });

      it("does not bill a search that failed, and says the tool's error", async () => {
        const taskId = await newTask();
        const made = searched([]);
        // A search that failed is not billed: the provider counts none.
        made.usage.server_tool_use = { web_search_requests: 0, web_fetch_requests: 0 };
        made.content = [
          {
            type: "web_search_tool_result",
            tool_use_id: "x",
            caller: { type: "direct" },
            content: { type: "web_search_tool_result_error", error_code: "unavailable" },
          },
        ] as never;
        fake.answer = made;
        const out = await searcherFor().search({
          task: { id: taskId, brainId: brainA, worker: "ornek-searcher" },
          query: "Örnek hata",
        });
        expect(out).toMatchObject({
          ok: false,
          why: "failed",
          reason: "the search tool answered unavailable",
        });
        // 100 in and 10 out at 0.001 a token, and no search billed.
        expect((await stepsOf(taskId))[0]?.cost_usd).toBe("0.11");
      });

      it("holds the results' tokens in the worst case, at real prices: a reply that bills more input than was counted still fits", async () => {
        const REAL = unique("ornek-model-real");
        const before = await owner<{ model: string }>(
          "select model from model_route where job = 'guess'",
        );
        await owner(
          `insert into model_price (model, valid_from, source, usd_in, usd_out, long_from_tokens, usd_in_long, usd_out_long)
           values ($1, '2026-11-01', 'https://ornek.example.com/prices', 0.10, 0.50, 100000, 0.50, 2.50)`,
          [REAL],
        );
        await owner(
          "insert into model_route (job, model) values ('guess', $1) on conflict (job) do update set model = excluded.model",
          [REAL],
        );
        try {
          const real: WebSearchConfig = {
            ...config,
            claude: { ...config.claude, job: "guess", resultTokensMax: 12000 },
          };
          // Counted 20 (22 with margin): twice that and 12,000 for the results in, 256 out, and one
          // search: 0.0113324. Counting only the prompt would hold 0.0101302, and let 0.011 through.
          const tight = await newTask("0.0113");
          const refused = await searcherFor(null, memoryFiles, real).search({
            task: { id: tight, brainId: brainA, worker: "ornek-searcher" },
            query: "Örnek gerçek fiyat",
          });
          expect(refused).toMatchObject({ ok: false, why: "cap" });
          expect(fake.sent).toHaveLength(0);
          const fits = await newTask("0.0114");
          // The provider bills 6,000 input tokens: the results of the search.
          fake.answer = searched(["https://ornek.example.com/"], 1, { model: REAL, input: 6000 });
          const out = await searcherFor(null, memoryFiles, real).search({
            task: { id: fits, brainId: brainA, worker: "ornek-searcher" },
            query: "Örnek gerçek fiyat",
          });
          expect(out).toMatchObject({ ok: true, costUsd: "0.010605" });
        } finally {
          if (before[0]) {
            await owner("update model_route set model = $2 where job = $1", [
              "guess",
              before[0].model,
            ]);
          } else {
            await owner("delete from model_route where job = 'guess'");
          }
        }
      });

      it("bills the searches the provider counted: none when it counted none, two when it counted two", async () => {
        const none = await newTask();
        fake.answer = searched(["https://ornek.example.com/"], 0);
        const a = await searcherFor().search({
          task: { id: none, brainId: brainA, worker: "ornek-searcher" },
          query: "Örnek sayaç sıfır",
        });
        expect(a).toMatchObject({ ok: true, costUsd: "0.11" });
        const two = await newTask();
        fake.answer = searched(["https://ornek.example.com/"], 2);
        const b = await searcherFor().search({
          task: { id: two, brainId: brainA, worker: "ornek-searcher" },
          query: "Örnek sayaç iki",
        });
        expect(b).toMatchObject({ ok: true, costUsd: "0.13" });
      });

      it("a caller cannot name a price or leave out max_uses: the wrapper throws before anything is sent", async () => {
        const taskId = await newTask();
        const model = createModel({
          data,
          provider: fake,
          cards: fakeCards({}),
          clock,
          log: () => {},
          toolPrices: toolPricesOf(config),
        });
        const base = {
          job: JOB,
          task: { id: taskId, brainId: brainA, worker: "ornek-searcher" },
          messages: [{ role: "user" as const, content: "Örnek" }],
          maxTokens: 16,
        };
        await expect(
          model.ask({
            ...base,
            serverTools: [{ type: "web_search_20250305", name: "web_search" }],
          }),
        ).rejects.toThrow(/max_uses/);
        const unpriced = createModel({
          data,
          provider: fake,
          cards: fakeCards({}),
          clock,
          log: () => {},
        });
        await expect(
          unpriced.ask({
            ...base,
            serverTools: [{ type: "web_search_20250305", name: "web_search", max_uses: 1 }],
          }),
        ).rejects.toThrow(/no price per search/);
        expect(fake.sent).toHaveLength(0);
      });

      it("a reply with no search result is a failed search that is still paid for, and keeps no record", async () => {
        const taskId = await newTask();
        const made = reply(MODEL, { input_tokens: 100, output_tokens: 10 });
        made.content = [{ type: "text", text: "ok", citations: null }] as never;
        fake.answer = made;
        const out = await searcherFor().search({
          task: { id: taskId, brainId: brainA, worker: "ornek-searcher" },
          query: "Örnek aramasız",
        });
        expect(out).toMatchObject({ ok: false, why: "failed", reason: /ran no search/ });
        expect((await stepsOf(taskId))[0]).toMatchObject({ verb: "found", cost_usd: "0.11" });
        expect(await owner("select 1 from record where title = 'Örnek aramasız'")).toHaveLength(0);
      });

      it("keeps the query the model actually ran", async () => {
        const taskId = await newTask();
        fake.answer = searched(["https://ornek.example.com/"], 1, { ran: "ornek lojistik adresi" });
        const out = await searcherFor().search({
          task: { id: taskId, brainId: brainA, worker: "ornek-searcher" },
          query: "Örnek Lojistik adres",
        });
        expect(out.ok).toBe(true);
        if (!out.ok) return;
        const rec = await owner<{ meta: { ran_query: string } }>(
          "select meta from record where id = $1",
          [out.recordId],
        );
        expect(rec[0]?.meta.ran_query).toBe("ornek lojistik adresi");
      });

      it("always keeps the text of the list: with no file store it throws before any money is spent", async () => {
        const taskId = await newTask();
        const s = createSearcher({
          data,
          model: createModel({
            data,
            provider: fake,
            cards: fakeCards({}),
            clock,
            log: () => {},
            toolPrices: toolPricesOf(config),
          }),
          config,
          serperKey: null,
          clock,
          log: () => {},
        });
        await expect(
          s.search({
            task: { id: taskId, brainId: brainA, worker: "ornek-searcher" },
            query: "Örnek dosyasız",
          }),
        ).rejects.toThrow(/file store/);
        expect(fake.sent).toHaveLength(0);
        expect(await stepsOf(taskId)).toHaveLength(0);
      });

      it("a lookup is never the Brain's newest source", async () => {
        const slug = unique("ornek-lookup-starter");
        const rows = await owner<{ id: string }>(
          "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Şirket') returning id",
          [slug],
        );
        const brain = rows[0]?.id ?? "";
        await owner(
          `insert into record (brain_id, kind, origin, title, url, sensitivity, state, fetched_at) values
             ($1, 'web', 'crawl', 'Örnek sözleşme', 'https://ornek.example.com/s', 1, 'parsed', now() - interval '2 days'),
             ($1, 'web', 'lookup', 'Örnek sorgu', null, 1, 'parsed', now())`,
          [brain],
        );
        const picks = (await data.starterPicks(slug))?.picks ?? [];
        expect(picks.find((p) => p.from === "newest_source")?.name).toBe("Örnek sözleşme");
      });
    });

    describe("the order of engines: serper first, claude as the fallback", () => {
      const both = (): WebSearchConfig => ({ ...config, engines: ["serper", "claude"] });
      const search = (taskId: string, key: string | null, query: string) =>
        searcherFor(key, memoryFiles, both()).search({
          task: { id: taskId, brainId: brainA, worker: "ornek-searcher" },
          query,
        });
      const refuse = (status: number, message: string) => {
        serperFetch.answer = () => new Response(JSON.stringify({ message }), { status });
      };

      it("serper answers first and claude is not called", async () => {
        const taskId = await newTask();
        const out = await search(taskId, KEY, "Örnek sıra serper");
        expect(out).toMatchObject({ ok: true, engine: "serper", note: null });
        expect(fake.sent).toHaveLength(0);
        expect(await stepsOf(taskId)).toHaveLength(1);
      });

      it("without a key goes to claude, writes no skipped step, and keeps the note in the record", async () => {
        const taskId = await newTask();
        fake.answer = searched(["https://ornek.example.com/"], 1, { ran: "Örnek sıra anahtarsız" });
        const out = await search(taskId, null, "Örnek sıra anahtarsız");
        expect(out).toMatchObject({ ok: true, engine: "claude" });
        if (!out.ok) return;
        expect(serperFetch.calls).toHaveLength(0);
        expect(out.note).toMatch(/^serper: HQ_SERPER_KEY is not set.*, answered by claude$/);
        const steps = await stepsOf(taskId);
        expect(steps.map((x) => [x.verb, x.state])).toEqual([["found", "ok"]]);
        expect(steps.some((x) => x.state === "skipped")).toBe(false);
        const rec = await owner<{ meta: { engine: string; fallback: string } }>(
          "select meta from record where id = $1",
          [out.recordId],
        );
        expect(rec[0]?.meta).toMatchObject({ engine: "claude", fallback: out.note });
      });

      for (const [status, message] of [
        [402, "Not enough credits"],
        [429, "Too many requests"],
        [403, "You have run out of credits"],
      ] as const) {
        it(`serper's ${status} (${message}) goes to claude, costs nothing on serper, and says so`, async () => {
          const taskId = await newTask();
          refuse(status, message);
          fake.answer = searched(["https://ornek.example.com/"]);
          const out = await search(taskId, KEY, `Örnek sıra ${status}`);
          expect(out).toMatchObject({ ok: true, engine: "claude" });
          if (!out.ok) return;
          expect(out.note).toContain(`serper answered ${status}`);
          expect(out.note).toMatch(/, answered by claude$/);
          const steps = await stepsOf(taskId);
          expect(steps.map((x) => [x.verb, x.state, x.cost_usd])).toEqual([
            ["found", "failed", "0"],
            ["found", "ok", "0.12"],
          ]);
        });
      }

      it("a call serper may have billed fails: it is not tried again on claude", async () => {
        const taskId = await newTask();
        serperFetch.answer = () => {
          throw new Error("connection lost");
        };
        const out = await search(taskId, KEY, "Örnek sıra koptu");
        expect(out).toMatchObject({ ok: false, why: "failed", engine: "serper" });
        expect(fake.sent).toHaveLength(0);
        expect(fake.counted).toHaveLength(0);
        expect(await stepsOf(taskId)).toMatchObject([{ state: "failed", cost_usd: "0.001" }]);
      });

      it("a gateway's 502 page may have been billed: no fallback", async () => {
        const taskId = await newTask();
        serperFetch.answer = () => new Response("<html>bad gateway</html>", { status: 502 });
        const out = await search(taskId, KEY, "Örnek sıra geçit");
        expect(out).toMatchObject({ ok: false, why: "failed", engine: "serper" });
        expect(fake.sent).toHaveLength(0);
        expect(await stepsOf(taskId)).toMatchObject([{ state: "failed", cost_usd: "0.001" }]);
      });

      it("over a cap on serper is not a fallback: it is the cap", async () => {
        const taskId = await newTask("0.0005");
        const out = await search(taskId, KEY, "Örnek sıra sınır");
        expect(out).toMatchObject({ ok: false, why: "cap", engine: "serper" });
        expect(fake.sent).toHaveLength(0);
        const items = await owner<{ title: string }>(
          "select title from queue_item where task_id = $1",
          [taskId],
        );
        // The Queue item names the search engine, not a model.
        expect(items[0]?.title).toMatch(/^A search on serper by ornek-searcher was not made/);
        expect(items[0]?.title).not.toContain(MODEL);
      });

      it("when both fail, the reason names both and the steps say what happened", async () => {
        const taskId = await newTask();
        refuse(402, "Not enough credits");
        fake.fail = providerError(400, "bad request", "invalid_request_error");
        const out = await search(taskId, KEY, "Örnek sıra ikisi de");
        expect(out).toMatchObject({ ok: false, why: "failed", engine: "claude" });
        expect(out.ok ? "" : out.reason).toMatch(/^serper: .*402.*; claude: /);
        expect((await stepsOf(taskId)).map((x) => [x.verb, x.state])).toEqual([
          ["found", "failed"],
          ["found", "failed"],
          ["skipped", "skipped"],
        ]);
        expect(
          await owner("select 1 from record where title = 'Örnek sıra ikisi de'"),
        ).toHaveLength(0);
      });

      it("the key is in no note, log or step of a fallback", async () => {
        const taskId = await newTask();
        refuse(402, `Not enough credits ${KEY}`);
        fake.answer = searched(["https://ornek.example.com/"]);
        const out = await search(taskId, KEY, "Örnek sıra anahtar");
        expect(out.ok).toBe(true);
        expect(JSON.stringify([out, logs, await stepsOf(taskId)])).not.toContain(KEY);
      });
    });

    describe("the engine serper", () => {
      const withSerper = () => searcherFor(KEY);
      const asSerper = (taskId: string, query: string, extra: Record<string, unknown> = {}) =>
        withSerper().search({
          task: { id: taskId, brainId: brainA, worker: "ornek-searcher" },
          query,
          engine: "serper",
          ...extra,
        });

      it("writes one found step of the price from the config, with the query as target, and one lookup record", async () => {
        const taskId = await newTask();
        const out = await asSerper(taskId, "Örnek Lojistik kuruluş");
        expect(out).toMatchObject({ ok: true, engine: "serper", costUsd: "0.001" });
        if (!out.ok) return;
        expect(out.results).toHaveLength(2);
        expect(fake.sent).toHaveLength(0);
        expect(fake.counted).toHaveLength(0);
        expect(await stepsOf(taskId)).toEqual([
          {
            n: 1,
            verb: "found",
            kind: "tool",
            state: "ok",
            target: "Örnek Lojistik kuruluş",
            cost_usd: "0.001",
            model: null,
            error: null,
          },
        ]);
        expect(JSON.parse(String(serperFetch.calls[0]?.init.body))).toMatchObject({
          q: "Örnek Lojistik kuruluş",
          gl: "tr",
          hl: "tr",
          num: 10,
        });
        const rec = await owner<{
          meta: { engine: string; country: string; lang: string; results: unknown[] };
        }>("select meta from record where id = $1", [out.recordId]);
        expect(rec[0]?.meta).toMatchObject({ engine: "serper", country: "tr", lang: "tr" });
        expect(rec[0]?.meta.results).toHaveLength(2);
      });

      it("takes the country and language of the call", async () => {
        const taskId = await newTask();
        await asSerper(taskId, "Örnek GmbH Geschäftsführer", {
          options: { country: "de", lang: "en" },
        });
        expect(JSON.parse(String(serperFetch.calls[0]?.init.body))).toMatchObject({
          gl: "de",
          hl: "en",
        });
      });

      it("keeps the text of the list in the file store, one result a line", async () => {
        const taskId = await newTask();
        const kept = stored;
        const out = await searcherFor(KEY).search({
          task: { id: taskId, brainId: brainA, worker: "ornek-searcher" },
          query: "Örnek metin",
          engine: "serper",
        });
        expect(out.ok).toBe(true);
        if (!out.ok) return;
        expect(kept).toHaveLength(1);
        expect(kept[0]?.text.split("\n")).toEqual([
          "1. | Örnek Lojistik | https://ornek.example.com/ | 3 Kas 2026 | Depolama ve taşıma.",
          "2. | Örnek Haber | https://haber.example.com/a | - | Haber.",
        ]);
        const row = await owner<{ text_key: string; state: string }>(
          "select text_key, state from record where id = $1",
          [out.recordId],
        );
        expect(row[0]).toEqual({ text_key: kept[0]?.key, state: "parsed" });
        expect(kept[0]?.key).toMatch(
          new RegExp(`^brains/${brainA}/text/${out.recordId}/[0-9a-f]{64}\\.txt$`),
        );
      });

      it("without a key fails with a clear reason, writes a skipped note, sends nothing and never tries claude", async () => {
        const taskId = await newTask();
        const out = await searcherFor(null).search({
          task: { id: taskId, brainId: brainA, worker: "ornek-searcher" },
          query: "Örnek anahtarsız",
          engine: "serper",
        });
        expect(out).toMatchObject({ ok: false, why: "no_key", engine: "serper" });
        expect(out.ok ? "" : out.reason).toMatch(/HQ_SERPER_KEY is not set/);
        expect(serperFetch.calls).toHaveLength(0);
        expect(fake.sent).toHaveLength(0);
        const steps = await stepsOf(taskId);
        expect(steps).toHaveLength(1);
        expect(steps[0]).toMatchObject({ verb: "skipped", state: "skipped", cost_usd: "0" });
        expect(steps[0]?.error).toMatch(/HQ_SERPER_KEY is not set/);
        expect(await owner("select 1 from record where title = 'Örnek anahtarsız'")).toHaveLength(
          0,
        );
      });

      it("the switch picks serper too: no key, no fallback", async () => {
        const taskId = await newTask();
        const s = createSearcher({
          ...{
            data,
            model: createModel({
              data,
              provider: fake,
              cards: fakeCards({}),
              clock,
              log: () => {},
            }),
          },
          config: { ...config, engines: ["serper"] },
          serperKey: null,
          clock,
          log: () => {},
          files: memoryFiles,
        });
        const out = await s.search({
          task: { id: taskId, brainId: brainA, worker: "ornek-searcher" },
          query: "Örnek anahtarsız anahtar",
        });
        expect(out).toMatchObject({ ok: false, why: "no_key" });
        expect(fake.sent).toHaveLength(0);
      });

      it("over a cap is skipped before the request, with a spend item", async () => {
        const taskId = await newTask("0.0005");
        const out = await asSerper(taskId, "Örnek pahalı");
        expect(out).toMatchObject({ ok: false, why: "cap" });
        expect(serperFetch.calls).toHaveLength(0);
        expect(await stepsOf(taskId)).toMatchObject([
          { verb: "skipped", state: "skipped", cost_usd: "0" },
        ]);
        const items = await owner<{ kind: string }>(
          "select kind from queue_item where task_id = $1",
          [taskId],
        );
        expect(items).toEqual([{ kind: "spend" }]);
      });

      it("a refusal by serper costs nothing; a lost connection costs the price; the key is in no log, error, step or record", async () => {
        const refusedTask = await newTask();
        serperFetch.answer = () =>
          new Response(JSON.stringify({ message: `Unauthorized ${KEY}` }), { status: 403 });
        const refused = await asSerper(refusedTask, "Örnek reddedildi");
        expect(refused).toMatchObject({ ok: false, why: "failed" });
        expect((await stepsOf(refusedTask))[0]).toMatchObject({
          verb: "found",
          state: "failed",
          cost_usd: "0",
        });

        const lostTask = await newTask();
        serperFetch.answer = () => {
          throw new Error(`connection lost ${KEY}`);
        };
        const lost = await asSerper(lostTask, "Örnek koptu");
        expect(lost).toMatchObject({ ok: false, why: "failed" });
        expect((await stepsOf(lostTask))[0]).toMatchObject({ state: "failed", cost_usd: "0.001" });

        const everything = JSON.stringify([
          refused,
          lost,
          logs,
          await stepsOf(refusedTask),
          await stepsOf(lostTask),
        ]);
        expect(everything).not.toContain(KEY);
        const audits = await owner("select detail::text from audit where detail::text like $1", [
          `%${KEY}%`,
        ]);
        expect(audits).toHaveLength(0);
        const items = await owner(
          "select payload::text, title from queue_item where payload::text like $1 or title like $1",
          [`%${KEY}%`],
        );
        expect(items).toHaveLength(0);
      });

      it("a task with no Brain can search with keep off and writes no record", async () => {
        const taskId = await newTask("5", null);
        const out = await withSerper().search({
          task: { id: taskId, brainId: null, worker: "ornek-searcher" },
          query: "Örnek Brainsiz",
          engine: "serper",
          keep: false,
        });
        expect(out).toMatchObject({ ok: true, recordId: null });
        await expect(
          withSerper().search({
            task: { id: taskId, brainId: null, worker: "ornek-searcher" },
            query: "Örnek Brainsiz",
            engine: "serper",
          }),
        ).rejects.toThrow(/kept in a Brain/);
      });
    });

    describe("addresses to read", () => {
      const placeholders = (brainId: string) =>
        owner<{
          id: string;
          kind: string;
          origin: string;
          state: string;
          url: string;
          title: string;
          sensitivity: number;
        }>(
          "select id, kind, origin, state, url, title, sensitivity from record where brain_id = $1 and origin = 'crawl' order by url",
          [brainId],
        );

      it("writes a placeholder record and a fetcher task for each new address, with the contract's shape", async () => {
        const brain = await newBrain();
        const taskId = await newTask("5", brain);
        const out = await searcherFor().queueAddresses({
          brainId: brain,
          taskId,
          addresses: [
            "https://Ornek-Lojistik.example.com/Hakkimizda#ekip",
            "https://haber.example.com/a/",
          ],
        });
        expect(out.skipped).toEqual([]);
        expect(out.queued).toHaveLength(2);
        const rows = await placeholders(brain);
        expect(rows.map((r) => r.url)).toEqual([
          "https://haber.example.com/a",
          "https://ornek-lojistik.example.com/Hakkimizda",
        ]);
        for (const r of rows) {
          expect(r).toMatchObject({
            kind: "web",
            origin: "crawl",
            state: "received",
            sensitivity: 1,
            title: r.url,
          });
        }
        const tasks = await owner<{
          worker: string;
          kind: string;
          trigger: string;
          input: { record_id: string };
          state: string;
          brain_id: string;
          dedupe: string;
          budget_usd: string;
        }>(
          "select worker, kind, trigger, input, state, brain_id, dedupe, budget_usd::text from task where worker = 'fetcher' and brain_id = $1",
          [brain],
        );
        expect(tasks).toHaveLength(2);
        expect(tasks.map((t) => t.input.record_id).sort()).toEqual(rows.map((r) => r.id).sort());
        for (const t of tasks) {
          expect(t).toMatchObject({
            worker: "fetcher",
            kind: "intake",
            trigger: "event",
            state: "queued",
            brain_id: brain,
          });
          expect(Object.keys(t.input)).toEqual(["record_id"]);
          expect(t.dedupe).toBe(`fetch:${t.input.record_id}`);
        }
      });

      it("skips what the Brain has (any state, any form of the address), repeats in the batch, the never-list and credentials", async () => {
        const brain = await newBrain();
        const taskId = await newTask("5", brain);
        await owner(
          `insert into record (brain_id, kind, origin, title, url, state, sensitivity) values
             ($1, 'web', 'crawl', 'a', 'https://ornek.example.com/hakkimizda/', 'parsed', 1),
             ($1, 'web', 'crawl', 'b', 'https://ornek.example.com/iletisim', 'failed', 1),
             ($1, 'web', 'lookup', 'Örnek sorgu', null, 'parsed', 1)`,
          [brain],
        );
        const s = searcherFor();
        const out = await s.queueAddresses({
          brainId: brain,
          taskId,
          addresses: [
            "HTTPS://ORNEK.example.com/hakkimizda#x",
            "https://ornek.example.com/iletisim/",
            "https://yeni.example.com/a",
            "https://YENI.example.com/a/",
            "https://yeni.example.com/a#bolum",
            "https://www.linkedin.com/company/ornek",
            "https://tr.instagram.com/ornek",
            "https://kullanici:parola@yeni.example.com/gizli",
            "yeni.example.com/b",
          ],
        });
        expect(out.queued.map((q) => q.url)).toEqual(["https://yeni.example.com/a"]);
        expect(out.skipped.map((x) => [x.url, x.reason])).toEqual([
          ["https://YENI.example.com/a/", "duplicate"],
          ["https://yeni.example.com/a#bolum", "duplicate"],
          ["https://www.linkedin.com/company/ornek", "never_host"],
          ["https://tr.instagram.com/ornek", "never_host"],
          ["https://kullanici:parola@yeni.example.com/gizli", "credentials"],
          ["yeni.example.com/b", "invalid"],
          ["https://ornek.example.com/hakkimizda", "known"],
          ["https://ornek.example.com/iletisim", "known"],
        ]);
        expect((await placeholders(brain)).filter((r) => r.state === "received")).toHaveLength(1);
        // The same batch again queues nothing: the placeholder is a web record now.
        const again = await s.queueAddresses({
          brainId: brain,
          taskId,
          addresses: ["https://yeni.example.com/a"],
        });
        expect(again.queued).toEqual([]);
        expect(again.skipped).toEqual([{ url: "https://yeni.example.com/a", reason: "known" }]);
      });

      it("two batches at the same moment queue one address once", async () => {
        const brain = await newBrain();
        const taskId = await newTask("5", brain);
        const s = searcherFor();
        const [a, b] = await Promise.all([
          s.queueAddresses({
            brainId: brain,
            taskId,
            addresses: ["https://yarisma.example.com/x"],
          }),
          s.queueAddresses({
            brainId: brain,
            taskId,
            addresses: ["https://yarisma.example.com/x"],
          }),
        ]);
        expect(a.queued.length + b.queued.length).toBe(1);
        expect(await placeholders(brain)).toHaveLength(1);
      });

      it("two saves of one address give one source: the page is keyed by its address, and a second key is refused (R1.2)", async () => {
        const brain = await newBrain();
        const taskId = await newTask("5", brain);
        const s = searcherFor();
        const first = await s.queueAddresses({
          brainId: brain,
          taskId,
          addresses: ["https://Ornek-Kaynak.example.com/basin/bulten-1/"],
        });
        expect(first.queued).toHaveLength(1);
        const again = await s.queueAddresses({
          brainId: brain,
          taskId,
          addresses: ["https://ornek-kaynak.example.com/basin/bulten-1#ust"],
        });
        expect(again.queued).toEqual([]);
        const rows = await owner<{ id: string; url: string; address: string }>(
          "select id, url, address from record where brain_id = $1 and origin = 'crawl'",
          [brain],
        );
        expect(rows).toEqual([
          {
            id: first.queued[0]?.recordId,
            url: "https://ornek-kaynak.example.com/basin/bulten-1",
            address: "https://ornek-kaynak.example.com/basin/bulten-1",
          },
        ]);
        // Any writer meets the key: a second record of one address is refused by the database.
        await expect(
          owner(
            `insert into record (brain_id, kind, origin, title, url, address, sensitivity)
             values ($1, 'web', 'crawl', 'x', $2, $2, 1)`,
            [brain, "https://ornek-kaynak.example.com/basin/bulten-1"],
          ),
        ).rejects.toMatchObject({ code: "23505" });
        // Another Brain keeps its own source for the same address.
        const other = await newBrain();
        const theirs = await s.queueAddresses({
          brainId: other,
          taskId: await newTask("5", other),
          addresses: ["https://ornek-kaynak.example.com/basin/bulten-1"],
        });
        expect(theirs.queued).toHaveLength(1);
      });

      it("the seal: Brain A never skips for Brain B's records, and never sees its lookups", async () => {
        const a = await newBrain();
        const b = await newBrain();
        const taskA = await newTask("5", a);
        const taskB = await newTask("5", b);
        const s = searcherFor();
        await s.queueAddresses({
          brainId: b,
          taskId: taskB,
          addresses: ["https://ortak.example.com/sayfa"],
        });
        const forA = await s.queueAddresses({
          brainId: a,
          taskId: taskA,
          addresses: ["https://ortak.example.com/sayfa"],
        });
        expect(forA.queued).toHaveLength(1);
        expect(forA.skipped).toEqual([]);
        expect(await placeholders(a)).toHaveLength(1);
        expect(await placeholders(b)).toHaveLength(1);
        // A lookup kept for B is in B only.
        fake.answer = searched(["https://ornek.example.com/"]);
        const found = await s.search({
          task: { id: taskB, brainId: b, worker: "ornek-searcher" },
          query: "Örnek B sorgusu",
        });
        expect(found.ok).toBe(true);
        const seen = await owner<{ brain_id: string }>(
          "select brain_id from record where title = 'Örnek B sorgusu'",
        );
        expect(seen).toEqual([{ brain_id: b }]);
        // The data module with A named reads only A's rows: an address only B has is new to A.
        const onlyB = "https://sadece-b.example.com/sayfa";
        const forB = await s.queueAddresses({ brainId: b, taskId: taskB, addresses: [onlyB] });
        expect(forB.queued).toHaveLength(1);
        const known = await data.queueFetches({
          brainId: a,
          foundBy: taskA,
          addresses: [{ url: onlyB }],
        });
        expect(known.known).toEqual([]);
        expect(known.queued.map((q) => q.url)).toEqual([onlyB]);
        // And B still has its own, once.
        const again = await s.queueAddresses({ brainId: b, taskId: taskB, addresses: [onlyB] });
        expect(again.skipped).toEqual([{ url: onlyB, reason: "known" }]);
        expect(await placeholders(b)).toHaveLength(2);
      });

      it("one host with and without the dot at its end is one address, and an empty query is none", async () => {
        const brain = await newBrain();
        const taskId = await newTask("5", brain);
        const out = await searcherFor().queueAddresses({
          brainId: brain,
          taskId,
          addresses: [
            "https://ornek-nokta.example.com./a?",
            "https://ornek-nokta.example.com/a",
            "https://ornek-nokta.example.com/a?x=1",
          ],
        });
        expect(out.queued.map((q) => q.url)).toEqual([
          "https://ornek-nokta.example.com/a",
          "https://ornek-nokta.example.com/a?x=1",
        ]);
        expect(out.skipped).toEqual([
          { url: "https://ornek-nokta.example.com/a", reason: "duplicate" },
        ]);
      });
    });

    describe("the compare command", () => {
      const REPO_FREE = mkdtempSync(join(tmpdir(), "ornek-compare-db-"));
      const questions = join(REPO_FREE, "gold.yaml");
      writeFileSync(
        questions,
        '- company: Örnek Lojistik A.Ş.\n  queries: ["Örnek Karşılaştırma adres", "Örnek Karşılaştırma kuruluş"]\n',
      );
      const env = (extra: Record<string, string> = {}): NodeJS.ProcessEnv => ({
        ACCESS_DATABASE_URL: ACCESS_URL,
        ANTHROPIC_API_KEY: "sk-ant-ornek-test-key-9",
        ...extra,
      });
      const hooks = (day: string) => ({
        provider: () => fake,
        fetch: serperFetch.fn,
        day,
        config,
      });

      it("runs both engines on every query, writes a Markdown table each and no Brain data", async () => {
        fake.answer = searched(["https://ornek.example.com/", "https://claude-only.example.com/"]);
        const out = join(REPO_FREE, "both.md");
        const said: string[] = [];
        const status = await searchCompare(
          env({ HQ_SERPER_KEY: KEY }),
          ["--questions", questions, "--out", out],
          (l) => said.push(l),
          hooks("2026-12-06"),
        );
        expect(status).toBe(0);
        const md = readFileSync(out, "utf8");
        expect(md).toContain("### Örnek Lojistik A.Ş.: Örnek Karşılaştırma adres");
        expect(md).toContain("### Örnek Lojistik A.Ş.: Örnek Karşılaştırma kuruluş");
        expect(md).toMatch(
          /\| claude \| 1 \| Örnek sonuç 1 \| https:\/\/ornek.example.com\/ \| yes \|/,
        );
        expect(md).toMatch(
          /\| serper \| 1 \| Örnek Lojistik \| https:\/\/ornek.example.com\/ \| yes \|/,
        );
        expect(md).toContain("Overlap: 1 addresses in both");
        expect(md).not.toContain(KEY);
        expect(said.join("\n")).not.toContain(KEY);
        expect(fake.sent).toHaveLength(2);
        expect(serperFetch.calls).toHaveLength(2);
        // Priced steps of a task with no Brain, under the named run; no record anywhere.
        const steps = await owner<{ verb: string; cost_usd: string; brain_id: string | null }>(
          `select s.verb, s.cost_usd::text, s.brain_id from run_step s join task t on t.id = s.task_id
            where t.worker = 'searcher' and s.target like 'Örnek Karşılaştırma %' order by s.at desc limit 4`,
        );
        expect(steps).toHaveLength(4);
        expect(steps.every((s) => s.verb === "found" && s.brain_id === null)).toBe(true);
        expect(
          await owner(
            "select 1 from record where title like 'Örnek Karşılaştırma %' and origin = 'lookup'",
          ),
        ).toHaveLength(0);
        const run = await owner<{ object: string }>(
          "select object from audit where action = 'run.opened' and object = 'run:compare-2026-12-06'",
        );
        expect(run).toHaveLength(1);
        const closed = await owner(
          "select 1 from audit where action = 'run.closed' and object = 'run:compare-2026-12-06'",
        );
        expect(closed).toHaveLength(1);
      });

      it("without HQ_SERPER_KEY runs claude alone and says so", async () => {
        fake.answer = searched(["https://ornek.example.com/"]);
        const out = join(REPO_FREE, "alone.md");
        const said: string[] = [];
        const status = await searchCompare(
          env(),
          ["--questions", questions, "--out", out],
          (l) => said.push(l),
          hooks("2026-12-07"),
        );
        expect(status).toBe(0);
        expect(readFileSync(out, "utf8")).toContain("HQ_SERPER_KEY is not set: only claude ran");
        expect(said.join("\n")).toContain("only claude ran");
        expect(serperFetch.calls).toHaveLength(0);
        expect(fake.sent).toHaveLength(2);
      });
    });
  });
}
