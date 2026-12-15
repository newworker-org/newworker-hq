// The engine side of Ask (brief w2b3b-ask-engine): the measure guard, then the four calls POST ask, GET
// answers/:id, GET tasks/:id/steps and GET starters, with the fake model. Like answerer.ts, not a test file of its
// own: its model calls write steps with a cost, and the month's cap is owned by model.test.ts, which calls
// askEngineTests() near its end.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { answerReply, apiError, askReply, startersReply, stepsReply } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createExamData, type ExamData } from "../../src/data/exam.js";
import { createData, type Data } from "../../src/data/index.js";
import { monthWindow } from "../../src/model/index.js";
import { nodePool } from "../../src/platform/node.js";
import type { AskRunner } from "../../src/platform/types.js";
import { askRunnerFromEnv } from "../../src/work/ask-runner.js";
import { ANSWER_SHAPE, ANSWER_SYSTEM, DIRECT_ANSWER } from "../../src/work/cited-answer.js";
import { devSettings } from "../support/platform.js";
import {
  canonical,
  GUARD_ASKER,
  GUARD_QUESTION,
  type GuardRecording,
  guardClock,
  guardMeaning,
  guardModel,
  guardNames,
  guardSetUp,
  maskIds,
  recordExamWay,
  seedGuardBrain,
  stepsOf,
  taskInputs,
} from "./ask-guard-scenario.js";
import { ACCESS_URL, addPerson, asOwner, harness, unique } from "./support.js";

const FIXTURE = join(import.meta.dirname, "..", "fixtures", "ask-guard-775213d.json");

/** The switches added since 775213d. Each is off by default, and the guard holds them off. */
const OFF = (v: unknown) => v === false || v === 0;

/**
 * Switches a judge kept and main switched on. Only a switch that acts on the model's reply, after everything is
 * sent, may stand here: the recording below still has to match request for request with it on.
 * quoteFallback: task A20f, kept by the judge of page 20h (3 Dec 2026).
 * noSayEmpty: task A20j, kept by judge 20m (3 Dec 2026). It reads the reply's first text block in readCited(), after
 * the answer call came back; nothing it does is sent, and its count is not among the steps the guard records.
 * groupProposals: task B5, on since W6. It acts only in the Reader (a hint row after a fact is written) and the Matcher
 * (a proposal); the Ask path the recording holds never reads it, so the recording still matches request for request.
 * batchLaneFromFiles, batchBrains: CA4, the batch door. Only the Reader reads them, and only for a Brain on batchBrains
 * (empty on main: the off switch); the Ask path never reads them.
 */
const KEPT_ON = new Set([
  "quoteFallback",
  "noSayEmpty",
  "groupProposals",
  "batchLaneFromFiles",
  "batchBrains",
]);

/**
 * Switches a judge kept that DO change what is sent. Each names its one known difference, as a change to the
 * recording: the guard then expects exactly that, and still fails on any other change. Never a key that is
 * left out of the comparison.
 * directAnswer: task A20j, kept by judge 20m (3 Dec 2026). The answer call's system text gets DIRECT_ANSWER as one
 * more line after ANSWER_SYSTEM (answerSystem() in cited-answer.ts), in the request sent and in the request counted.
 * answerShape: task A20r, off on main and not judged. If it is ever switched on, its one known difference is the
 * answer call's system text: ANSWER_SHAPE as the line after ANSWER_SYSTEM, in place of DIRECT_ANSWER (or of nothing
 * when directAnswer is off). Its other half, the check of a sentence against a quote in another language, reads the
 * reply after the call and sends nothing. Pins apply in the order written here, so it comes after directAnswer.
 */
const PINNED: Record<string, (rec: GuardRecording) => GuardRecording> = {
  directAnswer: (rec) => {
    let changed = 0;
    const add = (list: unknown[]) =>
      list.map((x) => {
        const r = x as { system?: unknown };
        if (r.system !== ANSWER_SYSTEM) return x;
        changed += 1;
        return { ...r, system: `${ANSWER_SYSTEM}\n${DIRECT_ANSWER}` };
      });
    const out = { ...rec, requests: add(rec.requests), counted: add(rec.counted) };
    // The recording holds one answer call, sent once and counted once: the pin cannot pass by matching nothing.
    if (changed !== 2)
      throw new Error(`directAnswer pin: ${changed} answer calls in the recording, not 2`);
    return out;
  },
  answerShape: (rec) => {
    let changed = 0;
    const was = new Set([ANSWER_SYSTEM, `${ANSWER_SYSTEM}\n${DIRECT_ANSWER}`]);
    const swap = (list: unknown[]) =>
      list.map((x) => {
        const r = x as { system?: unknown };
        if (typeof r.system !== "string" || !was.has(r.system)) return x;
        changed += 1;
        return { ...r, system: `${ANSWER_SYSTEM}\n${ANSWER_SHAPE}` };
      });
    const out = { ...rec, requests: swap(rec.requests), counted: swap(rec.counted) };
    if (changed !== 2)
      throw new Error(`answerShape pin: ${changed} answer calls in the recording, not 2`);
    return out;
  },
};

/**
 * The search setting as the recording holds it: the keys it had at 775213d, equal; every key added since, off
 * (or named in KEPT_ON or PINNED).
 * Answers the setting cut to the recording's keys, the added keys that are not off, and the recording as it
 * must now be: with the known difference of each PINNED switch that is on.
 */
function sameSearch(
  now: Record<string, unknown>,
  then: Record<string, unknown>,
  rec: GuardRecording,
) {
  const cut = Object.fromEntries(Object.keys(then).map((k) => [k, now[k]]));
  const added = Object.entries(now).filter(([k]) => !(k in then));
  const on = new Set(added.filter(([, v]) => !OFF(v)).map(([k]) => k));
  const expected = Object.entries(PINNED)
    .filter(([k]) => on.has(k))
    .reduce((r, [, pin]) => pin(r), rec);
  return {
    cut,
    notOff: added.filter(([k, v]) => !OFF(v) && !KEPT_ON.has(k) && !(k in PINNED)).map(([k]) => k),
    expected,
  };
}

const errorOf = (json: unknown) => apiError.parse(json).error;

export function askEngineTests() {
  describe("Ask: the engine side (w2b3b)", () => {
    let pool: ReturnType<typeof nodePool>;
    let data: Data;
    let exam: ExamData;
    let askerId = "";
    let recording: GuardRecording;

    beforeAll(async () => {
      pool = nodePool(ACCESS_URL, () => {});
      data = createData(pool);
      exam = createExamData(pool);
      ({ askerId } = await guardSetUp(data));
      recording = (JSON.parse(readFileSync(FIXTURE, "utf8")) as { recording: GuardRecording })
        .recording;
    });
    afterAll(() => pool.end());

    /** A runner of the guard's fake model; "runs" holds each start, so a test can wait for the task's end. */
    function guardRunner() {
      const clock = guardClock();
      const fake = guardModel(clock);
      const m = guardMeaning();
      const inner = askRunnerFromEnv(process.env, {
        data,
        provider: fake,
        clock,
        log: () => {},
        meaning: m.meaning,
        settleMs: 2_000,
        stepRetryMs: [0, 0],
      });
      const runs: Promise<unknown>[] = [];
      const asks: AskRunner = {
        start: (id) => {
          const run = inner.start(id);
          runs.push(run);
          return run;
        },
      };
      return {
        fake,
        meaning: m,
        asks,
        runs,
        search: inner.search,
        settle: () => Promise.all(runs),
      };
    }

    /** What the screen sends and reads, as the guard's asker. */
    async function askAs(h: ReturnType<typeof harness>, slug: string, body: unknown) {
      return h.call(`/api/brains/${slug}/ask`, { method: "POST", body });
    }

    describe("the measure guard: a first question takes the exam's path (spec 7a line 16)", () => {
      it("main's exam path still sends exactly what it sent at 775213d", async () => {
        const now = await recordExamWay({ data, exam }, askerId, unique("ornek-guard-exam"));
        const { cut, notOff, expected } = sameSearch(
          now.search as Record<string, unknown>,
          recording.search as Record<string, unknown>,
          recording,
        );
        expect(notOff).toEqual([]);
        expect(canonical({ ...now, search: cut })).toEqual(canonical(expected));
      });

      it("a first Ask turn sends the recorded requests, meaning texts and task input, and nothing else runs", async () => {
        const slug = unique("ornek-guard-ask");
        const brain = await seedGuardBrain(slug);
        const r = guardRunner();
        const h = harness(devSettings(GUARD_ASKER), { asks: r.asks });
        try {
          const res = await askAs(h, slug, { question: GUARD_QUESTION });
          expect(res.status).toBe(202);
          const reply = askReply.parse(res.json);
          expect(reply.turn).toBe(1);
          await r.settle();
          const names = await guardNames(brain.id, askerId);
          const now = maskIds(
            {
              requests: r.fake.sent,
              counted: r.fake.counted,
              meaning: r.meaning.asked,
              taskInputs: await taskInputs(brain.id),
              search: r.search,
              steps: await stepsOf(brain.id),
            },
            names,
          );
          const { cut, notOff, expected } = sameSearch(
            now.search as Record<string, unknown>,
            recording.search as Record<string, unknown>,
            recording,
          );
          expect(notOff).toEqual([]);
          expect(canonical({ ...now, search: cut })).toEqual(canonical(expected));
          // Only the Answerer's task: no Reader, Checker or Matcher task appears for a question.
          const tasks = await asOwner<{ worker: string; kind: string; state: string }>(
            "select worker, kind, state from task where brain_id = $1",
            [brain.id],
          );
          expect(tasks).toEqual([{ worker: "answerer", kind: "ask", state: "done" }]);
          // The answer is a turn, with its sources under it.
          const read = await h.call(`/api/brains/${slug}/answers/${reply.answer_id}`);
          expect(read.status).toBe(200);
          const { answer } = answerReply.parse(read.json);
          expect(answer).toMatchObject({
            state: "ready",
            conversation_id: reply.conversation_id,
            turn: 1,
            question: GUARD_QUESTION,
            asked_by: { id: askerId, name: "Örnek Guard Kişisi" },
            found: true,
          });
          expect(answer.sources).toHaveLength(1);
          expect(answer.sources[0]).toMatchObject({
            n: 1,
            title: "Örnek sözleşme notu",
            kind: "note",
            quote: "Örnek Yapı A.Ş. teminat mektubu tutarı 2.500.000 TL olarak belirlendi.",
          });
          expect(answer.known[0]?.sources).toEqual([1]);
          const stored = await asOwner<{ level: number; sections: string[] }>(
            "select asked_as_level as level, asked_as_sections as sections from answer where id = $1",
            [reply.answer_id],
            true,
          );
          expect(stored[0]).toEqual({
            level: 4,
            sections: ["I", "B", "D", "N", "P", "Y", "H", "F"],
          });

          // A follow-up (turn 2) is stored as a turn, and the Answerer gets the same input as a first question:
          // earlier turns are not sent yet (they wait on the engine line).
          const next = await askAs(h, slug, {
            question: GUARD_QUESTION,
            conversation_id: reply.conversation_id,
          });
          expect(next.status).toBe(202);
          const second = askReply.parse(next.json);
          expect(second).toMatchObject({ conversation_id: reply.conversation_id, turn: 2 });
          await r.settle();
          const inputs = await taskInputs(brain.id);
          expect(inputs).toHaveLength(2);
          expect(inputs[1]).toEqual({ ...(inputs[0] as object), answer_id: second.answer_id });
        } finally {
          await h.end();
        }
      });
    });

    describe("the calls", () => {
      let slug = "";
      let brainId = "";
      let r: ReturnType<typeof guardRunner>;
      let h: ReturnType<typeof harness>;
      let other: ReturnType<typeof harness>;
      let first: ReturnType<typeof askReply.parse>;

      beforeAll(async () => {
        slug = unique("ornek-ask-calls");
        brainId = (await seedGuardBrain(slug)).id;
        r = guardRunner();
        h = harness(devSettings(GUARD_ASKER), { asks: r.asks });
        const email = `${unique("ornek-muhendis")}@example.com`;
        await addPerson(data, { email, name: "Örnek Mühendis", role: "engineer" });
        other = harness(devSettings(email), { asks: r.asks });
        const res = await askAs(h, slug, { question: GUARD_QUESTION });
        first = askReply.parse(res.json);
        await r.settle();
      });
      afterAll(async () => {
        await h.end();
        await other.end();
      });

      it("POST ask refuses an empty question, one over 2,000 characters, and a body that is not one", async () => {
        for (const body of [
          { question: "" },
          { question: "   " },
          { question: "a".repeat(2001) },
          {},
          { question: 5 },
        ]) {
          const res = await askAs(h, slug, body);
          expect(res.status).toBe(400);
          expect(errorOf(res.json)).toBe("bad_request");
        }
        const res = await askAs(h, slug, { question: "Soru?", conversation_id: "yok" });
        expect(res.status).toBe(400);
      });

      it("POST ask: 404 for a Brain that is not there, a conversation of another Brain, or another's conversation (B-S4)", async () => {
        expect((await askAs(h, "ornek-yok-boyle", { question: "Soru?" })).status).toBe(404);
        const elsewhere = await seedGuardBrain(unique("ornek-ask-baska"));
        const theirs = await askAs(h, elsewhere.slug, { question: "Soru?" });
        const conv = askReply.parse(theirs.json).conversation_id;
        await r.settle();
        const wrong = await askAs(h, slug, { question: "Soru?", conversation_id: conv });
        expect(wrong.status).toBe(404);
        const notMine = await askAs(other, slug, {
          question: "Soru?",
          conversation_id: first.conversation_id,
        });
        expect(notMine.status).toBe(404);
        expect(errorOf(notMine.json)).toBe("not_found");
      });

      it("POST ask: 503 model_down with no runner (no model key), and nothing is queued", async () => {
        const off = harness(devSettings(GUARD_ASKER));
        try {
          const before = await asOwner("select 1 from task where brain_id = $1", [brainId]);
          const res = await askAs(off, slug, { question: "Soru?" });
          expect(res.status).toBe(503);
          expect(errorOf(res.json)).toBe("model_down");
          expect(await asOwner("select 1 from task where brain_id = $1", [brainId])).toHaveLength(
            before.length,
          );
        } finally {
          await off.end();
        }
      });

      it("POST ask: 429 budget_reached when the month's cap is spent; a cap reached mid-way ends the task stopped", async () => {
        const before = await asOwner("select 1 from task where brain_id = $1", [brainId]);
        try {
          await asOwner("update budget set usd = 0 where scope = 'month'");
          const res = await askAs(h, slug, { question: "Soru?" });
          expect(res.status).toBe(429);
          expect(errorOf(res.json)).toBe("budget_reached");
          expect(await asOwner("select 1 from task where brain_id = $1", [brainId])).toHaveLength(
            before.length,
          );
          // Room when queued, none when the Answerer calls: the money wrapper stops the task.
          await asOwner("update budget set usd = 1000 where scope = 'month'");
          const held: string[] = [];
          const late = harness(devSettings(GUARD_ASKER), {
            asks: { start: async (id) => held.push(id) },
          });
          try {
            const queued = askReply.parse((await askAs(late, slug, { question: "Soru?" })).json);
            // The cap set to what the runner's month has spent and holds now, as the wrapper counts it:
            // no room for even the smallest call. Steps other test files write only take more room.
            const spent = await data.monthSpend(monthWindow(guardClock().now()));
            await asOwner("update budget set usd = $1 where scope = 'month'", [spent.month]);
            await r.asks.start(queued.task_id);
            const read = answerReply.parse(
              (await h.call(`/api/brains/${slug}/answers/${queued.answer_id}`)).json,
            );
            expect(read.answer.state).toBe("stopped");
            const steps = stepsReply.parse(
              (await h.call(`/api/brains/${slug}/tasks/${queued.task_id}/steps`)).json,
            );
            expect(steps.state).toBe("stopped");
            // The money: the wrapper refused the call (so the loop did take the task), and nothing was spent.
            const refused = await asOwner<{ state: string; cost: string; error: string | null }>(
              "select state, cost_usd::text as cost, error from run_step where task_id = $1 and state = 'skipped'",
              [queued.task_id],
              true,
            );
            expect(refused.length).toBeGreaterThan(0);
            for (const step of refused) {
              expect(step.error ?? "").toMatch(/cap/i);
              expect(Number(step.cost)).toBe(0);
            }
            const money = await asOwner<{ spent: string; held: string; sum: string }>(
              `select spent_usd::text as spent, held_usd::text as held,
                      (select coalesce(sum(cost_usd), 0) from run_step where task_id = t.id)::text as sum
                 from task t where id = $1`,
              [queued.task_id],
              true,
            );
            expect(Number(money[0]?.spent)).toBe(0);
            expect(Number(money[0]?.held)).toBe(0);
            expect(Number(money[0]?.sum)).toBe(0);
            const items = await asOwner<{ kind: string; payload: { why?: string; cap?: string } }>(
              "select kind, payload from queue_item where task_id = $1",
              [queued.task_id],
              true,
            );
            expect(items.length).toBeGreaterThan(0);
            for (const item of items) {
              expect(item.kind).toBe("spend");
              expect(item.payload).toMatchObject({ why: "cap", cap: "month" });
            }
          } finally {
            await late.end();
          }
        } finally {
          await asOwner("update budget set usd = 1000 where scope = 'month'");
        }
      });

      it("POST ask: 429 budget_reached when the open run is full, and nothing is queued", async () => {
        const before = await asOwner("select 1 from task where brain_id = $1", [brainId]);
        const name = unique("ornek-ask-run");
        const opened = await data.startRun({
          name,
          capUsd: "5",
          personId: null,
          lockWaitMs: 5_000,
        });
        if (opened.kind !== "opened") throw new Error("no run");
        try {
          await asOwner(
            "insert into audit (action, object, detail) values ('run.full', $1, '{}')",
            [`run:${name}`],
          );
          const res = await askAs(h, slug, { question: "Soru?" });
          expect(res.status).toBe(429);
          expect(errorOf(res.json)).toBe("budget_reached");
          expect(await asOwner("select 1 from task where brain_id = $1", [brainId])).toHaveLength(
            before.length,
          );
        } finally {
          await data.stopRun({ personId: null, lockWaitMs: 5_000 });
        }
        // With the run closed the same question is taken again.
        const again = await askAs(h, slug, { question: "Soru?" });
        expect(again.status).toBe(202);
        await r.settle();
      });

      it("GET answers/:id: 404 for another's question (B-S4); 404 for an exam answer, a bad id, or another Brain", async () => {
        const res = await other.call(`/api/brains/${slug}/answers/${first.answer_id}`);
        expect(res.status).toBe(404);
        expect(errorOf(res.json)).toBe("not_found");
        expect((await other.call(`/api/brains/${slug}/tasks/${first.task_id}/steps`)).status).toBe(
          404,
        );
        // An answer with no conversation, in this same Brain (as the exam and engine:ask write one), so the
        // 404 can come only from "only turns". Its task is closed, so no other test's loop takes it.
        const exam = await data.queueAnswer(
          brainId,
          {
            question: "Örnek sınav sorusu?",
            asked_by: askerId,
            asked_as: { level: 4, sections: ["B"] },
          },
          "0.5",
        );
        await asOwner("update task set state = 'done' where id = $1", [exam.task]);
        const examAnswer = [{ id: exam.answer, task_id: exam.task }];
        const sameBrain = await asOwner<{ brain_id: string }>(
          "select brain_id::text from answer where id = $1",
          [exam.answer],
          true,
        );
        expect(sameBrain[0]?.brain_id).toBe(brainId);
        const id = examAnswer[0]?.id ?? "";
        expect((await h.call(`/api/brains/${slug}/answers/${id}`)).status).toBe(404);
        expect((await h.call(`/api/brains/${slug}/answers/nope`)).status).toBe(404);
        const elsewhere = await seedGuardBrain(unique("ornek-ask-baska"));
        expect(
          (await h.call(`/api/brains/${elsewhere.slug}/answers/${first.answer_id}`)).status,
        ).toBe(404);
        // The exam's task is not a turn's: its steps are not there either.
        expect(
          (await h.call(`/api/brains/${slug}/tasks/${examAnswer[0]?.task_id ?? ""}/steps`)).status,
        ).toBe(404);
      });

      it("GET tasks/:id/steps: the steps after n, oldest first; 400 for a bad n; 404 for a task not in this Brain", async () => {
        const all = stepsReply.parse(
          (await h.call(`/api/brains/${slug}/tasks/${first.task_id}/steps`)).json,
        );
        expect(all.state).toBe("done");
        expect(all.steps.map((s) => s.n)).toEqual(all.steps.map((_, i) => i + 1));
        expect(all.steps.some((s) => s.verb === "asked")).toBe(true);
        const later = stepsReply.parse(
          (await h.call(`/api/brains/${slug}/tasks/${first.task_id}/steps?after=3`)).json,
        );
        expect(later.steps.map((s) => s.n)).toEqual(all.steps.slice(3).map((s) => s.n));
        for (const q of [
          "after=-1",
          "after=x",
          "after=1&after=2",
          "after=",
          "after=1e2",
          "after=0x10",
          "after=1.5",
        ]) {
          expect(
            (await h.call(`/api/brains/${slug}/tasks/${first.task_id}/steps?${q}`)).status,
          ).toBe(400);
        }
        expect(
          (await h.call(`/api/brains/${slug}/tasks/00000000-0000-4000-8000-000000000000/steps`))
            .status,
        ).toBe(404);
        const elsewhere = await seedGuardBrain(unique("ornek-ask-baska"));
        expect(
          (await h.call(`/api/brains/${elsewhere.slug}/tasks/${first.task_id}/steps`)).status,
        ).toBe(404);
      });

      it("GET starters: made by code from the Brain, no model call; an empty Brain says so", async () => {
        const calls = r.fake.sent.length;
        const res = await h.call(`/api/brains/${slug}/starters`);
        expect(res.status).toBe(200);
        const { starters, empty } = startersReply.parse(res.json);
        expect(empty).toBe(false);
        expect(starters.map((s) => s.from)).toEqual(["most_used", "newest_source", "most_checked"]);
        expect(starters.map((s) => s.text)).toEqual([
          "Örnek Yapı A.Ş. için son durum ne?",
          "Örnek sözleşme notu ne anlatıyor?",
          "Örnek Yapı A.Ş. hakkında ne biliyoruz?",
        ]);
        expect(r.fake.sent.length).toBe(calls);
        const bare = unique("ornek-bos");
        await asOwner(
          "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Boş') returning id",
          [bare],
        );
        expect(startersReply.parse((await h.call(`/api/brains/${bare}/starters`)).json)).toEqual({
          starters: [],
          empty: true,
        });
        expect((await h.call("/api/brains/ornek-yok-boyle/starters")).status).toBe(404);
      });
    });
  });
}
