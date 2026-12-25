// The total: the most a whole copy of HQ may ever spend, over every month (budget row "total"; events.md, "Money").
// Own database (vitest.config.ts): it owns the total and the month, and counts every step there is. Fake model, no
// network, made-up names.

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { workRun } from "../../src/cli/work-run.js";
import { createData, type Data } from "../../src/data/index.js";
import { identitySearch } from "../../src/identity/search.js";
import { type Ask, createModel, type ModelDeps } from "../../src/model/index.js";
import { nodePool } from "../../src/platform/node.js";
import { readWebSearchConfig } from "../../src/search/config.js";
import { askRunnerFromEnv } from "../../src/work/ask-runner.js";
import { FakeModel, fakeCards } from "../support/model.js";
import { devSettings, TestClock } from "../support/platform.js";
import {
  GUARD_ASKER,
  GUARD_QUESTION,
  guardClock,
  guardMeaning,
  guardModel,
  guardSetUp,
  seedGuardBrain,
} from "./ask-guard-scenario.js";
import { ACCESS_URL, asOwner, harness, unique } from "./support.js";

const MODEL = "ornek-model-toplam";
const JOB = "read";
const WORKER = "ornek-toplam";

let pool: ReturnType<typeof nodePool>;
let data: Data;
let fake: FakeModel;
const clock = new TestClock();

beforeAll(async () => {
  pool = nodePool(ACCESS_URL, () => {});
  data = createData(pool);
  // One dollar for each token, in and out: a call of 1 token in and 1 out holds 2 + the margin's 1 = 3 dollars.
  await asOwner(
    `insert into model_price (model, valid_from, usd_in, usd_out, usd_cache_read, usd_cache_write, usd_cache_write_1h)
     values ($1, '2020-01-01', 1000000, 1000000, 1000000, 1000000, 1000000)`,
    [MODEL],
  );
  await asOwner("update model_route set model = $1 where job = $2", [MODEL, JOB]);
  await asOwner("update budget set usd = 100000 where scope = 'month'");
});
afterAll(() => pool.end());

beforeEach(async () => {
  fake = new FakeModel();
  fake.count = 1;
  fake.usage = { input_tokens: 1, output_tokens: 1 };
  await asOwner("delete from budget where scope = 'total'");
});

const spent = async () =>
  Number(
    (
      await asOwner<{ usd: string }>(
        `select ((select coalesce(sum(cost_usd), 0) from run_step) + (select coalesce(sum(cost_usd), 0) from spend_kept)
               + (select coalesce(sum(held_usd), 0) from task)
               + (select coalesce(sum((a.detail->>'kept_usd')::numeric), 0) from audit a
                   where a.action = 'task.unrecorded'
                     and not exists (select 1 from task t where 'task:' || t.id = a.object)))::text as usd`,
      )
    )[0]?.usd,
  );
/** Sets the total to what is spent by now and `room` dollars more. */
async function room(usd: number) {
  await asOwner(
    `insert into budget (scope, usd) values ('total', $1)
     on conflict (scope) do update set usd = excluded.usd`,
    [(await spent()) + usd],
  );
}
const newTask = (budgetUsd = "100000") =>
  data.startTask({
    ...{ brainId: null, worker: WORKER, kind: "research", trigger: "hand", askedBy: null },
    ...{ budgetUsd, dryRun: false },
  });
const model = (more: Partial<ModelDeps> = {}) =>
  createModel({ data, provider: fake, cards: fakeCards({}), clock, log: () => {}, ...more });
const ask = (id: string): Ask => ({
  job: JOB,
  task: { id, brainId: null, worker: WORKER },
  target: "ornek:toplam",
  messages: [{ role: "user", content: "Örnek." }],
  maxTokens: 1,
});
const taskOf = async (id: string) =>
  (
    await asOwner<{ state: string; stop_reason: string | null; held_usd: string }>(
      "select state, stop_reason, held_usd::text from task where id = $1",
      [id],
    )
  )[0];

describe("the total of a copy of HQ", () => {
  it("lets a call go that fits, and stops the next one before anything is sent", async () => {
    await room(3);
    const first = await newTask();
    expect(await model().ask(ask(first))).toMatchObject({ ok: true, costUsd: "2" });

    const second = await newTask();
    const no = await model().ask(ask(second));
    expect(no).toMatchObject({ ok: false, why: "cap", cap: "total" });
    expect(no).toHaveProperty(
      "reason",
      expect.stringMatching(/^the total of \$\d+ would be passed/),
    );
    expect(fake.sent).toHaveLength(1);
    expect(await taskOf(second)).toEqual({ state: "stopped", stop_reason: "cap", held_usd: "0" });
    const said = await asOwner<{ title: string }>(
      "select title from queue_item where task_id = $1",
      [second],
    );
    expect(said).toEqual([{ title: "Model çağrısı yapılmadı: bu kopyanın toplam sınırı doldu." }]);
  });

  it("counts what was spent in an earlier month, and what an erase took away", async () => {
    await room(3);
    const old = await newTask();
    expect(await model().ask(ask(old))).toMatchObject({ ok: true });
    await asOwner("update run_step set at = at - interval '70 days' where task_id = $1", [old]);
    const later = await newTask();
    expect(await model().ask(ask(later))).toMatchObject({ ok: false, cap: "total" });

    await asOwner("delete from queue_item where task_id = $1", [old]);
    await asOwner("delete from task where id = $1", [old]);
    const last = await newTask();
    expect(await model().ask(ask(last))).toMatchObject({ ok: false, cap: "total" });
    expect(fake.sent).toHaveLength(1);
  });

  it("sends only one of two calls made at the same moment when only one has room", async () => {
    await room(4);
    fake.waitsMs = 200;
    const tasks = [await newTask(), await newTask()];
    const answers = await Promise.all(tasks.map((id) => model().ask(ask(id))));
    expect(answers.filter((a) => a.ok)).toHaveLength(1);
    expect(answers.find((a) => !a.ok)).toMatchObject({ why: "cap", cap: "total" });
    expect(fake.sent).toHaveLength(1);
  });

  it("counts a call that got no answer at its whole possible cost", async () => {
    await room(4);
    fake.fail = new Error("Örnek: the line was lost");
    const lost = await newTask();
    expect(await model().ask(ask(lost))).toMatchObject({ ok: false, why: "failed" });
    fake.fail = null;
    expect(await model().ask(ask(await newTask()))).toMatchObject({ ok: false, cap: "total" });
    expect(fake.sent).toHaveLength(1);
  });

  it("counts a billed call whose step was lost, also after its task is erased", async () => {
    await room(4);
    const lost = await newTask();
    // The reply came and was billed, and its step could not be written: the hold of 3 dollars stays for good.
    await asOwner("update task set held_usd = 3 where id = $1", [lost]);
    await data.markUnrecorded(lost, "Örnek: billed, and no step was written");
    expect(await model().ask(ask(await newTask()))).toMatchObject({ ok: false, cap: "total" });
    await asOwner("delete from queue_item where task_id = $1", [lost]);
    await asOwner("delete from task where id = $1", [lost]);
    expect(await model().ask(ask(await newTask()))).toMatchObject({ ok: false, cap: "total" });
    expect(fake.sent).toHaveLength(0);
  });

  it("counts a paid search too, and stops it before it leaves", async () => {
    await room(5);
    let left = 0;
    const search = async () =>
      model().callPriced({
        task: { id: await newTask(), brainId: null, worker: WORKER },
        ...{ target: "ornek", usd: "3", verb: "found", what: "A search" },
        send: async () => {
          left += 1;
          return "ornek";
        },
      });
    expect(await search()).toMatchObject({ ok: true, costUsd: "3" });
    expect(await search()).toMatchObject({ ok: false, why: "cap", cap: "total" });
    expect(left).toBe(1);
  });

  it("goes on once the total is raised", async () => {
    await room(1);
    expect(await model().ask(ask(await newTask()))).toMatchObject({ ok: false, cap: "total" });
    await room(3);
    expect(await model().ask(ask(await newTask()))).toMatchObject({ ok: true });
  });

  it("makes no paid call without a total where one is demanded, and asks for none elsewhere", async () => {
    const strict = await newTask();
    const no = await model({ totalNeeded: true }).ask(ask(strict));
    expect(no).toMatchObject({ ok: false, why: "cap", cap: "total" });
    expect(no).toHaveProperty("reason", "the budget table has no total, and this copy needs one");
    expect(fake.sent).toHaveLength(0);
    expect(fake.counted).toHaveLength(0);
    expect(await model().ask(ask(await newTask()))).toMatchObject({ ok: true });
    await room(3);
    expect(await model({ totalNeeded: true }).ask(ask(await newTask()))).toMatchObject({
      ok: true,
    });
  });

  it("the loop of a copy that needs a total (HQ_TOTAL_NEEDED) calls nobody while there is none", async () => {
    await asOwner(
      "insert into worker_card (worker, n, card, status) values ($1, 1, $2::jsonb, 'current')",
      [
        WORKER,
        JSON.stringify({
          ...{ worker: WORKER, job: JOB, budget: { usd: "50", seconds: 10 }, writes: [] },
          ...{ starts_on: ["hand"], keep_messages: false },
        }),
      ],
    );
    const run = async (env: Record<string, string>) => {
      const rows = await asOwner<{ id: string }>(
        `insert into task (worker, kind, trigger, budget_usd, state)
         values ($1, 'research', 'hand', 100, 'queued') returning id::text`,
        [WORKER],
      );
      await workRun(
        { ACCESS_DATABASE_URL: ACCESS_URL, ANTHROPIC_API_KEY: "sk-ant-ornek", ...env },
        ["--until-idle"],
        () => {},
        {
          provider: () => fake,
          handlers: {
            [WORKER]: async (_task, _card, tools) => {
              await tools.ask({
                ...{ target: "ornek:toplam", maxTokens: 1 },
                messages: [{ role: "user", content: "Örnek." }],
              });
              return { handover: "Örnek" };
            },
          },
        },
      );
      return asOwner("select state, handover from task where id = $1", [rows[0]?.id]);
    };
    expect(await run({ HQ_TOTAL_NEEDED: "on" })).toEqual([
      {
        state: "stopped",
        handover: "Stopped: the budget table has no total, and this copy needs one.",
      },
    ]);
    expect(fake.sent).toHaveLength(0);
    await run({});
    expect(fake.sent).toHaveLength(1);
  });

  it("a question asked on the screen calls nobody either, while the total it needs is not there", async () => {
    await guardSetUp(data);
    const asked = async (env: NodeJS.ProcessEnv) => {
      const slug = unique("ornek-toplam-soru");
      const brain = await seedGuardBrain(slug);
      const clock = guardClock();
      const model = guardModel(clock);
      const inner = askRunnerFromEnv(env, {
        ...{ data, provider: model, clock, log: () => {}, meaning: guardMeaning().meaning },
        ...{ settleMs: 2_000, stepRetryMs: [0, 0] },
      });
      const runs: Promise<unknown>[] = [];
      const start = (id: string) => {
        const run = inner.start(id);
        runs.push(run);
        return run;
      };
      const h = harness(devSettings(GUARD_ASKER), { asks: { start } });
      try {
        const question = { question: GUARD_QUESTION };
        const res = await h.call(`/api/brains/${slug}/ask`, { method: "POST", body: question });
        expect(res.status).toBe(202);
        await Promise.all(runs);
      } finally {
        await h.end();
      }
      const tasks = await asOwner("select state from task where brain_id = $1", [brain.id]);
      return { sent: model.sent.length, tasks };
    };
    expect(await asked({ HQ_TOTAL_NEEDED: "on" })).toEqual({
      sent: 0,
      tasks: [{ state: "stopped" }],
    });
    expect(await asked({})).toMatchObject({ tasks: [{ state: "done" }] });
  });

  it("nor does the one search behind a new company's name", async () => {
    const { askerId } = await guardSetUp(data);
    let left = 0;
    const search = (totalNeeded: boolean) =>
      identitySearch(
        {
          ...{ data, web: readWebSearchConfig(), serperKey: "ornek", capUsd: "1", clock },
          ...{ log: () => {}, totalNeeded },
          fetch: (async () => {
            left += 1;
            return Response.json({ organic: [] });
          }) as typeof fetch,
        },
        askerId,
      )("Örnek Şirket");
    expect(await search(true)).toBeNull();
    expect(left).toBe(0);
    expect(await search(false)).not.toBeNull();
    expect(left).toBe(1);
  });
});
