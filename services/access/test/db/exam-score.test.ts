// C1: what the scoreboard reads of a run. Made-up "Örnek" data. Each test fails when its rule is
// taken out of src/data/exam-score.ts.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createExamData } from "../../src/data/exam.js";
import { nodePool } from "../../src/platform/node.js";
import { ACCESS_URL, asOwner, unique } from "./support.js";

describe("scoredAnswers and passagesWithFile (C1)", () => {
  let pool: ReturnType<typeof nodePool>;
  let brain = "";
  let other = "";
  let run = "";
  let passage = "";
  let foreign = "";
  const one = async (sql: string, values: unknown[]) =>
    (await asOwner<{ id: string }>(sql, values, true))[0]?.id as string;

  beforeAll(async () => {
    pool = nodePool(ACCESS_URL, () => {});
    brain = await one(
      "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Şirket') returning id::text",
      [unique("ornek-score")],
    );
    other = await one(
      "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Başka') returning id::text",
      [unique("ornek-other")],
    );
    const person = await one(
      "insert into person (email, name) values ($1, 'Örnek Kişi') returning id::text",
      [`${unique()}@example.com`],
    );
    const record = async (b: string, file: string) =>
      one(
        `insert into record (brain_id, kind, origin, title, state, sensitivity, meta)
         values ($1, 'note', 'typed', 'Örnek belge', 'parsed', 1, $2::jsonb) returning id::text`,
        [b, JSON.stringify({ file_name: file })],
      );
    const rec = await record(brain, "ornek-a.md");
    passage = await one(
      `insert into passage (record_id, brain_id, page, start_char, end_char, body, sensitivity)
       values ($1, $2, 1, 0, 20, 'Örnek A.Ş. kuruldu.', 1) returning id::text`,
      [rec, brain],
    );
    const rec2 = await record(other, "ornek-z.md");
    foreign = await one(
      `insert into passage (record_id, brain_id, page, start_char, end_char, body, sensitivity)
       values ($1, $2, 1, 0, 20, 'Başka Brain sözü.', 1) returning id::text`,
      [rec2, other],
    );
    const q = await one(
      `insert into exam_question (brain_id, exam, kind, body, true_answer, true_by, asked_as_level, asked_as_sections, sensitivity_stated)
       values ($1, 'system', 'lookup', 'Örnek soru?', 'Örnek cevap', $2, 2, '{B}', 2) returning id::text`,
      [brain, person],
    );
    run = await one(
      "insert into exam_run (brain_id, started_at) values ($1, now()) returning id::text",
      [brain],
    );
    const task = await one(
      `insert into task (brain_id, worker, kind, trigger, state)
       values ($1, 'answerer', 'ask', 'hand', 'done') returning id::text`,
      [brain],
    );
    const step = (
      n: number,
      kind: string,
      verb: string,
      target: string,
      error: string | null,
      cost: string,
      message: unknown = null,
    ) =>
      asOwner(
        `insert into run_step (task_id, n, brain_id, worker, kind, verb, target, error, cost_usd, message)
         values ($1, $2, $3, 'answerer', $4, $5, $6, $7, $8, $9::jsonb)`,
        [
          task,
          n,
          brain,
          kind,
          verb,
          target,
          error,
          cost,
          message === null ? null : JSON.stringify(message),
        ],
        true,
      );
    // an older step, and one with the ids in error (the old guess): neither is the shape
    await step(1, "note", "sent", "passages", "00000000-0000-4000-8000-000000000001", "0", {
      passages: ["00000000-0000-4000-8000-000000000001"],
    });
    await step(2, "note", "sent", "passages", null, "0", { passages: [passage, foreign] });
    await step(3, "model", "call", "answer", null, "0.25");
    await step(4, "model", "call", "check", null, "0.0125");
    const answer = await one(
      `insert into answer (brain_id, task_id, question, known, found, ms_total, sensitivity)
       values ($1, $2, 'Örnek soru', '[]'::jsonb, false, 3400, 2) returning id::text`,
      [brain, task],
    );
    await asOwner(
      "insert into exam_mark (brain_id, run_id, question_id, answer_id) values ($1, $2, $3, $4)",
      [brain, run, q, answer],
      true,
    );
  });
  afterAll(() => pool?.end());

  it("gives time, the sum of the task's step costs, and the ids in the message of the latest sent step", async () => {
    const got = await createExamData(pool).scoredAnswers(brain, run, "system");
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ body: "Örnek soru?", ms: 3400 });
    expect(got[0]?.cost).toBeCloseTo(0.2625);
    expect(got[0]?.sentIds).toEqual([passage, foreign]);
  });

  it("a passage of another Brain is not read even when its id is named", async () => {
    const got = await createExamData(pool).passagesWithFile(brain, [passage, foreign]);
    expect(got).toEqual([{ id: passage, file: "ornek-a.md", body: "Örnek A.Ş. kuruldu." }]);
  });

  it("no ids, no read", async () => {
    expect(await createExamData(pool).passagesWithFile(brain, [])).toEqual([]);
  });
});
