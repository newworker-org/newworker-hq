// H1b: the money wrapper masks checked identifiers (src/model/mask.ts) in every request, puts
// them back in the reply, and holds back a search that holds one. With the fake provider, which
// keeps what it was sent. Örnek data only; every value is from eval/pii/samples.ornek.json.
//
// Like search.ts this is not a test file of its own: the money tests own the month's cap and
// the job routes, so model.test.ts calls maskTests() and these run one after the other.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createData, type Data } from "../../src/data/index.js";
import { createModel } from "../../src/model/index.js";
import type { ModelReply } from "../../src/model/provider.js";
import { nodePool } from "../../src/platform/node.js";
import { readWebSearchConfig, toolPricesOf } from "../../src/search/config.js";
import { createSearcher } from "../../src/search/index.js";
import {
  type Citation,
  citedQuote,
  searchResultBlock,
  sendPassages,
} from "../../src/work/passages.js";
import { FakeModel, fakeCards, reply } from "../support/model.js";
import { TestClock } from "../support/platform.js";
import { ACCESS_URL, asOwner, unique } from "./support.js";

const MODEL = "ornek-model-mask";
const JOB = "coordinate" as const;
const WORKER = "ornek-masker";
const IBAN = "TR140000000123456789012345";
const TC = "10000000146";
const EMAIL = "ali.veli@ornek.example";
const CARD = "4111111111111111";
const PHONE = "0528 123 45 67";

const REPO = join(import.meta.dirname, "..", "..", "..", "..");

export function maskTests() {
  describe("masking checked identifiers (H1b)", () => {
    let pool: ReturnType<typeof nodePool>;
    let data: Data;
    let fake: FakeModel;
    const clock = new TestClock();
    let brain: string;
    let logs: string[];

    const owner = <R extends Record<string, unknown> = Record<string, unknown>>(
      sql: string,
      values: unknown[] = [],
    ) => asOwner<R>(sql, values, true);

    const newTask = () =>
      data.startTask({
        brainId: brain,
        worker: WORKER,
        kind: "research",
        trigger: "hand",
        askedBy: null,
        budgetUsd: "5",
        dryRun: false,
      });
    const model = (keepMessages = false) =>
      createModel({
        data,
        provider: fake,
        cards: fakeCards({ [WORKER]: { keepMessages } }),
        clock,
        log: (l) => logs.push(l),
        toolPrices: toolPricesOf(readWebSearchConfig()),
      });
    const askOf = (taskId: string, content: string, more: Record<string, unknown> = {}) => ({
      job: JOB,
      task: { id: taskId, brainId: brain, worker: WORKER },
      target: "https://ornek.example.com/belge",
      messages: [{ role: "user" as const, content }],
      maxTokens: 10,
      ...more,
    });
    const stepsOf = (taskId: string) =>
      owner<{
        kind: string;
        verb: string;
        state: string;
        target: string | null;
        cost_usd: string;
        error: string | null;
        reason: string | null;
        message: unknown;
      }>(
        "select kind, verb, state, target, cost_usd::text, error, reason, message from run_step where task_id = $1 order by n",
        [taskId],
      );
    const held = async (taskId: string) =>
      (
        await owner<{ held_usd: string }>("select held_usd::text from task where id = $1", [taskId])
      )[0]?.held_usd;

    beforeAll(async () => {
      pool = nodePool(ACCESS_URL, () => {});
      data = createData(pool);
      brain = (
        await owner<{ id: string }>(
          "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Şirket') returning id",
          [unique("ornek-mask")],
        )
      )[0]?.id as string;
      await owner(
        "insert into model_route (job, model) values ($1, $2) on conflict (job) do update set model = excluded.model",
        [JOB, MODEL],
      );
      await owner(
        `insert into model_price (model, valid_from, source, usd_in, usd_out)
         values ($1, '2026-11-01', 'https://ornek.example.com/prices', 1, 1)`,
        [MODEL],
      );
      await owner(
        "insert into budget (scope, usd) values ('month', '1000') on conflict (scope) do update set usd = excluded.usd",
      );
    });
    afterAll(() => pool.end());
    beforeEach(() => {
      fake = new FakeModel(clock);
      logs = [];
    });

    const passage = `Örnek Ali: IBAN ${IBAN}, T.C. ${TC}, e-posta ${EMAIL}, kart ${CARD}.`;

    it("sends none of the four values, in the request or in the token count", async () => {
      const taskId = await newTask();
      const answer = await model().ask(askOf(taskId, passage));
      expect(answer.ok).toBe(true);
      expect(fake.sent).toHaveLength(1);
      expect(fake.counted).toHaveLength(1);
      for (const seen of [fake.sent[0], fake.counted[0]]) {
        const json = JSON.stringify(seen);
        for (const value of [IBAN, TC, EMAIL, CARD]) expect(json).not.toContain(value);
        for (const p of ["[[iban-1]]", "[[tc_kimlik-1]]", "[[email-1]]", "[[card-1]]"]) {
          expect(json).toContain(p);
        }
      }
    });

    it("masks a system prompt and a tool result turn too", async () => {
      const taskId = await newTask();
      await model().ask(
        askOf(taskId, "Örnek.", {
          system: `Bağlam: ${passage}`,
          messages: [
            { role: "user", content: "Örnek." },
            {
              role: "assistant",
              content: [{ type: "tool_use", id: "t1", name: "x", input: { a: PHONE } }],
            },
            {
              role: "user",
              content: [{ type: "tool_result", tool_use_id: "t1", content: `Ara ${PHONE}` }],
            },
          ],
          tools: [{ name: "x", description: "Örnek", input_schema: { type: "object" } }],
        }),
      );
      const json = JSON.stringify([fake.sent[0], fake.counted[0]]);
      for (const value of [IBAN, TC, EMAIL, CARD, PHONE]) expect(json).not.toContain(value);
    });

    it("puts the placeholders back in the reply, in text and in a tool call's input", async () => {
      const taskId = await newTask();
      const made: ModelReply = reply(
        MODEL,
        {},
        "Hesap [[iban-1]] ve [[email-1]]; [[phone-3]] kalır.",
      );
      made.content.push({
        type: "tool_use",
        id: "u1",
        name: "yaz",
        input: { kart: "[[card-1]]", list: ["[[tc_kimlik-1]]"] },
        caller: { type: "direct" },
      } as never);
      fake.answer = made;
      const answer = await model().ask(
        askOf(taskId, passage, {
          tools: [{ name: "yaz", description: "Örnek", input_schema: { type: "object" } }],
        }),
      );
      expect(answer.ok).toBe(true);
      if (!answer.ok) return;
      expect(answer.message.content[0]).toMatchObject({
        text: `Hesap ${IBAN} ve ${EMAIL}; [[phone-3]] kalır.`,
      });
      expect(answer.message.content[1]).toMatchObject({ input: { kart: CARD, list: [TC] } });
    });

    it("keeps no value in the step's message: the masked request and the reply as it came", async () => {
      const taskId = await newTask();
      fake.answer = reply(MODEL, {}, "Mail [[email-1]].");
      const answer = await model(true).ask(askOf(taskId, passage));
      expect(answer.ok).toBe(true);
      const steps = await stepsOf(taskId);
      const json = JSON.stringify(steps[0]?.message);
      for (const value of [IBAN, TC, EMAIL, CARD]) expect(json).not.toContain(value);
      expect(json).toContain("[[iban-1]]");
      expect(json).toContain("Mail [[email-1]].");
      if (answer.ok) expect(answer.message.content[0]).toMatchObject({ text: `Mail ${EMAIL}.` });
    });

    it("does not send a call with more than 9999 values of a kind, and holds nothing", async () => {
      const taskId = await newTask();
      const before = await held(taskId);
      const many = Array.from({ length: 10_000 }, (_, i) => `a${i}@ornek.example`).join(" ");
      const answer = await model(true).ask(askOf(taskId, many));
      expect(answer).toMatchObject({ ok: false, why: "held_back" });
      expect(fake.sent).toHaveLength(0);
      expect(fake.counted).toHaveLength(0);
      const steps = await stepsOf(taskId);
      expect(steps).toHaveLength(1);
      expect(steps[0]).toMatchObject({
        kind: "note",
        verb: "skipped",
        state: "skipped",
        cost_usd: "0",
        reason: "held_back",
        error: "held back: too many personal values in one call",
        message: null,
      });
      expect(await held(taskId)).toBe(before);
      const row = (
        await owner<{ state: string }>("select state from task where id = $1", [taskId])
      )[0];
      expect(row?.state).toBe("running");
      const queue = await owner("select 1 from queue_item where task_id = $1", [taskId]);
      expect(queue).toHaveLength(0);
    });

    it("events.md: no identifier in a passage's pii reaches a provider request; the reply's placeholders are put back before a fact is checked", async () => {
      // The planted passage and its pii are the sample file's, which is personal.py's own answer
      // (the record service's test holds the file to it): every sample of a value, one a line,
      // its spans shifted by where it stands. Code points, as the record service counts them.
      type Sample = {
        note: string;
        text: string;
        spans: { kind: string; start: number; end: number }[];
      };
      const samples = (
        JSON.parse(
          readFileSync(join(REPO, "eval", "pii", "samples.ornek.json"), "utf8"),
        ) as Sample[]
      ).filter((s) => s.note.startsWith("Örnek") && s.spans.length > 0);
      expect(samples.length).toBeGreaterThan(30);
      let body = "";
      const spans: Sample["spans"] = [];
      for (const sample of samples) {
        if (body !== "") body += "\n";
        const at = Array.from(body).length;
        for (const s of sample.spans) spans.push({ ...s, start: s.start + at, end: s.end + at });
        body += sample.text;
      }
      const values = spans.map((s) => Array.from(body).slice(s.start, s.end).join(""));
      expect(new Set(spans.map((s) => s.kind))).toEqual(
        new Set(["iban", "tc_kimlik", "phone", "email", "plate", "card"]),
      );

      const record = (
        await owner<{ id: string }>(
          `insert into record (brain_id, kind, origin, title, state, sensitivity)
           values ($1, 'note', 'typed', 'Örnek kayıt', 'parsed', 3) returning id::text`,
          [brain],
        )
      )[0]?.id as string;
      const passageId = (
        await owner<{ id: string }>(
          `insert into passage (record_id, brain_id, body, sensitivity, pii)
           values ($1, $2, $3, 3, $4::jsonb) returning id::text`,
          [record, brain, body, JSON.stringify(spans)],
        )
      )[0]?.id as string;
      const read = (await data.passagesOf(brain, record)).find((p) => p.id === passageId);
      expect(read?.body).toBe(body);

      // As the answerer sends it: one search_result, one text block a sentence, cut at each line.
      const sent = sendPassages([
        {
          id: passageId,
          recordId: record,
          recordTitle: "Örnek kayıt",
          recordDate: null,
          body: read?.body ?? "",
          anchors: ["a"],
          score: 1,
        },
      ]);
      const passage = sent[0];
      if (!passage) throw new Error("no passage");
      // The two samples wrapped after a long line: the sentence blocks cut each value in two.
      expect(passage.blocks.some((b) => b.endsWith("numarası TR14 0000 0001 2345"))).toBe(true);
      expect(passage.blocks.some((b) => b.endsWith("numarası 0528 123"))).toBe(true);

      // The provider cites every block that held a value, with the text it saw.
      fake.intercept = (request) => {
        const results = (request.messages[0]?.content ?? []) as unknown as {
          type: string;
          source: string;
          content: { text: string }[];
        }[];
        const r = results.find((b) => b.type === "search_result");
        const pieces = (r?.content ?? []).flatMap((block, k) =>
          /\[\[[a-z_]+-[0-9]+\]\]/.test(block.text)
            ? [
                {
                  type: "text",
                  text: `Kaynakta: ${block.text}`,
                  citations: [
                    {
                      type: "search_result_location",
                      search_result_index: 0,
                      source: r?.source,
                      start_block_index: k,
                      end_block_index: k + 1,
                      cited_text: block.text,
                    },
                  ],
                },
              ]
            : [],
        );
        return {
          ...reply(request.model, fake.usage, ""),
          content: pieces,
        } as unknown as ModelReply;
      };
      const taskId = await newTask();
      const answer = await model().ask(
        askOf(taskId, "", {
          messages: [
            {
              role: "user",
              content: [searchResultBlock(passage), { type: "text", text: "Örnek soru?" }],
            },
          ],
        }),
      );
      expect(answer.ok).toBe(true);

      // First half: no span's value, nor a piece of one, in the request or the count.
      const seen = JSON.stringify([fake.sent[0], fake.counted[0]]);
      for (const value of values) {
        expect(seen).not.toContain(JSON.stringify(value).slice(1, -1));
        for (const piece of value.split(/[\s.-]+/u).filter((x) => x.length >= 4)) {
          expect(seen, value).not.toContain(piece);
        }
      }

      // Second half: before a fact is checked, the values are back; every citation is found in
      // the passage letter for letter, and its quote holds the value.
      if (!answer.ok) return;
      const blocks = answer.message.content as unknown as {
        text: string;
        citations: Citation[];
      }[];
      expect(blocks.length).toBeGreaterThan(0);
      const quoted: string[] = [];
      for (const block of blocks) {
        expect(block.text).not.toMatch(/\[\[/);
        const checked = citedQuote(sent, block.citations[0] as Citation);
        expect(checked, block.text).toMatchObject({ ok: true });
        if (checked.ok) quoted.push(checked.text);
      }
      for (const value of values) expect(quoted.join("\n")).toContain(value);
    });

    describe("a web search whose query holds an identifier", () => {
      it("tries no engine, writes one held_back step with no digit of the number, and answers held_back", async () => {
        const taskId = await newTask();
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
          task: { id: taskId, brainId: brain, worker: WORKER },
          query: `Örnek Lojistik ${PHONE} adres`,
          keep: false,
        });
        expect(out).toMatchObject({ ok: false, why: "held_back" });
        expect(fetched).toEqual([]);
        expect(fake.sent).toEqual([]);
        expect(fake.counted).toEqual([]);
        const steps = await stepsOf(taskId);
        expect(steps).toHaveLength(1);
        expect(steps[0]).toMatchObject({
          kind: "note",
          state: "skipped",
          reason: "held_back",
          cost_usd: "0",
        });
        expect(steps[0]?.target).not.toMatch(/[0-9]/);
        expect(JSON.stringify(steps[0])).not.toContain("528");
        if (!out.ok) expect(out.stepN).toBe(1);
      });
    });
  });
}
