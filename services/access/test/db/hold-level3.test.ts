// H1c: the switch that holds level 3 text back from models (events.md, "Hold back level 3").
// The door refuses a call that states level 3 or more, or no level, while the Brain's switch is
// on; POST privacy sets the switch. With the fake provider, which keeps what it was sent. Örnek
// data only. Own database (vitest.config.ts): it routes and prices a job and owns the month's cap.

import { apiError, brainReply, privacyReply } from "@hq/contracts";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { workersSync } from "../../src/cli/workers-sync.js";
import { createData, type Data } from "../../src/data/index.js";
import { createModel } from "../../src/model/index.js";
import { nodePool } from "../../src/platform/node.js";
import { readWebSearchConfig, toolPricesOf } from "../../src/search/config.js";
import { createSearcher } from "../../src/search/index.js";
import { createHandlers } from "../../src/work/handlers.js";
import { type Handler, HELD_HANDOVER, type LoopDeps, tick } from "../../src/work/run.js";
import { FakeModel, fakeCards, reply } from "../support/model.js";
import { devSettings, noFiles, TestClock } from "../support/platform.js";
import { ACCESS_URL, addPerson, asOwner, harness, unique } from "./support.js";

const MODEL = "ornek-model-hold";
const JOB = "coordinate" as const;
const WORKER = "ornek-holder";
const MARK = "ORNEK-UCUNCU-DUZEY-ISARET";

const owner = <R extends Record<string, unknown> = Record<string, unknown>>(
  sql: string,
  values: unknown[] = [],
) => asOwner<R>(sql, values, true);

const email = `${unique("founder")}@example.com`;
let h: ReturnType<typeof harness>;
let pool: ReturnType<typeof nodePool>;
let data: Data;
let fake: FakeModel;
const clock = new TestClock();
let logs: string[];

async function newBrain(hold: boolean, state = "target") {
  const slug = unique("ornek-hold");
  const rows = await owner<{ id: string }>(
    "insert into brain (kind, slug, name, state, hold_level3) values ('company', $1, 'Örnek Şirket', (case when $2::text = 'archived' then 'target' else $2::text end), $3) returning id::text",
    [slug, state, hold],
  );
  // 0033: archived is a life, not a state: such a Brain is made as a target, then archived.
  if (state === "archived")
    await owner("update brain set life = 'archived' where id = $1", [rows[0]?.id]);
  return { id: rows[0]?.id as string, slug };
}
const newTask = (brainId: string) =>
  data.startTask({
    brainId,
    worker: WORKER,
    kind: "research",
    trigger: "hand",
    askedBy: null,
    budgetUsd: "5",
    dryRun: false,
  });
const model = () =>
  createModel({
    data,
    provider: fake,
    cards: fakeCards({ [WORKER]: {} }),
    clock,
    log: (l) => logs.push(l),
    toolPrices: toolPricesOf(readWebSearchConfig()),
  });
const askOf = (taskId: string, brainId: string, more: Record<string, unknown> = {}) => ({
  job: JOB,
  task: { id: taskId, brainId, worker: WORKER },
  target: "https://ornek.example.com/belge",
  messages: [{ role: "user" as const, content: "Örnek metin." }],
  maxTokens: 10,
  ...more,
});
const stepsOf = (taskId: string) =>
  owner<{
    kind: string;
    verb: string;
    state: string;
    cost_usd: string;
    error: string | null;
    reason: string | null;
  }>(
    "select kind, verb, state, cost_usd::text, error, reason from run_step where task_id = $1 order by n",
    [taskId],
  );
const taskOf = async (taskId: string) =>
  (
    await owner<{ state: string; held_usd: string; spent_usd: string }>(
      "select state, held_usd::text, spent_usd::text from task where id = $1",
      [taskId],
    )
  )[0];
const queueOf = (taskId: string) =>
  owner<{ kind: string }>("select kind from queue_item where task_id = $1", [taskId]);
const setSwitch = (brainId: string, on: boolean) =>
  owner("update brain set hold_level3 = $2 where id = $1", [brainId, on]);

beforeAll(async () => {
  h = harness(devSettings(email));
  await addPerson(h.data, { email, name: "Örnek Kurucu" });
  pool = nodePool(ACCESS_URL, () => {});
  data = createData(pool);
  await owner(
    "insert into model_route (job, model) values ($1, $2) on conflict (job) do update set model = excluded.model",
    [JOB, MODEL],
  );
  await owner(
    `insert into model_price (model, valid_from, source, usd_in, usd_out, usd_cache_read, usd_cache_write, usd_cache_write_1h)
     values ($1, '2026-11-01', 'https://ornek.example.com/prices', 1, 1, 0.1, 1.25, 2)`,
    [MODEL],
  );
  await owner(
    "insert into budget (scope, usd) values ('month', '1000') on conflict (scope) do update set usd = excluded.usd",
  );
});
afterAll(async () => {
  await pool.end();
  await h.end();
});
beforeEach(() => {
  fake = new FakeModel(clock);
  logs = [];
});

describe("the door, while a Brain holds level 3 back", () => {
  it("a call with no level is not sent: one skipped held_back step, cost 0, nothing held, no Queue item, the task runs on", async () => {
    const b = await newBrain(true);
    const taskId = await newTask(b.id);
    const before = await taskOf(taskId);
    const answer = await model().ask(askOf(taskId, b.id));
    expect(answer).toMatchObject({ ok: false, why: "held_back" });
    expect(fake.sent).toEqual([]);
    expect(fake.counted).toEqual([]);
    const steps = await stepsOf(taskId);
    expect(steps).toHaveLength(1);
    expect(steps[0]).toMatchObject({
      state: "skipped",
      reason: "held_back",
      cost_usd: "0",
      error: "held back: this Brain holds level 3 text back",
    });
    const after = await taskOf(taskId);
    expect(after?.held_usd).toBe(before?.held_usd);
    expect(after?.spent_usd).toBe(before?.spent_usd);
    expect(after?.state).toBe("running");
    expect(await queueOf(taskId)).toEqual([]);
  });

  it("level 2 is sent; level 3 and level 4 are not; a Brain that is not held sends a call with no level", async () => {
    const held = await newBrain(true);
    const open = await newBrain(false);
    const t1 = await newTask(held.id);
    expect(await model().ask(askOf(t1, held.id, { level: 2 }))).toMatchObject({ ok: true });
    expect(fake.sent).toHaveLength(1);
    expect(await model().ask(askOf(t1, held.id, { level: 3 }))).toMatchObject({
      ok: false,
      why: "held_back",
    });
    expect(await model().ask(askOf(t1, held.id, { level: 4 }))).toMatchObject({
      ok: false,
      why: "held_back",
    });
    expect(fake.sent).toHaveLength(1);
    expect(fake.counted).toHaveLength(1);
    const t2 = await newTask(open.id);
    expect(await model().ask(askOf(t2, open.id))).toMatchObject({ ok: true });
    expect(fake.sent).toHaveLength(2);
  });

  it("is read for each call: turned on between two calls of one task, the first is sent and the second is held back", async () => {
    const b = await newBrain(false);
    const taskId = await newTask(b.id);
    expect(await model().ask(askOf(taskId, b.id))).toMatchObject({ ok: true });
    await setSwitch(b.id, true);
    expect(await model().ask(askOf(taskId, b.id))).toMatchObject({ ok: false, why: "held_back" });
    expect(fake.sent).toHaveLength(1);
    await setSwitch(b.id, false);
    expect(await model().ask(askOf(taskId, b.id))).toMatchObject({ ok: true });
    expect(fake.sent).toHaveLength(2);
  });

  it("is read again at the last point before the request leaves: turned on while the tokens are counted, the call is not sent and holds nothing", async () => {
    const b = await newBrain(false);
    const taskId = await newTask(b.id);
    const before = await taskOf(taskId);
    // The first read (the plan) finds it off; the switch goes on during the count; the second
    // read (under the task's row, in reserve) finds it on.
    const flipping = new (class extends FakeModel {
      override async countTokens(request: Parameters<FakeModel["countTokens"]>[0]) {
        await setSwitch(b.id, true);
        return super.countTokens(request);
      }
    })(clock);
    fake = flipping;
    expect(await model().ask(askOf(taskId, b.id))).toMatchObject({ ok: false, why: "held_back" });
    expect(flipping.counted).toHaveLength(1);
    expect(flipping.sent).toEqual([]);
    const steps = await stepsOf(taskId);
    expect(steps).toHaveLength(1);
    expect(steps[0]).toMatchObject({ state: "skipped", reason: "held_back", cost_usd: "0" });
    const after = await taskOf(taskId);
    expect(after?.held_usd).toBe(before?.held_usd);
    expect(after?.spent_usd).toBe(before?.spent_usd);
    expect(after?.state).toBe("running");
    expect(await queueOf(taskId)).toEqual([]);
  });

  it("a held call is not tried again by the wrapper, and a failed call of a held Brain keeps no text back: asking again is held too", async () => {
    const b = await newBrain(true);
    const taskId = await newTask(b.id);
    fake.fail = new Error("Örnek hata");
    for (let i = 0; i < 3; i++) {
      expect(await model().ask(askOf(taskId, b.id))).toMatchObject({
        ok: false,
        why: "held_back",
      });
    }
    expect(fake.sent).toEqual([]);
    expect(fake.counted).toEqual([]);
  });

  it("a held call's step carries no text of the request, even with the card keeping messages", async () => {
    const b = await newBrain(true);
    const taskId = await newTask(b.id);
    const m = createModel({
      data,
      provider: fake,
      cards: fakeCards({ [WORKER]: { keepMessages: true } }),
      clock,
      log: () => {},
    });
    await m.ask(askOf(taskId, b.id, { messages: [{ role: "user", content: MARK }] }));
    const rows = await owner<{ message: unknown }>(
      "select message from run_step where task_id = $1",
      [taskId],
    );
    expect(JSON.stringify(rows)).not.toContain(MARK);
  });

  it("a web search on serper, which states no level, is held back; no request goes out", async () => {
    const held = await newBrain(true);
    const taskId = await newTask(held.id);
    const fetched: string[] = [];
    const config = { ...readWebSearchConfig(), engines: ["serper", "claude"] as const };
    const searcher = createSearcher({
      data,
      model: model(),
      config: { ...config, engines: [...config.engines] },
      serperKey: "ornek-serper-gizli-anahtar",
      clock,
      log: (l) => logs.push(l),
      fetch: (async (url: string) => {
        fetched.push(url);
        return new Response("{}");
      }) as unknown as typeof fetch,
    });
    const out = await searcher.search({
      task: { id: taskId, brainId: held.id, worker: WORKER },
      query: "Örnek Lojistik adres",
      keep: false,
    });
    expect(out).toMatchObject({ ok: false, why: "held_back" });
    expect(fetched).toEqual([]);
    expect(fake.sent).toEqual([]);
    expect(fake.counted).toEqual([]);
    const steps = await stepsOf(taskId);
    expect(steps).toHaveLength(1);
    expect(steps[0]).toMatchObject({ state: "skipped", reason: "held_back", cost_usd: "0" });
  });
});

describe("a worker turn that would send a level 3 passage", () => {
  let deps: LoopDeps;
  const SRC = `Örnek Yapı A.Ş. teminat mektubu tutarı 2.500.000 TL olarak belirlendi. ${MARK}`;

  async function plant(brainId: string) {
    const rec = (
      await owner<{ id: string }>(
        `insert into record (brain_id, kind, origin, title, state, sensitivity)
         values ($1, 'note', 'typed', 'Örnek belge', 'parsed', 3) returning id::text`,
        [brainId],
      )
    )[0]?.id as string;
    const passage = (
      await owner<{ id: string }>(
        `insert into passage (record_id, brain_id, page, start_char, end_char, body, sensitivity)
         values ($1, $2, 1, 0, $3, $4, 3) returning id::text`,
        [rec, brainId, SRC.length, SRC],
      )
    )[0]?.id as string;
    await owner(
      `insert into claim (brain_id, kind, section_code, short, body, origin, record_id, passage_id, worker,
                          worker_version, quote, trust, state, check_verdict, checked_by_worker,
                          checked_by_version, checked_at)
       values ($1, 'fact', 'B', 'Teminat', $2, 'worker', $3, $4, 'ornek-reader', 1, $2, 'checked', 'live',
               'holds', 'ornek-checker', 1, now())`,
      [brainId, SRC, rec, passage],
    );
  }
  async function turn(brainId: string) {
    const { task } = await data.queueAnswer(
      brainId,
      {
        question: "Teminat mektubu tutarı nedir?",
        asked_by: null,
        asked_as: { level: 4, sections: ["B"] },
      },
      "0.5",
    );
    return tick(deps, task);
  }

  beforeAll(async () => {
    deps = {
      data,
      provider: undefined as never,
      clock,
      log: () => {},
      handlers: createHandlers(data),
      settleMs: 2_000,
      stepRetryMs: [0, 0],
    };
    expect(await workersSync({ ACCESS_DATABASE_URL: ACCESS_URL }, () => {})).toBe(0);
  });
  beforeEach(() => {
    deps.provider = fake;
    fake.script = () => JSON.stringify({ names: [], words: ["teminat"], kind: "lookup" });
  });

  it("in a Brain that is not held the planted text reaches the provider (so the test can see it)", async () => {
    const b = await newBrain(false);
    await plant(b.id);
    await turn(b.id);
    expect(JSON.stringify([fake.sent, fake.counted])).toContain(MARK);
  });

  it("in a held Brain nothing is counted or sent: no request holds any text of the Brain", async () => {
    const b = await newBrain(true);
    await plant(b.id);
    await turn(b.id);
    expect(fake.sent).toEqual([]);
    expect(fake.counted).toEqual([]);
    expect(JSON.stringify(fake.sent)).not.toContain(MARK);
    const steps = await owner<{ state: string; message: unknown }>(
      "select s.state, s.message from run_step s join task t on t.id = s.task_id where t.brain_id = $1",
      [b.id],
    );
    expect(steps.some((s) => s.state === "skipped")).toBe(true);
  });
});

describe("work of the loop while a Brain holds level 3 back", () => {
  const W = unique("ornek-bekleyen");
  let flipOn: string | null = null;
  const runs: string[] = [];
  // A made-up worker that asks once. On the run named by flipOn it turns its Brain's switch on first.
  const handler: Handler = async (task, _card, tools) => {
    runs.push(task.id);
    if (flipOn === task.id) {
      flipOn = null;
      await setSwitch(task.brainId as string, true);
    }
    const answer = await tools.ask({
      messages: [{ role: "user", content: "Örnek soru." }],
      maxTokens: 10,
      target: "ornek hedef",
    });
    return { handover: answer.ok ? "Örnek iş bitti." : `Örnek: sorulamadı (${answer.why}).` };
  };
  const loopDeps = (): LoopDeps => ({
    data,
    provider: fake,
    clock,
    log: (l) => logs.push(l),
    handlers: { [W]: handler },
    settleMs: 2_000,
    stepRetryMs: [0, 0],
  });
  const row = async (id: string) =>
    (
      await owner<{ state: string; attempts: number; handover: string | null }>(
        "select state, attempts, handover from task where id = $1",
        [id],
      )
    )[0];
  const wakeNow = (id: string) => owner("update task set wake_at = now() where id = $1", [id]);

  beforeAll(async () => {
    await owner(
      "insert into worker_card (worker, n, card, status) values ($1, 1, $2::jsonb, 'current')",
      [
        W,
        JSON.stringify({
          worker: W,
          job: JOB,
          budget: { usd: "0.5", seconds: 10 },
          writes: ["gap"],
          starts_on: ["hand"],
          keep_messages: false,
          instructions: "Örnek: tek sözle yanıtla.",
        }),
      ],
    );
  });

  it("a task waits while held (not taken, a wait note), is held back mid-run and queued again, then runs to done after the switch goes off", async () => {
    const b = await newBrain(true);
    const id = (
      await owner<{ id: string }>(
        `insert into task (brain_id, worker, kind, trigger, budget_usd, state)
         values ($1, $2, 'research', 'hand', 1, 'queued') returning id::text`,
        [b.id, W],
      )
    )[0]?.id as string;

    // Held: the loop does not take it, and says why on it once.
    expect(await tick(loopDeps())).toMatchObject({ kind: "idle" });
    expect(runs).toEqual([]);
    expect(await row(id)).toMatchObject({ state: "queued", attempts: 0 });
    const notes = await owner<{
      kind: string;
      verb: string;
      state: string;
      reason: string;
      error: string;
      target: string | null;
    }>("select kind, verb, state, reason, error, target from run_step where task_id = $1", [id]);
    expect(notes).toEqual([
      {
        kind: "note",
        verb: "skipped",
        state: "skipped",
        reason: "held_back",
        // The screen tells this note from a held call by this text (apps/hq/src/shell/wait.ts, HELD_WAIT_NOTE).
        error: "waiting: this Brain holds level 3 text back",
        target: null,
      },
    ]);

    // 49 more ticks while held: still idle, still one note (once per reason per Brain, not every tick).
    for (let i = 0; i < 49; i++) {
      expect(await tick(loopDeps())).toMatchObject({ kind: "idle" });
    }
    expect(runs).toEqual([]);
    const after50 = await owner<{ reason: string }>(
      "select reason from run_step s join task t on t.id = s.task_id where t.brain_id = $1 and s.kind = 'note'",
      [b.id],
    );
    expect(after50).toEqual([{ reason: "held_back" }]);

    // Off, taken; the switch goes on inside the run: the call is held back and the task waits again.
    await setSwitch(b.id, false);
    flipOn = id;
    expect(await tick(loopDeps())).toMatchObject({
      kind: "ran",
      state: "done",
      why: HELD_HANDOVER,
    });
    expect(runs).toEqual([id]);
    expect(fake.sent).toEqual([]);
    expect(await row(id)).toMatchObject({ state: "queued", handover: HELD_HANDOVER });

    // Due again, still held: not taken.
    await wakeNow(id);
    expect(await tick(loopDeps())).toMatchObject({ kind: "idle" });
    expect(runs).toEqual([id]);

    // Released: taken again, the call is sent, the task is done.
    await setSwitch(b.id, false);
    await wakeNow(id);
    expect(await tick(loopDeps())).toMatchObject({
      kind: "ran",
      state: "done",
      why: "Örnek iş bitti.",
    });
    expect(runs).toEqual([id, id]);
    expect(fake.sent).toHaveLength(1);
    expect(await row(id)).toMatchObject({ state: "done", handover: "Örnek iş bitti." });
  });

  it("a research task whose web search is held back mid-run waits (never stopped by three held searches), then runs to done after the switch goes off", async () => {
    const WS = unique("ornek-arayan");
    await owner(
      "insert into worker_card (worker, n, card, status) values ($1, 1, $2::jsonb, 'current')",
      [
        WS,
        JSON.stringify({
          worker: WS,
          job: JOB,
          budget: { usd: "0.5", seconds: 10 },
          writes: ["gap"],
          tools: ["search_web"],
          starts_on: ["hand"],
          keep_messages: false,
          instructions: "Örnek: ara.",
        }),
      ],
    );
    const b = await newBrain(false);
    const id = (
      await owner<{ id: string }>(
        `insert into task (brain_id, worker, kind, trigger, budget_usd, state)
         values ($1, $2, 'research', 'hand', 1, 'queued') returning id::text`,
        [b.id, WS],
      )
    )[0]?.id as string;
    let searched = 0;
    let turnOn = true;
    // Three searches in a row, as a research task makes them. On the first run the switch goes on first.
    const searcher: Handler = async (task, _card, tools) => {
      if (turnOn) {
        turnOn = false;
        await setSwitch(task.brainId as string, true);
      }
      for (const q of ["Örnek sorgu bir", "Örnek sorgu iki", "Örnek sorgu üç"]) {
        searched += 1;
        await tools.web?.search({ query: q, options: {} });
      }
      return { handover: "Örnek arama bitti." };
    };
    const search = readWebSearchConfig();
    const webDeps = (): LoopDeps => ({
      ...loopDeps(),
      handlers: { [WS]: searcher },
      web: {
        config: { ...search, engines: ["claude"], claude: { ...search.claude, job: JOB } },
        serperKey: null,
        files: { ...noFiles, put: async () => {} },
      },
    });

    // Taken, the switch goes on, the first search is held back: the run ends at once and the task waits.
    expect(await tick(webDeps())).toMatchObject({
      kind: "ran",
      state: "done",
      why: HELD_HANDOVER,
    });
    expect(searched).toBe(1);
    expect(fake.sent).toEqual([]);
    expect(await row(id)).toMatchObject({ state: "queued", handover: HELD_HANDOVER });
    const held = await stepsOf(id);
    expect(held.filter((s) => s.reason === "held_back")).toHaveLength(1);
    expect(held.some((s) => s.state === "failed")).toBe(false);

    // Due again, still held: not taken, so no second or third held search is ever counted as an error.
    await wakeNow(id);
    expect(await tick(webDeps())).toMatchObject({ kind: "idle" });
    expect(searched).toBe(1);
    expect(await row(id)).toMatchObject({ state: "queued" });

    // Released: taken again, the searches are sent (each answered with one Örnek result), the task is done.
    fake.intercept = (req) => {
      const made = reply(req.model, {
        input_tokens: 20,
        output_tokens: 10,
        server_tool_use: { web_search_requests: 1, web_fetch_requests: 0 },
      });
      made.content = [
        { type: "text", text: "ok", citations: null },
        {
          type: "server_tool_use",
          id: "srvtoolu_ornek",
          name: "web_search",
          input: { query: "Örnek sorgu" },
          caller: { type: "direct" },
        },
        {
          type: "web_search_tool_result",
          tool_use_id: "srvtoolu_ornek",
          caller: { type: "direct" },
          content: [
            {
              type: "web_search_result",
              title: "Örnek sonuç",
              url: "https://ornek.example.com/sonuc",
              page_age: null,
              encrypted_content: "SEALED-ORNEK",
            },
          ],
        },
      ] as never;
      return made;
    };
    await setSwitch(b.id, false);
    await wakeNow(id);
    expect(await tick(webDeps())).toMatchObject({
      kind: "ran",
      state: "done",
      why: "Örnek arama bitti.",
    });
    expect(searched).toBe(4);
    expect(fake.sent).toHaveLength(3);
    expect(await row(id)).toMatchObject({ state: "done", handover: "Örnek arama bitti." });
    expect((await stepsOf(id)).filter((s) => s.verb === "found" && s.state === "ok")).toHaveLength(
      3,
    );
  });

  it("a named task (an Ask's way) is still taken in a held Brain, and its handler gets the refusal as an answer", async () => {
    const b = await newBrain(true);
    const id = (
      await owner<{ id: string }>(
        `insert into task (brain_id, worker, kind, trigger, budget_usd, state)
         values ($1, $2, 'research', 'hand', 1, 'queued') returning id::text`,
        [b.id, W],
      )
    )[0]?.id as string;
    expect(await tick(loopDeps(), id)).toMatchObject({
      kind: "ran",
      state: "done",
      why: "Örnek: sorulamadı (held_back).",
    });
    expect(fake.sent).toEqual([]);
  });
});

describe("POST /api/brains/:slug/privacy", () => {
  const post = (slug: string, body: unknown, headers: Record<string, string> = {}) =>
    h.call(`/api/brains/${slug}/privacy`, { method: "POST", body, headers });
  const auditOf = (id: string) =>
    owner<{ detail: Record<string, unknown>; person_id: string | null }>(
      "select detail, person_id::text from audit where action = 'brain.hold_level3' and object = $1 order by id",
      [`brain:${id}`],
    );

  it("on and off answer 200 with the new value, one audit line each, with { on } only; the same value again writes the line again", async () => {
    const b = await newBrain(false);
    const on = await post(b.slug, { hold_level3: true });
    expect(on.status).toBe(200);
    expect(privacyReply.parse(on.json)).toEqual({ hold_level3: true });
    expect(
      (
        await owner<{ hold_level3: boolean }>("select hold_level3 from brain where id = $1", [b.id])
      )[0]?.hold_level3,
    ).toBe(true);
    const off = await post(b.slug, { hold_level3: false });
    expect(privacyReply.parse(off.json)).toEqual({ hold_level3: false });
    await post(b.slug, { hold_level3: false });
    const lines = await auditOf(b.id);
    expect(lines.map((l) => l.detail)).toEqual([{ on: true }, { on: false }, { on: false }]);
    expect(lines.every((l) => l.person_id !== null)).toBe(true);
  });

  it("a bad body is 400 bad_request and writes nothing", async () => {
    const b = await newBrain(false);
    for (const body of [{}, { hold_level3: "yes" }, "x"]) {
      const r = await post(b.slug, body);
      expect(r.status).toBe(400);
      expect(apiError.parse(r.json).error).toBe("bad_request");
    }
    expect(await auditOf(b.id)).toEqual([]);
  });

  it("an archived Brain is 409 brain_archived and keeps its value", async () => {
    const b = await newBrain(false, "archived");
    const r = await post(b.slug, { hold_level3: true });
    expect(r.status).toBe(409);
    expect(apiError.parse(r.json).error).toBe("brain_archived");
    expect(await auditOf(b.id)).toEqual([]);
  });

  it("a Brain that is not there is 404, and so is a slug that is not a slug", async () => {
    // There is no rule yet for a Brain a signed-in person may not see (every signed-in person sees every Brain), so
    // "one the person may not see" cannot be tested apart from "one that is not there".
    const r = await post("ornek-yok-boyle-bir-beyin", { hold_level3: true });
    expect(r.status).toBe(404);
    expect(apiError.parse(r.json).error).toBe("not_found");
    const bad = await post("ORNEK_Yok", { hold_level3: true });
    expect(bad.status).toBe(404);
    expect(apiError.parse(bad.json).error).toBe("not_found");
  });

  it("a write from another site is 403 cross_site and nothing changes", async () => {
    const b = await newBrain(false);
    const r = await post(b.slug, { hold_level3: true }, { "sec-fetch-site": "cross-site" });
    expect(r.status).toBe(403);
    expect(apiError.parse(r.json).error).toBe("cross_site");
    expect(await auditOf(b.id)).toEqual([]);
  });

  it("the Brain card shows the switch after it is set", async () => {
    const b = await newBrain(false);
    await post(b.slug, { hold_level3: true });
    const card = await h.call(`/api/brains/${b.slug}`);
    expect(card.status).toBe(200);
    expect(brainReply.parse(card.json).brain.hold_level3).toBe(true);
  });
});
