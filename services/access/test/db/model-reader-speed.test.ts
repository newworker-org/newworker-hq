// Task L (reading speed): where the Reader's time goes, and the same facts out when batches are asked side by side.
//
// A made-up "Örnek" source of 8 batches. The fake model answers each batch with the facts its passages hold, so
// every fact passes the code's checks and lands. It runs in a database of its own (OWN_DATABASE in vitest.config.ts):
// it writes priced steps under its own route and cap.

import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createData, type Data } from "../../src/data/index.js";
import { nodePool } from "../../src/platform/node.js";
import type { ModelRequest } from "../../src/platform/types.js";
import { READ_AT_ONCE, reader } from "../../src/work/reader.js";
import { tick } from "../../src/work/run.js";
import { FakeModel } from "../support/model.js";
import { TestClock } from "../support/platform.js";
import { ACCESS_URL, asOwner, unique } from "./support.js";

const MODEL = "ornek-model-reader-speed";
const FIRMS = 15;
const PASSAGES = 60;
const SENTENCES = 6;

const sentence = (p: number, s: number) => {
  const firm = (p * SENTENCES + s) % FIRMS;
  return `Örnek Firma ${firm + 1} ${2020 + (s % 6)} yılında ${100 + p * 10 + s} adet makine parçası sattı`;
};

/** The fake model's reply: one fact for each sentence of each passage in the request, and two gaps. */
function answerFor(request: ModelRequest): string {
  const text = String((request.messages[0] as { content: string }).content);
  const bodies = [...text.matchAll(/--- passage \d+[^\n]*---\n([^\n]*)/g)].map((m) => m[1] ?? "");
  const facts = bodies.flatMap((b) =>
    b
      .split(". ")
      .map((s) => s.replace(/\.$/, ""))
      .filter((s) => s.startsWith("Örnek Firma"))
      .map((s) => ({
        thing: { name: s.split(" ").slice(0, 3).join(" "), kind: "company" },
        statement: `${s}.`,
        quote: s,
        section: "B",
        true_from: null,
        date_basis: null,
        key: null,
      })),
  );
  const first = bodies[0]?.slice(0, 40) ?? "";
  return JSON.stringify({
    facts,
    gaps: [
      { text: "Örnek Firma satış fiyatlarını yazmıyor.", section: "B" },
      { text: `Bu bölümde teslim tarihi yok: ${first}`, section: "B" },
    ],
  });
}

describe("the Reader's speed (task L)", () => {
  let pool: ReturnType<typeof nodePool>;
  let data: Data;
  let brain: string;
  const clock = new TestClock();
  // Every statement sent to the database, counted.
  let statements = 0;
  const query = pg.Client.prototype.query;

  beforeAll(async () => {
    pg.Client.prototype.query = function (this: pg.Client, ...args: unknown[]) {
      statements += 1;
      return (query as (...a: unknown[]) => unknown).apply(this, args);
    } as typeof query;
    pool = nodePool(ACCESS_URL, () => {});
    data = createData(pool);
    brain =
      (
        await asOwner<{ id: string }>(
          "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Şirket') returning id",
          [unique("ornek-speed")],
        )
      )[0]?.id ?? "";
    const card = {
      worker: "reader",
      team: "read",
      name: "Reader",
      job: "score",
      does: "Reads one source.",
      starts_on: ["hand"],
      reads: ["record", "passage"],
      writes: ["fact", "gap"],
      write_mode: "direct",
      tools: [],
      budget: { usd: "5", seconds: 900, tool_calls: 400 },
      keep_messages: false,
      instructions: "Read the source.",
    };
    await asOwner(
      "insert into worker_card (worker, n, card, status) values ('reader', 1, $1::jsonb, 'current') on conflict do nothing",
      [JSON.stringify(card)],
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
  afterAll(async () => {
    pg.Client.prototype.query = query;
    await pool.end();
  });

  async function newRecord() {
    const rec = await asOwner<{ id: string }>(
      `insert into record (brain_id, kind, origin, title, state, sensitivity, lang) values ($1, 'note', 'typed', 'Örnek satış notları', 'parsed', 1, 'tr') returning id`,
      [brain],
      true,
    );
    const id = rec[0]?.id ?? "";
    let at = 0;
    for (let p = 0; p < PASSAGES; p += 1) {
      const body = `${Array.from({ length: SENTENCES }, (_, s) => sentence(p, s)).join(". ")}. Bu satırlar yalnızca bir örnek olarak yazıldı ve gerçek bir şirketi anlatmaz, sayıları da uydurmadır ${"ve okunması için uzatıldı ".repeat(12)}.`;
      await asOwner(
        `insert into passage (record_id, brain_id, page, start_char, end_char, body, context, sensitivity)
         values ($1, $2, $3, $4, $5, $6, null, 1)`,
        [id, brain, 1 + Math.floor(p / 5), at, at + body.length, body],
        true,
      );
      at += body.length + 2;
    }
    return id;
  }

  /** The fake model, counting how many calls are on their way at once. */
  class Timed extends FakeModel {
    going = 0;
    most = 0;
    /** Calls begun so far. */
    begun = 0;
    /** The first this many calls are held until all of them are on their way: they leave together. */
    together = 0;
    override async create(request: ModelRequest) {
      this.going += 1;
      this.most = Math.max(this.most, this.going);
      this.begun += 1;
      try {
        // "Four at once" is what the Reader does, not what the clock allows: on a loaded runner the wrapper's work
        // before each send put the calls more than their 300 ms apart, and the peak was 3 (CI, 11 Dec). A call of
        // the first group waits here until the whole group is on its way (a Reader that asks one by one never gets
        // there: the ceiling ends the wait and the peak stays 1).
        if (this.begun <= this.together) {
          for (const end = Date.now() + 15_000; this.going < this.together && Date.now() < end; )
            await new Promise((resolve) => setTimeout(resolve, 5));
        }
        return await super.create(request);
      } finally {
        this.going -= 1;
      }
    }
  }

  async function read(waitsMs: number) {
    const fake = new Timed(clock);
    fake.waitsMs = waitsMs;
    fake.together = waitsMs > 0 ? READ_AT_ONCE : 0;
    fake.usage = { input_tokens: 2000, output_tokens: 3000 };
    fake.script = answerFor;
    const rec = await newRecord();
    const t = await asOwner<{ id: string }>(
      `insert into task (brain_id, worker, kind, trigger, input, budget_usd, state)
       values ($1, 'reader', 'research', 'hand', jsonb_build_object('record_id', $2::text), 5, 'queued') returning id`,
      [brain, rec],
    );
    const id = t[0]?.id ?? "";
    statements = 0;
    const started = performance.now();
    const done = await tick(
      { data, provider: fake, clock, log: () => {}, handlers: { reader }, settleMs: 2_000 },
      id,
    );
    const ms = performance.now() - started;
    const claims = await asOwner<{
      kind: string;
      body: string;
      quote: string | null;
      name: string | null;
    }>(
      `select c.kind, c.body, c.quote, t.name from claim c left join thing t on t.id = c.about_id
        where c.record_id = $1 order by c.kind, c.body`,
      [rec],
      true,
    );
    return { done, ms, statements, calls: fake.sent.length, most: fake.most, claims };
  }

  /** What one batch at a time kept (main before thread L): every sentence once, the shared gap once, a gap a batch. */
  function expected() {
    const facts = Array.from({ length: PASSAGES }, (_, p) =>
      Array.from({ length: SENTENCES }, (_, s) => {
        const quote = sentence(p, s);
        return {
          kind: "fact",
          body: `${quote}.`,
          quote,
          name: quote.split(" ").slice(0, 3).join(" "),
        };
      }),
    ).flat();
    return facts;
  }

  it("asks the batches side by side and keeps the same facts as one batch at a time", async () => {
    const r = await read(300);
    expect(r.done).toMatchObject({ state: "done" });
    expect(r.calls).toBe(8);
    expect(r.most).toBe(READ_AT_ONCE);
    // Eight calls of 300 ms one after another take 2.4 s; four at once about 0.6 s.
    console.log(
      `reader, 8 batches, model 300 ms a call: ${Math.round(r.ms)} ms, ${r.statements} statements, ${r.claims.length} claims`,
    );
    const facts = r.claims.filter((c) => c.kind === "fact");
    const sorted = (list: { body: string }[]) =>
      [...list].sort((a, b) => a.body.localeCompare(b.body));
    expect(sorted(facts)).toEqual(sorted(expected()));
    const gaps = r.claims.filter((c) => c.kind === "gap");
    expect(gaps).toHaveLength(9);
    expect(gaps.filter((g) => g.body === "Örnek Firma satış fiyatlarını yazmıyor.")).toHaveLength(
      1,
    );
    expect(new Set(facts.map((f) => f.name)).size).toBe(FIRMS);
  }, 120_000);

  it("three batches whose first replies are not the one form at once: each asked again in turn, all read (review)", async () => {
    // Before, three failed steps in a row stopped the run ("errors in a row"). The second tries are asked in batch
    // order, one after another, each after its own failed step, so an answered call comes between: all read.
    const fake = new Timed(clock);
    fake.usage = { input_tokens: 2000, output_tokens: 3000 };
    const firstOf = new Set<string>();
    fake.script = (request) => {
      const text = String((request.messages[0] as { content: string }).content);
      const key = text.split("=== DATA")[1]?.slice(30, 200) ?? "";
      const batch = /--- passage 1[^\n]*---\n(Örnek Firma \d+ \d+ yılında (\d+))/.exec(text)?.[2];
      if (!text.includes("not the one form") && !firstOf.has(key) && Number(batch) < 300) {
        firstOf.add(key);
        return "hiç JSON değil";
      }
      return answerFor(request);
    };
    const rec = await newRecord();
    const t = await asOwner<{ id: string }>(
      `insert into task (brain_id, worker, kind, trigger, input, budget_usd, state)
       values ($1, 'reader', 'research', 'hand', jsonb_build_object('record_id', $2::text), 5, 'queued') returning id`,
      [brain, rec],
    );
    const done = await tick(
      { data, provider: fake, clock, log: () => {}, handlers: { reader }, settleMs: 2_000 },
      t[0]?.id,
    );
    expect(done).toMatchObject({ state: "done" });
    expect(firstOf.size).toBe(3);
    expect(fake.sent).toHaveLength(11);
    const n = await asOwner<{ n: number }>(
      "select count(*)::int as n from claim where record_id = $1",
      [rec],
      true,
    );
    expect(n[0]?.n).toBe(PASSAGES * SENTENCES + 9);
  }, 120_000);

  it("goes to the database under three times a fact, not about twenty-five (threads L and M)", async () => {
    const r = await read(0);
    expect(r.claims).toHaveLength(PASSAGES * SENTENCES + 9);
    // Before thread L: 9,010 statements for these 369 claims. A lease check and a transaction of their own for each
    // look-up made most of them; thread L gave a batch's look-ups one (3,785). Thread M: the Brain named once a
    // batch, the names locked and read in one statement each, the claims written in one (810).
    expect(r.statements / r.claims.length).toBeLessThan(3);
  }, 120_000);
});
