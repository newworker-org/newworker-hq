// CA4: the Reader through the batch door, with the fake model and a fake batch door. Nothing reaches the network.
//
// Not a test file of its own: it runs after readerTests() in model-reader.test.ts and uses the card, route and price
// those tests set (job "score", a made-up model). The made-up model gets a batch price here.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CORE_SCHEMA, load } from "js-yaml";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createData, type Data } from "../../src/data/index.js";
import { type BatchLane, createBatchLane } from "../../src/model/batch.js";
import type { BatchDoor, BatchResultLine, ModelRequest } from "../../src/model/provider.js";
import { nodePool } from "../../src/platform/node.js";
import { reader } from "../../src/work/reader.js";
import { tick } from "../../src/work/run.js";
import { PLAIN_SEARCH } from "../../src/work/search-setting.js";
import { FakeModel, reply } from "../support/model.js";
import { TestClock } from "../support/platform.js";
import { ACCESS_URL, asOwner, unique } from "./support.js";

const MODEL = "ornek-model-reader-batch";
const CARD_FILE = join(import.meta.dirname, "..", "..", "..", "..", "workers", "reader.yaml");

class FakeDoor implements BatchDoor {
  readonly made: { id: string; requests: { custom_id: string; params: ModelRequest }[] }[] = [];
  ended = false;
  answer = "";
  async create(requests: { custom_id: string; params: ModelRequest }[]) {
    const id = `msgbatch_ornekreader${this.made.length + 1}`;
    this.made.push({ id, requests });
    return { id };
  }
  async get(id: string) {
    return { id, ended: this.ended };
  }
  async results(id: string): Promise<BatchResultLine[]> {
    return (this.made.find((m) => m.id === id)?.requests ?? []).map((r) => ({
      custom_id: r.custom_id,
      result: {
        type: "succeeded" as const,
        message: reply(r.params.model, { input_tokens: 20, output_tokens: 10 }, this.answer),
      },
    }));
  }
}

export function readerBatchTests() {
  describe("the Reader through the batch door (CA4)", () => {
    let pool: ReturnType<typeof nodePool>;
    let data: Data;
    let fake: FakeModel;
    let door: FakeDoor;
    let lane: BatchLane;
    const clock = new TestClock();
    const logs: string[] = [];
    const owner = <R extends Record<string, unknown> = Record<string, unknown>>(
      sql: string,
      values: unknown[] = [],
    ) => asOwner<R>(sql, values, true);

    const text = "Örnek A.Ş. yeni bir ofis açmayı planlıyor ve bunu 2026 yılında yapacak.";
    const model = {
      facts: [
        {
          thing: { name: "Örnek A.Ş.", kind: "company" },
          statement: "Örnek A.Ş. yeni bir ofis açmayı planlıyor.",
          quote: "yeni bir ofis açmayı planlıyor",
          section: "B",
        },
      ],
      gaps: [],
    };

    /**
     * A Brain with one drop of `files` files and one read record in it. With `row` false the drop has no batch row
     * (kept from the command line, pnpm file:keep): its size is its count of kept files.
     */
    async function dropOf(files: number, row = true) {
      const slug = unique("ornek-batch-reader");
      const brain = (
        await owner<{ id: string }>(
          "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Şirket') returning id",
          [slug],
        )
      )[0]?.id as string;
      const drop = row
        ? ((
            await owner<{ id: string }>(
              "insert into batch (id, brain_id, files) values (gen_random_uuid(), $1, $2) returning id",
              [brain, files],
            )
          )[0]?.id as string)
        : crypto.randomUUID();
      if (!row) {
        await owner(
          `insert into record (brain_id, kind, origin, title, state, sensitivity, batch_id)
           select $1, 'note', 'typed', 'Örnek ' || g, 'received', 1, $2 from generate_series(1, $3::int - 1) g`,
          [brain, drop, files],
        );
      }
      const rec = (
        await owner<{ id: string }>(
          `insert into record (brain_id, kind, origin, title, state, sensitivity, batch_id)
           values ($1, 'note', 'typed', 'Örnek belge', 'parsed', 1, $2) returning id`,
          [brain, drop],
        )
      )[0]?.id as string;
      await owner(
        `insert into passage (record_id, brain_id, page, start_char, end_char, body, sensitivity)
         values ($1, $2, 1, 0, $3, $4, 1)`,
        [rec, brain, text.length, text],
      );
      const task = (
        await owner<{ id: string }>(
          `insert into task (brain_id, worker, kind, trigger, input, budget_usd, state)
           values ($1, 'reader', 'research', 'hand', jsonb_build_object('record_id', $2::text), 1, 'queued')
           returning id`,
          [brain, rec],
        )
      )[0]?.id as string;
      return { slug, brain, rec, task };
    }

    const run = (task: string, brains: string[]) =>
      tick(
        {
          data,
          provider: fake,
          clock,
          log: (l: string) => logs.push(l),
          handlers: { reader },
          settleMs: 2_000,
          stepRetryMs: [0, 0],
          search: { ...PLAIN_SEARCH, batchLaneFromFiles: 200, batchBrains: brains },
          batchLane: lane,
        },
        task,
      );
    const facts = (rec: string) =>
      owner<{ quote: string | null }>("select quote from claim where record_id = $1", [rec]);
    const steps = (task: string) =>
      owner<{ verb: string; state: string; cost_usd: string }>(
        "select verb, state, cost_usd::text from run_step where task_id = $1 and kind = 'model' order by n",
        [task],
      );

    beforeAll(async () => {
      pool = nodePool(ACCESS_URL, () => {});
      data = createData(pool);
      const card = load(readFileSync(CARD_FILE, "utf8"), { schema: CORE_SCHEMA }) as Record<
        string,
        unknown
      >;
      const full = { ...card, job: "score", budget: { usd: "0.5", seconds: 30, tool_calls: 50 } };
      await owner(
        "insert into worker_card (worker, n, card, status) values ('reader', 1, $1::jsonb, 'current') on conflict do nothing",
        [JSON.stringify(full)],
      );
      await owner(
        "insert into model_route (job, model) values ('score', $1) on conflict (job) do update set model = excluded.model",
        [MODEL],
      );
      await owner(
        `insert into model_price (model, valid_from, source, usd_in, usd_out, usd_cache_read, usd_cache_write,
                                  usd_cache_write_1h, batch_percent)
         values ($1, '2026-11-01', 'https://ornek.example.com/prices', 1, 1, 0.1, 1.25, 2, 50)`,
        [MODEL],
      );
      await owner(
        "insert into budget (scope, usd) values ('month', '1000') on conflict (scope) do update set usd = excluded.usd",
      );
    });
    afterAll(async () => {
      await lane?.stop();
      await pool.end();
    });
    beforeEach(async () => {
      await lane?.stop();
      fake = new FakeModel(clock);
      fake.answer = reply(MODEL, { input_tokens: 20, output_tokens: 10 }, JSON.stringify(model));
      door = new FakeDoor();
      door.answer = JSON.stringify(model);
      lane = laneOf([]);
    });
    /** The loop's lane, sending for these Brains (ids) only. */
    const laneOf = (brains: string[]) =>
      createBatchLane({
        data,
        door,
        clock,
        log: () => {},
        brains,
        windowMs: 3_600_000,
        checkSeconds: 0,
      });

    it("a big drop in a Brain on the list: sent by batch, the run waits, then writes its facts at the batch price", async () => {
      const d = await dropOf(300);
      lane = laneOf([d.brain]);
      const first = await run(d.task, [d.slug]);
      expect(first).toMatchObject({ state: "done" });
      expect(fake.sent).toHaveLength(0);
      expect(await facts(d.rec)).toEqual([]);
      const waiting = (
        await owner<{ state: string; wake_at: Date | null }>(
          "select state, wake_at from task where id = $1",
          [d.task],
        )
      )[0];
      expect(waiting?.state).toBe("queued");
      expect(waiting?.wake_at).not.toBeNull();
      await lane.flush();
      expect(door.made).toHaveLength(1);
      // Taken again while the batch is out: nothing is sent again.
      await owner("update task set wake_at = now() where id = $1", [d.task]);
      expect(await run(d.task, [d.slug])).toMatchObject({ state: "done" });
      await lane.flush();
      expect(door.made).toHaveLength(1);
      // The batch ends: the next take writes the facts.
      door.ended = true;
      await owner("update task set wake_at = now() where id = $1", [d.task]);
      const last = await run(d.task, [d.slug]);
      expect(last, JSON.stringify(logs.filter((l) => l.includes("batch")))).toMatchObject({
        state: "done",
      });
      expect((await facts(d.rec)).map((f) => f.quote)).toEqual(["yeni bir ofis açmayı planlıyor"]);
      expect(fake.sent).toHaveLength(0);
      // 20 in and 10 out at $0.5 a million.
      expect(await steps(d.task)).toEqual([{ verb: "asked", state: "ok", cost_usd: "0.000015" }]);
      const ended = (
        await owner<{ state: string; held_usd: string }>(
          "select state, held_usd::text from task where id = $1",
          [d.task],
        )
      )[0];
      expect(ended).toEqual({ state: "done", held_usd: "0" });
    });

    it("a drop kept from the command line, with no batch row, is sized by its kept files", async () => {
      const d = await dropOf(201, false);
      lane = laneOf([d.brain]);
      expect(await run(d.task, [d.slug])).toMatchObject({ state: "done" });
      expect(fake.sent).toHaveLength(0);
      expect(await owner("select 1 from model_batch where task_id = $1", [d.task])).toHaveLength(1);
      await lane.flush();
      expect(door.made).toHaveLength(1);
    });

    it("a Brain not on the list never batches, whatever its drop's size", async () => {
      const d = await dropOf(100_000);
      expect(await run(d.task, ["ornek-another-brain"])).toMatchObject({ state: "done" });
      expect(fake.sent).toHaveLength(1);
      expect(await facts(d.rec)).toHaveLength(1);
      await lane.flush();
      expect(door.made).toHaveLength(0);
      expect(await owner("select 1 from model_batch where task_id = $1", [d.task])).toHaveLength(0);
    });

    it("a Brain the lane does not send for goes the normal way, even when the Reader's list names it", async () => {
      const d = await dropOf(300);
      expect(await run(d.task, [d.slug])).toMatchObject({ state: "done" });
      expect(fake.sent).toHaveLength(1);
      expect(await owner("select 1 from model_batch where task_id = $1", [d.task])).toHaveLength(0);
    });

    it("a Brain taken off the list while its request is out: nothing is sent again, and the reply is still read", async () => {
      const d = await dropOf(300);
      lane = laneOf([d.brain]);
      expect(await run(d.task, [d.slug])).toMatchObject({ state: "done" });
      await lane.flush();
      expect(door.made).toHaveLength(1);
      // The list is emptied and the loop starts again: its lane only looks.
      await lane.stop();
      lane = laneOf([]);
      await owner("update task set wake_at = now() where id = $1", [d.task]);
      expect(await run(d.task, [])).toMatchObject({ state: "done" });
      expect(fake.sent).toHaveLength(0);
      expect(await facts(d.rec)).toEqual([]);
      door.ended = true;
      await owner("update task set wake_at = now() where id = $1", [d.task]);
      expect(await run(d.task, [])).toMatchObject({ state: "done" });
      expect((await facts(d.rec)).map((f) => f.quote)).toEqual(["yeni bir ofis açmayı planlıyor"]);
      expect(fake.sent).toHaveLength(0);
      expect(door.made).toHaveLength(1);
    });

    it("a small drop in a Brain on the list goes the normal way", async () => {
      const d = await dropOf(200);
      expect(await run(d.task, [d.slug])).toMatchObject({ state: "done" });
      expect(fake.sent).toHaveLength(1);
      await lane.flush();
      expect(door.made).toHaveLength(0);
    });
  });
}
