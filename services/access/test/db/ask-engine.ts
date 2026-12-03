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
import { nodePool } from "../../src/platform/node.js";
import type { AskRunner } from "../../src/platform/types.js";
import { askRunner } from "../../src/work/ask-runner.js";
import { readSearchConfig } from "../../src/work/search-config.js";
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
 * The search setting as the recording holds it: the keys it had at 775213d, equal; every key added since, off.
 * Answers the setting cut to the recording's keys, and the added keys that are not off.
 */
function sameSearch(now: Record<string, unknown>, then: Record<string, unknown>) {
  const cut = Object.fromEntries(Object.keys(then).map((k) => [k, now[k]]));
  const added = Object.entries(now).filter(([k]) => !(k in then));
  return { cut, notOff: added.filter(([, v]) => !OFF(v)).map(([k]) => k) };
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
      const inner = askRunner({
        data,
        provider: fake,
        clock,
        log: () => {},
        meaning: m.meaning,
        search: readSearchConfig(),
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
      return { fake, meaning: m, asks, runs, settle: () => Promise.all(runs) };
    }

    /** What the screen sends and reads, as the guard's asker. */
    async function askAs(h: ReturnType<typeof harness>, slug: string, body: unknown) {
      return h.call(`/api/brains/${slug}/ask`, { method: "POST", body });
    }

    describe("the measure guard: a first question takes the exam's path (spec 7a line 16)", () => {
      it("main's exam path still sends exactly what it sent at 775213d", async () => {
        const now = await recordExamWay({ data, exam }, askerId, unique("ornek-guard-exam"));
        const { cut, notOff } = sameSearch(
          now.search as Record<string, unknown>,
          recording.search as Record<string, unknown>,
        );
        expect(notOff).toEqual([]);
        expect(canonical({ ...now, search: cut })).toEqual(canonical(recording));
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
              search: readSearchConfig(),
              steps: await stepsOf(brain.id),
            },
            names,
          );
          const { cut, notOff } = sameSearch(
            now.search as Record<string, unknown>,
            recording.search as Record<string, unknown>,
          );
          expect(notOff).toEqual([]);
          expect(canonical({ ...now, search: cut })).toEqual(canonical(recording));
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
          expect(stored[0]).toEqual({ level: 4, sections: ["I", "B", "P", "D", "H", "F"] });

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
  });
}
