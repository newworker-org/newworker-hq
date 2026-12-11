// Task E4b: the whole chain on the real cards. One parsed record gives a Reader task, which gives
// a Checker task, which gives a Matcher task and a Sorter task (job B3). The cards are the files in workers/, written into
// worker_card by the code of "pnpm workers:sync". The model is the fake one, the data "Örnek".
//
// Like loop.ts, this is not a test file of its own: its model calls write steps with a cost, and
// the month's cap is shared. model-sorter.test.ts calls it, last: it makes the real cards of
// "reader", "checker", "matcher" and "sorter" current, and the tests before it use cards of their own.

import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { workersSync } from "../../src/cli/workers-sync.js";
import { createExamData } from "../../src/data/exam.js";
import { createData, type Data } from "../../src/data/index.js";
import { loadExam, runExam, writeMarks } from "../../src/exam/run.js";
import { nodePool } from "../../src/platform/node.js";
import { createHandlers } from "../../src/work/handlers.js";
import { type LoopDeps, tick } from "../../src/work/run.js";
import { answerWithCitations, FakeModel, reply } from "../support/model.js";
import { TestClock } from "../support/platform.js";
import { answererCard, checkedFact, examFile, newBrain, standInAnswerer } from "./exam.js";
import { ACCESS_URL, addPerson, asOwner, unique } from "./support.js";

const RECORD_URL = process.env.RECORD_DATABASE_URL ?? "";

/** Two passages, each naming one company. Both state the same tax number. */
const ONE =
  "Örnek Yapı A.Ş. (vergi no 1234567890) Ankara'da yeni bir depo açtı. Depo martta açıldı.";
const TWO =
  "Örnek Yapı Anonim Şirketi, vergi no 1234567890, yeni bir taşıma sözleşmesi imzaladı. Sözleşme bir yıllık.";

export function chainTests() {
  describe("the chain on the real cards: Reader, Checker, Matcher, Sorter (E4b)", () => {
    let pool: ReturnType<typeof nodePool>;
    let data: Data;
    let deps: LoopDeps;
    const fake = new FakeModel();
    const clock = new TestClock();
    const logs: string[] = [];

    /** The model the routes table names for a job. The test names none itself. */
    const routeOf = async (job: string) =>
      (await asOwner<{ model: string }>("select model from model_route where job = $1", [job]))[0]
        ?.model ?? "";

    beforeAll(async () => {
      if (!RECORD_URL) throw new Error("These tests need RECORD_DATABASE_URL (pnpm with-db).");
      pool = nodePool(ACCESS_URL, () => {});
      data = createData(pool);
      deps = {
        data,
        provider: fake,
        clock,
        log: (l) => logs.push(l),
        handlers: createHandlers(data),
        settleMs: 2_000,
        stepRetryMs: [0, 0],
      };
      await asOwner(
        "insert into budget (scope, usd) values ('month', '1000') on conflict (scope) do update set usd = excluded.usd",
      );
      const said: string[] = [];
      expect(await workersSync({ ACCESS_DATABASE_URL: ACCESS_URL }, (l) => said.push(l))).toBe(0);
    });
    afterAll(() => pool.end());

    it("one parsed record ends as checked facts and a merge on the hard key", async () => {
      const brain =
        (
          await asOwner<{ id: string }>(
            "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Şirket') returning id::text",
            [unique("ornek-chain")],
          )
        )[0]?.id ?? "";
      const record =
        (
          await asOwner<{ id: string }>(
            `insert into record (brain_id, kind, origin, title, state, sensitivity)
             values ($1, 'note', 'typed', 'Örnek belge', 'parsed', 1) returning id::text`,
            [brain],
            true,
          )
        )[0]?.id ?? "";
      let at = 0;
      for (const [page, body] of [ONE, TWO].entries()) {
        await asOwner(
          `insert into passage (record_id, brain_id, page, start_char, end_char, body, sensitivity)
           values ($1, $2, $3, $4, $5, $6, 1)`,
          [record, brain, page + 1, at, at + body.length, body],
          true,
        );
        at += body.length + 2;
      }

      // The record service read the file: its parser task, and the Reader's task it starts,
      // written as it writes them (signed in as hq_record, as hq_ingest).
      const parser =
        (
          await asOwner<{ id: string }>(
            `insert into task (brain_id, worker, kind, trigger, state)
             values ($1, 'parser', 'intake', 'event', 'done') returning id::text`,
            [brain],
          )
        )[0]?.id ?? "";
      const client = new pg.Client({ connectionString: RECORD_URL });
      await client.connect();
      try {
        await client.query("begin");
        await client.query("set local role hq_ingest");
        await client.query("select set_config('hq.brain', $1, true)", [brain]);
        await client.query(
          `insert into task (brain_id, worker, kind, trigger, state, input, parent_id)
           values ($1, 'reader', 'intake', 'event', 'waiting', jsonb_build_object('record_id', $2::text), $3)`,
          [brain, record, parser],
        );
        await client.query("commit");
      } finally {
        await client.end();
      }
      const childOf = async (parent: string) =>
        asOwner<{ id: string; worker: string; state: string; budget_usd: string }>(
          "select id::text, worker, state, budget_usd::text from task where parent_id = $1",
          [parent],
        );
      const [readTask] = await childOf(parser);
      expect(readTask).toMatchObject({ worker: "reader", state: "waiting", budget_usd: "0" });

      // 1. The Reader: the loop gives its task the card's budget, then runs it.
      fake.answer = reply(
        await routeOf("read"),
        { input_tokens: 400, output_tokens: 200 },
        JSON.stringify({
          facts: [
            {
              thing: { name: "Örnek Yapı A.Ş.", kind: "company" },
              statement: "Örnek Yapı A.Ş. Ankara'da yeni bir depo açtı.",
              quote: "Örnek Yapı A.Ş. (vergi no 1234567890) Ankara'da yeni bir depo açtı.",
              section: "B",
              true_from: null,
              date_basis: null,
              key: { kind: "tax_no", value: "1234567890" },
            },
            {
              thing: { name: "Örnek Yapı Anonim Şirketi", kind: "company" },
              statement: "Örnek Yapı Anonim Şirketi yeni bir taşıma sözleşmesi imzaladı.",
              quote:
                "Örnek Yapı Anonim Şirketi, vergi no 1234567890, yeni bir taşıma sözleşmesi imzaladı.",
              section: "B",
              true_from: null,
              date_basis: null,
              key: { kind: "tax_no", value: "1234567890" },
            },
          ],
          gaps: [],
        }),
      );
      const read = await tick(deps, readTask?.id);
      expect(read).toMatchObject({ kind: "ran", state: "done" });
      const facts = await asOwner<{ id: string; trust: string; key_value: string | null }>(
        "select id::text, trust, key_value from claim where record_id = $1 and kind = 'fact' order by created_at, id",
        [record],
        true,
      );
      expect(facts.map((f) => [f.trust, f.key_value])).toEqual([
        ["draft", "1234567890"],
        ["draft", "1234567890"],
      ]);
      // The Reader's follow-ups: the Checker and (since T8-3) the link step, in no set order: take the Checker's.
      const checkTask = (await childOf(readTask?.id ?? "")).find((t) => t.worker === "checker");
      expect(checkTask).toMatchObject({ worker: "checker", state: "queued" });
      expect(Number(checkTask?.budget_usd)).toBeGreaterThan(0);

      // 2. The Checker: both facts hold.
      fake.answer = reply(
        await routeOf("check"),
        { input_tokens: 400, output_tokens: 50 },
        JSON.stringify({ verdicts: facts.map((f) => ({ id: f.id, verdict: "holds" })) }),
      );
      const check = await tick(deps, checkTask?.id);
      expect(check).toMatchObject({ kind: "ran", state: "done" });
      // Two follow-ups start on claims.checked: the Matcher and the Sorter (picked by worker, never by position).
      const followUps = await childOf(checkTask?.id ?? "");
      expect(followUps.map((t) => t.worker).sort()).toEqual(["matcher", "sorter"]);
      const matchTask = followUps.find((t) => t.worker === "matcher");
      const sortTask = followUps.find((t) => t.worker === "sorter");
      // The Matcher calls no model: its card names no job, and its task starts with no money.
      expect(matchTask).toMatchObject({ worker: "matcher", state: "queued", budget_usd: "0" });
      // The Sorter's card names a job, so its task starts with the card's money.
      expect(sortTask).toMatchObject({ worker: "sorter", state: "queued" });
      expect(Number(sortTask?.budget_usd)).toBeGreaterThan(0);
      expect(logs.filter((l) => l.includes("no follow-up"))).toEqual([]);

      // 3. The Matcher: the same tax number merges the two companies alone.
      const sentBefore = fake.sent.length;
      const match = await tick(deps, matchTask?.id);
      expect(match).toMatchObject({ kind: "ran", state: "done" });
      expect(match.kind === "ran" && match.why).toMatch(/^Merged 1,/);
      expect(fake.sent).toHaveLength(sentBefore);
      expect(fake.sent).toHaveLength(2);

      // 3b. The Sorter: both facts are about companies in area B, with no older fact from another record,
      // so no model call is made and both stay live as onaysız.
      const sort = await tick(deps, sortTask?.id);
      expect(sort).toMatchObject({ kind: "ran", state: "done" });
      expect(sort.kind === "ran" && sort.why).toMatch(
        /^Sorted 2 facts in 1 pages: live 2, waiting 0/,
      );
      expect(fake.sent).toHaveLength(2);
      const sorted = await asOwner<{ state: string; trust: string }>(
        "select state, trust from claim where record_id = $1 and kind = 'fact'",
        [record],
        true,
      );
      expect(sorted).toEqual([
        { state: "live", trust: "checked" },
        { state: "live", trust: "checked" },
      ]);

      const after = await asOwner<{ trust: string }>(
        "select trust from claim where record_id = $1 and kind = 'fact'",
        [record],
        true,
      );
      expect(after.map((f) => f.trust)).toEqual(["checked", "checked"]);
      const matches = await asOwner<{ basis: string; state: string }>(
        "select basis, state from thing_match where brain_id = $1",
        [brain],
        true,
      );
      expect(matches).toEqual([{ basis: "hard_key", state: "merged" }]);
      const things = await asOwner<{ name: string; merged: boolean }>(
        "select name, merged_into is not null as merged from thing where brain_id = $1 order by name",
        [brain],
        true,
      );
      expect(things).toEqual([
        { name: "Örnek Yapı A.Ş.", merged: false },
        { name: "Örnek Yapı Anonim Şirketi", merged: true },
      ]);
      const spent = await asOwner<{ spent_usd: string }>(
        "select spent_usd::text from task where id = $1",
        [matchTask?.id],
      );
      expect(spent).toEqual([{ spent_usd: "0" }]);

      // 4. The Answerer: a question about the merged company gets a Known sentence that names
      // one of the checked facts. The fake model picks the ref of the fact it wants from its packet.
      const wanted = "Örnek Yapı A.Ş. Ankara'da yeni bir depo açtı.";
      fake.script = (req) => {
        const text = String(req.messages[0]?.content ?? "");
        const data = () =>
          JSON.parse(text.slice(text.indexOf("<data>") + 6, text.indexOf("</data>")));
        if (text.startsWith("SORT:")) {
          return JSON.stringify({ names: ["Örnek Yapı A.Ş."], words: [], kind: "lookup" });
        }
        throw new Error("a call the Answerer no longer makes");
      };
      answerWithCitations(fake, (results) => [
        {
          text: wanted,
          result: results.findIndex((r) => r.content.some((c) => c.text.includes("Ankara'da"))),
        },
      ]);
      const asked = (
        await data.queueAnswer(
          brain,
          {
            question: "Örnek Yapı A.Ş. ne yaptı?",
            asked_by: null,
            asked_as: { level: 2, sections: ["B"] },
          },
          "0.5",
        )
      ).task;
      const answered = await tick(deps, asked);
      fake.script = null;
      fake.intercept = null;
      expect(answered).toMatchObject({ kind: "ran", state: "done" });
      const answer = await asOwner<{
        found: boolean;
        known: { sentence: string; facts: string[] }[];
      }>("select found, known from answer where task_id = $1", [asked], true);
      expect(answer[0]?.found).toBe(true);
      expect(answer[0]?.known[0]?.sentence).toBe(wanted);
      const named = answer[0]?.known[0]?.facts[0] ?? "";
      const row = await asOwner<{ trust: string; body: string }>(
        "select trust, body from claim where id = $1",
        [named],
        true,
      );
      expect(row).toEqual([{ trust: "checked", body: wanted }]);
    });
    it("an exam of two made-up questions runs, and each gets its marks row (E6)", async () => {
      const exam = createExamData(pool);
      const brain = await newBrain("ornek-chain-exam");
      const email = `${unique("ornek-sinav")}@example.com`;
      await addPerson(data, { email, name: "Örnek Sınav Kişisi" });
      const lines: string[] = [];
      const say = (l: string) => lines.push(l);
      const text = examFile({ lookup: 1, count: 0, across: 0, over_time: 0, refuse: 1 });
      expect(
        await loadExam({ data, exam }, { text, slug: brain.slug, by: email, anyMix: true }, say),
      ).toBe(0);
      const fact = await checkedFact(brain.id, {
        body: "Örnek Yapı A.Ş. Ankara'da depo açtı.",
        from: "2026-03-01",
      });
      const asked = await asOwner<{ id: string; kind: string; body: string }>(
        "select id::text, kind, body from exam_question where brain_id = $1 order by kind",
        [brain.id],
        true,
      );
      const plans = new Map([
        [asked.find((q) => q.kind === "lookup")?.body ?? "", { claims: [fact] }],
      ]);
      await answererCard();
      const out = await runExam(
        { data, exam },
        { ...deps, handlers: { ...deps.handlers, answerer: standInAnswerer(plans) } },
        {
          slug: brain.slug,
          by: email,
          outDir: join(mkdtempSync(join(tmpdir(), "hq-chain-")), "exam"),
          anyMix: true,
        },
        say,
      );
      expect(out.code).toBe(0);
      const marks = await asOwner<{
        kind: string;
        mark: string | null;
        known: string;
        found: boolean;
      }>(
        `select q.kind, m.mark, (m.code_check->>'known') as known, (m.code_check->>'found')::boolean as found
           from exam_mark m join exam_question q on q.id = m.question_id where m.run_id = $1 order by q.kind`,
        [out.runId],
        true,
      );
      expect(marks).toEqual([
        { kind: "lookup", mark: null, known: "1", found: true },
        { kind: "refuse", mark: null, known: "0", found: false },
      ]);
      // And the person's marks go in, from the sheet the run wrote.
      const file = out.sheet ?? "";
      writeFileSync(file, readFileSync(file, "utf8").replace(/mark: ""/g, "mark: right"));
      expect(await writeMarks({ data, exam }, { file, by: email }, say)).toBe(0);
      const done = await asOwner<{ n: string }>(
        "select count(*)::text n from exam_mark where run_id = $1 and mark = 'right' and marked_by is not null",
        [out.runId],
        true,
      );
      expect(done[0]?.n).toBe("2");
    });
  });
}
