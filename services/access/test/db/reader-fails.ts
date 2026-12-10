// Task R2 (run 6, finding 2): a Reader task whose model calls fail is never "done" with its file left behind.
//   - calls that fail for a reason that can pass: the task waits (a wait note), is taken again, and is done once
//     the model answers, its facts written once;
//   - calls that fail for good: the task ends failed with its reason (Sorunlar), the record leaves "parsed" as
//     failed, and the drop settles with the file counted as a problem;
//   - half the calls fail: the batches already read are not asked or written again;
//   - at scale: a drop of 500 files where 50 fail for good settles and counts them.
//
// The loop takes the tasks as it does in work:run (no named task). Like reader.ts this is not a test file of its
// own: model-reader.test.ts calls readerFailTests() right after readerTests().

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CORE_SCHEMA, load } from "js-yaml";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { engineSettleRead } from "../../src/cli/engine-settle-read.js";
import { createData, type Data } from "../../src/data/index.js";
import { settledOf } from "../../src/data/uploads.js";
import { nodePool } from "../../src/platform/node.js";
import type { ModelRequest } from "../../src/platform/types.js";
import { MODEL_RETRY_TARGET, MODEL_WAIT_TARGET } from "../../src/work/fail.js";
import { reader } from "../../src/work/reader.js";
import { tick } from "../../src/work/run.js";
import { FakeModel, providerError, reply } from "../support/model.js";
import { TestClock } from "../support/platform.js";
import { ACCESS_URL, asOwner, unique } from "./support.js";

const MODEL = "ornek-model-reader";
const CARD_FILE = join(import.meta.dirname, "..", "..", "..", "..", "workers", "reader.yaml");
const TEXT = "Örnek A.Ş. yeni bir ofis açmayı planlıyor ve bunu 2026 yılında yapacak.";
const FACT = {
  thing: { name: "Örnek A.Ş.", kind: "company" },
  statement: "Örnek A.Ş. yeni bir ofis açmayı planlıyor.",
  quote: "yeni bir ofis açmayı planlıyor",
  section: "B",
  true_from: null,
  date_basis: null,
  key: null,
};
/** The provider refuses the request itself: it fails again, whatever the wait. */
const forGood = () =>
  providerError(400, "Örnek: the request is not valid", "invalid_request_error");

/** A fake whose calls for a source titled "... bozuk ..." are refused for good; the others answer. */
class SplitModel extends FakeModel {
  override async create(request: ModelRequest) {
    if (JSON.stringify(request.messages).includes("bozuk")) {
      this.sent.push(request);
      throw forGood();
    }
    return super.create(request);
  }
}

export function readerFailTests() {
  describe("a Reader whose calls fail (R2)", () => {
    let pool: ReturnType<typeof nodePool>;
    let data: Data;
    let fake: FakeModel;
    let brain: string;
    const clock = new TestClock();

    const deps = (model: FakeModel = fake) => ({
      data,
      provider: model,
      clock,
      log: () => {},
      handlers: { reader },
      settleMs: 2_000,
      stepRetryMs: [0, 0],
    });
    /** One tick of the loop as work:run runs it: no named task. */
    const loopTick = (model?: FakeModel) => tick(deps(model), undefined, { rounds: false });

    async function newBatch() {
      const r = await asOwner<{ id: string }>(
        "insert into batch (id, brain_id) values (gen_random_uuid(), $1) returning id::text",
        [brain],
        true,
      );
      return r[0]?.id as string;
    }

    /** A parsed record of the drop, its passages (one a page) and its Reader task, queued. */
    async function newFile(batch: string, pages: string[], title = "Örnek belge") {
      const rec = await asOwner<{ id: string }>(
        `insert into record (brain_id, kind, origin, title, state, sensitivity, batch_id)
         values ($1, 'note', 'typed', $2, 'parsed', 1, $3::uuid) returning id::text`,
        [brain, title, batch],
        true,
      );
      const id = rec[0]?.id as string;
      let at = 0;
      for (const [n, body] of pages.entries()) {
        await asOwner(
          `insert into passage (record_id, brain_id, page, start_char, end_char, body, sensitivity)
           values ($1, $2, $3, $4, $5, $6, 1)`,
          [id, brain, n + 1, at, at + body.length, body],
          true,
        );
        at += body.length + 2;
      }
      const t = await asOwner<{ id: string }>(
        `insert into task (brain_id, worker, kind, trigger, input, budget_usd, state)
         values ($1, 'reader', 'research', 'hand', jsonb_build_object('record_id', $2::text), 1, 'queued')
         returning id::text`,
        [brain, id],
      );
      return { record: id, task: t[0]?.id as string };
    }

    const taskRow = async (id: string) =>
      (
        await asOwner<{ state: string; attempts: number; waits: number; handover: string | null }>(
          `select state, attempts, extract(epoch from wake_at - now())::int as waits, handover
             from task where id = $1`,
          [id],
        )
      )[0];
    const recordState = async (id: string) =>
      (await asOwner<{ state: string }>("select state from record where id = $1", [id], true))[0]
        ?.state;
    const factsOf = async (recordId: string) =>
      (
        await asOwner<{ n: number }>(
          "select count(*)::int as n from claim where record_id = $1 and kind = 'fact'",
          [recordId],
          true,
        )
      )[0]?.n;
    const stepsOf = (task: string) =>
      asOwner<{
        kind: string;
        verb: string;
        state: string;
        reason: string | null;
        target: string | null;
      }>("select kind, verb, state, reason, target from run_step where task_id = $1 order by n", [
        task,
      ]);
    /** The wait is over: the task is due now. */
    const wake = (task: string) =>
      asOwner("update task set wake_at = now() where id = $1 and state = 'queued'", [task]);
    const countsOf = async (batch: string) =>
      (await data.readBatch(brain, batch))?.counts ?? ({} as Record<string, number>);

    beforeAll(async () => {
      pool = nodePool(ACCESS_URL, () => {});
      data = createData(pool);
      brain =
        (
          await asOwner<{ id: string }>(
            "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Şirket') returning id::text",
            [unique("ornek-r2")],
          )
        )[0]?.id ?? "";
      const card = load(readFileSync(CARD_FILE, "utf8"), { schema: CORE_SCHEMA }) as Record<
        string,
        unknown
      >;
      const full = { ...card, job: "score", budget: { usd: "0.5", seconds: 30, tool_calls: 50 } };
      await asOwner(
        "insert into worker_card (worker, n, card, status) values ('reader', 1, $1::jsonb, 'current') on conflict do nothing",
        [JSON.stringify(full)],
      );
      await asOwner(
        "insert into model_route (job, model) values ('score', $1) on conflict (job) do update set model = excluded.model",
        [MODEL],
      );
      await asOwner(
        `insert into model_price (model, valid_from, source, usd_in, usd_out, usd_cache_read, usd_cache_write, usd_cache_write_1h)
         values ($1, '2026-11-01', 'https://ornek.example.com/prices', 1, 1, 0.1, 1.25, 2) on conflict do nothing`,
        [MODEL],
      );
      await asOwner(
        "insert into budget (scope, usd) values ('month', '1000') on conflict (scope) do update set usd = excluded.usd",
      );
    });
    afterAll(() => pool.end());
    beforeEach(async () => {
      fake = new FakeModel(clock);
      fake.answer = reply(
        MODEL,
        { input_tokens: 20, output_tokens: 10 },
        JSON.stringify({ facts: [FACT], gaps: [] }),
      );
      // The loop takes the oldest due task: tasks other suites left queued are not this test's.
      await asOwner(
        "update task set state = 'stopped' where worker = 'reader' and state in ('queued', 'waiting')",
      );
    });

    it("every call fails for a reason that can pass: the task waits, is taken again, and is done once", async () => {
      const batch = await newBatch();
      const f = await newFile(batch, [TEXT]);
      fake.fail = providerError(529, "Overloaded", "overloaded_error");

      const first = await loopTick();
      expect(first).toMatchObject({ kind: "ran", task: f.task });
      let row = await taskRow(f.task);
      expect(row).toMatchObject({ state: "queued", attempts: 0 });
      // A minute, with a spread of plus or minus 20 percent.
      expect(row?.waits).toBeGreaterThanOrEqual(47);
      expect(row?.waits).toBeLessThanOrEqual(73);
      expect(row?.handover).toContain("Read 0 of 1 batches");
      expect(await recordState(f.record)).toBe("parsed");
      expect(await factsOf(f.record)).toBe(0);
      const steps = await stepsOf(f.task);
      expect(steps.filter((s) => s.kind === "model").map((s) => s.state)).toEqual(["failed"]);
      expect(steps.at(-1)).toEqual({
        kind: "note",
        verb: "skipped",
        state: "skipped",
        reason: "model_down",
        target: MODEL_WAIT_TARGET,
      });
      // Not due yet: the loop leaves it.
      expect(await loopTick()).toEqual({ kind: "idle" });

      // Still down: it waits twice as long.
      await wake(f.task);
      await loopTick();
      row = await taskRow(f.task);
      expect(row?.state).toBe("queued");
      expect(row?.waits).toBeGreaterThanOrEqual(95);
      expect(row?.waits).toBeLessThanOrEqual(145);

      // The model is back: the task is done, its fact written once, and the record is read.
      fake.fail = null;
      await wake(f.task);
      const back = await loopTick();
      expect(back).toMatchObject({ kind: "ran", state: "done", task: f.task });
      expect((await taskRow(f.task))?.state).toBe("done");
      expect(await factsOf(f.record)).toBe(1);
      expect(await recordState(f.record)).toBe("read");
      expect(settledOf(await countsOf(batch))).toBe(true);
    });

    it("review 3: an error that is not known is tried 5 times, then failed with other and its class name; nothing stays held", async () => {
      const batch = await newBatch();
      const f = await newFile(batch, [TEXT]);
      fake.fail = new TypeError("Cannot read properties of undefined (reading 'content')");
      const held = async () =>
        (
          await asOwner<{ held: string }>("select held_usd::text as held from task where id = $1", [
            f.task,
          ])
        )[0]?.held;
      for (let n = 1; n <= 4; n += 1) {
        await wake(f.task);
        expect(await loopTick()).toMatchObject({ kind: "ran", task: f.task });
        expect(await taskRow(f.task)).toMatchObject({ state: "queued", attempts: 0 });
        expect(await held()).toBe("0");
        expect(await recordState(f.record)).toBe("parsed");
      }
      await wake(f.task);
      expect(await loopTick()).toMatchObject({ kind: "ran", state: "failed", task: f.task });
      expect(await held()).toBe("0");
      const steps = await stepsOf(f.task);
      expect(steps.filter((s) => s.kind === "model")).toHaveLength(5);
      expect(steps.filter((s) => s.target === MODEL_RETRY_TARGET)).toHaveLength(4);
      expect(steps.at(-1)).toMatchObject({ kind: "note", state: "failed", reason: "other" });
      expect((await taskRow(f.task))?.handover).toContain("TypeError");
      expect(await recordState(f.record)).toBe("failed");
    });

    it("review 4: a wait gives back its own take at any count, so a lapsed lease does not add up", async () => {
      const batch = await newBatch();
      const f = await newFile(batch, [TEXT]);
      fake.fail = providerError(529, "Overloaded", "overloaded_error");
      // One take already lapsed: the task was queued again with that take counted.
      await asOwner("update task set attempts = 1 where id = $1", [f.task]);
      for (let n = 0; n < 4; n += 1) {
        await wake(f.task);
        await loopTick();
        expect(await taskRow(f.task)).toMatchObject({ state: "queued", attempts: 1 });
      }
    });

    it("every call fails for good: failed with its reason, the record failed, the drop settles", async () => {
      const batch = await newBatch();
      const f = await newFile(batch, [TEXT]);
      fake.fail = forGood();

      const done = await loopTick();
      expect(done).toMatchObject({ kind: "ran", state: "failed", task: f.task });
      const row = await taskRow(f.task);
      expect(row?.state).toBe("failed");
      expect(row?.handover).toMatch(
        /^Failed: 1 of 1 batches unread: the provider refused the request\./,
      );
      // The end is a failed step with its code: Sorunlar shows it in words.
      expect((await stepsOf(f.task)).at(-1)).toMatchObject({
        kind: "note",
        verb: "failed",
        state: "failed",
        reason: "provider_refused",
        // Review 9: the line names the file.
        target: "Örnek belge",
      });
      expect(await recordState(f.record)).toBe("failed");
      const counts = await countsOf(batch);
      expect(counts["file:failed"]).toBe(1);
      expect(counts["file:parsed"] ?? 0).toBe(0);
      expect(settledOf(counts)).toBe(true);
      // It is not taken again.
      expect(await loopTick()).toEqual({ kind: "idle" });
    });

    it("half the calls fail: the batch read is not asked or written again", async () => {
      const batch = await newBatch();
      // Two pages, two batches: the first is long enough to close at the page border.
      const filler = Array.from({ length: 820 }, () => "Örnek").join(" ");
      const f = await newFile(batch, [`${filler} ${TEXT}`, TEXT]);
      let n = 0;
      fake.during = async () => {
        n += 1;
        if (n === 2) throw providerError(529, "Overloaded", "overloaded_error");
      };
      await loopTick();
      expect((await taskRow(f.task))?.state).toBe("queued");
      expect(await factsOf(f.record)).toBe(1);
      expect(fake.sent).toHaveLength(2);

      fake.during = null;
      await wake(f.task);
      const back = await loopTick();
      expect(back).toMatchObject({ state: "done", task: f.task });
      // Only the second batch was asked again; each batch's fact is there once.
      expect(fake.sent).toHaveLength(3);
      expect(await factsOf(f.record)).toBe(2);
      expect((await taskRow(f.task))?.handover).toContain("Read 2 of 2 batches");
      expect(await recordState(f.record)).toBe("read");

      // A third run of the same task (a lease that lapsed) writes nothing twice.
      await asOwner("update task set state = 'queued', wake_at = now() where id = $1", [f.task]);
      await loopTick();
      expect(fake.sent).toHaveLength(3);
      expect(await factsOf(f.record)).toBe(2);
    });

    /** One named run of the task (pnpm engine:read, the exam): the tick takes this task only. */
    const namedTick = (task: string, model?: FakeModel) =>
      tick(deps(model), task, { rounds: false });

    it("review 1: a named run that meets a failure that can pass leaves the record waiting, never failed", async () => {
      const batch = await newBatch();
      const f = await newFile(batch, [TEXT]);
      for (const fail of [
        providerError(529, "Overloaded", "overloaded_error"),
        providerError(429, "Rate limited", "rate_limit_error"),
        Object.assign(new Error("Request timed out."), { name: "APIConnectionTimeoutError" }),
      ]) {
        await asOwner("update task set state = 'queued', wake_at = now() where id = $1", [f.task]);
        fake.fail = fail;
        const end = await namedTick(f.task);
        expect(end).toMatchObject({ kind: "ran", state: "failed", task: f.task });
        expect(await recordState(f.record)).toBe("parsed");
      }
      expect(settledOf(await countsOf(batch))).toBe(false);
      // Asked again by hand once the model is back: read.
      fake.fail = null;
      await asOwner("update task set state = 'queued', wake_at = now() where id = $1", [f.task]);
      expect(await namedTick(f.task)).toMatchObject({ state: "done" });
      expect(await recordState(f.record)).toBe("read");
    });

    it("review 1: a record the Reader failed for good is read again, by the loop or by hand", async () => {
      const batch = await newBatch();
      const byLoop = await newFile(batch, [TEXT]);
      const byHand = await newFile(batch, [TEXT]);
      fake.fail = forGood();
      await namedTick(byLoop.task);
      await namedTick(byHand.task);
      expect(await recordState(byLoop.record)).toBe("failed");
      expect(await recordState(byHand.record)).toBe("failed");
      fake.fail = null;

      // A person asks for the task again: the loop takes it and the file is read.
      await asOwner("update task set state = 'queued', wake_at = now() where id = $1", [
        byLoop.task,
      ]);
      expect(await loopTick()).toMatchObject({ state: "done", task: byLoop.task });
      expect(await recordState(byLoop.record)).toBe("read");
      expect(await factsOf(byLoop.record)).toBe(1);

      // pnpm engine:read makes a new task for the record.
      const again = await data.queueReadTask({
        brainId: brain,
        recordId: byHand.record,
        budgetUsd: "1",
        dryRun: false,
      });
      expect(await namedTick(again)).toMatchObject({ state: "done" });
      expect(await recordState(byHand.record)).toBe("read");
      const counts = await countsOf(batch);
      expect(counts["file:read"]).toBe(2);
      expect(counts["file:failed"] ?? 0).toBe(0);
      expect(settledOf(counts)).toBe(true);
    });

    it("review 6: a parsed record with no text is read to its end, and its drop settles", async () => {
      const batch = await newBatch();
      const f = await newFile(batch, []);
      expect(await loopTick()).toMatchObject({ state: "done", task: f.task });
      expect(await recordState(f.record)).toBe("read");
      expect(settledOf(await countsOf(batch))).toBe(true);
    });

    it("review 1: a record the parser failed (no text) stays failed", async () => {
      const batch = await newBatch();
      const f = await newFile(batch, []);
      await asOwner("update record set state = 'failed' where id = $1", [f.record], true);
      await loopTick();
      expect(await recordState(f.record)).toBe("failed");
    });

    it("review 5: engine:settle-read moves old parsed files whose reading is finished, and only those, once", async () => {
      const batch = await newBatch();
      // Read whole before R2, left parsed: its task is done and its one batch was read.
      const whole = await newFile(batch, [TEXT]);
      expect(await loopTick()).toMatchObject({ state: "done", task: whole.task });
      // Done with no text, left parsed.
      const empty = await newFile(batch, []);
      // Done, but no batch was read ("Read 0 of 1 batches" before R2): it stays parsed.
      const unread = await newFile(batch, [TEXT]);
      for (const f of [whole, empty, unread]) {
        await asOwner("update record set state = 'parsed' where id = $1", [f.record], true);
      }
      await asOwner("update task set state = 'done' where id = any($1::uuid[])", [
        [empty.task, unread.task],
      ]);
      expect(settledOf(await countsOf(batch))).toBe(false);

      const said: string[] = [];
      const run = () =>
        engineSettleRead({ ACCESS_DATABASE_URL: ACCESS_URL }, [], (line) => said.push(line));
      expect(await run()).toBe(0);
      expect(await recordState(whole.record)).toBe("read");
      expect(await recordState(empty.record)).toBe("read");
      expect(await recordState(unread.record)).toBe("parsed");
      expect(said.join("\n")).toMatch(/files moved to read in all/);
      // Twice: nothing more moves.
      expect(await data.settleReadRecords(brain)).toEqual([]);
      said.length = 0;
      expect(await run()).toBe(0);
      expect(await recordState(unread.record)).toBe("parsed");
    });

    it("at scale: a drop of 500 files where 50 fail for good settles and counts them", {
      timeout: 300_000,
    }, async () => {
      const batch = await newBatch();
      const split = new SplitModel(clock);
      split.answer = fake.answer;
      const files: { record: string; task: string; bad: boolean }[] = [];
      for (let i = 0; i < 500; i += 1) {
        const bad = i % 10 === 0;
        const title = bad ? `Örnek bozuk belge ${i}` : `Örnek belge ${i}`;
        files.push({ ...(await newFile(batch, [TEXT], title)), bad });
      }
      expect((await countsOf(batch))["file:parsed"]).toBe(500);
      let ticks = 0;
      const started = Date.now();
      for (;;) {
        const done = await loopTick(split);
        if (done.kind === "idle") break;
        ticks += 1;
        if (ticks > 600) throw new Error("the loop did not come to rest");
      }
      const ms = Date.now() - started;
      expect(ticks).toBe(500);
      const counts = await countsOf(batch);
      expect(counts["file:read"]).toBe(450);
      expect(counts["file:failed"]).toBe(50);
      expect(counts["file:parsed"] ?? 0).toBe(0);
      expect(settledOf(counts)).toBe(true);
      // Each good file's fact once, and nothing from a failed one.
      const facts = await asOwner<{ n: number; files: number }>(
        `select count(*)::int as n, count(distinct record_id)::int as files from claim
            where record_id = any($1::uuid[]) and kind = 'fact'`,
        [files.map((f) => f.record)],
        true,
      );
      expect(facts[0]).toEqual({ n: 450, files: 450 });
      const states = await asOwner<{ state: string; n: number }>(
        "select state, count(*)::int as n from task where id = any($1::uuid[]) group by state order by state",
        [files.map((f) => f.task)],
      );
      expect(states).toEqual([
        { state: "done", n: 450 },
        { state: "failed", n: 50 },
      ]);
      console.log(
        `R2 at scale: 500 Reader tasks, 50 failed for good, in ${ms} ms (${ticks} ticks)`,
      );
    });
  });
}
