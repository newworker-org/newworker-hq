// Task A3: a tap on a question back makes a new turn, behind the switch tap_next_turn (config/ask.yaml), off.
// Like ask-engine.ts, not a test file of its own: its turns run the Answerer with the fake model, and the month's cap is
// owned by model.test.ts, which calls tapTurnTests() right after askEngineTests().
// A question back is made by hand here (rows written as the owner): nothing in src writes one yet.

import { apiError, pickReply } from "@hq/contracts";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createData, type Data } from "../../src/data/index.js";
import { nodePool } from "../../src/platform/node.js";
import type { AskRunner } from "../../src/platform/types.js";
import { askRunner } from "../../src/work/ask-runner.js";
import { type LoopDeps, tick } from "../../src/work/run.js";
import { readSearchConfig } from "../../src/work/search-config.js";
import { type TapDeps, tapRound, tapRoundInTick } from "../../src/work/tap-round.js";
import { devSettings } from "../support/platform.js";
import {
  GUARD_ASKER,
  GUARD_QUESTION,
  guardClock,
  guardMeaning,
  guardModel,
  guardSetUp,
  seedGuardBrain,
} from "./ask-guard-scenario.js";
import { ACCESS_URL, asOwner, harness, OWNER_URL, unique } from "./support.js";

const errorOf = (json: unknown) => apiError.parse(json).error;

export function tapTurnTests() {
  describe("Ask: a tap makes a new turn (A3)", () => {
    let pool: ReturnType<typeof nodePool>;
    let data: Data;
    let askerId = "";

    beforeAll(async () => {
      pool = nodePool(ACCESS_URL, () => {});
      data = createData(pool);
      const rows = await asOwner<{ id: string }>("select id::text from person where email = $1", [
        GUARD_ASKER,
      ]);
      // Run alone, the engine tests' set-up has not run: do it here (the cards, the month's money, the asker).
      askerId = rows[0]?.id ?? (await guardSetUp(data)).askerId;
      expect(askerId).not.toBe("");
    });
    afterAll(() => pool.end());

    /** A Brain with a conversation of one turn that asks back with "hepsi" and two choices. */
    async function backMadeByHand() {
      const slug = unique("ornek-tap");
      const brain = await seedGuardBrain(slug);
      const conv = (
        await asOwner<{ id: string }>(
          "insert into conversation (brain_id, started_by) values ($1, $2) returning id::text",
          [brain.id, askerId],
          true,
        )
      )[0]?.id as string;
      const task = (
        await asOwner<{ id: string }>(
          `insert into task (brain_id, worker, kind, trigger, state, asked_by)
           values ($1, 'answerer', 'ask', 'hand', 'done', $2) returning id::text`,
          [brain.id, askerId],
        )
      )[0]?.id as string;
      const answer = (
        await asOwner<{ id: string }>(
          `insert into answer (brain_id, task_id, question, asked_by, found, sensitivity, conversation_id, turn,
                               ask_back, known, asked_as_level, asked_as_sections)
           values ($1, $2, $3, $4, true, 2, $5, 1, 'Hangi şirket?', '[]'::jsonb, 4, array['A','B']) returning id::text`,
          [brain.id, task, GUARD_QUESTION, askerId, conv],
          true,
        )
      )[0]?.id as string;
      await asOwner(
        "insert into ask_back_choice (brain_id, answer_id, n, label, thing_id) values ($1, $2, 0, 'hepsi', null)",
        [brain.id, answer],
        true,
      );
      for (const n of [1, 2]) {
        const thing = (
          await asOwner<{ id: string }>(
            "insert into thing (brain_id, kind, name, section_code) values ($1, 'org', $2, 'B') returning id::text",
            [brain.id, `Örnek Şirket ${n}`],
            true,
          )
        )[0]?.id as string;
        await asOwner(
          "insert into ask_back_choice (brain_id, answer_id, n, label, thing_id) values ($1, $2, $3, $4, $5)",
          [brain.id, answer, n, `Örnek Şirket ${n}`, thing],
          true,
        );
      }
      return { slug, brainId: brain.id, conv, answer };
    }

    const turnsOf = (conv: string) =>
      asOwner<{
        id: string;
        turn: number;
        question: string;
        ask_back: string | null;
        task_id: string;
      }>(
        "select id::text, turn, question, ask_back, task_id::text from answer where conversation_id = $1 order by turn",
        [conv],
        true,
      );

    /** A runner of the fake model. With "on", the tap's runner exists; the runs are kept so a test can wait for them. */
    function runner(on: boolean) {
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
        tapNextTurn: on,
      });
      const runs: Promise<unknown>[] = [];
      const asks: AskRunner = {
        start: (id) => {
          const run = inner.start(id);
          runs.push(run);
          return run;
        },
        ...(inner.tapped
          ? {
              tapped: (brain: string, answer: string) => {
                const run = (inner.tapped as NonNullable<AskRunner["tapped"]>)(brain, answer);
                runs.push(run);
                return run;
              },
            }
          : {}),
      };
      return { asks, settle: () => Promise.all(runs), fake, clock, meaning: m };
    }

    const pick = (h: ReturnType<typeof harness>, slug: string, answer: string, n: number) =>
      h.call(`/api/brains/${slug}/answers/${answer}/pick`, { method: "POST", body: { n } });

    it("switch off: a tap only stores; no turn is added, no task is queued, and the runner has no tap call", async () => {
      const made = await backMadeByHand();
      const r = runner(false);
      expect(r.asks.tapped).toBeUndefined();
      const h = harness(devSettings(GUARD_ASKER), { asks: r.asks });
      const reply = await pick(h, made.slug, made.answer, 2);
      expect(reply.status, JSON.stringify(reply.json)).toBe(200);
      expect(pickReply.parse(reply.json).ask_back.picked).toBe(2);
      await r.settle();
      expect((await turnsOf(made.conv)).map((t) => t.turn)).toEqual([1]);
      const tasks = await asOwner<{ n: number }>(
        "select count(*)::int as n from task where brain_id = $1",
        [made.brainId],
      );
      expect(tasks[0]?.n).toBe(1);
    });

    it("switch off: the round and a tick send no query at all", async () => {
      const calls: string[] = [];
      const spy = new Proxy(data, {
        get: (target, key) => {
          calls.push(String(key));
          return (target as unknown as Record<string, unknown>)[key as string];
        },
      });
      expect(await tapRound({ data: spy, log: () => {}, tapNextTurn: false })).toEqual([]);
      expect(await tapRound({ data: spy, log: () => {} })).toEqual([]);
      // The tick's way in, with the switch off and with it left out.
      expect(await tapRoundInTick({ data: spy, log: () => {}, tapNextTurn: false }, 0)).toEqual([]);
      expect(await tapRoundInTick({ data: spy, log: () => {} }, 0)).toEqual([]);
      expect(calls).toEqual([]);
    });

    it("switch on: a tap adds exactly one next turn with the exam's task input; a second tap is 409", async () => {
      const made = await backMadeByHand();
      const r = runner(true);
      const h = harness(devSettings(GUARD_ASKER), { asks: r.asks });
      const reply = await pick(h, made.slug, made.answer, 2);
      expect(reply.status, JSON.stringify(reply.json)).toBe(200);
      await r.settle();
      const turns = await turnsOf(made.conv);
      expect(turns.map((t) => t.turn)).toEqual([1, 2]);
      expect(turns[1]?.question).toBe(GUARD_QUESTION);
      expect(turns[1]?.ask_back).toBeNull();
      const task = await asOwner<{
        worker: string;
        kind: string;
        state: string;
        input: Record<string, unknown>;
      }>("select worker, kind, state, input from task where id = $1", [turns[1]?.task_id]);
      expect(task[0]).toMatchObject({ worker: "answerer", kind: "ask", state: "done" });
      expect(Object.keys(task[0]?.input ?? {}).sort()).toEqual([
        "answer_id",
        "asked_as",
        "asked_by",
      ]);
      expect(task[0]?.input).toMatchObject({
        answer_id: turns[1]?.id,
        asked_by: askerId,
        asked_as: { level: 4, sections: ["A", "B"] },
      });
      const again = await pick(h, made.slug, made.answer, 1);
      expect(again.status).toBe(409);
      expect(errorOf(again.json)).toBe("already_tapped");
      await r.settle();
      expect((await turnsOf(made.conv)).map((t) => t.turn)).toEqual([1, 2]);
      // One question back for the conversation: the new turn is no question back, so a round finds nothing more.
      expect(
        await tapRound(
          { data, log: () => {}, tapNextTurn: true },
          { brainId: made.brainId, answerId: made.answer },
        ),
      ).toEqual([]);
    });

    it("switch on: hepsi (0) is a choice and adds a turn too", async () => {
      const made = await backMadeByHand();
      const r = runner(true);
      const h = harness(devSettings(GUARD_ASKER), { asks: r.asks });
      expect((await pick(h, made.slug, made.answer, 0)).status).toBe(200);
      await r.settle();
      expect((await turnsOf(made.conv)).map((t) => t.turn)).toEqual([1, 2]);
    });

    it("the exam's tick with a named task never runs the round; a tick with none does", async () => {
      const made = await backMadeByHand();
      await asOwner(
        "update answer set ask_back_pick = 1, ask_back_picked_at = now() where id = $1",
        [made.answer],
        true,
      );
      const clock = guardClock();
      const deps: LoopDeps = {
        data,
        provider: guardModel(clock),
        clock,
        log: () => {},
        handlers: {},
        tapNextTurn: true,
      };
      // A task id, not an answer id: the turn's own task, so the tick takes this task and skips the round.
      const first = (await turnsOf(made.conv))[0];
      await tick(deps, first?.task_id ?? "");
      expect((await turnsOf(made.conv)).map((t) => t.turn)).toEqual([1]);
      await tick(deps);
      expect((await turnsOf(made.conv)).map((t) => t.turn)).toEqual([1, 2]);
    });

    it("a round and a typed question at the same moment: one turn 2, and the typed question is 202", async () => {
      const made = await backMadeByHand();
      await asOwner(
        "update answer set ask_back_pick = 1, ask_back_picked_at = now() where id = $1",
        [made.answer],
        true,
      );
      const r = runner(true);
      const h = harness(devSettings(GUARD_ASKER), { asks: r.asks });
      const [typed, added] = await Promise.all([
        h.call(`/api/brains/${made.slug}/ask`, {
          method: "POST",
          body: { question: "Örnek yeni soru", conversation_id: made.conv },
        }),
        tapRound(
          { data, log: () => {}, tapNextTurn: true },
          { brainId: made.brainId, answerId: made.answer },
        ),
      ]);
      expect(typed.status, JSON.stringify(typed.json)).toBe(202);
      await r.settle();
      const turns = (await turnsOf(made.conv)).map((t) => t.turn);
      // Typed first: the round sees a newer turn and adds none. Round first: the typed turn is 3.
      expect(turns).toEqual(added.length === 1 ? [1, 2, 3] : [1, 2]);
    });

    it("a write holding the newest turn's row (a keep mark) does not make the round miss the tap", async () => {
      const made = await backMadeByHand();
      await asOwner(
        "update answer set ask_back_pick = 1, ask_back_picked_at = now() where id = $1",
        [made.answer],
        true,
      );
      const holder = new pg.Client({ connectionString: OWNER_URL });
      await holder.connect();
      try {
        await holder.query("begin");
        await holder.query("set local hq.all_brains = 'on'");
        await holder.query("select 1 from answer where id = $1 for update", [made.answer]);
        const round = tapRound(
          { data, log: () => {}, tapNextTurn: true },
          { brainId: made.brainId, answerId: made.answer },
        );
        await new Promise((done) => setTimeout(done, 300));
        await holder.query("commit");
        const added = await round;
        expect(added).toHaveLength(1);
        expect((await turnsOf(made.conv)).map((t) => t.turn)).toEqual([1, 2]);
      } finally {
        await holder.end();
      }
    });

    it("a clash on the turn number: tried once more, then left for the next round", async () => {
      const clash = () =>
        Object.assign(new Error("duplicate key"), { code: "23505", constraint: "answer_turn" });
      const logs: string[] = [];
      const make = (failures: number) => {
        let calls = 0;
        const stub = {
          currentCard: data.currentCard,
          brainsForDrift: async () => [{ id: "b", slug: "b" }],
          tappedConversations: async () => ["c"],
          addTappedTurn: async () => {
            calls += 1;
            if (calls <= failures) throw clash();
            return { kind: "added" as const, task_id: "t", answer_id: "a", turn: 2 };
          },
        } as unknown as TapDeps["data"];
        return { stub, calls: () => calls };
      };
      const once = make(1);
      const added = await tapRound({
        data: once.stub,
        log: (l) => logs.push(l),
        tapNextTurn: true,
      });
      expect(added).toHaveLength(1);
      expect(once.calls()).toBe(2);
      const twice = make(5);
      const none = await tapRound({
        data: twice.stub,
        log: (l) => logs.push(l),
        tapNextTurn: true,
      });
      expect(none).toEqual([]);
      expect(twice.calls()).toBe(2);
      expect(logs.some((l) => l.includes("the next round looks again"))).toBe(true);
    });
  });
}
