// Task W4: research rounds (src/work/research-plan.ts, src/data/rounds.ts, src/data/research.ts),
// with the fake model, a fake search through the claude engine, and a fake fetcher. Nothing here
// reaches the network. Made-up names only.
//
// A round's tasks write steps with a cost, and the month's cap is shared, so like
// named-run.ts and search.ts this is not a test file of its own: model-loop.test.ts calls roundTests().

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type CompanyCard, companyCard } from "@hq/contracts";
import { CORE_SCHEMA, load } from "js-yaml";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createData, type Data } from "../../src/data/index.js";
import type { NewStep } from "../../src/data/money.js";
import { scopeSample } from "../../src/data/reports.js";
import { OPEN_ROUND_SQL } from "../../src/data/research.js";
import { knownAddresses, queueFetches } from "../../src/data/search.js";
import { type Tx, work } from "../../src/data/tx.js";
import { createModel } from "../../src/model/index.js";
import { nodePool } from "../../src/platform/node.js";
import type { FileStore, ModelRequest } from "../../src/platform/types.js";
import { readWebSearchConfig, type WebSearchConfig } from "../../src/search/config.js";
import { reporterHandler } from "../../src/work/batch-report.js";
import { readCloseConfig } from "../../src/work/close-config.js";
import { mergeFound } from "../../src/work/close-rules.js";
import { graderHandler } from "../../src/work/grader.js";
import { readGraderConfig } from "../../src/work/grader-config.js";
import { reader } from "../../src/work/reader.js";
import { researchClose } from "../../src/work/research-close.js";
import { type ResearchConfig, readResearchConfig } from "../../src/work/research-config.js";
import { researchPlan } from "../../src/work/research-plan.js";
import { readReviewConfig } from "../../src/work/review-config.js";
import { type Handler, type LoopDeps, tick } from "../../src/work/run.js";
import { OFFICES, SITE, site } from "../support/list-site.js";
import { FakeModel, fakeCards, reply } from "../support/model.js";
import { devSettings, noFiles, TestClock } from "../support/platform.js";
import { addPerson, asOwner, harness, OWNER_URL, unique } from "./support.js";

const MODEL = "ornek-model-round";
/** The route of the plan's and the Reader's cards, and of the claude engine's searches. */
const CARD_JOB = "score";
const SEARCH_JOB = "coordinate";
const WORKERS = join(import.meta.dirname, "..", "..", "..", "..", "workers");

const PAGE = "Örnek A.Ş. yeni bir ofis açmayı planlıyor ve bunu 2026 yılında yapacak.";

/** What the fake model does for each step of a round. A test changes only what it needs. */
type Behave = {
  /** PLAN: the keys of the candidates to ask, from all the candidates told. */
  plan: (keys: string[]) => string[];
  /** PLAN and NEXT: the queries of a question. */
  queries: (key: string, step: "PLAN" | "NEXT") => string[];
  /** What a search of this query finds (addresses). */
  results: (query: string) => string[];
  /** PICK: the addresses to read for a question, from its results. */
  pick: (key: string, urls: string[]) => string[];
  /** The Reader: the round key a page answers (the page was queued for `queuedFor`, as its `i`th). */
  answers: (queuedFor: string, i: number, roundKeys: string[]) => string | null;
};

export function roundTests() {
  const owner = <R extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    values: unknown[] = [],
  ) => asOwner<R>(sql, values, true);

  // The pass's plan steps (written after PLAN or NEXT) and its reads steps (written after queueing).
  const planSteps = <T extends { verb: string; target: string | null }>(steps: T[]) =>
    steps.filter((s) => s.verb === "queued" && /^round pass \d+$/.test(s.target ?? ""));
  const readsSteps = <T extends { verb: string; target: string | null }>(steps: T[]) =>
    steps.filter((s) => s.verb === "queued" && /^round pass \d+ reads$/.test(s.target ?? ""));

  describe("research rounds (W4)", () => {
    let pool: ReturnType<typeof nodePool>;
    let data: Data;
    let fake: FakeModel;
    let logs: string[];
    let clock: TestClock;
    let config: ResearchConfig;
    let webConfig: WebSearchConfig;
    let founder: ReturnType<typeof harness>;
    let guest: ReturnType<typeof harness>;
    let behave: Behave;
    const urlsOfQuery = new Map<string, number>();
    const stored: { key: string; text: string }[] = [];
    const memoryFiles: FileStore = {
      ...noFiles,
      put: async (key: string, body: ReadableStream<Uint8Array>) => {
        stored.push({ key, text: await new Response(body).text() });
      },
    };

    const query = (text: string) => text;

    // ---------- the world of a test ----------

    async function newBrain(more: { state?: string } = {}) {
      const slug = unique("ornek-round");
      const rows = await owner<{ id: string }>(
        `insert into brain (kind, slug, name, state) values ('company', $1, 'Örnek Şirket', (case when $2::text = 'archived' then 'target' else $2::text end)) returning id`,
        [slug, more.state ?? "prospect"],
      );
      if (more.state === "archived")
        await owner("update brain set life = 'archived' where id = $1", [rows[0]?.id]);
      return { id: rows[0]?.id ?? "", slug };
    }

    /** A root task of a round, directly (POST research is tested on its own). */
    async function newRound(
      brain: string,
      o: { depth?: "light" | "standard" | "deep"; budget?: string; only?: string[] } = {},
    ) {
      const rows = await owner<{ id: string }>(
        `insert into task (brain_id, worker, kind, trigger, input, budget_usd, state)
         values ($1, 'research-plan', 'research', 'ask',
                 jsonb_build_object('depth', $2::text, 'note_record_id', null, 'make_deck', false)
                   || case when $4::jsonb is null then '{}'::jsonb else jsonb_build_object('only', $4::jsonb) end,
                 $3::numeric, 'queued') returning id::text`,
        [brain, o.depth ?? "light", o.budget ?? "3", o.only ? JSON.stringify(o.only) : null],
      );
      return rows[0]?.id ?? "";
    }

    /** A task below another one, as a fetcher or a reader is. */
    async function child(
      brain: string,
      parent: string,
      worker: string,
      o: { state?: string; spent?: string; budget?: string; trigger?: string } = {},
    ) {
      const rows = await owner<{ id: string }>(
        `insert into task (brain_id, worker, kind, trigger, parent_id, state, budget_usd, spent_usd)
         values ($1, $2, 'intake', $3, $4, $5, $6::numeric, $7::numeric) returning id::text`,
        [
          brain,
          worker,
          o.trigger ?? "ask",
          parent,
          o.state ?? "running",
          o.budget ?? "1",
          o.spent ?? "0",
        ],
      );
      return rows[0]?.id ?? "";
    }

    /** A live gap an Ask left: its answer found nothing and the task is the Ask's. */
    async function askGap(brain: string, question: string, level = 1) {
      const t = await owner<{ id: string }>(
        `insert into task (brain_id, worker, kind, trigger, state)
         values ($1, 'answerer', 'ask', 'ask', 'done') returning id::text`,
        [brain],
      );
      const task = t[0]?.id ?? "";
      await owner(
        `insert into answer (brain_id, task_id, question, found, sensitivity)
         values ($1, $2, $3, false, $4)`,
        [brain, task, question, level],
      );
      const c = await owner<{ id: string }>(
        `insert into claim (brain_id, kind, section_code, short, body, origin, state, task_id, sensitivity_stated)
         values ($1, 'gap', 'B', 'Örnek boşluk', $2, 'hand', 'live', $3, $4) returning id::text`,
        [brain, `Bilinmiyor: ${question}`, task, level],
      );
      return c[0]?.id ?? "";
    }

    const gapKeyOf = (id: string) => `gap-${id.replace(/-/g, "").slice(0, 8)}`;

    const taskRow = async (id: string) =>
      (
        await owner<{
          state: string;
          handover: string | null;
          attempts: number;
          wake_at: Date;
          lease_until: Date | null;
          spent_usd: string;
          held_usd: string;
        }>(
          `select state, handover, attempts, wake_at, lease_until, spent_usd::text, held_usd::text
             from task where id = $1`,
          [id],
        )
      )[0];

    const stepsOf = (taskId: string) =>
      owner<{
        n: number;
        kind: string;
        verb: string;
        state: string;
        target: string | null;
        cost_usd: string;
        message: Record<string, unknown> | null;
        model: string | null;
        error: string | null;
        reason: string | null;
      }>(
        `select n, kind, verb, state, target, cost_usd::text, message, model, error, reason
           from run_step where task_id = $1 order by n`,
        [taskId],
      );

    const deps = (handlers: Record<string, Handler>, more: Partial<LoopDeps> = {}): LoopDeps => ({
      data,
      provider: fake,
      clock,
      log: (l) => logs.push(l),
      handlers,
      settleMs: 2_000,
      stepRetryMs: [0, 0],
      web: { config: webConfig, serperKey: null, files: memoryFiles },
      ...more,
    });

    /** One take of a task named: the loop's own tick, without the follow-up rounds of other tests. */
    const take = (handlers: Record<string, Handler>, id: string, more: Partial<LoopDeps> = {}) =>
      tick(deps(handlers, more), id, { rounds: false });

    const wake = (id: string) => owner("update task set wake_at = now() where id = $1", [id]);

    // ---------- the fake model ----------

    const lastUser = (req: ModelRequest) => {
      const m = req.messages.at(-1);
      return typeof m?.content === "string" ? m.content : JSON.stringify(m?.content);
    };

    function searched(urls: string[], ran: string, model: string) {
      const made = reply(model, {
        input_tokens: 100,
        output_tokens: 10,
        server_tool_use: { web_search_requests: 1, web_fetch_requests: 0 },
      });
      made.content = [
        { type: "text", text: "ok", citations: null },
        {
          type: "server_tool_use",
          id: "srvtoolu_ornek",
          name: "web_search",
          input: { query: ran },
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
            page_age: null,
            encrypted_content: "SEALED-ORNEK",
          })),
        },
      ] as never;
      return made;
    }

    /** The results of a query: three addresses of its own, made from the query's number. */
    function ownResults(q: string) {
      let n = urlsOfQuery.get(q);
      if (n === undefined) {
        n = urlsOfQuery.size + 1;
        urlsOfQuery.set(q, n);
      }
      return [1, 2, 3].map((i) => `https://kaynak${n}-${i}.example.com/sayfa`);
    }

    function defaults(): Behave {
      return {
        plan: (keys) => keys.slice(0, 3),
        queries: (key, step) => [
          query(`Örnek ${key} ${step} bir`),
          query(`Örnek ${key} ${step} iki`),
        ],
        results: ownResults,
        pick: (_key, urls) => urls.slice(0, 2),
        answers: () => null,
      };
    }

    function install() {
      fake.intercept = (req) => {
        const tools = req.tools as { name?: string }[] | undefined;
        if (!tools?.some((t) => t.name === "web_search")) return null;
        const q = typeof req.messages[0]?.content === "string" ? req.messages[0].content : "";
        return searched(behave.results(q), q, req.model);
      };
      fake.script = (req) => {
        const user = lastUser(req);
        // W6B: the close (STEP CLOSE), the reporter (STEP group, STEP report) and the grader (a rubric's keys).
        const fenced = /=== DATA (\w+) ===\n([\s\S]*?)\n=== END DATA \1 ===/.exec(user)?.[2] ?? "";
        const lineRefs = [...fenced.matchAll(/^(F\d+) /gm)].map((m) => m[1] as string);
        if (user.startsWith("STEP CLOSE")) {
          const pack = /^The packs, with some of their types:\n([^:\n]+):/m.exec(user)?.[1] ?? null;
          return JSON.stringify({
            title: { text: "Örnek A.Ş.", refs: [lineRefs[0]] },
            tags: [],
            fields: [{ group: "what", label: "Ürün", value: "ofis", refs: [lineRefs[0]] }],
            voice: null,
            pack,
          });
        }
        if (user.startsWith("STEP group")) {
          return JSON.stringify({
            sentences: [{ text: "Örnek grup cümlesi.", refs: [lineRefs[0]] }],
          });
        }
        if (user.startsWith("STEP report")) {
          const refs = [...fenced.matchAll(/\[((?:F\d+(?:, )?)+)\]/g)].flatMap((m) =>
            (m[1] as string).split(", "),
          );
          return JSON.stringify({
            sentences: ["bir", "iki", "üç", "dört"].map((w, i) => ({
              text: `Örnek rapor cümlesi ${w}.`,
              refs: [refs[i % refs.length]],
            })),
            next: [],
          });
        }
        const rubric = [...user.matchAll(/^([a-z_]+) \(weight \d+\)/gm)].map((m) => m[1] ?? "");
        if (rubric.length > 0) {
          return JSON.stringify({
            items: rubric.map((key) => ({ key, why: `Örnek neden ${key}.`, score: 2 })),
          });
        }
        const step = /^STEP: (PLAN|PICK|NEXT)/.exec(user)?.[1];
        const keys = [...user.matchAll(/^- key (\S+) \|/gm)].map((m) => m[1] ?? "");
        if (step === "PLAN") {
          return JSON.stringify({
            questions: behave
              .plan(keys)
              .map((key) => ({ key, queries: behave.queries(key, "PLAN").map(asQuery) })),
          });
        }
        if (step === "NEXT") {
          return JSON.stringify({
            questions: keys.map((key) => ({
              key,
              queries: behave.queries(key, "NEXT").map(asQuery),
            })),
          });
        }
        if (step === "PICK") {
          const found = new Map<string, string[]>();
          let at = "";
          for (const line of user.split("\n")) {
            const q = /^Question (\S+):/.exec(line);
            if (q) {
              at = q[1] ?? "";
              found.set(at, []);
              continue;
            }
            const url = /https?:\/\/\S+/.exec(line)?.[0];
            if (at && url) found.get(at)?.push(url);
          }
          return JSON.stringify({
            reads: [...found].map(([key, urls]) => ({ key, urls: behave.pick(key, urls) })),
          });
        }
        // The Reader: one fact, and the round key it answers when the test says so.
        const marker = /Kaynak (\S+) (\d+)\./.exec(user);
        const mark = user.indexOf("Questions of the research round");
        const roundKeys =
          mark < 0 ? [] : [...user.slice(mark).matchAll(/^(\S+): /gm)].map((m) => m[1] ?? "");
        const answers = marker
          ? behave.answers(marker[1] ?? "", Number(marker[2]), roundKeys)
          : null;
        return JSON.stringify({
          facts: [
            {
              thing: { name: "Örnek A.Ş.", kind: "company" },
              statement: "Örnek A.Ş. yeni bir ofis açmayı planlıyor.",
              quote: "yeni bir ofis açmayı planlıyor",
              section: "B",
              true_from: null,
              date_basis: null,
              key: null,
              ...(answers ? { answers } : {}),
            },
          ],
          gaps: [],
        });
      };
    }
    const asQuery = (q: string) => ({ q, lang: "tr", country: "tr" });

    // ---------- the fake fetcher ----------

    /**
     * The record service for the round's queued fetchers: each placeholder is marked fetched and
     * parsed with a page of text, its fetcher is done, and a Reader task is started below it as
     * the record service would. Answers the Readers' task ids. The page says which question it
     * was queued for and which one it was (Kaynak <key> <i>).
     */
    async function fetchAll(root: string) {
      const pass = await owner<{ message: { reads?: Record<string, string[]> } }>(
        `select message from run_step where task_id = $1 and verb = 'queued'
           and target ~ '^round pass [0-9]+ reads$' order by n`,
        [root],
      );
      const queuedFor = new Map<string, { key: string; i: number }>();
      for (const p of pass) {
        for (const [key, ids] of Object.entries(p.message.reads ?? {})) {
          for (const [i, id] of ids.entries()) queuedFor.set(id, { key, i });
        }
      }
      const fetchers = await owner<{ id: string; brain_id: string; record_id: string }>(
        `select id::text, brain_id::text, input->>'record_id' as record_id from task
          where parent_id = $1 and worker = 'fetcher' and state = 'queued' order by created_at, id`,
        [root],
      );
      const readers: string[] = [];
      for (const f of fetchers) {
        const there = queuedFor.get(f.record_id) ?? { key: "?", i: 0 };
        const text = `${PAGE} Kaynak ${there.key} ${there.i}.`;
        await owner(
          `update record set state = 'parsed', title = $2, fetched_at = now() where id = $1`,
          [f.record_id, `Örnek sayfa ${there.key} ${there.i}`],
        );
        await owner(
          `insert into passage (record_id, brain_id, page, start_char, end_char, body, sensitivity)
           values ($1, $2, 1, 0, $4, $3, 1)`,
          [f.record_id, f.brain_id, text, text.length],
        );
        await owner("update task set state = 'done' where id = $1", [f.id]);
        const r = await owner<{ id: string }>(
          `insert into task (brain_id, worker, kind, trigger, state, input, parent_id, budget_usd)
           values ($1, 'reader', 'intake', 'event', 'queued',
                   jsonb_build_object('record_id', $2::text), $3, 1) returning id::text`,
          [f.brain_id, f.record_id, f.id],
        );
        readers.push(r[0]?.id ?? "");
      }
      return readers;
    }

    const planner = () => researchPlan(config);
    const handlers = () => ({ "research-plan": planner(), reader });

    /** One take of the root (woken first), and the pages and Readers of what it queued. */
    async function turn(root: string, handler: Record<string, Handler> = handlers()) {
      await wake(root);
      const done = await take(handler, root);
      const st = await taskRow(root);
      return { done, state: st?.state ?? "" };
    }
    async function pages(root: string) {
      const readers = await fetchAll(root);
      for (const r of readers) await take({ reader }, r);
      // The Checker and the others that the Readers' facts start (their cards are in the database
      // when the whole suite runs) are not under test here: they are done.
      await owner(
        `update task set state = 'done'
          where state = 'queued' and worker not in ('fetcher', 'reader', 'research-plan')
            and brain_id = (select brain_id from task where id = $1)`,
        [root],
      );
      // R4.1: a fact answers a question only once the second reader passed it. These Checkers held every fact.
      await owner(
        `update claim set trust = 'checked', check_verdict = 'holds', checked_by_worker = 'checker',
                checked_by_version = 1, checked_at = now()
          where brain_id = (select brain_id from task where id = $1) and origin = 'worker'
            and passage_id is not null and trust = 'draft' and check_verdict is null`,
        [root],
      );
      return readers;
    }
    /** Turns of the root, with its pages read between them, until it is done (or `max` takes). */
    async function runRound(root: string, max = 30) {
      for (let i = 0; i < max; i += 1) {
        const { state } = await turn(root);
        if (state === "stopped") throw new Error(`stopped: ${(await taskRow(root))?.handover}`);
        if (state !== "queued") return state;
        await pages(root);
      }
      return "queued";
    }

    beforeAll(async () => {
      pool = nodePool(process.env.ACCESS_DATABASE_URL ?? "", () => {});
      data = createData(pool);
      clock = new TestClock();
      // A named run an earlier test left open would keep the loop from taking a task that calls a model.
      if ((await data.openRun()) !== null)
        await data.stopRun({ personId: null, lockWaitMs: 5_000 });
      // The list step (R1.1) is off for every test but its own: a given site would read its lists first.
      const read = readResearchConfig();
      config = { ...read, settleCheckSeconds: 60, lists: { ...read.lists, on: false } };
      const search = readWebSearchConfig();
      webConfig = {
        ...search,
        engines: ["claude"],
        claude: { ...search.claude, job: SEARCH_JOB, resultTokensMax: 100 },
      };
      for (const job of [CARD_JOB, SEARCH_JOB]) {
        await owner(
          "insert into model_route (job, model) values ($1, $2) on conflict (job) do update set model = excluded.model",
          [job, MODEL],
        );
      }
      await owner(
        `insert into model_price (model, valid_from, source, usd_in, usd_out, usd_cache_read, usd_cache_write, usd_cache_write_1h)
         values ($1, '2026-11-01', 'https://ornek.example.com/prices', 1, 1, 0.1, 1.25, 2)
         on conflict do nothing`,
        [MODEL],
      );
      await owner(
        "insert into budget (scope, usd) values ('month', '100000') on conflict (scope) do update set usd = excluded.usd",
      );
      // The two cards, from the files, with the job of these tests. Another test may have written them: these tests are the last of the file, so theirs are replaced.
      const cards: [string, Record<string, unknown>][] = [
        ["research-plan", { budget: { usd: 8, tool_calls: 400, seconds: 900 } }],
        ["reader", { budget: { usd: "0.5", seconds: 30, tool_calls: 50 } }],
      ];
      for (const [worker, more] of cards) {
        const card = load(readFileSync(join(WORKERS, `${worker}.yaml`), "utf8"), {
          schema: CORE_SCHEMA,
        }) as Record<string, unknown>;
        await owner(
          "update worker_card set status = 'retired' where worker = $1 and status = 'current'",
          [worker],
        );
        await owner(
          `insert into worker_card (worker, n, card, status)
           values ($1, (select coalesce(max(n), 0) + 1 from worker_card where worker = $1), $2::jsonb, 'current')`,
          [worker, JSON.stringify({ ...card, job: CARD_JOB, ...more })],
        );
      }
      const a = `${unique()}@example.com`;
      founder = harness(devSettings(a));
      await addPerson(founder.data, { email: a, role: "founder" });
      const b = `${unique()}@example.com`;
      guest = harness(devSettings(b));
      await addPerson(guest.data, { email: b, role: "guest" });
    });
    afterAll(async () => {
      await pool.end();
      await founder.end();
      await guest.end();
    });
    beforeEach(() => {
      fake = new FakeModel(clock);
      fake.count = 20;
      logs = [];
      stored.length = 0;
      urlsOfQuery.clear();
      behave = defaults();
      install();
    });

    // ---------- the round's cap ----------

    describe("the round's cap", () => {
      it("finds the root from a reader (reader, fetcher, root), and leaves other rounds and other tasks out", async () => {
        const { id: brain } = await newBrain();
        const root = await newRound(brain, { budget: "7" });
        const fetcher = await child(brain, root, "fetcher", { spent: "0.5" });
        const readerTask = await child(brain, fetcher, "reader", {
          spent: "0.25",
          trigger: "event",
        });
        const other = await newRound(brain, { budget: "9" });
        await child(brain, other, "fetcher", { spent: "4" });
        const loose = await owner<{ id: string }>(
          `insert into task (brain_id, worker, kind, trigger, state, spent_usd)
           values ($1, 'ornek-loose', 'research', 'hand', 'running', 3) returning id::text`,
          [brain],
        );
        expect(await data.roundOf(readerTask)).toEqual({ id: root, brainId: brain, capUsd: "7" });
        expect(await data.roundOf(fetcher)).toMatchObject({ id: root });
        expect(await data.roundOf(root)).toMatchObject({ id: root });
        expect(await data.roundOf(loose[0]?.id ?? "")).toBeNull();
        // The round's money is its own tasks only: 0.5 + 0.25, never the other round's 4 or the loose 3.
        expect(await data.roundSpend(root)).toBe("0.75");
        expect(Number(await data.roundSpend(other))).toBe(4);
        // A task that holds money counts too.
        await owner("update task set held_usd = 0.125 where id = $1", [readerTask]);
        expect(await data.roundSpend(root)).toBe("0.875");
      });

      it("three tasks of a round call at the same moment against a small cap: spent plus held never passes it, and one spend item is opened", async () => {
        const { id: brain } = await newBrain();
        // A call holds 20 counted tokens and 1,000 out at a millionth of a dollar each: 0.00102.
        const root = await newRound(brain, { budget: "0.0025" });
        await owner("update task set state = 'running' where id = $1", [root]);
        const fetcher = await child(brain, root, "fetcher");
        const readerTask = await child(brain, fetcher, "reader", { trigger: "event" });
        const loose = await owner<{ id: string }>(
          `insert into task (brain_id, worker, kind, trigger, state, budget_usd)
           values ($1, 'ornek-loose', 'research', 'hand', 'running', 1) returning id::text`,
          [brain],
        );
        // Every call that is let through stays on its way until the round's fourth call has been refused,
        // so the holds of the others are all in while it is decided, whatever order they reserve in.
        // A wait of fixed length made the test depend on how fast the runner reserved: on a slow
        // one the first call was done and its hold returned before the third reserved, and all four fit.
        // The safety limit (3 s) is shorter than the test's own timeout (5 s), so it can fire first:
        // with no refusal the calls go, four pass, and the assertions below fail with their own words.
        let openGate!: () => void;
        const gate = new Promise<void>((r) => {
          openGate = r;
        });
        fake.during = () => Promise.race([gate, new Promise<void>((r) => setTimeout(r, 3_000))]);
        const m = createModel({
          data,
          provider: fake,
          cards: fakeCards({}),
          clock,
          log: (l) => logs.push(l),
        });
        const callAs = (id: string, worker: string) =>
          m
            .ask({
              job: CARD_JOB,
              task: { id, brainId: brain, worker },
              target: "ornek:call",
              messages: [{ role: "user", content: "Örnek." }],
              maxTokens: 1000,
            })
            .then((o) => {
              if (!o.ok) openGate();
              return o;
            });
        const out = await Promise.all([
          callAs(root, "research-plan"),
          callAs(fetcher, "fetcher"),
          callAs(readerTask, "reader"),
          callAs(loose[0]?.id ?? "", "ornek-loose"),
        ]);
        const refused = out.filter((o) => !o.ok);
        // Two of the round's three fit, the third is refused; the loose task is not in the round.
        expect(out.filter((o) => o.ok)).toHaveLength(3);
        expect(refused).toHaveLength(1);
        expect(refused[0]).toMatchObject({ ok: false, why: "cap" });
        expect(refused[0]?.ok === false && refused[0].reason).toContain(
          `the round "research:${root}"`,
        );
        const spend = Number(await data.roundSpend(root));
        expect(spend).toBeLessThanOrEqual(0.0025);
        const items = await owner<{ kind: string; payload: Record<string, unknown> }>(
          `select kind, payload from queue_item
            where brain_id = $1 and kind = 'spend' and payload->>'round' = $2`,
          [brain, `research:${root}`],
        );
        expect(items).toHaveLength(1);
        // A second refusal, from another task of the round, adds no second item.
        fake.during = null;
        // Everything the round may spend is held now: the next call, from any task, is refused.
        await owner("update task set held_usd = 0.0025 where id = $1", [fetcher]);
        const second = await child(brain, root, "fetcher");
        const again = await callAs(second, "fetcher");
        expect(again).toMatchObject({ ok: false, why: "cap" });
        const items2 = await owner(
          `select 1 from queue_item where brain_id = $1 and kind = 'spend' and payload->>'round' = $2
              and state = 'open'`,
          [brain, `research:${root}`],
        );
        expect(items2).toHaveLength(1);
      });
      it("several calls of one task meet the round's cap at once: every refused call answers cap, no lock error, the task ends stopped, one spend item", async () => {
        const { id: brain } = await newBrain();
        const root = await newRound(brain, { budget: "0.0025" });
        await owner("update task set state = 'running' where id = $1", [root]);
        // The calls come from one task below the root, so the round's cap (not its own) refuses.
        const callee = await child(brain, root, "fetcher");
        fake.waitsMs = 40;
        const m = createModel({
          data,
          provider: fake,
          cards: fakeCards({}),
          clock,
          log: (l) => logs.push(l),
        });
        const call = () =>
          m.ask({
            job: CARD_JOB,
            task: { id: callee, brainId: brain, worker: "fetcher" },
            target: "ornek:call",
            messages: [{ role: "user", content: "Örnek." }],
            maxTokens: 1000,
          });
        const out = await Promise.all(Array.from({ length: 8 }, call));
        const refused = out.filter((o) => !o.ok);
        expect(refused.length).toBeGreaterThan(0);
        for (const r of refused) {
          // A refusal, never a thrown lock error: a stopped task answers with a plain reason too.
          expect(r).toMatchObject({ ok: false });
        }
        expect(refused.some((r) => !r.ok && r.why === "cap")).toBe(true);
        expect(
          refused.every((r) => !r.ok && (r.why === "cap" || r.why === "task_not_running")),
        ).toBe(true);
        expect(Number(await data.roundSpend(root))).toBeLessThanOrEqual(0.0025);
        const state = await owner<{ state: string }>("select state from task where id = $1", [
          callee,
        ]);
        // A1.1: the round's cap is one a person raises: the task waits for them on the round's one card.
        expect(state[0]?.state).toBe("person");
        const items = await owner(
          `select 1 from queue_item where brain_id = $1 and kind = 'spend' and payload->>'round' = $2`,
          [brain, `research:${root}`],
        );
        expect(items).toHaveLength(1);
        expect(logs.join("\n")).not.toMatch(/deadlock|lock_not_available/);
      });
    });

    // ---------- search inside the loop ----------

    describe("search inside the loop", () => {
      async function worker(name: string, tools: string[]) {
        const card = load(readFileSync(join(WORKERS, "research-plan.yaml"), "utf8"), {
          schema: CORE_SCHEMA,
        }) as Record<string, unknown>;
        await owner(
          `insert into worker_card (worker, n, card, status) values ($1, 1, $2::jsonb, 'current')`,
          [
            name,
            JSON.stringify({ ...card, worker: name, job: CARD_JOB, tools, starts_on: ["hand"] }),
          ],
        );
      }
      const hand = async (brain: string, w: string) =>
        (
          await owner<{ id: string }>(
            `insert into task (brain_id, worker, kind, trigger, budget_usd, state)
             values ($1, $2, 'research', 'hand', 2, 'queued') returning id::text`,
            [brain, w],
          )
        )[0]?.id ?? "";

      it("a card with search_web gets tools.web and a search is a priced step; a card without it gets none", async () => {
        const { id: brain } = await newBrain();
        const yes = unique("ornek-web");
        const no = unique("ornek-noweb");
        await worker(yes, ["search_web"]);
        await worker(no, []);
        let seen: boolean | null = null;
        let found: unknown = null;
        const withWeb: Handler = async (_task, _card, tools) => {
          seen = tools.web !== undefined;
          found = await tools.web?.search({ query: "Örnek sorgu bir", options: {} });
          return { handover: "searched" };
        };
        const t1 = await hand(brain, yes);
        const done = await take({ [yes]: withWeb }, t1);
        expect(done).toMatchObject({ state: "done" });
        expect(seen).toBe(true);
        expect(found).toMatchObject({ ok: true });
        const steps = await stepsOf(t1);
        expect(steps.map((s) => [s.verb, s.state])).toEqual([["found", "ok"]]);
        // 110 tokens at a millionth each plus the search's own price: more than the tokens alone.
        expect(Number(steps[0]?.cost_usd)).toBeGreaterThan(0.001);
        let without: boolean | null = null;
        const plain: Handler = async (_t, _c, tools) => {
          without = tools.web !== undefined;
          return { handover: "no search" };
        };
        const t2 = await hand(brain, no);
        await take({ [no]: plain }, t2);
        expect(without).toBe(false);
      });

      it("a card that lists search_web in a loop with no search set up fails with a plain reason", async () => {
        const { id: brain } = await newBrain();
        const yes = unique("ornek-web");
        await worker(yes, ["search_web"]);
        const t = await hand(brain, yes);
        const done = await tick({ ...deps({ [yes]: async () => ({ handover: "x" }) }) }, t, {
          rounds: false,
        });
        const noWeb = { ...deps({}) };
        const failed = await tick(
          {
            ...noWeb,
            handlers: { [yes]: async () => ({ handover: "x" }) },
            web: undefined as never,
          },
          await hand(brain, yes),
          { rounds: false },
        );
        expect(done).toMatchObject({ state: "done" });
        expect(failed).toMatchObject({ state: "failed" });
        expect(failed.kind === "ran" && failed.why).toContain("search_web");
      });

      it("a search that the round's cap refuses ends the run waiting for a person (A1.1)", async () => {
        const { id: brain } = await newBrain();
        const yes = unique("ornek-web");
        await worker(yes, ["search_web"]);
        const root = await newRound(brain, { budget: "0.001" });
        const t = await child(brain, root, yes, { state: "queued", trigger: "event" });
        const handler: Handler = async (_task, _card, tools) => {
          await tools.web?.search({ query: "Örnek sınır", options: {} });
          return { handover: "must not get here" };
        };
        const done = await take({ [yes]: handler }, t);
        expect(done.kind === "ran" && done.state).toBe("person");
        expect(fake.sent).toHaveLength(0);
      });

      it("a root that meets the round's cap during a search waits for a person (A1.1); its queued and waiting tasks are left as they are", async () => {
        const { id: brain } = await newBrain();
        const root = await newRound(brain, { budget: "0.0025" });
        // The round's money is nearly all spent by a task below the root: the root's own is not.
        await child(brain, root, "fetcher", { state: "done", spent: "0.0024" });
        const queued = await child(brain, root, "fetcher", { state: "queued" });
        const waiting = await child(brain, queued, "reader", {
          state: "waiting",
          trigger: "event",
        });
        const searching: Handler = async (_task, _card, tools) => {
          await tools.web?.search({ query: "Örnek sınır sorgusu", options: {} });
          return { handover: "must not get here" };
        };
        await wake(root);
        const done = await take({ "research-plan": searching }, root);
        expect(done.kind === "ran" && done.state).toBe("person");
        expect((await taskRow(root))?.state).toBe("person");
        const item = await owner<{ cap: string }>(
          "select payload->>'cap' as cap from queue_item where task_id = $1 and kind = 'spend'",
          [root],
        );
        expect(item).toEqual([{ cap: "round" }]);
        // Nothing else stops: a raised cap lets the round go on; "Bitir" on the card stops them (job-life.test.ts).
        const kids = await owner<{ id: string; state: string }>(
          "select id::text, state from task where id = any($1::uuid[]) order by state",
          [[queued, waiting]],
        );
        expect(kids.map((k) => k.state)).toEqual(["queued", "waiting"]);
        expect(fake.sent).toHaveLength(0);
      });

      it("the root's card cap is not a second, lower cap: a deep round's root may spend past the card's $8", async () => {
        const { id: brain } = await newBrain();
        const root = await newRound(brain, { depth: "deep", budget: "40" });
        await owner("update task set spent_usd = 9 where id = $1", [root]);
        let answer: unknown = null;
        const searching: Handler = async (_task, _card, tools) => {
          answer = await tools.web?.search({ query: "Örnek derin sorgu", options: {} });
          return { handover: "searched" };
        };
        await wake(root);
        const done = await take({ "research-plan": searching }, root);
        expect(done.kind === "ran" && done.state).toBe("done");
        expect(answer).toMatchObject({ ok: true });
      });

      it("a task's round is found once for the run, and a task outside any round pays no lookup", async () => {
        const { id: brain } = await newBrain();
        const root = await newRound(brain, { budget: "5" });
        const yes = unique("ornek-web");
        await worker(yes, ["search_web"]);
        const t = await child(brain, root, yes, { state: "queued", trigger: "event" });
        let lookups = 0;
        const spied = {
          ...data,
          roundOf: (id: string) => {
            lookups += 1;
            return data.roundOf(id);
          },
        } as Data;
        const handler: Handler = async (_task, _card, tools) => {
          await tools.web?.search({ query: "Örnek bir", options: {} });
          await tools.web?.search({ query: "Örnek iki", options: {} });
          await tools.web?.search({ query: "Örnek üç", options: {} });
          return { handover: "searched" };
        };
        const done = await take({ [yes]: handler }, t, { data: spied });
        expect(done.kind === "ran" && done.state).toBe("done");
        expect(lookups).toBe(1);
        // A loose task: no parent, not a round's root.
        lookups = 0;
        const loose = await hand(brain, yes);
        await take({ [yes]: handler }, loose, { data: spied });
        expect(lookups).toBe(0);
        // The hint is what the money code uses: told "no round", a call is not counted against one.
        const m = createModel({
          data,
          provider: fake,
          cards: fakeCards({}),
          clock,
          log: (l) => logs.push(l),
        });
        await owner("update task set budget_usd = 0.00001 where id = $1", [root]);
        const call = (round?: null) =>
          m.ask({
            job: CARD_JOB,
            task: { id: t, brainId: brain, worker: yes, ...(round === null ? { round } : {}) },
            target: "ornek:hint",
            messages: [{ role: "user", content: "Örnek." }],
            maxTokens: 10,
          });
        await owner("update task set state = 'running' where id = $1", [t]);
        expect(await call()).toMatchObject({ ok: false, why: "cap" });
        // A1.1: the refusal put it to wait for a person; running again, with no wait.
        await owner(
          `update task set state = 'running', wait_reason = null, wait_since = null, wait_until = null,
                           wait_item = null where id = $1`,
          [t],
        );
        expect(await call(null)).toMatchObject({ ok: true });
      });
    });

    // ---------- a run that comes back later ----------

    describe("a run that comes back later", () => {
      async function plainWorker(starts: string[] = ["hand"]) {
        const name = unique("ornek-later");
        await owner(
          `insert into worker_card (worker, n, card, status) values ($1, 1, $2::jsonb, 'current')`,
          [
            name,
            JSON.stringify({
              worker: name,
              job: CARD_JOB,
              budget: { usd: "0.5", seconds: 10 },
              writes: ["gap"],
              starts_on: starts,
              keep_messages: false,
              instructions: "Örnek.",
            }),
          ],
        );
        return name;
      }
      const queued = async (brain: string, w: string) =>
        (
          await owner<{ id: string }>(
            `insert into task (brain_id, worker, kind, trigger, budget_usd, state)
             values ($1, $2, 'research', 'hand', 1, 'queued') returning id::text`,
            [brain, w],
          )
        )[0]?.id ?? "";

      it("is queued again with wake_at, no lease and its handover; its one take is given back; no event is raised", async () => {
        const { id: brain } = await newBrain();
        const event = `ornek.${unique("e").replace("-", "_")}`;
        const w = await plainWorker();
        await plainWorker([event]);
        const t = await queued(brain, w);
        const handler: Handler = async () => ({
          handover: "later please",
          later: { seconds: 120 },
          raise: [{ event, input: {} }],
        });
        const done = await take({ [w]: handler }, t);
        expect(done).toMatchObject({ kind: "ran", state: "done", followUps: [] });
        const row = await taskRow(t);
        expect(row).toMatchObject({ state: "queued", handover: "later please", attempts: 0 });
        expect(row?.lease_until).toBeNull();
        const wait = await owner<{ secs: string }>(
          "select extract(epoch from wake_at - now())::text as secs from task where id = $1",
          [t],
        );
        expect(Number(wait[0]?.secs)).toBeGreaterThan(100);
        expect(Number(wait[0]?.secs)).toBeLessThanOrEqual(120);
        expect(await owner("select 1 from task where parent_id = $1", [t])).toEqual([]);
        // It is not taken before its time.
        expect(await take({ [w]: handler }, t)).toEqual({ kind: "idle" });
      });

      describe("wake on the event (R4)", () => {
        const sleeping = async (brain: string, worker: string, parent: string | null = null) =>
          (
            await owner<{ id: string }>(
              `insert into task (brain_id, worker, kind, trigger, budget_usd, state, wake_at, parent_id)
               values ($1, $2, 'research', 'hand', 1, 'queued', now() + interval '1 hour', $3)
               returning id::text`,
              [brain, worker, parent],
            )
          )[0]?.id ?? "";
        const asleep = async (id: string) =>
          (
            await owner<{ asleep: boolean }>(
              "select wake_at > now() as asleep from task where id = $1",
              [id],
            )
          )[0]?.asleep;
        const running = async (brain: string, w: string) => {
          const t = await queued(brain, w);
          await owner(
            "update task set state = 'running', attempts = 1, lease_until = now() + interval '1 minute' where id = $1",
            [t],
          );
          return t;
        };

        it("a task ending wakes the same Brain's waiting root and close, and no other Brain's", async () => {
          const { id: brain } = await newBrain();
          const { id: other } = await newBrain();
          const w = await plainWorker();
          const root = await sleeping(brain, "research-plan");
          const close = await sleeping(brain, "research-close", root);
          const foreign = await sleeping(other, "research-close");
          const t = await running(brain, w);
          expect(await data.endRun({ id: t, attempts: 1 }, "done", "ok")).toBe(true);
          expect(await asleep(root)).toBe(false);
          expect(await asleep(close)).toBe(false);
          expect(await asleep(foreign)).toBe(true);
        });

        it("a task that only sleeps again wakes nothing", async () => {
          const { id: brain } = await newBrain();
          const w = await plainWorker();
          const close = await sleeping(brain, "research-close");
          const t = await running(brain, w);
          expect(await data.endLater({ id: t, attempts: 1 }, 60, "later")).toBe(true);
          expect(await asleep(close)).toBe(true);
        });

        it("a Brain with no round has nothing to wake", async () => {
          const { id: brain } = await newBrain();
          const w = await plainWorker();
          const t = await running(brain, w);
          expect(await data.endRun({ id: t, attempts: 1 }, "done", "ok")).toBe(true);
        });
      });

      it("keeps its count after a take whose lease lapsed, so MAX_TAKES still counts", async () => {
        const { id: brain } = await newBrain();
        const w = await plainWorker();
        const t = await queued(brain, w);
        // A runner took it and died: running, one take, lease in the past.
        await owner(
          `update task set state = 'running', attempts = 1, lease_until = now() - interval '1 minute' where id = $1`,
          [t],
        );
        const handler: Handler = async () => ({ handover: "back", later: { seconds: 60 } });
        await take({ [w]: handler }, t);
        expect(await taskRow(t)).toMatchObject({ state: "queued", attempts: 2 });
      });

      it("refuses a wait outside 60 to 3,600 seconds as the worker's own failure", async () => {
        const { id: brain } = await newBrain();
        const w = await plainWorker();
        const t = await queued(brain, w);
        const done = await take({ [w]: async () => ({ handover: "x", later: { seconds: 5 } }) }, t);
        expect(done).toMatchObject({ state: "failed" });
      });
    });

    // ---------- a whole round ----------

    describe("a whole round", () => {
      // W6B: the close's, the reporter's and the grader's cards are current before the round starts, so done()
      // queues the close as it does in production.
      const closeCards: [string, number[]][] = [];
      beforeAll(async () => {
        for (const worker of ["research-close", "reporter", "grader"]) {
          const was = await owner<{ n: number }>(
            "update worker_card set status = 'retired' where worker = $1 and status = 'current' returning n",
            [worker],
          );
          closeCards.push([worker, was.map((w) => w.n)]);
          const card = load(readFileSync(join(WORKERS, `${worker}.yaml`), "utf8"), {
            schema: CORE_SCHEMA,
          }) as Record<string, unknown>;
          await owner(
            `insert into worker_card (worker, n, card, status)
             values ($1, (select coalesce(max(n), 0) + 1 from worker_card where worker = $1), $2::jsonb, 'current')`,
            [worker, JSON.stringify({ ...card, job: CARD_JOB })],
          );
        }
      });
      afterAll(async () => {
        for (const [worker, was] of closeCards) {
          await owner(
            "update worker_card set status = 'retired' where worker = $1 and status = 'current'",
            [worker],
          );
          for (const n of was) {
            await owner("update worker_card set status = 'current' where worker = $1 and n = $2", [
              worker,
              n,
            ]);
          }
        }
      });

      it("plans, searches, picks, waits, checks, goes back for the open question only, and stops when all are answered", async () => {
        const { id: brain, slug } = await newBrain();
        const gap = await askGap(brain, "Örnek A.Ş.'nin ortakları kimdir?");
        const gapKey = gapKeyOf(gap);
        const root = await newRound(brain);
        const candidates = await data.roundCandidates(brain, { limit: 12, gapMaxLevel: 2 });
        // The Ask's gap comes first, then the holes in area and question order.
        expect(candidates[0]).toMatchObject({ key: gapKey, kind: "gap", claimId: gap });
        expect(candidates[0]?.text).toBe("Örnek A.Ş.'nin ortakları kimdir?");
        expect(candidates[1]?.kind).toBe("hole");
        expect(candidates).toHaveLength(12);
        const [, hole1, hole2] = candidates;
        const keys = [gapKey, hole1?.key ?? "", hole2?.key ?? ""];
        behave.plan = () => keys;
        // The gap and the first hole are answered by their first page; the second hole in pass 2.
        let pass = 1;
        behave.answers = (queuedFor, i, roundKeys) => {
          if (i !== 0) return null;
          if (queuedFor === hole2?.key && pass === 1) return null;
          return keys.includes(queuedFor) && roundKeys.includes(queuedFor) ? queuedFor : null;
        };

        // ---- pass 1
        let t = await turn(root);
        expect(t).toMatchObject({ state: "queued" });
        let steps = await stepsOf(root);
        const kinds = steps.map(
          (s) => `${s.verb}:${(s.target ?? "").replace(/Örnek .* (bir|iki)$/, "q")}`,
        );
        expect(kinds.filter((k) => k.startsWith("asked")).length).toBe(2); // PLAN and PICK
        expect(steps.filter((s) => s.verb === "found")).toHaveLength(6);
        const queued1 = planSteps(steps);
        expect(queued1).toHaveLength(1);
        expect(queued1[0]?.target).toBe("round pass 1");
        expect(queued1[0]?.kind).toBe("note");
        const m1 = queued1[0]?.message as {
          pass: number;
          questions: { key: string; kind: string }[];
        };
        expect(m1.pass).toBe(1);
        expect(m1.questions.map((q) => q.key)).toEqual(keys);
        // The plan step comes before every search; the reads step after the queueing.
        const reads1 = readsSteps(steps);
        expect(reads1).toHaveLength(1);
        expect(reads1[0]?.target).toBe("round pass 1 reads");
        expect(reads1[0]?.n).toBeGreaterThan(
          Math.max(...steps.filter((x) => x.verb === "found").map((x) => x.n)),
        );
        expect(queued1[0]?.n).toBeLessThan(
          Math.min(...steps.filter((x) => x.verb === "found").map((x) => x.n)),
        );
        expect(
          Object.values(
            ((reads1[0]?.message ?? {}) as { reads: Record<string, string[]> }).reads,
          ).flat(),
        ).toHaveLength(6);
        // The step's message holds keys and ids only: none of the question text.
        expect(JSON.stringify(m1)).not.toContain("ortakları");
        // Every model call and every search is a priced step.
        for (const s of steps.filter((x) => x.verb === "asked" || x.verb === "found")) {
          expect(Number(s.cost_usd)).toBeGreaterThan(0);
          expect(s.model).toBe(MODEL);
        }
        // The fetchers hang under the root as asked tasks.
        const fetchers = await owner<{ trigger: string; worker: string; parent_id: string }>(
          "select trigger, worker, parent_id::text from task where parent_id = $1",
          [root],
        );
        expect(fetchers).toHaveLength(6);
        expect(new Set(fetchers.map((f) => `${f.worker}/${f.trigger}/${f.parent_id}`))).toEqual(
          new Set([`fetcher/ask/${root}`]),
        );

        // ---- a wait: the pages are not read yet, so one note and no new work
        t = await turn(root);
        expect(t.state).toBe("queued");
        t = await turn(root);
        steps = await stepsOf(root);
        expect(
          steps.filter((s) => s.verb === "ran" && /waiting$/.test(s.target ?? "")),
        ).toHaveLength(1);
        expect(planSteps(steps)).toHaveLength(1);
        expect(steps.filter((s) => s.verb === "found")).toHaveLength(6);

        // ---- the pages are read, then the check
        await pages(root);
        t = await turn(root);
        expect(t.state).toBe("queued"); // pass 2 is planned, for the open question only
        steps = await stepsOf(root);
        // R4.1: Denetle, the second reader's own line, comes first; then the pass's count.
        expect(steps.filter((s) => s.verb === "checked").map((s) => s.target)).toEqual([
          "round pass 1 denetle",
          "round pass 1",
        ]);
        const denetle1 = steps.find((s) => s.target === "round pass 1 denetle");
        expect(Object.keys((denetle1?.message ?? {}) as object).sort()).toEqual([
          "check_usd",
          "not_sure",
          "pass",
          "passed",
          "thrown",
          "waiting",
        ]);
        expect(Number(denetle1?.cost_usd ?? 0)).toBe(0); // its money is the checkers' steps, never counted twice
        const checked1 = steps.find((s) => s.verb === "checked" && s.target === "round pass 1");
        expect(checked1?.target).toBe("round pass 1");
        expect(checked1?.message).toMatchObject({
          pass: 1,
          asked: 3,
          answered: 2,
          pages_read: 6,
          new_claims: 6,
          gaps_left: 31,
        });
        const cost1 = Number(((checked1?.message ?? {}) as { cost_usd?: string }).cost_usd);
        expect(cost1).toBeGreaterThan(0);

        // A hole closed: its claim has the code. A gap closed: a live claim ties "closes" to it.
        const coded = await owner<{ n: number }>(
          "select count(*)::int as n from claim where brain_id = $1 and question_code = $2 and state = 'live'",
          [brain, hole1?.code],
        );
        expect(coded[0]?.n).toBe(1);
        const ties = await owner<{ n: number }>(
          "select count(*)::int as n from claim_tie where brain_id = $1 and to_id = $2 and tie = 'closes'",
          [brain, gap],
        );
        expect(ties[0]?.n).toBe(1);

        // ---- pass 2: only the open question
        const queued2 = planSteps(steps);
        expect(queued2.map((s) => s.target)).toEqual(["round pass 1", "round pass 2"]);
        const m2 = queued2[1]?.message as { questions: { key: string }[] };
        expect(m2.questions.map((q) => q.key)).toEqual([hole2?.key]);
        const nextRequest = fake.sent.filter((r) => lastUser(r).startsWith("STEP: NEXT"));
        expect(nextRequest).toHaveLength(1);
        const nextText = lastUser(nextRequest[0] as ModelRequest);
        expect(nextText).toContain(`key ${hole2?.key} `);
        expect(nextText).not.toContain(`key ${hole1?.key} `);
        expect(nextText).not.toContain(`key ${gapKey} `);
        // It tells the queries already run for the question, and the pages read for it.
        expect(nextText).toContain("Queries already run:");
        pass = 2;
        await pages(root);
        t = await turn(root);
        expect(t.state).toBe("done");
        steps = await stepsOf(root);
        expect(steps.filter((s) => s.verb === "checked").map((s) => s.target)).toEqual([
          "round pass 1 denetle",
          "round pass 1",
          "round pass 2 denetle",
          "round pass 2",
        ]);
        // The second reader's line of pass 2 counts every fact of the round's pages, all passed by its Checkers.
        expect(steps.find((s) => s.target === "round pass 2 denetle")?.message).toMatchObject({
          pass: 2,
          thrown: 0,
          not_sure: 0,
          waiting: 0,
        });
        const row = await taskRow(root);
        expect(row?.handover).toBe(
          "Stopped: every question is answered. Answered 3 of 3 questions.",
        );

        // ---- GET research shows the newest check
        const got = await founder.call(`/api/brains/${slug}/research`);
        expect(got.status).toBe(200);
        const round = (got.json as { rounds: Record<string, unknown>[] }).rounds[0];
        expect(round).toMatchObject({
          task_id: root,
          depth: "light",
          state: "done",
          questions_asked: 3,
          questions_answered: 3,
          pages_read: 8,
          new_claims: 8,
          make_deck: false,
        });
        expect(Number(round?.cost_usd)).toBeGreaterThan(cost1);
        // The round's money is the root's own cap's business: its tasks' steps add up.
        const all = await owner<{ usd: string }>(
          `select coalesce(sum(cost_usd), 0)::text as usd from run_step
            where task_id in (select id from task where id = $1 or parent_id = $1
                              or parent_id in (select id from task where parent_id = $1))`,
          [root],
        );
        expect(Number(all[0]?.usd)).toBeCloseTo(Number(round?.cost_usd), 6);
        // A guest may not open Brains at all (403), so the money field is null only by code
        // (seesMoney, tested in its own file); the founder above sees it.
        expect((await guest.call(`/api/brains/${slug}/research`)).status).toBe(403);

        // ---- W6B: after the round stops, the loop goes on until idle: one close, one brain edition, one grade
        // done() queued the close when the round stopped: one close task for the root, queued by nobody else.
        const queuedClose = await owner<{ id: string; state: string }>(
          "select id::text, state from task where brain_id = $1 and worker = 'research-close' and dedupe = $2",
          [brain, `close:${root}`],
        );
        expect(queuedClose.map((c) => c.state)).toEqual(["queued"]);
        // A few more live facts, so the Brain holds report_min_facts: this round writes 8, under report_min_facts
        // (10), and with 8 the close would rightly skip its edition and leave nothing to grade.
        await owner(
          `insert into claim (brain_id, kind, section_code, short, body, origin, state, sensitivity, sensitivity_stated)
           select $1, 'fact', 'B', 'Örnek', 'Örnek A.Ş. örnek bilgi ' || g || '.', 'hand', 'live', 1, 1
             from generate_series(1, $2::int) g`,
          [brain, readCloseConfig().reportMinFacts],
        );
        const closing = {
          "research-close": researchClose(data, readCloseConfig()),
          reporter: reporterHandler(data, readReviewConfig()),
          grader: graderHandler(data, readGraderConfig(), {}),
        };
        for (let i = 0; i < 12; i += 1) {
          const open = await owner<{ id: string }>(
            `select id::text from task where brain_id = $1 and state = 'queued'
                and worker in ('research-close', 'reporter', 'grader') order by created_at, id`,
            [brain],
          );
          if (open.length === 0) break;
          for (const o of open) {
            await wake(o.id);
            await take(closing, o.id);
          }
        }
        const closes = await owner<{ id: string; state: string }>(
          "select id::text, state from task where brain_id = $1 and worker = 'research-close'",
          [brain],
        );
        expect(closes.map((c) => c.state)).toEqual(["done"]);
        const editions = await owner<{ id: string; frozen: boolean }>(
          "select id::text, frozen from report where brain_id = $1 and scope = 'brain' and not room",
          [brain],
        );
        expect(editions).toHaveLength(1);
        expect(editions[0]?.frozen).toBe(true);
        const grades = await owner<{ report_id: string; task_id: string; worker: string }>(
          "select report_id::text, task_id::text, worker from grade where brain_id = $1",
          [brain],
        );
        expect(grades).toEqual([
          { report_id: editions[0]?.id, task_id: closes[0]?.id, worker: "research-close" },
        ]);
        // Outside the round's cap: the round's money did not move.
        const after = await owner<{ usd: string }>(
          `select coalesce(sum(cost_usd), 0)::text as usd from run_step
            where task_id in (select id from task where id = $1 or parent_id = $1
                              or parent_id in (select id from task where parent_id = $1))`,
          [root],
        );
        expect(after[0]?.usd).toBe(all[0]?.usd);
      }, 20_000);
    });

    // ---------- the stop rules, each on its own ----------

    describe("the stop rules", () => {
      it("passes done: a light round stops after its two passes with a question still open", async () => {
        const { id: brain } = await newBrain();
        const root = await newRound(brain, { depth: "light" });
        expect(await runRound(root)).toBe("done");
        const steps = await stepsOf(root);
        expect(planSteps(steps)).toHaveLength(2);
        // Each pass: Denetle, then the count (R4.1).
        expect(steps.filter((s) => s.verb === "checked").map((s) => s.target)).toEqual([
          "round pass 1 denetle",
          "round pass 1",
          "round pass 2 denetle",
          "round pass 2",
        ]);
        expect((await taskRow(root))?.handover).toBe(
          "Stopped: the light round's 2 passes are done. Answered 0 of 3 questions.",
        );
      }, 15_000);

      it("money: at stop_at_percent of the cap it stops and the round's queued tasks are stopped", async () => {
        const { id: brain } = await newBrain();
        const root = await newRound(brain, { depth: "standard" });
        expect((await turn(root)).state).toBe("queued");
        const queuedTasks = await owner<{ id: string }>(
          "select id::text from task where parent_id = $1 and state = 'queued'",
          [root],
        );
        expect(queuedTasks.length).toBeGreaterThan(0);
        // Pass 1 has cost S: make the cap so that S is 90 percent of it.
        const spent = Number(await data.roundSpend(root));
        clock.move(30 * 86_400_000); // the pass has waited longer than settle_max_minutes
        await owner("update task set budget_usd = $2::numeric where id = $1", [
          root,
          (spent / 0.9).toFixed(8),
        ]);
        const t = await turn(root);
        expect(t.state).toBe("done");
        expect((await taskRow(root))?.handover).toContain("percent of its cap");
        const after = await owner<{ state: string; handover: string | null }>(
          "select state, handover from task where parent_id = $1",
          [root],
        );
        expect(after.every((a) => a.state === "stopped")).toBe(true);
        expect(after[0]?.handover).toBe("the round's cap was reached");
        // No NEXT call was made.
        expect(fake.sent.filter((r) => lastUser(r).startsWith("STEP: NEXT"))).toHaveLength(0);
      });

      it("no progress: a pass that queued nothing and answered nothing ends the round", async () => {
        const { id: brain } = await newBrain();
        const root = await newRound(brain, { depth: "standard" });
        behave.pick = () => [];
        expect(await runRound(root)).toBe("done");
        const steps = await stepsOf(root);
        expect(planSteps(steps)).toHaveLength(1);
        expect((await taskRow(root))?.handover).toContain(
          "answered nothing and queued nothing new",
        );
      });

      it("a pass whose PICK chose nothing is checked in the same take, no wait (R4)", async () => {
        const { id: brain } = await newBrain();
        const root = await newRound(brain, { depth: "standard" });
        behave.pick = () => [];
        const { state } = await turn(root);
        expect(state).toBe("done");
        const steps = await stepsOf(root);
        expect(steps.filter((s) => s.target === "round pass 1 reads")).toHaveLength(1);
        expect(steps.filter((s) => s.verb === "checked").map((s) => s.target)).toEqual([
          "round pass 1 denetle",
          "round pass 1",
        ]);
        expect(steps.some((s) => s.target === "round pass 1 waiting")).toBe(false);
      });

      it("PLAN and PICK hold the web address line, given or not given (R4)", async () => {
        const GIVEN = "Web address given by our team: ornek-deneme.example.";
        const NONE = "No web address was given.";
        const asked = async (web: string | null) => {
          const { id: brain } = await newBrain();
          if (web !== null)
            await owner("update brain set card = $2::jsonb where id = $1", [
              brain,
              JSON.stringify({
                title: null,
                tags: [],
                groups: [
                  { key: "who", fields: [{ label: "Web sitesi", value: web, state: "ours" }] },
                ],
                voice: null,
                for_us: [],
              }),
            ]);
          const root = await newRound(brain);
          const before = fake.sent.length;
          await turn(root);
          return fake.sent
            .slice(before)
            .filter((r) => /^STEP: (PLAN|PICK)/.test(lastUser(r)))
            .map(lastUser);
        };
        const without = await asked(null);
        expect(without.length).toBeGreaterThanOrEqual(2);
        for (const t of without) {
          expect(t).toContain(NONE);
          expect(t).not.toContain(GIVEN);
        }
        const withGiven = await asked("www.ornek-deneme.example");
        expect(withGiven.length).toBeGreaterThanOrEqual(2);
        for (const t of withGiven) {
          expect(t).toContain(GIVEN);
          expect(t).not.toContain(NONE);
        }
      });

      it("asks only the ticked questions: the plan sees no other candidate (R3.2)", async () => {
        const { id: brain } = await newBrain();
        const codes = (
          await owner<{ code: string }>(
            `select q.code from question q join section s on s.brain_kind = q.brain_kind and s.code = q.section_code
              where q.brain_kind = 'company' and not s.us_only order by s.pos, q.pos limit 3`,
          )
        ).map((r) => r.code);
        const [first, second, third] = codes as [string, string, string];
        const root = await newRound(brain, { depth: "standard", only: [second, third] });
        const before = fake.sent.length;
        await turn(root);
        const plan = fake.sent
          .slice(before)
          .map(lastUser)
          .find((t) => /^STEP: PLAN/.test(t));
        expect(plan).toBeDefined();
        const listed = (plan ?? "").split("Candidates:")[1] ?? "";
        expect(listed).toContain(second);
        expect(listed).toContain(third);
        expect(listed).not.toMatch(new RegExp(`(^|\\W)${first}(\\W|$)`));
        expect(plan).toContain("Choose at most 2 questions");
      });

      it("reads the given site's public list by code before the first pass: 200 / 200 satır, listed things with no fact (R1.1)", async () => {
        const { id: brain } = await newBrain();
        await owner("update brain set card = $2::jsonb where id = $1", [
          brain,
          JSON.stringify({
            title: null,
            tags: [],
            groups: [
              {
                key: "who",
                fields: [{ label: "Web sitesi", value: "ornek-franchise.example", state: "ours" }],
              },
            ],
            voice: null,
            for_us: [],
          }),
        ]);
        const root = await newRound(brain);
        const kept = new Map<string, Uint8Array>();
        const listFiles: FileStore = {
          ...noFiles,
          read: async (key, most) => kept.get(key)?.slice(0, most) ?? null,
        };
        const plan = researchPlan({ ...config, lists: { ...config.lists, on: true } });
        const more = { web: { config: webConfig, serperKey: null, files: listFiles } };
        let listed: Record<string, unknown> | null = null;
        for (let i = 0; i < 10 && listed === null; i += 1) {
          await wake(root);
          await take({ "research-plan": plan }, root, more);
          listed =
            (await stepsOf(root)).find((s) => s.verb === "ran" && s.target === "round list")
              ?.message ?? null;
          // The fetcher: each page the round queued is kept as the invented site answers it.
          const fetchers = await owner<{ id: string; record_id: string; url: string }>(
            `select t.id::text, r.id::text as record_id, r.url from task t
               join record r on r.id = (t.input ->> 'record_id')::uuid
              where t.parent_id = $1 and t.worker = 'fetcher' and t.state = 'queued'`,
            [root],
          );
          for (const f of fetchers) {
            const html = site(f.url);
            const key = `brains/${brain}/raw/${f.record_id.replace(/-/g, "")}`;
            if (html !== null) kept.set(key, new TextEncoder().encode(html));
            await owner("update record set state = $2, storage_key = $3 where id = $1", [
              f.record_id,
              html === null ? "failed" : "parsed",
              html === null ? null : key,
            ]);
            await owner("update task set state = 'done' where id = $1", [f.id]);
          }
        }
        expect(listed).toMatchObject({
          lists: [{ rows_read: 200, rows_claimed: 200, new_things: 200, line: "200 / 200 satır" }],
        });
        const things = await owner<{ n: number; facts: number; kinds: string }>(
          `select count(*)::int as n,
                  (select count(*)::int from claim c join thing t on t.id = c.about_id
                    where t.brain_id = $1 and t.listed_from is not null) as facts,
                  string_agg(distinct kind || ' ' || section_code, ', ') as kinds
             from thing where brain_id = $1 and listed_from is not null`,
          [brain],
        );
        // A listed thing is never a checked fact: it has no fact at all.
        expect(things[0]).toEqual({ n: 200, facts: 0, kinds: "place N" });
        // The list's pages were read into passages only (no Reader, no model money); the site's first page as any page.
        const marks = await owner<{ url: string | null; only: string | null }>(
          "select url, meta ->> 'passages_only' as only from record where brain_id = $1 and kind = 'web' order by url",
          [brain],
        );
        expect(marks.find((m) => m.url === SITE)?.only).toBeNull();
        const listPages = marks.filter((m) => (m.url ?? "").startsWith(`${SITE}/ofislerimiz`));
        expect(listPages.length).toBeGreaterThan(10);
        expect(listPages.every((m) => m.only === "yes")).toBe(true);
        // Written once: the same rows again add nothing.
        const listId = ((listed?.lists ?? []) as { record_id: string }[])[0]?.record_id ?? "";
        expect(
          await data.roundKeepListed(brain, listId, [
            { name: OFFICES[0]?.name ?? "", kind: "place", sectionCode: "N", typeKey: null },
          ]),
        ).toBe(0);
      });

      it("NEXT gives no query: the round ends, and says so", async () => {
        const { id: brain } = await newBrain();
        const root = await newRound(brain, { depth: "standard" });
        behave.queries = (key, step) => (step === "PLAN" ? [`Örnek ${key} bir`] : []);
        expect(await runRound(root)).toBe("done");
        expect((await taskRow(root))?.handover).toContain("gave no new query");
        expect(planSteps(await stepsOf(root))).toHaveLength(1);
      });

      it("PLAN keeps no question: the round ends failed with bad_reply, and does not throw (thread J)", async () => {
        const { id: brain } = await newBrain();
        const root = await newRound(brain, { depth: "standard" });
        behave.queries = () => [];
        expect(await runRound(root)).toBe("failed");
        const end = (await stepsOf(root)).filter((s) => s.state === "failed").at(-1);
        expect(end).toMatchObject({ kind: "note", verb: "failed", reason: "bad_reply" });
        expect(end?.error).not.toContain("The worker's code failed");
      });

      it("a Brain with no open question has nothing to plan", async () => {
        // Ended done through done(): with a current close card the close is queued once; with none, one step says
        // so. Both branches run: the test sets the close card's status itself, then puts it back as it was.
        const answered = async () => {
          const { id: brain } = await newBrain();
          await owner(
            `insert into claim (brain_id, kind, section_code, question_code, short, body, origin, state, sensitivity)
             select $1, 'fact', q.section_code, q.code, 'Örnek', 'Örnek cümle.', 'hand', 'live', 1
               from question q where q.brain_kind = 'company'`,
            [brain],
          );
          const root = await newRound(brain);
          expect((await turn(root)).state).toBe("done");
          expect((await taskRow(root))?.handover).toContain("no open question");
          const close = await owner("select 1 from task where dedupe = $1", [`close:${root}`]);
          const skipped = (await stepsOf(root)).filter((s) => s.target === "close");
          return { close, skipped };
        };
        const current = await owner<{ n: number }>(
          "update worker_card set status = 'retired' where worker = 'research-close' and status = 'current' returning n",
        );
        try {
          const none = await answered();
          expect(none.close).toEqual([]);
          expect(none.skipped).toMatchObject([
            {
              kind: "note",
              verb: "skipped",
              state: "skipped",
              error: "no current research-close card: the round's close was not queued",
            },
          ]);
          const card = load(readFileSync(join(WORKERS, "research-close.yaml"), "utf8"), {
            schema: CORE_SCHEMA,
          }) as Record<string, unknown>;
          const added = await owner<{ n: number }>(
            `insert into worker_card (worker, n, card, status)
             values ('research-close', (select coalesce(max(n), 0) + 1 from worker_card where worker = 'research-close'), $1::jsonb, 'current')
             returning n`,
            [JSON.stringify(card)],
          );
          try {
            const one = await answered();
            expect(one.close).toHaveLength(1);
            expect(one.skipped).toEqual([]);
          } finally {
            await owner(
              "update worker_card set status = 'retired' where worker = 'research-close' and n = $1",
              [added[0]?.n],
            );
          }
        } finally {
          for (const c of current) {
            await owner(
              "update worker_card set status = 'current' where worker = 'research-close' and n = $1",
              [c.n],
            );
          }
        }
      });
    });

    // ---------- taken twice ----------

    describe("taken twice", () => {
      it("no run_step of a round holds a query or a question; the queries live in a record of the Brain, and a take killed between the record and the step writes no second one", async () => {
        const { id: brain } = await newBrain();
        const gap = await askGap(brain, "Örnek A.Ş.'nin gizlisoru ortakları kimdir?");
        const root = await newRound(brain);
        behave.queries = (key, step) => [`Örnek gizlisorgu ${key} ${step} bir`];
        let killed = false;
        const plan = researchPlan(config);
        const dying: Handler = (task, card, tools) =>
          plan(task, card, {
            ...tools,
            step: async (s) => {
              if (s.verb === "queued" && s.target === "round pass 1" && !killed) {
                killed = true;
                throw new Error("the runner was killed");
              }
              return tools.step(s);
            },
          });
        await wake(root);
        await take({ "research-plan": dying }, root);
        expect(killed).toBe(true);
        const records = () =>
          owner<{ n: number }>(
            "select count(*)::int as n from record where brain_id = $1 and meta->>'round_plan' = 'true'",
            [brain],
          );
        expect(Number((await records())[0]?.n)).toBe(1);
        await owner(
          "update task set state = 'queued', wake_at = now(), lease_until = null where id = $1",
          [root],
        );
        expect(await runRound(root)).toBe("done");
        // One plan record a pass, never two for the same pass.
        const perPass = await owner<{ pass: string; n: number }>(
          "select meta->>'pass' as pass, count(*)::int as n from record where brain_id = $1 and meta->>'round_plan' = 'true' group by 1",
          [brain],
        );
        expect(perPass.every((r) => Number(r.n) === 1)).toBe(true);
        // No step of any task of the round holds a planted query word or a question's text.
        const all = await owner<{ message: unknown; target: string | null }>(
          `select s.message, s.target from run_step s join task t on t.id = s.task_id
            where t.brain_id = $1`,
          [brain],
        );
        expect(all.length).toBeGreaterThan(0);
        for (const row of all) {
          const text = JSON.stringify(row.message ?? null);
          expect(text).not.toContain("gizlisorgu");
          expect(text).not.toContain("gizlisoru");
          expect(text).not.toContain("Örnek A.Ş.");
        }
        expect(gap).toBeTruthy();
      }, 10_000);

      it("a take killed after the searches and the queueing, before its reads step, plans nothing again, runs no query and queues no address again", async () => {
        const { id: brain } = await newBrain();
        const root = await newRound(brain);
        // A model that answers differently every time: a take that planned again would show it.
        let calls = 0;
        const was = behave.queries;
        behave.queries = (key, step) => {
          calls += 1;
          return was(key, step).map((q) => `${q} ${calls}`);
        };
        let killed = false;
        const plan = researchPlan(config);
        const dying: Handler = (task, card, tools) =>
          plan(task, card, {
            ...tools,
            step: async (s) => {
              if (s.verb === "queued" && /reads$/.test(s.target ?? "") && !killed) {
                killed = true;
                throw new Error("the runner was killed");
              }
              return tools.step(s);
            },
          });
        await wake(root);
        await take({ "research-plan": dying }, root);
        expect(killed).toBe(true);
        const num = async (sql: string, values: unknown[]) =>
          Number((await owner<{ n: number }>(sql, values))[0]?.n);
        const count = async () => ({
          found: (await stepsOf(root)).filter((s) => s.verb === "found").length,
          planSteps: planSteps(await stepsOf(root)).length,
          readsSteps: readsSteps(await stepsOf(root)).length,
          plans: fake.sent.filter((r) => lastUser(r).startsWith("STEP: PLAN")).length,
          lookups: await num(
            "select count(*)::int as n from record where brain_id = $1 and origin = 'lookup' and meta->>'round_plan' is null",
            [brain],
          ),
          placeholders: await num(
            "select count(*)::int as n from record where brain_id = $1 and origin = 'crawl'",
            [brain],
          ),
          fetchers: await num(
            "select count(*)::int as n from task where parent_id = $1 and worker = 'fetcher'",
            [root],
          ),
        });
        const before = await count();
        expect(before).toMatchObject({
          found: 6,
          planSteps: 1,
          readsSteps: 0,
          plans: 1,
          lookups: 6,
          placeholders: 6,
          fetchers: 6,
        });
        // The runner is gone; the lease lapses and the task is taken again.
        await owner(
          "update task set state = 'queued', wake_at = now(), lease_until = null where id = $1",
          [root],
        );
        await take(handlers(), root);
        const after = await count();
        // No second PLAN, no second search, no second page; only the reads step is new.
        expect(after).toEqual({ ...before, readsSteps: 1 });
        // The reads step holds the pages the first take queued: ids of its placeholders.
        const reads = (
          (readsSteps(await stepsOf(root))[0]?.message ?? {}) as {
            reads: Record<string, string[]>;
          }
        ).reads;
        expect(Object.values(reads).flat()).toHaveLength(6);
      });

      it("a take that is run again after the pass is written writes nothing twice", async () => {
        const { id: brain } = await newBrain();
        const root = await newRound(brain);
        await turn(root);
        const before = await stepsOf(root);
        // Taken again at once (its wait is not over): the pass is not planned a second time.
        await turn(root);
        await turn(root);
        const steps = await stepsOf(root);
        expect(planSteps(steps)).toHaveLength(1);
        expect(steps.filter((s) => s.verb === "found")).toHaveLength(
          before.filter((s) => s.verb === "found").length,
        );
        expect(steps.filter((s) => s.verb === "asked")).toHaveLength(
          before.filter((s) => s.verb === "asked").length,
        );
      });
    });

    // ---------- skips ----------

    describe("what a round skips", () => {
      it("finds a query run before in another case, the Turkish way, and by its exact title for an older record", async () => {
        const { id: brain } = await newBrain();
        await data.keepLookup({
          id: crypto.randomUUID(),
          brainId: brain,
          title: "Örnek IŞIK  İstanbul faaliyet raporu",
          textKey: null,
          meta: {},
        });
        await owner(
          `insert into record (brain_id, kind, origin, title, sensitivity, state)
           values ($1, 'web', 'lookup', 'Örnek eski kayıt', 1, 'parsed')`,
          [brain],
        );
        const found = await data.roundLookups(brain, [
          "örnek ışık istanbul FAALİYET raporu",
          "Örnek eski kayıt",
          "Örnek hiç yok",
        ]);
        expect(found.map((f) => f.title).sort()).toEqual([
          "Örnek IŞIK  İstanbul faaliyet raporu",
          "Örnek eski kayıt",
        ]);
        // Not the English way: "I" is not "i" in Turkish.
        expect(await data.roundLookups(brain, ["örnek isik istanbul faaliyet raporu"])).toEqual([]);
      });

      it("an address the Brain has, a query run before, LinkedIn and Instagram, an invented address, a key not in the candidates, a gap above gap_max_level", async () => {
        const { id: brain } = await newBrain();
        const high = await askGap(brain, "Örnek gizli soru", 3);
        const low = await askGap(brain, "Örnek açık soru", 1);
        const root = await newRound(brain, { depth: "deep" }); // four reads a question
        await owner(
          `insert into record (brain_id, kind, origin, title, url, state, sensitivity)
           values ($1, 'web', 'crawl', 'Örnek bilinen', 'https://bilinen.example.com/a', 'parsed', 1),
                  ($1, 'web', 'lookup', 'Örnek eski sorgu', null, 'parsed', 1)`,
          [brain],
        );
        const candidates = await data.roundCandidates(brain, { limit: 12, gapMaxLevel: 2 });
        expect(candidates.map((c) => c.claimId)).toContain(low);
        expect(candidates.map((c) => c.claimId)).not.toContain(high);
        const first = candidates[1]?.key ?? "";
        behave.plan = () => [first, "B99", "gap-uydurma0", candidates[0]?.key ?? ""];
        behave.queries = (key) =>
          key === first
            ? ["Örnek eski sorgu", "Örnek yeni sorgu", "Örnek linkedin sorgusu"]
            : [`Örnek ${key} sorgu`];
        behave.results = (q) => [
          `https://iyi.example.com/${q.length}`,
          "https://bilinen.example.com/a/",
          "https://www.linkedin.com/company/ornek",
          "https://tr.instagram.com/ornek",
        ];
        behave.pick = (_k, urls) => [...urls, "https://uydurma.example.com/yok"];
        await turn(root);
        const steps = await stepsOf(root);
        const found = steps.filter((s) => s.verb === "found").map((s) => s.target);
        // "Örnek eski sorgu" was run in this Brain before; "Örnek linkedin sorgusu" is never asked.
        expect(found).not.toContain("Örnek eski sorgu");
        expect(found).not.toContain("Örnek linkedin sorgusu");
        expect(found).toContain("Örnek yeni sorgu");
        const m = steps.find((s) => s.verb === "queued")?.message as {
          questions: { key: string }[];
        };
        expect(m.questions.map((q) => q.key)).toEqual([first, candidates[0]?.key]);
        const placeholders = await owner<{ url: string }>(
          "select url from record where brain_id = $1 and origin = 'crawl' and state = 'received'",
          [brain],
        );
        const urls = placeholders.map((p) => p.url);
        expect(urls.length).toBeGreaterThan(0);
        for (const u of urls) expect(u).toMatch(/^https:\/\/iyi\.example\.com\//);
        expect(urls.join(" ")).not.toMatch(/linkedin|instagram|uydurma|bilinen/);
        // The gap above the level never reached the model.
        const asked = fake.sent.map(lastUser).filter((u) => u.startsWith("STEP: PLAN"));
        expect(asked).toHaveLength(1);
        expect(asked[0]).not.toContain("gizli soru");
        expect(asked[0]).toContain("açık soru");
        // T9 review 2: the round's fence word is 24 letters a to p, so the mask never turns the DATA or END
        // line into a placeholder; the model sees both lines alike.
        const fence = /^=== DATA ([a-p]{24}) ===$/m.exec(asked[0] ?? "")?.[1];
        expect(fence).toBeDefined();
        expect(asked[0]).toContain(`\n=== END DATA ${fence} ===`);
      });
    });

    // ---------- the Reader under a round and outside it ----------

    describe("the Reader", () => {
      async function readerOn(brain: string, parent: string | null, text: string) {
        const rec = await owner<{ id: string }>(
          `insert into record (brain_id, kind, origin, title, state, sensitivity)
           values ($1, 'web', 'crawl', 'Örnek sayfa', 'parsed', 1) returning id::text`,
          [brain],
        );
        const record = rec[0]?.id ?? "";
        await owner(
          `insert into passage (record_id, brain_id, page, start_char, end_char, body, sensitivity)
           values ($1, $2, 1, 0, $4, $3, 1)`,
          [record, brain, text, text.length],
        );
        const t = await owner<{ id: string }>(
          `insert into task (brain_id, worker, kind, trigger, state, input, parent_id, budget_usd)
           values ($1, 'reader', 'intake', $4, 'queued', jsonb_build_object('record_id', $2::text), $3, 1)
           returning id::text`,
          [brain, record, parent, parent ? "event" : "hand"],
        );
        const id = t[0]?.id ?? "";
        await take({ reader }, id);
        return { id, record };
      }

      it("under a round it tells the round's questions and writes question_code only for the round's keys", async () => {
        const { id: brain } = await newBrain();
        const root = await newRound(brain);
        const [one, two] = await data.roundCandidates(brain, { limit: 2, gapMaxLevel: 2 });
        await owner(
          `insert into run_step (task_id, n, brain_id, worker, kind, verb, target, state, message)
           values ($1, 1, $2, 'research-plan', 'note', 'queued', 'round pass 1', 'ok', $3::jsonb)`,
          [
            root,
            brain,
            JSON.stringify({
              pass: 1,
              questions: [{ key: one?.key, kind: "hole", code: one?.code }],
              reads: {},
            }),
          ],
        );
        const fetcher = await child(brain, root, "fetcher", { state: "done" });
        const fetcher2 = await child(brain, root, "fetcher", { state: "done" });
        // The model answers a key that is the round's (one) in the first page, and one that is
        // not (two, a real hole that this round did not ask) in the second.
        behave.answers = (queuedFor) =>
          queuedFor === "a" ? (one?.key ?? null) : (two?.key ?? null);
        const a = await readerOn(brain, fetcher, `${PAGE} Kaynak a 0.`);
        const sent = fake.sent.map(lastUser).at(-1) ?? "";
        expect(sent).toContain("Questions of the research round");
        expect(sent).toContain(`${one?.key}: `);
        const withCode = await owner<{ question_code: string | null }>(
          "select question_code from claim where record_id = $1",
          [a.record],
        );
        expect(withCode.map((c) => c.question_code)).toEqual([one?.code]);
        const b = await readerOn(brain, fetcher2, `${PAGE} Kaynak b 0.`);
        const without = await owner<{ question_code: string | null }>(
          "select question_code from claim where record_id = $1",
          [b.record],
        );
        expect(without.map((c) => c.question_code)).toEqual([null]);
        // The card says what the part is.
        const system = JSON.stringify(fake.sent.at(-1)?.system);
        expect(system).toContain("This source was read for a research round");
      });

      it("outside a round its request has no round part and it writes no question_code, even when the model names a key", async () => {
        const { id: brain } = await newBrain();
        const [one] = await data.roundCandidates(brain, { limit: 1, gapMaxLevel: 2 });
        behave.answers = () => one?.key ?? null;
        const a = await readerOn(brain, null, `${PAGE} Kaynak a 0.`);
        const sent = fake.sent.map(lastUser).at(-1) ?? "";
        expect(sent).not.toContain("Questions of the research round");
        expect(JSON.stringify(fake.sent.at(-1)?.system)).not.toContain(
          "This source was read for a research round",
        );
        const rows = await owner<{ question_code: string | null }>(
          "select question_code from claim where record_id = $1",
          [a.record],
        );
        expect(rows).toHaveLength(1);
        expect(rows[0]?.question_code).toBeNull();
      });
    });

    // ---------- POST and GET research ----------

    describe("POST and GET research", () => {
      const post = (slug: string, body: unknown, who = founder) =>
        who.call(`/api/brains/${slug}/research`, { method: "POST", body });

      it("starts a round for each depth with the depth's cap as its budget, and answers 202 with the task id", async () => {
        const { id: brain, slug } = await newBrain();
        for (const [depth, cap] of [
          ["light", "3"],
          ["standard", "12"],
          ["deep", "40"],
        ] as const) {
          const out = await post(slug, { depth });
          expect(out.status).toBe(202);
          const id = (out.json as { task_id: string }).task_id;
          const row = await owner<{
            worker: string;
            kind: string;
            trigger: string;
            state: string;
            budget_usd: string;
            asked_by: string | null;
            input: Record<string, unknown>;
            parent_id: string | null;
          }>(
            `select worker, kind, trigger, state, budget_usd::text, asked_by::text, input, parent_id::text
               from task where id = $1`,
            [id],
          );
          expect(row[0]).toMatchObject({
            worker: "research-plan",
            kind: "research",
            trigger: "ask",
            state: "queued",
            budget_usd: cap,
            parent_id: null,
          });
          expect(row[0]?.asked_by).not.toBeNull();
          expect(row[0]?.input).toEqual({ depth, note_record_id: null, make_deck: false });
          // One round at a time: finish this one so the next depth can start.
          if (depth !== "deep") await owner("update task set state = 'done' where id = $1", [id]);
        }
        const listed = (await founder.call(`/api/brains/${slug}/research`)).json as {
          rounds: { depth: string; state: string; questions_asked: number }[];
        };
        expect(listed.rounds.map((r) => r.depth)).toEqual(["deep", "standard", "light"]);
        expect(listed.rounds[0]).toMatchObject({ state: "queued", questions_asked: 0 });
        expect(brain).not.toBe("");
      });

      it("refuses make_deck with light and a bad body (400), an unknown Brain (404), an archived one (409)", async () => {
        const { slug } = await newBrain();
        expect((await post(slug, { depth: "light", make_deck: true })).status).toBe(400);
        expect((await post(slug, { depth: "huge" })).status).toBe(400);
        expect((await post(slug, { depth: "standard", note: "   " })).status).toBe(400);
        const ok = await post(slug, { depth: "standard", make_deck: true });
        expect(ok.status).toBe(202);
        const id = (ok.json as { task_id: string }).task_id;
        expect(
          (
            await owner<{ input: { make_deck: boolean } }>("select input from task where id = $1", [
              id,
            ])
          )[0]?.input.make_deck,
        ).toBe(true);
        expect((await post("ornek-yok-boyle-bir-beyin", { depth: "light" })).status).toBe(404);
        const gone = await newBrain({ state: "archived" });
        const out = await post(gone.slug, { depth: "light" });
        expect(out.status).toBe(409);
        expect(out.json).toEqual({ error: "brain_archived" });
        expect(await owner("select 1 from task where brain_id = $1", [gone.id])).toEqual([]);
      });

      it("429 budget_reached when the month has no room for the depth's cap, and nothing is written", async () => {
        const { id: brain, slug } = await newBrain();
        await owner("update budget set usd = '0.5' where scope = 'month'");
        try {
          const out = await post(slug, { depth: "light", note: "Örnek not" });
          expect(out.status).toBe(429);
          expect(out.json).toEqual({ error: "budget_reached" });
          expect(await owner("select 1 from task where brain_id = $1", [brain])).toEqual([]);
          expect(await owner("select 1 from record where brain_id = $1", [brain])).toEqual([]);
        } finally {
          await owner("update budget set usd = '100000' where scope = 'month'");
        }
      });

      it("keeps the note as a record of level 2 with its text in passages, and the input holds only its id", async () => {
        const { id: brain, slug } = await newBrain();
        const note = "Örnek not. Odak: ortaklık yapısı.";
        const out = await post(slug, { depth: "light", note });
        expect(out.status, JSON.stringify(founder.logs.slice(-3))).toBe(202);
        const task = (
          await owner<{ input: Record<string, unknown> }>("select input from task where id = $1", [
            (out.json as { task_id: string }).task_id,
          ])
        )[0];
        const recordId = task?.input.note_record_id as string;
        expect(Object.keys(task?.input ?? {}).sort()).toEqual([
          "depth",
          "make_deck",
          "note_record_id",
        ]);
        expect(JSON.stringify(task?.input)).not.toContain("ortaklık");
        const rec = await owner<{
          kind: string;
          origin: string;
          sensitivity: number;
          state: string;
          brain_id: string;
        }>("select kind, origin, sensitivity, state, brain_id::text from record where id = $1", [
          recordId,
        ]);
        expect(rec[0]).toMatchObject({
          kind: "note",
          origin: "typed",
          sensitivity: 2,
          state: "parsed",
          brain_id: brain,
        });
        const text = await data.roundQuestionTexts(brain, []);
        expect(text).toEqual([]);
        const passages = await owner<{ body: string; sensitivity: number }>(
          "select body, sensitivity from passage where record_id = $1 order by page",
          [recordId],
        );
        expect(passages.map((p) => p.body).join("")).toBe(note);
        expect(passages[0]?.sensitivity).toBe(2);
      });

      it("writes the card fields as ours, never over a confirmed one, and puts an unknown label in who", async () => {
        const { id: brain, slug } = await newBrain();
        await owner("update brain set card = $2::jsonb where id = $1", [
          brain,
          JSON.stringify({
            title: null,
            tags: [],
            groups: [
              {
                key: "who",
                fields: [{ label: "Ticaret unvanı", value: "Örnek A.Ş.", state: "confirmed" }],
              },
              { key: "shape", fields: [{ label: "Çalışan sayısı", value: "10", state: "found" }] },
              { key: "what", fields: [] },
              { key: "run", fields: [] },
            ],
            voice: null,
            for_us: [],
          }),
        ]);
        const out = await post(slug, {
          depth: "light",
          card: {
            " çalışan SAYISI ": "250",
            "ticaret unvanı": "Başka Ltd.",
            "Örnek etiket": "değer",
          },
        });
        expect(out.status).toBe(202);
        const card = (
          await owner<{
            card: {
              groups: { key: string; fields: { label: string; value: string; state: string }[] }[];
            };
          }>("select card from brain where id = $1", [brain])
        )[0]?.card;
        const field = (g: string, label: string) =>
          card?.groups.find((x) => x.key === g)?.fields.find((f) => f.label === label);
        expect(field("shape", "Çalışan sayısı")).toMatchObject({ value: "250", state: "ours" });
        expect(field("who", "Ticaret unvanı")).toMatchObject({
          value: "Örnek A.Ş.",
          state: "confirmed",
        });
        expect(field("who", "Örnek etiket")).toMatchObject({ value: "değer", state: "ours" });
        // A Brain with no card yet starts one.
        const fresh = await newBrain();
        expect((await post(fresh.slug, { depth: "light", card: { Marka: "Örnek" } })).status).toBe(
          202,
        );
        const started = (
          await owner<{ card: { title: unknown; groups: unknown[] } }>(
            "select card from brain where id = $1",
            [fresh.id],
          )
        )[0]?.card;
        expect(started?.title).toBeNull();
        expect(started?.groups).toHaveLength(4);
      });
      it("a stored card that does not read is left as it is and no round starts; a second start after the first keeps the first one's field", async () => {
        const bad = await newBrain();
        const broken = { title: "Örnek", tags: null, extra: { keep: true } };
        await owner("update brain set card = $2::jsonb where id = $1", [
          bad.id,
          JSON.stringify(broken),
        ]);
        const out = await post(bad.slug, { depth: "light", card: { Marka: "Örnek" } });
        expect(out.status).toBe(409);
        expect((out.json as { error: string }).error).toBe("card_unreadable");
        const stored = await owner<{ card: unknown }>("select card from brain where id = $1", [
          bad.id,
        ]);
        expect(stored[0]?.card).toEqual(broken);
        expect(
          await owner("select 1 from task where brain_id = $1 and worker = 'research-plan'", [
            bad.id,
          ]),
        ).toHaveLength(0);
        // A start without card fields does not touch the card, so it starts.
        expect((await post(bad.slug, { depth: "light" })).status).toBe(202);

        const two = await newBrain();
        const first = await post(two.slug, { depth: "light", card: { "Örnek bir": "1" } });
        expect(first.status).toBe(202);
        await owner("update task set state = 'done' where brain_id = $1", [two.id]);
        const second = await post(two.slug, { depth: "light", card: { "Örnek iki": "2" } });
        expect(second.status).toBe(202);
        const card = (
          await owner<{ card: { groups: { fields: { label: string }[] }[] } }>(
            "select card from brain where id = $1",
            [two.id],
          )
        )[0]?.card;
        const labels = card?.groups.flatMap((g) => g.fields.map((f) => f.label)) ?? [];
        expect(labels.sort()).toEqual(["Örnek bir", "Örnek iki"]);
      });

      describe("one round at a time", () => {
        const counts = async (brain: string) => ({
          notes: (
            await owner<{ n: string }>(
              "select count(*)::text n from record where brain_id = $1 and kind = 'note'",
              [brain],
            )
          )[0]?.n,
          tasks: (
            await owner<{ n: string }>("select count(*)::text n from task where brain_id = $1", [
              brain,
            ])
          )[0]?.n,
          audits: (
            await owner<{ n: string }>(
              "select count(*)::text n from audit where action = 'research.start' and object in (select 'task:' || id::text from task where brain_id = $1)",
              [brain],
            )
          )[0]?.n,
          card: (await owner<{ card: unknown }>("select card from brain where id = $1", [brain]))[0]
            ?.card,
        });

        for (const open of ["queued", "running", "waiting", "person"]) {
          it(`a start while a round is ${open} answers that round and writes nothing`, async () => {
            const { id: brain, slug } = await newBrain();
            const first = await post(slug, { depth: "light" });
            const id = (first.json as { task_id: string }).task_id;
            // A person's wait carries its reason and times (task_person_wait).
            await owner(
              open === "person"
                ? `update task set state = 'person', wait_reason = 'cap', wait_since = now(),
                     wait_until = now() + interval '1 day' where id = $1`
                : "update task set state = $2 where id = $1",
              open === "person" ? [id] : [id, open],
            );
            const before = await counts(brain);
            const again = await post(slug, {
              depth: "deep",
              note: "Örnek ikinci not",
              card: { "Örnek alan": "değer" },
            });
            expect(again.status).toBe(202);
            expect(again.json).toEqual({ task_id: id });
            expect(await counts(brain)).toEqual(before);
          });
        }

        for (const closed of ["done", "failed", "stopped"]) {
          it(`after the round is ${closed} a start makes a new round`, async () => {
            const { slug } = await newBrain();
            const first = (await post(slug, { depth: "light" })).json as { task_id: string };
            await owner("update task set state = $2 where id = $1", [first.task_id, closed]);
            const next = await post(slug, { depth: "light" });
            expect(next.status).toBe(202);
            expect((next.json as { task_id: string }).task_id).not.toBe(first.task_id);
          });
        }

        it("two starts at once make one round, one note and one audit line", async () => {
          const { id: brain, slug } = await newBrain();
          const both = await Promise.all([
            post(slug, { depth: "light", note: "Örnek not bir", card: { "Örnek bir": "1" } }),
            post(slug, { depth: "light", note: "Örnek not iki", card: { "Örnek iki": "2" } }),
          ]);
          expect(both.map((r) => r.status)).toEqual([202, 202]);
          const ids = both.map((r) => (r.json as { task_id: string }).task_id);
          expect(ids[0]).toBe(ids[1]);
          const c = await counts(brain);
          expect(c.notes).toBe("1");
          expect(c.tasks).toBe("1");
          expect(c.audits).toBe("1");
          // The card is whole and holds only the label sent with the note that was kept.
          expect(companyCard.safeParse(c.card).success).toBe(true);
          const kept = (
            await owner<{ body: string }>(
              "select body from passage where brain_id = $1 order by record_id, page",
              [brain],
            )
          )[0]?.body;
          const want = kept === "Örnek not bir" ? "Örnek bir" : "Örnek iki";
          expect(["Örnek not bir", "Örnek not iki"]).toContain(kept);
          const labels = (c.card as CompanyCard).groups.flatMap((g) =>
            g.fields.filter((f) => f.state === "ours").map((f) => f.label),
          );
          expect(labels).toEqual([want]);
        });

        it("two closes and a POST research at once: every field lands, none is lost (W6A)", async () => {
          const { id: brain, slug } = await newBrain();
          const closeTask = async () =>
            (
              await owner<{ id: string }>(
                `insert into task (brain_id, worker, kind, trigger, input, budget_usd, state, attempts, lease_until)
                 values ($1, 'research-close', 'research', 'hand', '{}'::jsonb, 1, 'running', 1,
                         now() + interval '5 minutes') returning id::text`,
                [brain],
              )
            )[0]?.id ?? "";
          const step = (taskId: string): NewStep => ({
            taskId,
            worker: "research-close",
            workerVersion: 1,
            kind: "action",
            verb: "wrote",
            target: "close card",
            state: "ok",
            model: null,
            tokensIn: null,
            tokensOut: null,
            tokensCacheRead: null,
            tokensCacheWrite: null,
            tokensCacheWrite1h: null,
            costUsd: "0",
            ms: null,
            error: null,
            message: null,
            at: new Date(),
          });
          const close = (taskId: string, group: "what" | "shape", label: string, value: string) => {
            const kept = {
              title: null,
              tags: [],
              fields: [{ group, label, value }],
              voice: null,
              pack: null,
              dropped: 0,
            };
            return data.close.writeCard(
              brain,
              { taskId, attempts: 1 },
              kept,
              (stored) => mergeFound(stored, kept, 8),
              step(taskId),
            );
          };
          const [a, b] = [await closeTask(), await closeTask()];
          const out = await Promise.all([
            close(a, "what", "Ürün", "ofis mobilyası"),
            close(b, "shape", "Çalışan", "Örnek ekip"),
            post(slug, { depth: "light", card: { "Örnek üç": "3" } }),
          ]);
          expect(out[0]).toMatchObject({ kind: "written" });
          expect(out[1]).toMatchObject({ kind: "written" });
          expect(out[2].status).toBe(202);
          const card = (
            await owner<{ card: CompanyCard }>("select card from brain where id = $1", [brain])
          )[0]?.card as CompanyCard;
          const all = card.groups.flatMap((g) =>
            g.fields.map((f) => `${g.key}/${f.label}/${f.state}`),
          );
          expect(all.sort()).toEqual([
            "shape/Çalışan/found",
            "what/Ürün/found",
            "who/Örnek üç/ours",
          ]);
        });

        it("a round of Brain A does not stop a start in Brain B", async () => {
          const a = await newBrain();
          const b = await newBrain();
          const one = await post(a.slug, { depth: "light" });
          const two = await post(b.slug, { depth: "light" });
          expect(two.status).toBe(202);
          expect((two.json as { task_id: string }).task_id).not.toBe(
            (one.json as { task_id: string }).task_id,
          );
        });

        it("an archived Brain still answers 409, and a month with no room answers the open round", async () => {
          const { id: brain, slug } = await newBrain();
          const id = ((await post(slug, { depth: "light" })).json as { task_id: string }).task_id;
          await owner("update budget set usd = '0.5' where scope = 'month'");
          try {
            const out = await post(slug, { depth: "deep" });
            expect(out.status).toBe(202);
            expect(out.json).toEqual({ task_id: id });
          } finally {
            await owner("update budget set usd = '100000' where scope = 'month'");
          }
          await owner("update brain set life = 'archived' where id = $1", [brain]);
          const gone = await post(slug, { depth: "light" });
          expect(gone.status).toBe(409);
          expect(gone.json).toEqual({ error: "brain_archived" });
        });

        it("at scale: 1,000 finished rounds and 50,000 other tasks, the open-round check is one indexed statement", {
          timeout: 180_000,
        }, async () => {
          const { id: brain } = await newBrain();
          await owner(
            `insert into task (brain_id, worker, kind, trigger, state, input)
             select $1, 'research-plan', 'research', 'ask', 'done', '{}'::jsonb
               from generate_series(1, 1000)`,
            [brain],
          );
          for (let page = 0; page < 10; page += 1) {
            await owner(
              `insert into task (brain_id, worker, kind, trigger, state)
               select $1, case when i % 2 = 0 then 'fetcher' else 'reader' end, 'intake', 'hand', 'done'
                 from generate_series(1, 5000) i`,
              [brain],
            );
          }
          await owner("analyze task");
          const sql = OPEN_ROUND_SQL;
          const plan = await owner<Record<string, string>>(`explain ${sql}`, [
            brain,
            "research-plan",
          ]);
          const text = plan.map((r) => Object.values(r)[0]).join("\n");
          // One of the two partial indexes of root tasks: task_round (brain, newest) or, since 0059, task_worker_root
          // (worker, newest). With every round of the test in one Brain the planner finds them alike and may take either.
          expect(text).toMatch(/task_round|task_worker_root/);
          expect(text).not.toMatch(/Seq Scan on task/);
          // Time the statement alone, on a connection that is already open (the bound stays 20 ms).
          const client = new pg.Client({ connectionString: OWNER_URL });
          await client.connect();
          let rows: unknown[];
          let ms: number;
          try {
            await client.query(sql, [brain, "research-plan"]);
            const t0 = performance.now();
            rows = (await client.query(sql, [brain, "research-plan"])).rows;
            ms = performance.now() - t0;
          } finally {
            await client.end();
          }
          console.log(`W5A open-round check at scale: ${ms.toFixed(2)} ms`);
          expect(rows).toEqual([]);
          expect(ms).toBeLessThan(20);
        });
      });
    });

    // ---------- R4.1: the second reader ----------

    describe("the second reader (R4.1)", () => {
      /** A page of the Brain, dated `date`, with one passage; its id and the passage's. */
      async function pageOf(brain: string, date: string | null) {
        const r = await owner<{ id: string }>(
          `insert into record (brain_id, kind, origin, title, url, state, sensitivity, doc_date)
           values ($1, 'web', 'crawl', 'Örnek sayfa', $2, 'parsed', 1, $3::date) returning id::text`,
          [brain, `https://ornek-${unique("p")}.example.com/a`, date],
        );
        const record = r[0]?.id ?? "";
        const p = await owner<{ id: string }>(
          `insert into passage (brain_id, record_id, body, sensitivity) values ($1, $2, 'Örnek A.Ş. 50 kişi çalıştırıyor.', 1)
           returning id::text`,
          [brain, record],
        );
        return { record, passage: p[0]?.id ?? "" };
      }
      /** A Reader's fact of question I3 on that page, unchecked or passed by the Checker. */
      async function factOf(
        brain: string,
        page: { record: string; passage: string },
        o: { checked: boolean; trueFrom?: string; verdict?: "broken" | "not_sure" },
      ) {
        const verdict = o.verdict ?? (o.checked ? "holds" : null);
        const rows = await owner<{ id: string }>(
          `insert into claim (brain_id, kind, section_code, short, body, origin, worker, record_id, passage_id, quote,
                              question_code, true_from, state, trust, check_verdict, checked_by_worker, checked_at,
                              retired_reason)
           values ($1, 'fact', 'B', 'Örnek çalışan', 'Örnek A.Ş. 50 kişi çalıştırıyor.', 'worker', 'reader', $2, $3,
                   '50 kişi çalıştırıyor', 'I3', $4::date,
                   case when $5::text = 'broken' then 'rejected' else 'live' end,
                   case when $5::text = 'holds' then 'checked' else 'draft' end, $5::text,
                   case when $5::text is null then null else 'checker' end,
                   case when $5::text is null then null else now() end,
                   case when $5::text = 'broken' then 'The fact is about another company.' end)
           returning id::text`,
          [brain, page.record, page.passage, o.trueFrom ?? null, verdict],
        );
        return rows[0]?.id ?? "";
      }
      const I3 = [{ key: "hole:I3", kind: "hole" as const, code: "I3" }];

      it("only a fact the second reader passed answers a question; an unchecked one does not", async () => {
        const { id: brain } = await newBrain();
        const page = await pageOf(brain, "2026-06-01");
        await factOf(brain, page, { checked: false });
        expect(await data.roundClosed(brain, I3, config.questionWindows)).toEqual(new Set());
        await factOf(brain, page, { checked: true });
        expect(await data.roundClosed(brain, I3, config.questionWindows)).toEqual(
          new Set(["hole:I3"]),
        );
      });

      it("a target (a goal, a plan) never answers a hole or closes a gap, even checked (R4.2)", async () => {
        const { id: brain } = await newBrain();
        const page = await pageOf(brain, "2026-06-01");
        const target = await factOf(brain, page, { checked: true });
        await owner("update claim set kind = 'target' where id = $1", [target]);
        expect(await data.roundClosed(brain, I3, config.questionWindows)).toEqual(new Set());
        const gap = await owner<{ id: string }>(
          `insert into claim (brain_id, kind, section_code, short, body, origin, state, trust)
           values ($1, 'gap', 'B', 'Örnek boşluk', 'Örnek A.Ş. kaç kişi çalıştırıyor?', 'worker', 'live', 'draft')
           returning id::text`,
          [brain],
        );
        const gapId = gap[0]?.id ?? "";
        await owner(
          "insert into claim_tie (brain_id, from_id, to_id, tie) values ($1, $2, $3, 'closes')",
          [brain, target, gapId],
        );
        const asked = [{ key: "gap:x", kind: "gap" as const, claim_id: gapId }];
        expect(await data.roundClosed(brain, asked, config.questionWindows)).toEqual(new Set());
      });

      it("a question only an unchecked or too old fact answers is asked again in the next round, and counted as left", async () => {
        const { id: brain } = await newBrain();
        const keys = async () =>
          (
            await data.roundCandidates(brain, {
              limit: 500,
              gapMaxLevel: 2,
              windows: config.questionWindows,
            })
          ).map((c) => c.key);
        const page = await pageOf(brain, "2026-06-01");
        await factOf(brain, page, { checked: false });
        expect(await keys()).toContain("I3");
        await factOf(brain, await pageOf(brain, "2012-01-01"), { checked: true });
        expect(await keys()).toContain("I3");
        await factOf(brain, page, { checked: true });
        expect(await keys()).not.toContain("I3");
      });

      it("a question with a time window is not answered by a fact dated before it, by its own date or its page's", async () => {
        expect(config.questionWindows.I3).toBe(3);
        const { id: brain } = await newBrain();
        const old = await pageOf(brain, "2012-01-01");
        await factOf(brain, old, { checked: true });
        await factOf(brain, await pageOf(brain, null), { checked: true, trueFrom: "2013-05-01" });
        expect(await data.roundClosed(brain, I3, config.questionWindows)).toEqual(new Set());
        // Without the window, the same facts answer it; an undated fact on an undated page is never held back.
        expect(await data.roundClosed(brain, I3, {})).toEqual(new Set(["hole:I3"]));
        const { id: other } = await newBrain();
        await factOf(other, await pageOf(other, null), { checked: true });
        expect(await data.roundClosed(other, I3, config.questionWindows)).toEqual(
          new Set(["hole:I3"]),
        );
      });

      it("Denetle's line counts the verdicts on the round's pages, and the checks' money apart", async () => {
        const { id: brain } = await newBrain();
        const root = await newRound(brain, { depth: "light" });
        const page = await pageOf(brain, "2026-06-01");
        await factOf(brain, page, { checked: true });
        await factOf(brain, page, { checked: true });
        await factOf(brain, page, { checked: false, verdict: "broken" });
        await factOf(brain, page, { checked: false, verdict: "not_sure" });
        await factOf(brain, page, { checked: false });
        // A fact on a page of another round is not counted.
        await factOf(brain, await pageOf(brain, "2026-06-01"), { checked: true });
        // A checker task of the round spent 0.02 USD, a reader 0.50: only the first is Denetle's.
        const kids = await owner<{ id: string; worker: string }>(
          `insert into task (brain_id, worker, kind, trigger, parent_id, state)
           values ($1, 'checker', 'check', 'event', $2, 'done'), ($1, 'reader', 'research', 'event', $2, 'done')
           returning id::text, worker`,
          [brain, root],
        );
        for (const k of kids) {
          await owner(
            `insert into run_step (task_id, brain_id, n, worker, kind, verb, target, state, cost_usd)
             values ($1, $2, 1, $4, 'model', 'asked', 'Örnek', 'ok', $3::numeric)`,
            [k.id, brain, k.worker === "checker" ? "0.02" : "0.5", k.worker],
          );
        }
        const line = await data.roundCheck(brain, root, [page.record]);
        expect(line).toEqual({
          passed: 2,
          thrown: 1,
          notSure: 1,
          waiting: 1,
          costUsd: expect.any(String),
        });
        expect(Number(line.costUsd)).toBeCloseTo(0.02, 6);
      });

      it("a report's sample and a close's sample leave an unchecked fact out", async () => {
        const { id: brain } = await newBrain();
        const page = await pageOf(brain, "2026-06-01");
        const open = await factOf(brain, page, { checked: false });
        const held = await factOf(brain, page, { checked: true });
        const rows = await work(pool, (tx: Tx) =>
          scopeSample(tx, brain, { scope: "brain", key: "" }, { perGroup: 10, groups: 10 }),
        );
        expect(rows.map((r) => r.id)).toContain(held);
        expect(rows.map((r) => r.id)).not.toContain(open);
      });
    });

    // ---------- the seal ----------

    describe("looked, not there; blocked (R4.2)", () => {
      /** A page the round queued, fetched or refused. */
      async function placeOf(brain: string, host: string, state: string, meta: object) {
        const r = await owner<{ id: string }>(
          `insert into record (brain_id, kind, origin, title, url, state, sensitivity, meta)
           values ($1, 'web', 'crawl', 'Örnek sayfa', $2, $3, 1, $4::jsonb) returning id::text`,
          [brain, `https://www.${host}/a/b?c=1`, state, JSON.stringify(meta)],
        );
        return r[0]?.id ?? "";
      }
      const rowsOf = (brain: string) =>
        owner<{ question: string; state: string; places: string[] }>(
          "select question, state, places from looked where brain_id = $1 order by question",
          [brain],
        );

      it("a question whose pages a portal refused is blocked; one read and not found is none; hosts only", async () => {
        const { id: brain, slug } = await newBrain();
        const root = await newRound(brain);
        const refused = await placeOf(brain, "portal.ornek.example.com", "failed", {
          http_status: 403,
        });
        const robots = await placeOf(brain, "kayit.ornek.example.com", "skipped", {
          reason: "robots",
        });
        const read = await placeOf(brain, "ornek-haber.example.com", "parsed", {});
        const down = await placeOf(brain, "yavas.ornek.example.com", "failed", {
          reason: "timeout",
        });
        expect(
          await data.roundLooked(brain, root, [
            { question: "I3", pages: [read, refused] },
            { question: "B3", pages: [read, down] },
            { question: "K1", pages: [robots] },
            { question: "S2", pages: [] },
          ]),
        ).toBe(4);
        const rows = await rowsOf(brain);
        expect(rows.map((r) => [r.question, r.state])).toEqual([
          ["B3", "none"],
          ["I3", "blocked"],
          ["K1", "blocked"],
          ["S2", "none"],
        ]);
        expect(rows.find((r) => r.question === "I3")?.places.sort()).toEqual([
          "ornek-haber.example.com",
          "portal.ornek.example.com",
        ]);
        expect(rows.find((r) => r.question === "S2")?.places).toEqual([]);
        // The rounds read counts them for the screen: "bakıldı, yok" and "engellendi".
        const line = (await data.listRounds(slug))?.find((r) => r.taskId === root);
        expect([line?.lookedNone, line?.lookedBlocked]).toEqual([2, 2]);
        // Written once a round: the same round again adds nothing.
        expect(await data.roundLooked(brain, root, [{ question: "I3", pages: [] }])).toBe(0);
      });

      it("an odd host or a key that is not plain is left out; the round's write never fails on it", async () => {
        const { id: brain } = await newBrain();
        const root = await newRound(brain);
        const odd = await owner<{ id: string }>(
          `insert into record (brain_id, kind, origin, title, url, state, sensitivity, meta)
           values ($1, 'web', 'crawl', 'Örnek sayfa', 'https://kisi:gizli@ornek_alt.example.com/a', 'parsed', 1, '{}')
           returning id::text`,
          [brain],
        );
        const plain = await placeOf(brain, "ornek-haber.example.com", "parsed", {});
        expect(
          await data.roundLooked(brain, root, [
            { question: "I3", pages: [odd[0]?.id ?? "", plain] },
            { question: "gap|ornek", pages: [plain] },
          ]),
        ).toBe(1);
        expect((await rowsOf(brain)).map((r) => [r.question, r.places])).toEqual([
          ["I3", ["ornek-haber.example.com"]],
        ]);
      });

      it("another Brain's round cannot be written into, and reads none of it", async () => {
        const { id: brain } = await newBrain();
        const { id: other } = await newBrain();
        const root = await newRound(brain);
        await expect(
          data.roundLooked(other, root, [{ question: "I3", pages: [] }]),
        ).rejects.toThrow();
        expect(await rowsOf(other)).toEqual([]);
      });
    });

    describe("the seal", () => {
      it("a round in one Brain never reads another Brain's gaps, lookups, addresses or pages", async () => {
        const a = await newBrain();
        const b = await newBrain();
        const gapB = await askGap(b.id, "Örnek B sorusu");
        await owner(
          `insert into record (brain_id, kind, origin, title, url, state, sensitivity)
           values ($1, 'web', 'lookup', 'Örnek ortak sorgu', null, 'parsed', 1),
                  ($1, 'web', 'crawl', 'Örnek B sayfası', 'https://b-sayfasi.example.com/a', 'parsed', 1)`,
          [b.id],
        );
        const candidates = await data.roundCandidates(a.id, { limit: 50, gapMaxLevel: 4 });
        expect(candidates.map((c) => c.claimId)).not.toContain(gapB);
        expect(candidates.filter((c) => c.kind === "gap")).toEqual([]);
        expect(await data.roundLookups(a.id, ["Örnek ortak sorgu"])).toEqual([]);
        expect(await data.roundLookups(b.id, ["Örnek ortak sorgu"])).toHaveLength(1);
        const rec = await owner<{ id: string }>(
          "select id::text from record where brain_id = $1 and url is not null",
          [b.id],
        );
        expect(await data.roundRecords(a.id, [rec[0]?.id ?? ""])).toEqual([]);
        expect(
          await data.roundClosed(a.id, [{ key: gapKeyOf(gapB), kind: "gap", claim_id: gapB }]),
        ).toEqual(new Set());
        // The same address and the same query in Brain A are new there: they queue and run.
        const root = await newRound(a.id);
        behave.results = () => ["https://b-sayfasi.example.com/a"];
        behave.queries = (key) => (key ? ["Örnek ortak sorgu"] : []);
        await turn(root);
        const steps = await stepsOf(root);
        expect(steps.filter((s) => s.verb === "found").map((s) => s.target)).toContain(
          "Örnek ortak sorgu",
        );
        const urls = await owner<{ url: string }>(
          "select url from record where brain_id = $1 and origin = 'crawl'",
          [a.id],
        );
        expect(urls.map((u) => u.url)).toEqual(["https://b-sayfasi.example.com/a"]);
      });
    });

    // ---------- at scale ----------

    describe("at scale", () => {
      it("10,000 web records, 2,000 gaps, 5,000 other tasks and a round of 1,000 tasks: the reads are bounded", {
        timeout: 180_000,
      }, async () => {
        const { id: brain } = await newBrain();
        await owner(
          `insert into record (brain_id, kind, origin, title, url, state, sensitivity)
           select $1, 'web', 'crawl', 'Örnek sayfa ' || i, 'https://olcek.example.com/sayfa-' || i, 'parsed', 1
             from generate_series(1, 10000) i`,
          [brain],
        );
        await owner(
          `insert into claim (brain_id, kind, section_code, short, body, origin, state, sensitivity)
           select $1, 'gap', 'B', 'Örnek boşluk', 'Örnek boşluk ' || i, 'hand', 'live', 1
             from generate_series(1, 2000) i`,
          [brain],
        );
        const root = await newRound(brain, { budget: "50" });
        // The round: 500 fetchers under the root and a reader below 499 of them, 0.001 each.
        await owner(
          `with f as (
             insert into task (brain_id, worker, kind, trigger, state, parent_id, spent_usd)
             select $1, 'fetcher', 'intake', 'ask', 'done', $2, 0.001 from generate_series(1, 500)
             returning id)
           insert into task (brain_id, worker, kind, trigger, state, parent_id, spent_usd)
           select $1, 'reader', 'intake', 'event', 'done', id, 0.001 from (select id from f limit 499) x`,
          [brain, root],
        );
        // 5,000 other tasks of the same Brain, each with money that would show if it were counted.
        await owner(
          `insert into task (brain_id, worker, kind, trigger, state, spent_usd)
           select $1, 'fetcher', 'intake', 'hand', 'done', 0.002 from generate_series(1, 5000)`,
          [brain],
        );
        // What the database's own upkeep does after a load this size.
        await owner("analyze record");
        await owner("analyze claim");
        await owner("analyze task");
        const inRound = await owner<{ n: number }>(
          `with recursive r as (select id from task where id = $1
                               union all select t.id from task t join r on t.parent_id = r.id)
           select count(*)::int as n from r`,
          [root],
        );
        expect(inRound[0]?.n).toBe(1000);

        // The cap check: the round's money over the root's 1,000 tasks, never the 5,000 others.
        let t0 = performance.now();
        const spent = await data.roundSpend(root);
        const capMs = performance.now() - t0;
        expect(Number(spent)).toBeCloseTo(0.999, 6);

        // The same check inside a call: the wrapper's own cap check reads it under the month's lock.
        await owner("update task set state = 'running' where id = $1", [root]);
        const m = createModel({
          data,
          provider: fake,
          cards: fakeCards({}),
          clock,
          log: (l) => logs.push(l),
        });
        t0 = performance.now();
        const call = await m.ask({
          job: CARD_JOB,
          task: { id: root, brainId: brain, worker: "research-plan" },
          target: "ornek:scale",
          messages: [{ role: "user", content: "Örnek." }],
          maxTokens: 10,
        });
        const askMs = performance.now() - t0;
        expect(call.ok).toBe(true);

        // The candidate read: at most its limit, whatever the Brain holds.
        t0 = performance.now();
        const candidates = await data.roundCandidates(brain, { limit: 12, gapMaxLevel: 2 });
        const candMs = performance.now() - t0;
        t0 = performance.now();
        await data.roundCandidates(brain, { limit: 12, gapMaxLevel: 2 });
        const candAgainMs = performance.now() - t0;
        expect(candidates).toHaveLength(12);
        const wide = await data.roundCandidates(brain, { limit: 100, gapMaxLevel: 2 });
        expect(wide).toHaveLength(100);

        // Queueing 50 addresses reads only those 50: count the rows the keyed read returns.
        const batch = Array.from({ length: 50 }, (_, i) => ({
          url: `https://olcek.example.com/sayfa-${i < 20 ? i + 1 : 20000 + i}`,
        }));
        const returned: number[] = [];
        t0 = performance.now();
        const out = await work(pool, async (tx: Tx) => {
          const counting: Tx = {
            query: async (sql, values) => {
              const rows = await tx.query(sql, values);
              if (/from record/.test(sql) && /select/.test(sql)) returned.push(rows.length);
              return rows;
            },
          } as Tx;
          return queueFetches(counting, {
            brainId: brain,
            foundBy: root,
            rootId: root,
            addresses: batch,
          });
        });
        const queueMs = performance.now() - t0;
        expect(out.known).toHaveLength(20);
        expect(out.queued).toHaveLength(30);
        // The known-address read returned the 20 known rows, never the 10,000.
        expect(returned[0]).toBe(20);
        expect(Math.max(...returned)).toBeLessThanOrEqual(50);
        const direct = await work(pool, (tx) =>
          knownAddresses(
            tx,
            brain,
            batch.map((b) => b.url),
          ),
        );
        expect(direct.size).toBe(50); // the 20 known and the 30 just queued
        // The fetcher tasks it queued hang under the root, so the round has 1,030 tasks now.
        expect(await data.roundOpenTasks(root)).toBe(30);

        console.log(
          `W4 at scale: cap check (roundSpend over 1,000 tasks) ${capMs.toFixed(1)} ms; ` +
            `a priced call with the cap check inside ${askMs.toFixed(1)} ms; ` +
            `candidate read (12 of 2,032) ${candMs.toFixed(1)} ms first, ${candAgainMs.toFixed(1)} ms again; ` +
            `queue 50 addresses of 10,000 records ${queueMs.toFixed(1)} ms`,
        );
        expect(capMs).toBeLessThan(1500);
        expect(candMs).toBeLessThan(1500);
        expect(queueMs).toBeLessThan(3000);
      });
    });
  });
}
