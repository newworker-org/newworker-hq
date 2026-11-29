// M2 fix 1: key-mark reads one run only. Made-up "Örnek" data. Each test fails when its rule is
// taken out of latestKnown (src/data/exam.ts).

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createExamData } from "../../src/data/exam.js";
import { nodePool } from "../../src/platform/node.js";
import { ACCESS_URL, asOwner, unique } from "./support.js";

describe("latestKnown reads the newest run only (M2)", () => {
  let pool: ReturnType<typeof nodePool>;
  let brain = "";
  let person = "";
  const q: string[] = [];

  const one = async (sql: string, values: unknown[]) =>
    (await asOwner<{ id: string }>(sql, values, true))[0]?.id as string;
  async function run(startedAt: string) {
    return one(
      "insert into exam_run (brain_id, started_at) values ($1, $2::timestamptz) returning id::text",
      [brain, startedAt],
    );
  }
  async function mark(runId: string, question: string, known: string[] | null, thinking = "") {
    let answer: string | null = null;
    if (known) {
      const task = await one(
        `insert into task (brain_id, worker, kind, trigger, state)
         values ($1, 'answerer', 'ask', 'hand', 'done') returning id::text`,
        [brain],
      );
      answer = await one(
        `insert into answer (brain_id, task_id, question, known, thinking, found, ms_total, sensitivity)
         values ($1, $2, 'Örnek soru', $3::jsonb, $4, true, 1, 2) returning id::text`,
        [brain, task, JSON.stringify(known), thinking],
      );
    }
    await asOwner(
      "insert into exam_mark (brain_id, run_id, question_id, answer_id) values ($1, $2, $3, $4)",
      [brain, runId, question, answer],
      true,
    );
  }

  beforeAll(async () => {
    pool = nodePool(ACCESS_URL, () => {});
    brain = await one(
      "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Şirket') returning id::text",
      [unique("ornek-key")],
    );
    person = await one(
      "insert into person (email, name) values ($1, 'Örnek Kişi') returning id::text",
      [`${unique()}@example.com`],
    );
    for (const n of [1, 2]) {
      q.push(
        await one(
          `insert into exam_question (brain_id, exam, kind, body, true_answer, true_by, asked_as_level, asked_as_sections, sensitivity_stated)
           values ($1, 'system', 'lookup', $2, 'Örnek cevap', $3, 2, '{B}', 2) returning id::text`,
          [brain, `Örnek anahtar sorusu ${n}?`, person],
        ),
      );
    }
    const old = await run("2026-01-01T10:00:00Z");
    await mark(old, q[0] as string, ["Örnek eski 15 dakika"]);
    await mark(old, q[1] as string, ["Örnek eski cevap"]);
    const fresh = await run("2026-01-02T10:00:00Z");
    // The key's form is in Thinking only; Known holds something else.
    await mark(fresh, q[0] as string, ["Örnek yeni cümle"], "Örnek 15 dakika düşünce");
    await mark(fresh, q[1] as string, null);
  });
  afterAll(() => pool?.end());

  it("the newest run wins, and a question with no answer in it has no entry", async () => {
    const got = await createExamData(pool).latestKnown(brain, "system");
    expect(got.run).not.toBeNull();
    expect(got.rows.map((r) => r.body)).toEqual(["Örnek anahtar sorusu 1?"]);
    expect(JSON.stringify(got.rows)).not.toContain("eski");
  });

  it("Known only: Thinking never reaches the marker", async () => {
    const got = await createExamData(pool).latestKnown(brain, "system");
    expect(JSON.stringify(got.rows)).not.toContain("düşünce");
    expect(got.rows[0]?.known).toEqual(["Örnek yeni cümle"]);
  });

  it("cutOfRun counts the questions never asked because of the cap or a closed run (N1)", async () => {
    const r = await run("2026-01-03T10:00:00Z");
    const cut = (n: number, why: string) =>
      asOwner(
        "insert into exam_mark (brain_id, run_id, question_id, code_check) values ($1, $2, $3, $4::jsonb)",
        [brain, r, q[n], JSON.stringify({ task: "not_taken", why, answered: false })],
        true,
      );
    await cut(0, "run cap reached: x");
    await cut(1, "the run was closed");
    expect(await createExamData(pool).cutOfRun(brain, r)).toEqual({
      cut: 2,
      answered: 0,
      total: 2,
    });
  });

  it("an exam with no run gives no run", async () => {
    expect((await createExamData(pool).latestKnown(brain, "team")).run).toBeNull();
  });
});
