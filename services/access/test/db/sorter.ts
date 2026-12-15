// Job B3: the Sorter (src/work/sorter.ts, src/data/sorting.ts), with the fake model and made-up "Örnek" facts.
// Like checker.ts, it is not a test file of its own (model-sorter.test.ts calls it): the month's cap is shared.
//
// The fake model answers each pair by a mark in the older fact's statement: "[same]", "[clash]",
// "[newer]"; anything else is "different". So a test decides what the model said by how it plants the older fact.

import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CLAIM_CHANGE_KINDS } from "@hq/contracts";
import { CORE_SCHEMA, load } from "js-yaml";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { WrittenStep } from "../../src/data/index.js";
import { createData, type Data } from "../../src/data/index.js";
import type { Answer } from "../../src/model/index.js";
import { nodePool } from "../../src/platform/node.js";
import type { DbClient, DbPool, ModelRequest } from "../../src/platform/types.js";
import { failureOf } from "../../src/work/fail.js";
import { type Handler, type LoopDeps, type Tools, tick } from "../../src/work/run.js";
import { sorterHandler } from "../../src/work/sorter.js";
import { readSorterConfig, type SorterConfig } from "../../src/work/sorter-config.js";
import { cutReply, FakeModel } from "../support/model.js";
import { TestClock } from "../support/platform.js";
import { ACCESS_URL, addPerson, asOwner, unique } from "./support.js";

const MODEL = "ornek-model-sort";
const CARD = load(
  readFileSync(join(import.meta.dirname, "..", "..", "..", "..", "workers", "sorter.yaml"), "utf8"),
  { schema: CORE_SCHEMA },
) as Record<string, unknown>;
const WORD = "Örnekkelime";

/** The fake model: the relation of each pair is the mark in the older fact's statement. */
function answerOf(request: ModelRequest): string {
  const lines = String(request.messages[0]?.content ?? "").split("\n");
  const at = lines.indexOf("DATA START");
  const data = JSON.parse(lines[at + 1] as string) as {
    old: { ref: string; statement: string }[];
    pairs: { new: string; old: string }[];
  };
  const statement = new Map(data.old.map((o) => [o.ref, o.statement]));
  return JSON.stringify({
    pairs: data.pairs.map((p) => ({
      new: p.new,
      old: p.old,
      relation:
        /\[(same|clash|newer|different)\]/.exec(statement.get(p.old) ?? "")?.[1] ?? "different",
    })),
  });
}

/** Letters only, so a made-up word is a word to wordOverlap (digits are left out there). */
const letters = (n: number) =>
  [...n.toString(26)].map((c) => String.fromCharCode(97 + Number.parseInt(c, 26))).join("");

type Plant = {
  thing?: string | null;
  section?: string;
  body: string;
  trust?: "draft" | "checked" | "confirmed";
  verdict?: "holds" | "not_sure" | null;
  dateBasis?: string | null;
  state?: string;
  origin?: string;
  checkedTask?: string | null;
  person?: string | null;
  trueFrom?: string | null;
  trueTo?: string | null;
  question?: string | null;
  short?: string;
  quote?: string;
  /** A fact a person typed: origin hand, no record, no passage. */
  bare?: boolean;
  /** Days ago it was written. */
  ageDays?: number;
};

type Src = { rec: string; passage: string };

export function sorterTests() {
  describe("the Sorter (B3)", () => {
    let pool: ReturnType<typeof nodePool>;
    let data: Data;
    let fake: FakeModel;
    let config: SorterConfig;
    let shipped: SorterConfig;
    let person: string;
    const clock = new TestClock();

    const newBrain = async (kind = "company") =>
      (
        await asOwner<{ id: string }>(
          "insert into brain (kind, slug, name) values ($1, $2, 'Örnek Şirket') returning id",
          [kind, unique("ornek-srt")],
        )
      )[0]?.id as string;

    async function newSorter(handler?: (c: SorterConfig) => Handler) {
      const name = unique("ornek-sorter");
      await asOwner(
        "insert into worker_card (worker, n, card, status) values ($1, 1, $2::jsonb, 'current')",
        [name, JSON.stringify({ ...CARD, worker: name, starts_on: ["hand"] })],
      );
      return { name, handler: handler ? handler(config) : sorterHandler(data, config) };
    }

    const deps = (name: string, handler: Handler, on: Data = data): LoopDeps => ({
      data: on,
      provider: fake,
      clock,
      log: () => {},
      handlers: { [name]: handler },
      settleMs: 2_000,
      stepRetryMs: [0, 0],
    });

    async function newRecord(
      brain: string,
      o: { title?: string; batch?: string | null } = {},
    ): Promise<Src> {
      const rec = (
        await asOwner<{ id: string }>(
          `insert into record (brain_id, kind, origin, title, sensitivity, batch_id)
           values ($1, 'note', 'typed', $2, 2, $3) returning id`,
          [brain, o.title ?? "Örnek belge", o.batch ?? null],
          true,
        )
      )[0]?.id as string;
      const passage = (
        await asOwner<{ id: string }>(
          "insert into passage (brain_id, record_id, page, start_char, body, sensitivity) values ($1, $2, 1, 0, 'Örnek gövde', 2) returning id",
          [brain, rec],
          true,
        )
      )[0]?.id as string;
      return { rec, passage };
    }

    const newThing = async (brain: string, name: string, kind = "company", section = "B") =>
      (
        await asOwner<{ id: string }>(
          "insert into thing (brain_id, kind, name, section_code, sensitivity) values ($1, $2, $3, $4, 2) returning id",
          [brain, kind, name, section],
          true,
        )
      )[0]?.id as string;

    const newParent = async (brain: string) =>
      (
        await asOwner<{ id: string }>(
          "insert into task (brain_id, worker, kind, trigger, state) values ($1, 'ornek-checker', 'check', 'hand', 'done') returning id",
          [brain],
        )
      )[0]?.id as string;

    async function plant(brain: string, src: Src, p: Plant): Promise<string> {
      const made = await plantRow(brain, src, p);
      if (p.ageDays !== undefined) {
        await asOwner(
          "update claim set created_at = now() - make_interval(days => $2::int) where id = $1",
          [made, p.ageDays],
          true,
        );
      }
      return made;
    }

    async function plantRow(brain: string, src: Src, p: Plant): Promise<string> {
      const trust = p.trust ?? "checked";
      const verdict = p.verdict === undefined ? "holds" : p.verdict;
      const checked = verdict !== null;
      return (
        await asOwner<{ id: string }>(
          `insert into claim (brain_id, kind, about_id, section_code, short, body, origin, record_id, passage_id,
                              quote, trust, check_verdict, checked_by_worker, checked_by_version, checked_task_id,
                              checked_at, confirmed_by, confirmed_at, state, true_from, true_to, date_basis,
                              question_code, worker, sensitivity)
           values ($1, 'fact', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11,
                   case when $12 then 'ornek-checker' end, case when $12 then 1 end, $13,
                   case when $12 then now() end, $14, case when $14::uuid is not null then now() end,
                   $15, $16, $17, $18, $19, 'ornek-reader', 2)
           returning id`,
          [
            brain,
            p.thing ?? null,
            p.section ?? "B",
            p.short ?? "Örnek",
            p.body,
            p.bare ? "hand" : (p.origin ?? "worker"),
            p.bare ? null : src.rec,
            p.bare ? null : src.passage,
            p.quote ?? p.body,
            trust,
            verdict,
            checked,
            p.checkedTask ?? null,
            trust === "confirmed" ? (p.person ?? person) : null,
            p.state ?? "live",
            p.trueFrom ?? null,
            p.trueTo ?? null,
            p.dateBasis === undefined ? "stated" : p.dateBasis,
            p.question ?? null,
          ],
          true,
        )
      )[0]?.id as string;
    }

    async function newSort(
      name: string,
      brain: string,
      rec: string,
      o: { parent?: string | null; dryRun?: boolean } = {},
    ) {
      return (
        await asOwner<{ id: string }>(
          `insert into task (brain_id, worker, kind, trigger, input, parent_id, budget_usd, dry_run, state)
           values ($1, $2, 'intake', $3, $4::jsonb, $5, 1, $6, 'queued') returning id`,
          [
            brain,
            name,
            o.parent ? "event" : "hand",
            JSON.stringify({ record_id: rec }),
            o.parent ?? null,
            o.dryRun ?? false,
          ],
        )
      )[0]?.id as string;
    }

    const claim = async (id: string) =>
      (
        await asOwner<{ state: string; trust: string; retired: boolean }>(
          "select state, trust, retired_at is not null as retired from claim where id = $1",
          [id],
          true,
        )
      )[0];

    const itemsOf = (claimId: string) =>
      asOwner<{
        kind: string;
        title: string;
        state: string;
        worker: string | null;
        record_id: string | null;
        task_id: string | null;
        payload: Record<string, unknown>;
      }>(
        "select kind, title, state, worker, record_id::text, task_id::text, payload from queue_item where claim_id = $1 and kind <> 'score'",
        [claimId],
        true,
      );

    const kindOf = async (id: string) =>
      (
        await asOwner<{ k: string | null }>(
          "select change_kind as k from claim where id = $1",
          [id],
          true,
        )
      )[0]?.k;

    const changeCounts = async (brain: string, batch: string) =>
      Object.fromEntries(
        (
          await asOwner<{ key: string; n: string }>(
            "select key, n::text from tally_sum where brain_id = $1 and batch_id = $2 and key like 'change:%'",
            [brain, batch],
            true,
          )
        ).map((r) => [r.key.slice("change:".length), Number(r.n)]),
      );

    /** Everything the Sorter could write, for "nothing is written twice". */
    async function snapshot(brain: string) {
      const rows = await asOwner<{ claims: string; ties: string; items: string; spots: string }>(
        `select (select md5(coalesce(string_agg(id::text || state || trust || (retired_at is not null)::text, ',' order by id), ''))
                   from claim where brain_id = $1) as claims,
                (select count(*)::text from claim_tie where brain_id = $1) as ties,
                (select count(*)::text from queue_item where brain_id = $1 and kind <> 'score') as items,
                (select count(*)::text from queue_item where brain_id = $1 and kind = 'score') as spots`,
        [brain],
        true,
      );
      return rows[0];
    }

    const stepsOf = (task: string) =>
      asOwner<{ verb: string; state: string; error: string | null; target: string | null }>(
        "select verb, state, error, target from run_step where task_id = $1 order by n",
        [task],
      );

    beforeAll(async () => {
      pool = nodePool(ACCESS_URL, () => {});
      data = createData(pool);
      // These tests drive the machinery with the rules as they were before lines E1 to E3 (15 Dec 2026): the money and
      // people areas hold a fact, a file date holds a fact, and the spot check makes cards. The machinery stays in
      // code; the rules as shipped are tested in "lines E1 to E3" below, with the file's own config.
      shipped = readSorterConfig();
      config = {
        ...shipped,
        riskyAreas: shipped.guardedAreas,
        lowConfidence: { ...shipped.lowConfidence, dateBases: new Set(["file"]) },
        spotCheck: { ...shipped.spotCheck, perBatch: 10 },
      };
      person = (await addPerson(data)).id;
      await asOwner(
        "insert into model_route (job, model) values ('sort', $1) on conflict (job) do update set model = excluded.model",
        [MODEL],
      );
      await asOwner(
        `insert into model_price (model, valid_from, source, usd_in, usd_out, usd_cache_read, usd_cache_write, usd_cache_write_1h)
         values ($1, '2026-11-01', 'https://ornek.example.com/prices', 1, 1, 0.1, 1.25, 2)`,
        [MODEL],
      );
      await asOwner(
        "insert into budget (scope, usd) values ('month', '1000') on conflict (scope) do update set usd = excluded.usd",
      );
    });
    afterAll(() => pool.end());
    beforeEach(() => {
      fake = new FakeModel(clock);
      fake.script = answerOf;
    });

    /**
     * One Brain, one old record, one new record, and a fact for each way to wait or to go live.
     * `word` is planted in every text a fact or a thing can hold, for the test of Brain words.
     */
    async function scenario(word = "", batch: string | null = null) {
      const brain = await newBrain();
      const oldSrc = await newRecord(brain, { title: `Örnek eski belge ${word}` });
      const src = await newRecord(brain, { title: `Örnek yeni belge ${word}`, batch });
      const parent = await newParent(brain);
      const yapi = await newThing(brain, `Örnek Yapı ${word}`);
      const kisi = await newThing(brain, `Örnek Kişi ${word}`, "role", "P");
      const sirket = await newThing(brain, `Örnek Şirket Kişisi ${word}`, "company", "B");
      await asOwner("update thing set merged_into = $2 where id = $1", [sirket, kisi], true);
      const yeni = await newThing(brain, `Örnek Yeni ${word}`);
      const olds = {
        clash: await plant(brain, oldSrc, {
          thing: yapi,
          section: "B",
          body: `Örnek Yapı kira bedeli aylık elli bin liradır [clash] ${word}`,
        }),
        confirmed: await plant(brain, oldSrc, {
          thing: yapi,
          section: "D",
          trust: "confirmed",
          body: `Örnek Yapı sözleşme süresi beş yıldır [newer] ${word}`,
        }),
        same: await plant(brain, oldSrc, {
          thing: yapi,
          section: "N",
          body: `Örnek Yapı müşteri sayısı yüz kişidir [same] ${word}`,
        }),
        newer: await plant(brain, oldSrc, {
          thing: yapi,
          section: "I",
          body: `Örnek Yapı adresi Ankara'dadır [newer] ${word}`,
        }),
      };
      const n = (p: Plant) =>
        plant(brain, src, { checkedTask: parent, ...p, body: `${p.body} ${word}` });
      const facts = {
        plain: await n({ thing: yeni, section: "B", body: "Örnek Yeni depo sayısı üçtür." }),
        clash: await n({
          thing: yapi,
          section: "B",
          body: "Örnek Yapı kira bedeli aylık altmış bin liradır",
        }),
        confirmed: await n({
          thing: yapi,
          section: "D",
          body: "Örnek Yapı sözleşme süresi yedi yıldır",
        }),
        same: await n({ thing: yapi, section: "N", body: "Örnek Yapı müşteri sayısı yüz kişidir" }),
        newer: await n({ thing: yapi, section: "I", body: "Örnek Yapı adresi İzmir'dedir" }),
        money: await n({
          thing: yeni,
          section: "Y",
          body: "Örnek Yeni yıllık ciro sınırı vardır.",
        }),
        peopleArea: await n({
          thing: yeni,
          section: "P",
          body: "Örnek Yeni ekip büyüklüğü beştir.",
        }),
        role: await n({ thing: kisi, section: "B", body: "Örnek Kişi ofis bölümünde çalışır." }),
        mergedRole: await n({
          thing: sirket,
          section: "B",
          body: "Örnek Şirket Kişisi toplantı odasını kullanır.",
        }),
        notSure: await n({
          thing: yeni,
          section: "B",
          trust: "draft",
          verdict: "not_sure",
          body: "Örnek Yeni garaj alanı geniştir.",
        }),
        file: await n({
          thing: yeni,
          section: "B",
          dateBasis: "file",
          body: "Örnek Yeni bahçe alanı küçüktür.",
        }),
        noVerdict: await n({
          thing: yeni,
          section: "B",
          trust: "draft",
          verdict: null,
          body: "Örnek Yeni giriş kapısı camdır.",
        }),
      };
      // The Checker wrote an approve item for the not sure fact, as data/checks.ts does.
      await asOwner(
        `insert into queue_item (brain_id, kind, title, payload, claim_id, record_id, task_id, worker)
         values ($1, 'approve', 'Denetçi emin değil.', '{}'::jsonb, $2, $3, $4, 'ornek-checker')`,
        [brain, facts.notSure, src.rec, parent],
        true,
      );
      return { brain, src, oldSrc, parent, olds, facts };
    }

    it("one record through the handler: five reasons wait as proposed with one item each, the rest stay live", async () => {
      const s = await scenario();
      const { name, handler } = await newSorter();
      const task = await newSort(name, s.brain, s.src.rec, { parent: s.parent });
      const done = await tick(deps(name, handler), task);
      expect(done).toMatchObject({ kind: "ran", state: "done" });
      expect(done.kind === "ran" && done.why).toMatch(
        /^Sorted 12 facts in 1 pages: live 6, waiting 6/,
      );
      // One call, for the four facts that have older facts to be judged against.
      expect(fake.sent).toHaveLength(1);
      // Review SW6, 3: the call carries no cache mark (the lead's ruling).
      expect(fake.sent[0]?.system).toBe(CARD.instructions);
      expect(JSON.stringify(fake.sent[0])).not.toContain("cache_control");

      const waiting: [string, string, string, string[]][] = [
        ["clash", "clash", "Çelişki", ["clash"]],
        ["confirmed", "approve", "Onaylı bilgiye dokunuyor", ["touches_confirmed"]],
        ["money", "approve", "Riskli alan: Para ve kurallar", ["area_money"]],
        ["peopleArea", "approve", "Riskli alan: İnsanlar", ["area_people"]],
        ["file", "approve", "Düşük güven", ["low_confidence"]],
      ];
      for (const [key, kind, title, reasons] of waiting) {
        const id = s.facts[key as keyof typeof s.facts];
        expect(await claim(id), key).toMatchObject({
          state: "proposed",
          trust: "checked",
          retired: true,
        });
        const items = await itemsOf(id);
        expect(items, key).toHaveLength(1);
        expect(items[0], key).toMatchObject({
          kind,
          title,
          state: "open",
          worker: name,
          record_id: s.src.rec,
          task_id: task,
        });
        expect(Object.keys(items[0]?.payload ?? {}).sort(), key).toEqual([
          "area",
          "claim_id",
          "other_claim_ids",
          "reasons",
          "record_id",
          "task_id",
        ]);
        expect(items[0]?.payload.reasons, key).toEqual(reasons);
        expect(items[0]?.payload.claim_id).toBe(id);
      }
      // The clash names the older fact, and its tie is written.
      const clash = (await itemsOf(s.facts.clash))[0];
      expect(clash?.payload.other_claim_ids).toEqual([s.olds.clash]);
      const ties = await asOwner<{ from_id: string; to_id: string; tie: string }>(
        "select from_id::text, to_id::text, tie from claim_tie where from_id = $1",
        [s.facts.clash],
        true,
      );
      expect(ties).toEqual([{ from_id: s.facts.clash, to_id: s.olds.clash, tie: "clashes" }]);
      expect((await itemsOf(s.facts.confirmed))[0]?.payload.other_claim_ids).toEqual([
        s.olds.confirmed,
      ]);

      // The not sure fact keeps the Checker's own item: it moves to proposed and gets no second.
      expect(await claim(s.facts.notSure)).toMatchObject({
        state: "proposed",
        trust: "draft",
        retired: true,
      });
      const notSure = await itemsOf(s.facts.notSure);
      expect(notSure).toHaveLength(1);
      expect(notSure[0]).toMatchObject({
        title: "Denetçi emin değil.",
        worker: "ornek-checker",
      });

      // The live ones are untouched: no state change, no item, no tie, trust as it was.
      // A fact about a person (role, mergedRole) is live too since line E2.
      for (const key of ["plain", "same", "newer", "noVerdict", "role", "mergedRole"] as const) {
        const id = s.facts[key];
        expect(await claim(id), key).toMatchObject({ state: "live", retired: false });
        expect(await itemsOf(id), key).toEqual([]);
      }
      expect((await claim(s.facts.noVerdict))?.trust).toBe("draft");
      expect(
        await asOwner(
          "select 1 from claim_tie where brain_id = $1 and from_id <> $2",
          [s.brain, s.facts.clash],
          true,
        ),
      ).toEqual([]);

      const steps = await stepsOf(task);
      const sorted = steps.filter((x) => x.verb === "sorted");
      expect(sorted).toHaveLength(1);
      expect(sorted[0]?.state).toBe("ok");
      expect(sorted[0]?.target).toMatch(/^record:[0-9a-f-]{36} to:[0-9a-f-]{36}$/);
      expect(sorted[0]?.error).toMatch(
        /^page 1: live 6, waiting 6 \(clash 1, touches_confirmed 1, area_money 1, area_people 1, low_confidence 2\)/,
      );
      expect(sorted[0]?.error).toMatch(/kinds: .*updated 1, confirms 1/);
    }, 10_000);

    it("lines E1 and E2, the rules as shipped: only a clash, a touch of a confirmed fact and a doubt wait", async () => {
      const s = await scenario();
      const { name, handler } = await newSorter(() => sorterHandler(data, shipped));
      const task = await newSort(name, s.brain, s.src.rec, { parent: s.parent });
      expect(await tick(deps(name, handler), task)).toMatchObject({ state: "done" });
      // A fact with only a file date, a money fact, a people fact and a fact about a person go live, unconfirmed.
      for (const key of ["file", "money", "peopleArea", "role", "mergedRole"] as const) {
        const id = s.facts[key];
        expect(await claim(id), key).toMatchObject({
          state: "live",
          trust: "checked",
          retired: false,
        });
        expect(await itemsOf(id), key).toEqual([]);
      }
      // A clash, a touch of a confirmed fact and a Checker not_sure still wait.
      for (const [key, reasons] of [
        ["clash", ["clash"]],
        ["confirmed", ["touches_confirmed"]],
      ] as const) {
        const id = s.facts[key];
        expect(await claim(id), key).toMatchObject({ state: "proposed" });
        expect((await itemsOf(id))[0]?.payload.reasons, key).toEqual(reasons);
      }
      expect(await claim(s.facts.notSure)).toMatchObject({ state: "proposed" });
      // No spot check card is made, with the file's own per_batch.
      const spots = await asOwner<{ n: string }>(
        "select count(*)::text as n from queue_item where brain_id = $1 and kind = 'score'",
        [s.brain],
        true,
      );
      expect(Number(spots[0]?.n)).toBe(0);
    }, 10_000);

    it("line E2: a call that cannot be judged is asked once more, and only once, before its facts wait as not compared", async () => {
      const t = await threePages();
      // Page 2's call fails, and so does its one retry: the facts wait as not compared, and nobody asks a third time.
      fake.during = async () => {
        fake.fail =
          fake.sent.length === 2 || fake.sent.length === 3
            ? Object.assign(new Error("Örnek: the request is not valid"), {
                status: 400,
                errorType: "invalid_request_error",
              })
            : null;
      };
      await middlePageToAPerson(t, "provider_refused");
      expect(fake.sent).toHaveLength(4);
    });

    it("line E2: a retry that answers keeps the facts live", async () => {
      const t = await threePages();
      // Only page 2's first try fails; the retry is answered.
      fake.during = async () => {
        fake.fail =
          fake.sent.length === 2
            ? Object.assign(new Error("Örnek: the request is not valid"), {
                status: 400,
                errorType: "invalid_request_error",
              })
            : null;
      };
      const ran = await tick(deps(t.name, t.handler), t.task);
      expect(ran).toMatchObject({ kind: "ran", state: "done" });
      expect(fake.sent).toHaveLength(4);
      for (const id of t.pages.flat()) expect(await claim(id)).toMatchObject({ state: "live" });
      expect(
        await asOwner(
          "select 1 from run_step where task_id = $1 and verb = 'not_judged'",
          [t.task],
          true,
        ),
      ).toHaveLength(0);
    });

    it("every fact the run decides carries its change_kind, one of each of the nine, and the batch counts them", async () => {
      const batch = randomUUID();
      const s = await scenario("", batch);
      // A thing with an older fact (so not new) whose pairs the model calls different.
      const depo = await newThing(s.brain, "Örnek Depo");
      await plant(s.brain, s.oldSrc, {
        thing: depo,
        section: "B",
        body: "Örnek Depo çatı malzemesi sacdır.",
      });
      const extra = {
        gap: await plant(s.brain, s.src, {
          thing: depo,
          section: "B",
          checkedTask: s.parent,
          question: "ornek_soru",
          body: "Örnek Depo otopark kapasitesi altmış araçtır",
        }),
        fresh: await plant(s.brain, s.src, {
          thing: depo,
          section: "B",
          checkedTask: s.parent,
          body: "Örnek Depo asansör sayısı ikidir",
        }),
      };
      const { name, handler } = await newSorter();
      const task = await newSort(name, s.brain, s.src.rec, { parent: s.parent });
      expect(await tick(deps(name, handler), task)).toMatchObject({ state: "done" });
      const want: Record<string, string> = {
        [s.facts.clash]: "clash",
        [s.facts.confirmed]: "touches_confirmed",
        [s.facts.money]: "risky_area",
        [s.facts.peopleArea]: "risky_area",
        [s.facts.role]: "new_thing",
        [s.facts.mergedRole]: "new_thing",
        [s.facts.notSure]: "low_confidence",
        [s.facts.file]: "low_confidence",
        [s.facts.same]: "confirms",
        [s.facts.newer]: "updated",
        [s.facts.plain]: "new_thing",
        [s.facts.noVerdict]: "new_thing",
        [extra.gap]: "closes_gap",
        [extra.fresh]: "new_fact",
      };
      const counts: Record<string, number> = {};
      for (const [id, kind] of Object.entries(want)) {
        expect(await kindOf(id), kind).toBe(kind);
        counts[kind] = (counts[kind] ?? 0) + 1;
      }
      expect(Object.keys(counts).sort()).toEqual([...CLAIM_CHANGE_KINDS].sort());
      expect(await changeCounts(s.brain, batch)).toEqual(counts);
    }, 10_000);

    it("two outlets of one release do not confirm each other; a page of its own text does (R1.2)", async () => {
      const brain = await newBrain();
      const yapi = await newThing(brain, "Örnek Yapı");
      // One press release, three paragraphs; each site cuts it into passages at other places and adds its own words.
      const release = [
        "Örnek Yapı bugün yaptığı açıklamada yeni lojistik merkezinin Kocaeli Gebze bölgesinde açıldığını duyurdu ve merkezin toplam kapalı alanının otuz bin metrekare olduğunu belirtti.",
        "Şirketin genel müdürü Örnek Kişi merkezin bölgedeki müşterilere aynı gün teslimat imkanı sunacağını ve yüz yeni çalışanın işe alınacağını söyledi.",
        "Açıklamada ayrıca Örnek Yapı müşteri sayısının yüz kişiye ulaştığı ve önümüzdeki yıl iki yeni şube açılmasının planlandığı ifade edildi.",
      ];
      const page = async (address: string, passages: string[]): Promise<Src> => {
        const rec = (
          await asOwner<{ id: string }>(
            `insert into record (brain_id, kind, origin, title, url, address, sensitivity, state)
             values ($1, 'web', 'crawl', 'Örnek haber', $2, $2, 1, 'parsed') returning id`,
            [brain, address],
            true,
          )
        )[0]?.id as string;
        let first = "";
        for (const [i, body] of passages.entries()) {
          const id = (
            await asOwner<{ id: string }>(
              "insert into passage (brain_id, record_id, page, start_char, body, sensitivity) values ($1, $2, null, $3, $4, 1) returning id",
              [brain, rec, i * 1000, body],
              true,
            )
          )[0]?.id as string;
          if (first === "") first = id;
        }
        return { rec, passage: first };
      };
      const a = await page("https://ornek-haber.example/ekonomi/ornek-yapi", [
        "Örnek Haber ana sayfa ekonomi spor hava durumu",
        `${release[0]} ${release[1]}`,
        release[2] as string,
      ]);
      const b = await page("https://ornek-gazete.example/2026/12/ornek-yapi-lojistik", [
        release[0] as string,
        `${release[1]} ${release[2]}`,
        "Örnek Gazete okur yorumları ve ilgili haberler burada yer alır",
      ]);
      const c = await page("https://ornek-ajans.example/roportaj", [
        "Örnek Ajans ile konuşan Örnek Kişi şirketin bu yılki büyümesini anlattı ve müşteri sayısının yüz kişiyi bulduğunu, hedefin ise gelecek yıl iki katına çıkmak olduğunu söyledi. Görüşmede sektördeki rekabet, enerji maliyetleri ve yeni yatırımlar da konuşuldu; şirketin ihracat payını artırmayı amaçladığı belirtildi.",
      ]);
      await plant(brain, a, {
        thing: yapi,
        section: "N",
        body: "Örnek Yapı müşteri sayısı yüz kişidir [same]",
      });
      const onB = await plant(brain, b, {
        thing: yapi,
        section: "N",
        body: "Örnek Yapı müşteri sayısı yüz kişidir",
      });
      const onC = await plant(brain, c, {
        thing: yapi,
        section: "N",
        body: "Örnek Yapı müşteri sayısı yüz kişidir",
      });
      const { name, handler } = await newSorter();
      // A dry run reads the origin and writes nothing.
      const dry = await newSort(name, brain, b.rec, { dryRun: true });
      expect(await tick(deps(name, handler), dry)).toMatchObject({ state: "done" });
      const sameAs = async (rec: string) =>
        (
          await asOwner<{ s: string | null }>(
            "select same_text_as::text as s from record where id = $1",
            [rec],
            true,
          )
        )[0]?.s ?? null;
      expect(await sameAs(b.rec)).toBeNull();
      for (const src of [b, c]) {
        const task = await newSort(name, brain, src.rec);
        expect(await tick(deps(name, handler), task)).toMatchObject({ state: "done" });
      }
      // The release on a second site is one origin with the first: kept, and its fact is not a confirmation.
      expect(await sameAs(b.rec)).toBe(a.rec);
      expect(await kindOf(onB)).not.toBe("confirms");
      // A page in its own words is a second source: it confirms.
      expect(await sameAs(c.rec)).toBeNull();
      expect(await kindOf(onC)).toBe("confirms");
    }, 15_000);

    it("two pages that name each other at the same moment: the second waits for the first and is refused (R1.2)", async () => {
      const brain = await newBrain();
      const pages = await asOwner<{ id: string }>(
        `insert into record (brain_id, kind, origin, title, url, address, sensitivity)
         select $1, 'web', 'crawl', 'Örnek', a, a, 1
           from unnest(array['https://ornek-bir.example/x', 'https://ornek-iki.example/y']) a
         returning id::text`,
        [brain],
        true,
      );
      const [x, y] = pages.map((p) => p.id) as [string, string];
      const open = async () => {
        const c = new pg.Client({ connectionString: ACCESS_URL });
        await c.connect();
        await c.query("begin");
        await c.query("set local role hq_app");
        await c.query("select set_config('hq.brain', $1, true)", [brain]);
        return c;
      };
      const one = await open();
      const two = await open();
      try {
        await one.query("update record set same_text_as = $2 where id = $1", [x, y]);
        const second = two.query("update record set same_text_as = $2 where id = $1", [y, x]).then(
          () => "taken",
          (e: { code?: string }) => e.code,
        );
        await new Promise((r) => setTimeout(r, 200));
        await one.query("commit");
        expect(await second).toBe("23514");
      } finally {
        await two.query("rollback").catch(() => {});
        await one.end();
        await two.end();
      }
      const kept = await asOwner<{ id: string; s: string | null }>(
        "select id::text, same_text_as::text as s from record where brain_id = $1 order by url",
        [brain],
        true,
      );
      expect(kept).toEqual([
        { id: x, s: y },
        { id: y, s: null },
      ]);
    });

    it("a rerun with another answer neither throws nor rewrites a kind, and the counts do not move", async () => {
      const batch = randomUUID();
      const brain = await newBrain();
      const oldSrc = await newRecord(brain);
      const src = await newRecord(brain, { batch });
      const parent = await newParent(brain);
      const yapi = await newThing(brain, "Örnek Yapı");
      const old = await plant(brain, oldSrc, {
        thing: yapi,
        section: "B",
        body: "Örnek Yapı kira bedeli aylık elli bin liradır [same]",
      });
      const fact = await plant(brain, src, {
        thing: yapi,
        section: "B",
        checkedTask: parent,
        body: "Örnek Yapı kira bedeli aylık elli bin liradır",
      });
      const { name, handler } = await newSorter();
      expect(
        await tick(deps(name, handler), await newSort(name, brain, src.rec, { parent })),
      ).toMatchObject({ state: "done" });
      expect(await kindOf(fact)).toBe("confirms");
      const before = await changeCounts(brain, batch);
      expect(before).toEqual({ confirms: 1 });
      // The model now says clash: the fact waits, and keeps what run 1 gave it.
      await asOwner(
        "update claim set body = 'Örnek Yapı kira bedeli aylık elli bin liradır [clash]' where id = $1",
        [old],
        true,
      );
      const second = await tick(deps(name, handler), await newSort(name, brain, src.rec));
      expect(second).toMatchObject({ kind: "ran", state: "done" });
      expect(await claim(fact)).toMatchObject({ state: "proposed" });
      expect(await kindOf(fact)).toBe("confirms");
      expect(await changeCounts(brain, batch)).toEqual(before);
    });

    it("a page with no waiting fact still writes the live facts' kinds", async () => {
      const brain = await newBrain();
      const src = await newRecord(brain);
      const parent = await newParent(brain);
      const yeni = await newThing(brain, "Örnek Yeni");
      const fact = await plant(brain, src, {
        thing: yeni,
        section: "B",
        checkedTask: parent,
        body: "Örnek Yeni depo sayısı üçtür.",
      });
      const { name, handler } = await newSorter();
      expect(
        await tick(deps(name, handler), await newSort(name, brain, src.rec, { parent })),
      ).toMatchObject({ state: "done" });
      expect(await claim(fact)).toMatchObject({ state: "live" });
      expect(await kindOf(fact)).toBe("new_thing");
    });

    it("a rerun's step counts no kind that the write did not give, and the tally is read under the seal", async () => {
      const batch = randomUUID();
      const brain = await newBrain();
      const src = await newRecord(brain, { batch });
      const parent = await newParent(brain);
      const yeni = await newThing(brain, "Örnek Yeni");
      await plant(brain, src, {
        thing: yeni,
        section: "B",
        checkedTask: parent,
        body: "Örnek Yeni depo sayısı üçtür.",
      });
      const { name, handler } = await newSorter();
      const first = await newSort(name, brain, src.rec, { parent });
      await tick(deps(name, handler), first);
      const second = await newSort(name, brain, src.rec);
      await tick(deps(name, handler), second);
      const text = async (t: string) => (await stepsOf(t)).map((x) => x.error ?? "").join("\n");
      expect(await text(first)).toContain("new_thing 1");
      expect(await text(second)).toContain("live 1");
      expect(await text(second)).toContain("new_thing 0");
      // the tally, read as the app does: its own role, the Brain named, in one transaction
      const c = await pool.connect();
      try {
        await c.query("begin");
        await c.query("set local role hq_app");
        await c.query("select set_config('hq.brain', $1, true)", [brain]);
        const rows = await c.query(
          "select key, n::text from tally_sum where batch_id = $1 and key like 'change:%'",
          [batch],
        );
        expect(rows.rows.map((r) => [r.key, r.n])).toEqual([["change:new_thing", "1"]]);
        await c.query("rollback");
      } finally {
        c.release();
      }
    });

    it("a fact about a company thing that a person was merged into goes live (line E2)", async () => {
      const brain = await newBrain();
      const src = await newRecord(brain);
      const parent = await newParent(brain);
      const sirket = await newThing(brain, "Örnek Şirket Bir", "company", "B");
      const kisi = await newThing(brain, "Örnek Kişi Bir", "role", "P");
      await asOwner("update thing set merged_into = $2 where id = $1", [kisi, sirket], true);
      const fact = await plant(brain, src, {
        thing: sirket,
        section: "B",
        checkedTask: parent,
        body: "Örnek Şirket Bir toplantı odasını kullanır.",
      });
      const { name, handler } = await newSorter();
      expect(
        await tick(deps(name, handler), await newSort(name, brain, src.rec, { parent })),
      ).toMatchObject({ state: "done" });
      expect(await claim(fact)).toMatchObject({ state: "live" });
      expect(await itemsOf(fact)).toEqual([]);
    });

    it("run twice writes nothing twice: the same task again, and a hand task after an event task", async () => {
      const s = await scenario();
      const { name, handler } = await newSorter();
      const task = await newSort(name, s.brain, s.src.rec, { parent: s.parent });
      expect(await tick(deps(name, handler), task)).toMatchObject({ state: "done" });
      const once = await snapshot(s.brain);
      expect(Number(once?.items)).toBe(6); // six waiting facts: the not sure one already had its item, the rest one each
      // The same task, taken again.
      await asOwner("update task set state = 'queued', lease_until = null where id = $1", [task]);
      expect(await tick(deps(name, handler), task)).toMatchObject({ state: "done" });
      expect(await snapshot(s.brain)).toEqual(once);
      // A hand task, which has no parent and so sorts every live fact of the record again.
      const hand = await newSort(name, s.brain, s.src.rec);
      expect(await tick(deps(name, handler), hand)).toMatchObject({ state: "done" });
      expect(await snapshot(s.brain)).toEqual(once);
      // And once more with the writes alone: the page's guards.
      const page = await data.sorting.read(s.brain, {
        recordId: s.src.rec,
        parentTaskId: null,
        after: null,
        page: 500,
        readPerFact: 20,
      });
      expect(page.facts).toHaveLength(6);
      // The step of the run that found nothing new to move counts no waiting fact and no reason.
      const handSorted = (await stepsOf(hand)).find((x) => x.verb === "sorted");
      expect(handSorted?.error).toMatch(
        /waiting 0 \(clash 0, touches_confirmed 0, area_money 0, area_people 0, low_confidence 0\)/,
      );
    });

    it("a run taken again after its lease ran out starts after its last stepped page and asks nothing twice", async () => {
      const brain = await newBrain();
      const oldSrc = await newRecord(brain);
      const src = await newRecord(brain);
      const parent = await newParent(brain);
      const yapi = await newThing(brain, "Örnek Yapı");
      const ids: string[] = [];
      for (let i = 0; i < 5; i++) {
        const k = `${letters(i + 1000)} ${letters(i + 2000)} ${letters(i + 3000)}`;
        await plant(brain, oldSrc, {
          thing: yapi,
          section: "Y",
          body: `Örnek Yapı ${k} hükmü [different]`,
        });
        ids.push(
          await plant(brain, src, {
            thing: yapi,
            section: "Y",
            checkedTask: parent,
            body: `Örnek Yapı ${k} hükmü`,
          }),
        );
      }
      const small = { ...config, page: 2 };
      const crash = { on: true };
      const { name, handler } = await newSorter((c) => {
        const real = sorterHandler(data, { ...c, page: small.page });
        return (task, card, tools) =>
          real(task, card, {
            ...tools,
            step: async (input) => {
              const written = await tools.step(input);
              if (input.verb === "sorted" && crash.on) throw new Error("the lease ran out");
              return written;
            },
          });
      });
      const task = await newSort(name, brain, src.rec, { parent });
      const first = await tick(deps(name, handler), task);
      expect(first).toMatchObject({ kind: "ran", state: "failed" });
      expect(fake.sent).toHaveLength(1); // page 1's two facts, one call
      crash.on = false;
      await asOwner("update task set state = 'queued', lease_until = null where id = $1", [task]);
      expect(await tick(deps(name, handler), task)).toMatchObject({ kind: "ran", state: "done" });
      // Pages 2 and 3: one call each. Nothing of page 1 is asked again.
      expect(fake.sent).toHaveLength(3);
      const firstTwo = ids.slice().sort().slice(0, 2);
      const bodies = (
        await asOwner<{ id: string; body: string }>(
          "select id::text, body from claim where id = any($1::uuid[])",
          [firstTwo],
          true,
        )
      ).map((r) => r.body);
      const newSide = (sent: ModelRequest) => {
        const lines = String(sent.messages[0]?.content ?? "").split("\n");
        const block = JSON.parse(lines[lines.indexOf("DATA START") + 1] as string) as {
          new: { statement: string }[];
        };
        return block.new.map((n) => n.statement);
      };
      expect(newSide(fake.sent[0] as ModelRequest).sort()).toEqual([...bodies].sort());
      for (const sent of fake.sent.slice(1)) {
        for (const b of bodies) expect(newSide(sent)).not.toContain(b);
      }
      const sorted = (await stepsOf(task)).filter((x) => x.verb === "sorted" && x.state === "ok");
      expect(sorted).toHaveLength(3);
      // All five are money facts: all five wait, and each has its one item.
      for (const id of ids) {
        expect(await claim(id)).toMatchObject({ state: "proposed" });
        expect(await itemsOf(id)).toHaveLength(1);
      }
    });

    /** Four facts of one page that each have an older fact to be judged against: two calls of two. */
    async function fourToJudge() {
      const brain = await newBrain();
      const oldSrc = await newRecord(brain);
      const src = await newRecord(brain);
      const parent = await newParent(brain);
      const yapi = await newThing(brain, "Örnek Yapı");
      const ids: string[] = [];
      for (let i = 0; i < 4; i++) {
        const k = `${letters(i + 4000)} ${letters(i + 5000)} ${letters(i + 6000)}`;
        await plant(brain, oldSrc, {
          thing: yapi,
          section: "B",
          body: `Örnek Yapı ${k} hükmü [different]`,
        });
        ids.push(
          await plant(brain, src, {
            thing: yapi,
            section: "B",
            checkedTask: parent,
            body: `Örnek Yapı ${k} hükmü`,
          }),
        );
      }
      const { name, handler } = await newSorter((c) =>
        sorterHandler(data, { ...c, compare: { ...c.compare, factsPerCall: 2 } }),
      );
      const task = await newSort(name, brain, src.rec, { parent });
      return { name, handler, task, ids };
    }

    it("review R2, 7: a call that answered is not paid again when the task runs again", async () => {
      const { name, handler, task, ids } = await fourToJudge();
      // The first call answers; the second meets an overloaded provider.
      fake.script = (request) => {
        fake.fail = new Error("Overloaded");
        Object.assign(fake.fail, { status: 529, errorType: "overloaded_error" });
        return answerOf(request);
      };
      const first = await tick(deps(name, handler), task);
      expect(first).toMatchObject({ kind: "ran", state: "failed" });
      expect(fake.sent).toHaveLength(2);
      // Nothing of the page was written.
      expect(
        await asOwner(
          "select 1 from claim where id = any($1::uuid[]) and change_kind is not null",
          [ids],
          true,
        ),
      ).toHaveLength(0);

      // The provider is back: only the call that failed is asked again.
      fake.fail = null;
      fake.script = answerOf;
      await asOwner("update task set state = 'queued', wake_at = now() where id = $1", [task]);
      expect(await tick(deps(name, handler), task)).toMatchObject({ kind: "ran", state: "done" });
      expect(fake.sent).toHaveLength(3);
      expect(
        await asOwner(
          "select 1 from claim where id = any($1::uuid[]) and change_kind is not null",
          [ids],
          true,
        ),
      ).toHaveLength(4);
    });

    /**
     * Six facts, each with an older fact to be judged against, on three pages of two: one call a page. "wrap"
     * changes the tools the handler gets (a held-back call).
     */
    async function threePages(wrap?: (tools: Tools) => Tools) {
      const brain = await newBrain();
      const oldSrc = await newRecord(brain);
      const src = await newRecord(brain);
      const parent = await newParent(brain);
      const yapi = await newThing(brain, "Örnek Yapı");
      const ids: string[] = [];
      for (let i = 0; i < 6; i++) {
        const k = `${letters(i + 7000)} ${letters(i + 8000)} ${letters(i + 9000)}`;
        await plant(brain, oldSrc, {
          thing: yapi,
          section: "B",
          body: `Örnek Yapı ${k} hükmü [different]`,
        });
        ids.push(
          await plant(brain, src, {
            thing: yapi,
            section: "B",
            checkedTask: parent,
            body: `Örnek Yapı ${k} hükmü`,
          }),
        );
      }
      const { name, handler } = await newSorter((c) => {
        const real = sorterHandler(data, {
          ...c,
          page: 2,
          compare: { ...c.compare, factsPerCall: 2 },
        });
        return wrap ? (task, card, tools) => real(task, card, wrap(tools)) : real;
      });
      const task = await newSort(name, brain, src.rec, { parent });
      // The pages run in the order of the facts' ids.
      const sorted = ids.slice().sort();
      return {
        name,
        handler,
        task,
        pages: [sorted.slice(0, 2), sorted.slice(2, 4), sorted.slice(4)],
      };
    }

    /** The file is sorted to its end; the middle page's facts wait for a person as low confidence. */
    async function middlePageToAPerson(t: Awaited<ReturnType<typeof threePages>>, reason: string) {
      const ran = await tick(deps(t.name, t.handler), t.task);
      expect(ran).toMatchObject({ kind: "ran", state: "done" });
      const sorted = (await stepsOf(t.task)).filter((x) => x.verb === "sorted" && x.state === "ok");
      expect(sorted).toHaveLength(3);
      for (const id of [...(t.pages[0] ?? []), ...(t.pages[2] ?? [])]) {
        expect(await claim(id)).toMatchObject({ state: "live" });
        expect(await itemsOf(id)).toHaveLength(0);
      }
      for (const id of t.pages[1] ?? []) {
        expect(await claim(id)).toMatchObject({ state: "proposed" });
        const items = await itemsOf(id);
        expect(items).toHaveLength(1);
        // As before task R2: a pair the model did not judge is low confidence, and the fact was not compared.
        expect(items[0]?.payload.reasons).toEqual(["low_confidence", "not_compared"]);
      }
      const notJudged = await asOwner<{ state: string; reason: string | null; target: string }>(
        "select state, reason, target from run_step where task_id = $1 and verb = 'not_judged'",
        [t.task],
      );
      expect(notJudged).toHaveLength(1);
      expect(notJudged[0]).toMatchObject({
        state: "failed",
        reason,
        target: expect.stringMatching(/^record:/),
      });
    }

    it("second review R2, 1: a 400 about one page's content sends that page to a person and sorts the pages after it", async () => {
      const t = await threePages();
      fake.during = async () => {
        fake.fail =
          fake.sent.length === 2 || fake.sent.length === 3
            ? Object.assign(new Error("Örnek: the request is not valid"), {
                status: 400,
                errorType: "invalid_request_error",
              })
            : null;
      };
      await middlePageToAPerson(t, "provider_refused");
      // Page 1's call, page 2's call and its one retry, page 3's call.
      expect(fake.sent).toHaveLength(4);
    });

    it("third review R2, 4: three calls in a row that the provider refuses with a 400 end the task failed", async () => {
      const t = await threePages();
      fake.during = async () => {
        fake.fail = Object.assign(new Error("Örnek: the request is not valid"), {
          status: 400,
          errorType: "invalid_request_error",
        });
      };
      const ran = await tick(deps(t.name, t.handler), t.task);
      expect(ran).toMatchObject({ kind: "ran", state: "failed" });
      // Each of the three calls was asked twice (line E2: one retry, and only one).
      expect(fake.sent).toHaveLength(6);
      const notJudged = await asOwner<{ state: string }>(
        "select state from run_step where task_id = $1 and verb = 'not_judged'",
        [t.task],
      );
      expect(notJudged).toHaveLength(3);
      const end = await asOwner<{ reason: string | null; error: string | null }>(
        "select reason, error from run_step where task_id = $1 order by n desc limit 1",
        [t.task],
      );
      expect(end[0]?.reason).toBe("provider_refused");
      expect(end[0]?.error).toMatch(/3 calls in a row could not be judged/);
      // The first two pages wait for a person as low confidence; the page of the third call was not written.
      for (const id of [...(t.pages[0] ?? []), ...(t.pages[1] ?? [])]) {
        expect(await claim(id)).toMatchObject({ state: "proposed" });
        expect((await itemsOf(id))[0]?.payload.reasons).toEqual(["low_confidence", "not_compared"]);
      }
      for (const id of t.pages[2] ?? []) expect(await itemsOf(id)).toHaveLength(0);
      expect(
        await asOwner(
          "select 1 from claim where id = any($1::uuid[]) and change_kind is not null",
          [t.pages[2] ?? []],
          true,
        ),
      ).toHaveLength(0);
    });

    it("third review R2, 8: a run taken again after a call that could not be judged asks nothing again", async () => {
      // The first run stops right after the note that keeps page 2's call, before the page is written.
      let notes = 0;
      const t = await threePages((tools) => ({
        ...tools,
        step: async (input) => {
          const written = await tools.step(input);
          if (input.kind === "note" && input.verb === "scored") {
            notes += 1;
            if (notes === 2) throw new Error("Örnek: the lease ran out");
          }
          return written;
        },
      }));
      fake.during = async () => {
        fake.fail =
          fake.sent.length === 2 || fake.sent.length === 3
            ? Object.assign(new Error("Örnek: the request is not valid"), {
                status: 400,
                errorType: "invalid_request_error",
              })
            : null;
      };
      const first = await tick(deps(t.name, t.handler), t.task);
      expect(first).toMatchObject({ kind: "ran", state: "failed" });
      expect(fake.sent).toHaveLength(3);
      for (const id of t.pages[1] ?? []) expect(await itemsOf(id)).toHaveLength(0);
      await asOwner("update task set state = 'queued', wake_at = now() where id = $1", [t.task]);
      // Taken again: page 2's call is not asked again; only page 3's is.
      await middlePageToAPerson(t, "provider_refused");
      // Page 1's call, page 2's call and its one retry, page 3's call.
      expect(fake.sent).toHaveLength(4);
    });

    it("second review R2, 1: a 413 about one page sends that page to a person and sorts the pages after it", async () => {
      const t = await threePages();
      fake.during = async () => {
        fake.fail =
          fake.sent.length === 2 || fake.sent.length === 3
            ? Object.assign(new Error("Örnek: too large"), {
                status: 413,
                errorType: "request_too_large",
              })
            : null;
      };
      await middlePageToAPerson(t, "provider_refused");
      // Page 1's call, page 2's call and its one retry, page 3's call.
      expect(fake.sent).toHaveLength(4);
    });

    it("second review R2, 1: a reply cut at max_tokens twice sends that page to a person and sorts the pages after it", async () => {
      const t = await threePages();
      // Page 2's call and its one try with the cap doubled are both cut, and so are the retry's two (line E2).
      fake.intercept = (req) =>
        fake.sent.length >= 2 && fake.sent.length <= 5 ? cutReply(MODEL, req.max_tokens) : null;
      await middlePageToAPerson(t, "bad_reply");
      expect(fake.sent).toHaveLength(6);
    });

    it("second review R2, 1: a call with too many personal values sends that page to a person and sorts the pages after it", async () => {
      let asked = 0;
      let held: Answer | null = null;
      const t = await threePages((tools) => ({
        ...tools,
        ask: async (input) => {
          asked += 1;
          if (asked !== 2 && asked !== 3) {
            held = null;
            return tools.ask(input);
          }
          // What the money wrapper answers for a call with more personal values of one kind than it can mask.
          held = {
            ok: false,
            why: "held_back",
            reason: "held back: too many personal values in one call",
            step: null as unknown as WrittenStep,
          };
          return held;
        },
        failure: () => (held && !held.ok ? failureOf(held) : tools.failure()),
      }));
      await middlePageToAPerson(t, "held_back");
      expect(fake.sent).toHaveLength(2);
    });

    it("second review R2, 1: a call with no route still ends the Sorter's task failed", async () => {
      const t = await threePages((tools) => ({
        ...tools,
        failure: () => ({
          passing: false,
          code: "other",
          words: "the model has no route or no price",
        }),
        ask: async (input) => {
          const got = await tools.ask(input);
          return got.ok
            ? ({ ok: false, why: "no_route", reason: "no route", step: got.step } as Answer)
            : got;
        },
      }));
      const ran = await tick(deps(t.name, t.handler), t.task);
      expect(ran).toMatchObject({ kind: "ran", state: "failed" });
      const end = await asOwner<{ reason: string | null }>(
        "select reason from run_step where task_id = $1 order by n desc limit 1",
        [t.task],
      );
      expect(end[0]?.reason).toBe("other");
      for (const id of t.pages.flat()) expect(await itemsOf(id)).toHaveLength(0);
    });

    it("a dry run writes nothing but steps", async () => {
      const s = await scenario();
      const before = await snapshot(s.brain);
      const { name, handler } = await newSorter();
      const task = await newSort(name, s.brain, s.src.rec, { parent: s.parent, dryRun: true });
      const done = await tick(deps(name, handler), task);
      expect(done).toMatchObject({ kind: "ran", state: "done" });
      expect(await snapshot(s.brain)).toEqual(before);
      const sorted = (await stepsOf(task)).filter((x) => x.verb === "sorted");
      expect(sorted).toHaveLength(1);
      expect(sorted[0]).toMatchObject({ state: "skipped" });
      expect(sorted[0]?.error).toContain("dry run: nothing written");
    });

    it("the seal: a fact planted in another Brain is never a candidate, and nothing is written with that Brain's id", async () => {
      const a = await newBrain();
      const b = await newBrain();
      const srcA = await newRecord(a);
      const srcB = await newRecord(b);
      const parent = await newParent(a);
      const thingA = await newThing(a, "Örnek Yapı");
      const thingB = await newThing(b, "Örnek Yapı");
      const other = await plant(b, srcB, {
        thing: thingB,
        section: "B",
        body: "Örnek Yapı kira bedeli aylık elli bin liradır [clash]",
      });
      const fact = await plant(a, srcA, {
        thing: thingA,
        section: "B",
        checkedTask: parent,
        body: "Örnek Yapı kira bedeli aylık altmış bin liradır",
      });
      const page = await data.sorting.read(a, {
        recordId: srcA.rec,
        parentTaskId: parent,
        after: null,
        page: 500,
        readPerFact: 20,
      });
      expect(page.facts.map((f) => f.id)).toEqual([fact]);
      expect(page.older).toEqual([]);
      const { name, handler } = await newSorter();
      const task = await newSort(name, a, srcA.rec, { parent });
      expect(await tick(deps(name, handler), task)).toMatchObject({ state: "done" });
      expect(fake.sent).toHaveLength(0);
      expect(await claim(fact)).toMatchObject({ state: "live" });
      expect(await claim(other)).toMatchObject({ state: "live" });
      expect(await asOwner("select 1 from claim_tie where brain_id = $1", [b], true)).toEqual([]);
      expect(await asOwner("select 1 from queue_item where brain_id = $1", [b], true)).toEqual([]);
      // Asked about Brain B's record with Brain A's name: nothing of B is read.
      const wrong = await data.sorting.read(a, {
        recordId: srcB.rec,
        parentTaskId: null,
        after: null,
        page: 500,
        readPerFact: 20,
      });
      expect(wrong.facts).toEqual([]);
    });

    it("no Brain words in queue_item or run_step", async () => {
      const s = await scenario(WORD);
      const { name, handler } = await newSorter();
      const task = await newSort(name, s.brain, s.src.rec, { parent: s.parent });
      expect(await tick(deps(name, handler), task)).toMatchObject({ state: "done" });
      // The word is in the model's request (it is data there) and in no row the live screen shows.
      expect(JSON.stringify(fake.sent[0]?.messages)).toContain(WORD);
      const items = await asOwner<{ n: string }>(
        `select count(*)::text n from queue_item
          where brain_id = $1 and (title ilike $2 or payload::text ilike $2 or coalesce(decision, '') ilike $2)`,
        [s.brain, `%${WORD}%`],
        true,
      );
      expect(items[0]?.n).toBe("0");
      const total = await asOwner<{ n: string }>(
        "select count(*)::text n from queue_item where brain_id = $1",
        [s.brain],
        true,
      );
      expect(Number(total[0]?.n)).toBeGreaterThan(5);
      const steps = await asOwner<{ n: string; all: string }>(
        `select count(*) filter (where concat_ws(' ', verb, target, error, message::text) ilike $2)::text as n,
                count(*)::text as all
           from run_step where task_id = $1`,
        [task, `%${WORD}%`],
      );
      expect(steps[0]?.n).toBe("0");
      expect(Number(steps[0]?.all)).toBeGreaterThan(1);
      // Not in the handover either.
      const handover = await asOwner<{ handover: string }>(
        "select handover from task where id = $1",
        [task],
      );
      expect(handover[0]?.handover).not.toContain(WORD);
    });

    it("the spot check over a batch of 30 records in 5 areas: at most 10 in all, 2 a record, 4 areas or more; none without a batch", {
      timeout: 120_000,
    }, async () => {
      const brain = await newBrain();
      const batch = randomUUID();
      const { name, handler } = await newSorter();
      const areas = ["B", "D", "N", "I", "H"];
      const records: string[] = [];
      for (let r = 0; r < 30; r++) {
        const src = await newRecord(brain, { batch });
        const thing = await newThing(brain, `Örnek Varlık ${letters(r + 50)}`);
        const parent = await newParent(brain);
        for (let i = 0; i < 12; i++) {
          await plant(brain, src, {
            thing,
            section: areas[i % 5],
            checkedTask: parent,
            body: `Örnek ${letters(r * 100 + i + 5000)} ${letters(r * 100 + i + 9000)} ${letters(i + 77)}`,
          });
        }
        records.push(src.rec);
        expect(
          await tick(deps(name, handler), await newSort(name, brain, src.rec, { parent })),
        ).toMatchObject({ state: "done" });
      }
      const spots = await asOwner<{
        record_id: string;
        area: string;
        claim_id: string;
        batch: string;
        task_id: string;
      }>(
        "select record_id::text, payload->>'area' as area, claim_id::text, payload->>'batch_id' as batch, task_id::text from queue_item where brain_id = $1 and kind = 'score'",
        [brain],
        true,
      );
      expect(spots.length).toBeLessThanOrEqual(10);
      expect(spots.length).toBe(10);
      const perRecord = new Map<string, number>();
      for (const sp of spots) perRecord.set(sp.record_id, (perRecord.get(sp.record_id) ?? 0) + 1);
      expect(Math.max(...perRecord.values())).toBeLessThanOrEqual(2);
      expect(new Set(spots.map((x) => x.area)).size).toBeGreaterThanOrEqual(4);
      expect(spots.every((x) => x.batch === batch)).toBe(true);
      // Each spot check is a live fact, never moved, with the fixed title.
      for (const sp of spots) expect(await claim(sp.claim_id)).toMatchObject({ state: "live" });
      const titles = await asOwner<{ title: string; worker: string }>(
        "select distinct title, worker from queue_item where brain_id = $1 and kind = 'score'",
        [brain],
        true,
      );
      expect(titles).toEqual([{ title: "Kontrol örneği", worker: name }]);
      // A record with no batch gets none, and the full batch takes no more.
      const loose = await newRecord(brain);
      const parent = await newParent(brain);
      const thing = await newThing(brain, "Örnek Tek");
      for (let i = 0; i < 12; i++)
        await plant(brain, loose, {
          thing,
          section: areas[i % 5],
          checkedTask: parent,
          body: `Örnek tek ${letters(i + 8000)} ${letters(i + 8500)}`,
        });
      expect(
        await tick(deps(name, handler), await newSort(name, brain, loose.rec, { parent })),
      ).toMatchObject({ state: "done" });
      expect(
        await asOwner("select 1 from queue_item where record_id = $1", [loose.rec], true),
      ).toEqual([]);
    });

    it("a confirmed fact is compared even when the thing has more than 20 newer facts", async () => {
      const brain = await newBrain();
      const oldSrc = await newRecord(brain);
      const src = await newRecord(brain);
      const parent = await newParent(brain);
      const yapi = await newThing(brain, "Örnek Yapı");
      const confirmed = await plant(brain, oldSrc, {
        thing: yapi,
        section: "B",
        trust: "confirmed",
        ageDays: 400,
        body: "Örnek Yapı sözleşme süresi beş yıldır [newer]",
      });
      for (let i = 0; i < 25; i++) {
        await plant(brain, oldSrc, {
          thing: yapi,
          section: "B",
          ageDays: 30 - i,
          body: `Örnek Yapı ${letters(i + 4000)} ${letters(i + 4500)} notu [different]`,
        });
      }
      const fact = await plant(brain, src, {
        thing: yapi,
        section: "B",
        checkedTask: parent,
        body: "Örnek Yapı sözleşme süresi yedi yıldır",
      });
      const { name, handler } = await newSorter();
      const task = await newSort(name, brain, src.rec, { parent });
      expect(await tick(deps(name, handler), task)).toMatchObject({ state: "done" });
      expect(await claim(fact)).toMatchObject({ state: "proposed" });
      const items = await itemsOf(fact);
      expect(items).toHaveLength(1);
      expect(items[0]?.payload.reasons).toEqual(["touches_confirmed"]);
      expect(items[0]?.payload.other_claim_ids).toEqual([confirmed]);
    }, 10_000);

    it("a confirmed fact a person typed, with no passage, is compared too", async () => {
      const brain = await newBrain();
      const src = await newRecord(brain);
      const parent = await newParent(brain);
      const yapi = await newThing(brain, "Örnek Yapı");
      const typed = await plant(brain, src, {
        thing: yapi,
        section: "B",
        trust: "confirmed",
        bare: true,
        body: "Örnek Yapı kira bedeli aylık elli bin liradır [clash]",
      });
      const fact = await plant(brain, src, {
        thing: yapi,
        section: "B",
        checkedTask: parent,
        body: "Örnek Yapı kira bedeli aylık altmış bin liradır",
      });
      const { name, handler } = await newSorter();
      // The typed fact belongs to no record; the new fact's own record is another one in the Brain.
      const own = await newSort(name, brain, src.rec, { parent });
      expect(await tick(deps(name, handler), own)).toMatchObject({ state: "done" });
      expect(await claim(fact)).toMatchObject({ state: "proposed" });
      const items = await itemsOf(fact);
      expect(items[0]?.kind).toBe("clash");
      expect(items[0]?.payload.reasons).toEqual(["clash", "touches_confirmed"]);
      expect(items[0]?.payload.other_claim_ids).toEqual([typed]);
    });

    it("a fact with no thing is compared only with facts whose period overlaps", async () => {
      const brain = await newBrain();
      const oldSrc = await newRecord(brain);
      const src = await newRecord(brain);
      const parent = await newParent(brain);
      const apart = await plant(brain, oldSrc, {
        thing: null,
        section: "B",
        trueFrom: "2025-01-01",
        trueTo: "2025-12-31",
        body: "Örnek kira bedeli aylık elli bin liradır [clash]",
      });
      const overlap = await plant(brain, oldSrc, {
        thing: null,
        section: "B",
        trueFrom: "2026-03-15",
        body: "Örnek kira bedeli aylık kırk bin liradır [clash]",
      });
      const fact = await plant(brain, src, {
        thing: null,
        section: "B",
        checkedTask: parent,
        trueFrom: "2026-03-01",
        trueTo: "2026-03-31",
        body: "Örnek kira bedeli aylık altmış bin liradır",
      });
      const { name, handler } = await newSorter();
      const task = await newSort(name, brain, src.rec, { parent });
      expect(await tick(deps(name, handler), task)).toMatchObject({ state: "done" });
      const ties = await asOwner<{ to_id: string }>(
        "select to_id::text from claim_tie where from_id = $1",
        [fact],
        true,
      );
      expect(ties.map((t) => t.to_id)).toEqual([overlap]);
      expect(ties.map((t) => t.to_id)).not.toContain(apart);
      expect((await itemsOf(fact))[0]?.payload.other_claim_ids).toEqual([overlap]);
    });

    it("a live fact with a spot check that later has to wait gets its spot check closed, and keeps one open item", async () => {
      const brain = await newBrain();
      const batch = randomUUID();
      const oldSrc = await newRecord(brain);
      const src = await newRecord(brain, { batch });
      const parent = await newParent(brain);
      const yapi = await newThing(brain, "Örnek Yapı");
      const fact = await plant(brain, src, {
        thing: yapi,
        section: "B",
        checkedTask: parent,
        body: "Örnek Yapı kira bedeli aylık altmış bin liradır",
      });
      const { name, handler } = await newSorter();
      expect(
        await tick(deps(name, handler), await newSort(name, brain, src.rec, { parent })),
      ).toMatchObject({ state: "done" });
      const spot = await asOwner<{ id: string; state: string }>(
        "select id::text, state from queue_item where claim_id = $1 and kind = 'score'",
        [fact],
        true,
      );
      expect(spot).toHaveLength(1);
      expect(spot[0]?.state).toBe("open");
      expect(await claim(fact)).toMatchObject({ state: "live" });
      // Later another record of the drop is read, and an older fact now clashes with it.
      await plant(brain, oldSrc, {
        thing: yapi,
        section: "B",
        body: "Örnek Yapı kira bedeli aylık elli bin liradır [clash]",
      });
      const hand = await newSort(name, brain, src.rec);
      expect(await tick(deps(name, handler), hand)).toMatchObject({ state: "done" });
      expect(await claim(fact)).toMatchObject({ state: "proposed" });
      const all = await asOwner<{ kind: string; state: string; decision: string | null }>(
        "select kind, state, decision from queue_item where claim_id = $1 order by kind",
        [fact],
        true,
      );
      expect(all).toEqual([
        { kind: "clash", state: "open", decision: null },
        { kind: "score", state: "dismissed", decision: "superseded" },
      ]);
      // And once more: nothing new.
      const once = await snapshot(brain);
      expect(await tick(deps(name, handler), await newSort(name, brain, src.rec))).toMatchObject({
        state: "done",
      });
      expect(await snapshot(brain)).toEqual(once);
    });

    it("a run that lost its lease after the write and before the step writes the page again and nothing new", async () => {
      const s = await scenario();
      const crash = { on: true };
      const { name, handler } = await newSorter((c) => {
        const real = sorterHandler(data, c);
        return (task, card, tools) =>
          real(task, card, {
            ...tools,
            step: async (input) => {
              if (input.verb === "sorted" && crash.on) throw new Error("the lease ran out");
              return tools.step(input);
            },
          });
      });
      const task = await newSort(name, s.brain, s.src.rec, { parent: s.parent });
      expect(await tick(deps(name, handler), task)).toMatchObject({ kind: "ran", state: "failed" });
      const written = await snapshot(s.brain);
      expect(fake.sent).toHaveLength(1);
      expect(Number(written?.items)).toBe(6);
      crash.on = false;
      await asOwner("update task set state = 'queued', lease_until = null where id = $1", [task]);
      expect(await tick(deps(name, handler), task)).toMatchObject({ kind: "ran", state: "done" });
      // The page was read and decided again, from the answers the first run kept: nothing is paid twice
      // (review R2, finding 7; it was asked again before) ...
      expect(fake.sent).toHaveLength(1);
      // ... and wrote nothing new.
      expect(await snapshot(s.brain)).toEqual(written);
      const sorted = (await stepsOf(task)).filter((x) => x.verb === "sorted" && x.state === "ok");
      expect(sorted).toHaveLength(1);
    });

    it("the scale: 3,000 live facts about 60 things, a record of 2,000 new ones, in 4 pages", async () => {
      const brain = await newBrain();
      const oldSrc = await newRecord(brain, { title: "Örnek eski toplu belge" });
      const batch = randomUUID();
      const src = await newRecord(brain, { title: "Örnek yeni toplu belge", batch });
      const parent = await newParent(brain);
      const AREAS = ["I", "B", "D", "N", "P", "Y"];
      const things: { id: string; word: string; area: string }[] = [];
      for (let k = 0; k < 60; k++) {
        const word = `varlik${letters(k + 200)}`;
        const area = AREAS[k % 6] as string;
        things.push({ id: await newThing(brain, `Örnek ${word}`, "company", area), word, area });
      }
      const fresh: string[] = [];
      for (let k = 0; k < 30; k++)
        fresh.push(await newThing(brain, `Örnek yeni ${letters(k + 400)}`));
      const known = things.filter((t) => ["I", "B", "D", "N"].includes(t.area));

      type Row = Plant & {
        thing: string;
        section: string;
        trust: string;
        short: string;
        age?: number;
      };
      const olds: Row[] = [];
      const news: Row[] = [];
      // 200 planted pairs on the known things: an older fact with a mark, and the new fact that meets it.
      const marks = [
        ...Array.from({ length: 80 }, () => ["same", "checked", "live-same"] as const),
        ...Array.from({ length: 40 }, () => ["clash", "checked", "clash"] as const),
        ...Array.from({ length: 20 }, () => ["newer", "confirmed", "confirmed"] as const),
        ...Array.from({ length: 20 }, () => ["newer", "checked", "live-updated"] as const),
        ...Array.from({ length: 40 }, () => ["different", "checked", "live-different"] as const),
      ];
      marks.forEach(([mark, trust, expectAs], i) => {
        const t = known[i % known.length] as (typeof known)[number];
        const words = `${letters(i + 10000)} ${letters(i + 20000)} ${letters(i + 30000)} ${letters(i + 40000)}`;
        olds.push({
          thing: t.id,
          section: t.area,
          trust,
          short: "old",
          age: 60,
          body: `${t.word} ${words} [${mark}]`,
        });
        news.push({
          thing: t.id,
          section: t.area,
          trust: "checked",
          short: `known:${expectAs}`,
          body: `${t.word} ${words}`,
        });
      });
      // The rest of the 3,000 older facts: filler that shares at most the thing's own word.
      for (let i = 0; olds.length < 3000; i++) {
        const t = things[i % 60] as (typeof things)[number];
        olds.push({
          thing: t.id,
          section: t.area,
          trust: "checked",
          short: "old",
          age: 86400 + i,
          body: `${t.word} ${letters(i + 50000)} ${letters(i + 60000)} ${letters(i + 70000)} ${letters(i + 80000)}`,
        });
      }
      const text = (i: number) =>
        `${letters(i + 90000)} ${letters(i + 91000)} ${letters(i + 92000)} ${letters(i + 93000)}`;
      for (let i = 0; i < 100; i++)
        news.push({
          thing: fresh[i % 30] as string,
          section: "P",
          trust: "checked",
          short: "people",
          body: `Örnek kişi ${text(i)}`,
        });
      for (let i = 0; i < 100; i++)
        news.push({
          thing: fresh[i % 30] as string,
          section: "Y",
          trust: "checked",
          short: "money",
          body: `Örnek para ${text(i + 200)}`,
        });
      for (let i = 0; i < 100; i++)
        news.push({
          thing: fresh[i % 30] as string,
          section: "B",
          trust: "draft",
          verdict: "not_sure",
          short: "low",
          body: `Örnek şüphe ${text(i + 400)}`,
        } as Row);
      for (let i = 0; news.length < 2000; i++)
        news.push({
          thing: fresh[i % 30] as string,
          section: AREAS[i % 4] as string,
          trust: "checked",
          short: "plain",
          body: `Örnek düz ${text(i + 600)}`,
        });

      const bulk = (b: string, s: Src, rows: Row[], parentTask: string | null) =>
        asOwner(
          `insert into claim (brain_id, kind, about_id, section_code, short, body, origin, record_id, passage_id, quote,
                              trust, check_verdict, checked_by_worker, checked_by_version, checked_task_id, checked_at,
                              confirmed_by, confirmed_at, state, date_basis, worker, sensitivity, created_at)
           select $1, 'fact', x.thing::uuid, x.section, x.short, x.body, 'worker', $2::uuid, $3::uuid, x.body,
                  x.trust, x.verdict, 'ornek-checker', 1, $4::uuid, now(),
                  case when x.trust = 'confirmed' then $5::uuid end, case when x.trust = 'confirmed' then now() end,
                  'live', 'stated', 'ornek-reader', 2, now() - x.age * interval '1 second'
             from jsonb_to_recordset($6::jsonb) as x(thing text, section text, short text, body text, trust text, verdict text, age int)`,
          [
            b,
            s.rec,
            s.passage,
            parentTask,
            person,
            JSON.stringify(
              rows.map((r) => ({
                thing: r.thing,
                section: r.section,
                short: r.short,
                body: r.body,
                trust: r.trust,
                verdict: (r as { verdict?: string }).verdict ?? "holds",
                age: r.age ?? 0,
              })),
            ),
          ],
          true,
        );
      await bulk(brain, oldSrc, olds, null);
      await bulk(brain, src, news, parent);
      expect(
        Number(
          (
            await asOwner<{ n: string }>(
              "select count(*)::text n from claim where brain_id = $1 and state = 'live'",
              [brain],
              true,
            )
          )[0]?.n,
        ),
      ).toBe(5000);

      const seen: string[] = [];
      const counted = createData(countingPool(pool, seen));
      const { name, handler } = await newSorter((c) => sorterHandler(counted, c));
      const task = await newSort(name, brain, src.rec, { parent });
      // The loop's own rounds (the owner round reads every Brain) run once on the first tick: let them, then count.
      await tick(deps(name, handler, counted), randomUUID());
      seen.length = 0;
      const started = performance.now();
      const done = await tick(deps(name, handler, counted), task);
      const seconds = (performance.now() - started) / 1000;
      expect(done).toMatchObject({ kind: "ran", state: "done" });

      // Four pages of 500, and the model asked ceil(facts with older facts / 20) times for each page.
      const ordered = await asOwner<{ id: string; short: string }>(
        "select id::text, short from claim where record_id = $1 order by id",
        [src.rec],
        true,
      );
      expect(ordered).toHaveLength(2000);
      let expectedCalls = 0;
      for (let p = 0; p < 4; p++) {
        expectedCalls += Math.ceil(
          ordered.slice(p * 500, p * 500 + 500).filter((f) => f.short.startsWith("known:")).length /
            20,
        );
      }
      expect(fake.sent).toHaveLength(expectedCalls);
      const steps = await stepsOf(task);
      expect(steps.filter((x) => x.verb === "sorted")).toHaveLength(4);

      // Every planted case is sorted as planted.
      const rows = await asOwner<{
        short: string;
        state: string;
        kind: string | null;
        title: string | null;
        ties: string;
      }>(
        `select c.short, c.state, q.kind, q.title,
                (select count(*)::text from claim_tie t where t.from_id = c.id and t.tie = 'clashes') as ties
           from claim c left join queue_item q on q.claim_id = c.id and q.kind <> 'score'
          where c.record_id = $1`,
        [src.rec],
        true,
      );
      const by = (short: string) => rows.filter((r) => r.short === short);
      for (const live of [
        "known:live-same",
        "known:live-updated",
        "known:live-different",
        "plain",
      ]) {
        expect(
          by(live).every((r) => r.state === "live" && r.kind === null),
          live,
        ).toBe(true);
      }
      expect(by("known:clash")).toHaveLength(40);
      expect(
        by("known:clash").every(
          (r) =>
            r.state === "proposed" && r.kind === "clash" && r.title === "Çelişki" && r.ties === "1",
        ),
      ).toBe(true);
      expect(
        by("known:confirmed").every(
          (r) =>
            r.state === "proposed" &&
            r.kind === "approve" &&
            r.title === "Onaylı bilgiye dokunuyor" &&
            r.ties === "0",
        ),
      ).toBe(true);
      expect(
        by("people").every((r) => r.state === "proposed" && r.title === "Riskli alan: İnsanlar"),
      ).toBe(true);
      expect(
        by("money").every(
          (r) => r.state === "proposed" && r.title === "Riskli alan: Para ve kurallar",
        ),
      ).toBe(true);
      expect(by("low").every((r) => r.state === "proposed" && r.title === "Düşük güven")).toBe(
        true,
      );
      expect(rows.filter((r) => r.state === "proposed")).toHaveLength(360);
      expect(new Set(rows.filter((r) => r.kind !== null).map((r) => r.short)).size).toBe(5);
      const spots = await asOwner<{ n: string }>(
        "select count(*)::text n from queue_item where brain_id = $1 and kind = 'score'",
        [brain],
        true,
      );
      expect(Number(spots[0]?.n)).toBe(2);

      // The statements of the Sorter's own data module, per page: few, and the same for every size.
      const mine = seen.filter(isSorterStatement);
      const perPage = mine.length / 4;
      // A small record, one page, for comparison.
      const smallSrc = await newRecord(brain, { batch });
      const smallParent = await newParent(brain);
      await bulk(brain, smallSrc, news.slice(1900, 1930), smallParent);
      seen.length = 0;
      const small = await newSort(name, brain, smallSrc.rec, { parent: smallParent });
      expect(await tick(deps(name, handler, counted), small)).toMatchObject({ state: "done" });
      const smallPer = seen.filter(isSorterStatement).length;
      console.log(
        `sorter scale: 2000 facts in ${seconds.toFixed(2)} s, 4 pages, ${expectedCalls} model calls, ` +
          `${mine.length} sorter statements (${perPage} a page), small record ${smallPer} in 1 page`,
      );
      // Thread M: 26, one more a page: the Brain's lock for the Sorter's writes (lockSorterWrites).
      expect(
        perPage,
        `${perPage} a page; the statements, with how many of each:\n${countedText(mine)}`,
      ).toBeLessThanOrEqual(26); // was 21: the clash group is its own statement (data.md), two more a page at most; 23 until B10A, then two more: the write locks its items, then its facts
      // A1.2: one more a run, not a page: the job's notes are read once a run, in its Brain (data/jobs.ts, notesOfStep).
      expect(smallPer).toBeLessThanOrEqual(27);
      expect(Math.abs(perPage - smallPer)).toBeLessThanOrEqual(6); // was 4: a page with clashes sends the group statement

      // A second run writes 0 rows.
      const after = await snapshot(brain);
      const again = await newSort(name, brain, src.rec);
      expect(await tick(deps(name, handler, counted), again)).toMatchObject({ state: "done" });
      expect(await snapshot(brain)).toEqual(after);
    }, 300_000);
  });
}

/**
 * The statements, each with how many times it was sent, the first 80 characters of it. In the test's message when the
 * count is over: it was 32 a page against 26 once in CI (11 Dec, a runner 3 times slower than usual, 2 more statements
 * for every model call), and that run could not say which statements the 24 were.
 */
function countedText(statements: string[]): string {
  const by = new Map<string, number>();
  for (const sql of statements) {
    const key = sql.replace(/\s+/g, " ").trim().slice(0, 80);
    by.set(key, (by.get(key) ?? 0) + 1);
  }
  return [...by].map(([key, n]) => `${String(n).padStart(4)} x ${key}`).join("\n");
}

/** A statement of the Sorter's data module: one that reads or writes knowledge, or takes its locks. */
function isSorterStatement(sql: string): boolean {
  if (/run_step|\btask\b|worker_card|budget|model_|\bhold\b/.test(sql)) return false;
  return (
    /\b(claim|claim_tie|queue_item|record|thing|section|brain)\b/.test(sql) ||
    sql.includes("hashtextextended") ||
    sql.includes("set_config('hq.brain'")
  );
}

/** A pool whose connections record every statement they are given. */
function countingPool(inner: DbPool, seen: string[]): DbPool {
  return {
    connect: async () => {
      const c = await inner.connect();
      return {
        query: (sql: string, values?: unknown[]) => {
          seen.push(sql);
          return c.query(sql, values);
        },
        release: (destroy?: boolean) => c.release(destroy),
      } as DbClient;
    },
  };
}
