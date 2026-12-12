// Task E4: the Matcher, on a real database. Code only, so no model. Made-up "Örnek" data only.
// Each test makes its own Brains, so test files at the same time do not meet.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createData, type Data } from "../../src/data/index.js";
import { nodePool } from "../../src/platform/node.js";
import { type MatchAction, planMatches } from "../../src/work/match.js";
import { matcherHandler } from "../../src/work/matcher.js";
import { tick } from "../../src/work/run.js";
import { FakeModel } from "../support/model.js";
import { TestClock } from "../support/platform.js";
import { ACCESS_URL, asOwner, unique } from "./support.js";

const SHARED = new Set(["info", "iletisim"]);

describe("the Matcher (E4)", () => {
  let pool: ReturnType<typeof nodePool>;
  let data: Data;
  const clock = new TestClock();

  beforeAll(async () => {
    pool = nodePool(ACCESS_URL, () => {});
    data = createData(pool);
    const have = await asOwner(
      "select 1 from worker_card where worker = 'matcher' and status = 'current'",
    );
    if (have.length === 0) {
      const card = {
        worker: "matcher",
        budget: { usd: 0, tool_calls: 0, seconds: 30 },
        writes: [],
        starts_on: ["claims.checked"],
        keep_messages: false,
      };
      try {
        await asOwner(
          "insert into worker_card (worker, n, card, status) values ('matcher', 1, $1::jsonb, 'current')",
          [JSON.stringify(card)],
        );
      } catch {
        // another test file wrote it at the same moment
      }
    }
  });
  afterAll(async () => {
    await pool.end();
  });

  const newBrain = async () =>
    (
      await asOwner<{ id: string }>(
        "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Şirket') returning id::text",
        [unique("ornek-match")],
      )
    )[0]?.id ?? "";

  let tick_ = 0;
  async function thing(brain: string, name: string, kind: string, stated?: number, id?: string) {
    tick_ += 1;
    return (
      (
        await asOwner<{ id: string }>(
          `insert into thing (id, brain_id, kind, name, section_code, sensitivity_stated, created_at)
           values (coalesce($7::uuid, gen_random_uuid()), $1, $2, $3, $4, $5,
                   now() - make_interval(secs => 1000 - $6::int)) returning id::text`,
          [brain, kind, name, kind === "role" ? "P" : "B", stated ?? null, tick_, id ?? null],
          true,
        )
      )[0]?.id ?? ""
    );
  }

  async function passageOf(brain: string) {
    const rec = await asOwner<{ id: string }>(
      `insert into record (brain_id, kind, origin, title, sensitivity)
       values ($1, 'note', 'typed', 'Örnek not', 1) returning id::text`,
      [brain],
      true,
    );
    const p = await asOwner<{ id: string }>(
      "insert into passage (record_id, brain_id, body, sensitivity) values ($1, $2, 'Örnek metin.', 1) returning id::text",
      [rec[0]?.id, brain],
      true,
    );
    return { record: rec[0]?.id ?? "", passage: p[0]?.id ?? "" };
  }

  /** A Checked fact about a thing, with an optional key. */
  async function fact(
    brain: string,
    about: string,
    p: { record: string; passage: string } | null,
    key?: [string, string],
  ) {
    return (
      (
        await asOwner<{ id: string }>(
          `insert into claim (brain_id, kind, section_code, short, body, origin, state, about_id,
                              record_id, passage_id, trust, check_verdict, checked_by_worker,
                              checked_at, key_kind, key_value, sensitivity_stated)
           values ($1, 'fact', 'B', 'Örnek', 'Örnek cümle.', 'hand', 'live', $2, $3, $4,
                   'checked', 'holds', 'ornek-checker', now(), $5, $6, $7) returning id::text`,
          [
            brain,
            about,
            p?.record ?? null,
            p?.passage ?? null,
            key?.[0] ?? null,
            key?.[1] ?? null,
            key?.[0] === "email" ? 3 : null,
          ],
          true,
        )
      )[0]?.id ?? ""
    );
  }

  async function run(brain: string, dryRun = false, subgroupAt?: (slug: string) => number) {
    const task = (
      await asOwner<{ id: string }>(
        `insert into task (brain_id, worker, kind, trigger, budget_usd, dry_run, state)
         values ($1, 'matcher', 'match', 'hand', 0, $2, 'queued') returning id::text`,
        [brain, dryRun],
      )
    )[0]?.id as string;
    const done = await tick(
      {
        data,
        provider: new FakeModel(),
        clock,
        log: () => {},
        handlers: { matcher: matcherHandler(data, SHARED, subgroupAt) },
        settleMs: 100,
      },
      task,
    );
    if (done.kind !== "ran" || done.state !== "done")
      throw new Error(`not done: ${JSON.stringify(done)}`);
    return { task, why: done.why };
  }

  const matches = (brain: string) =>
    asOwner<{
      id: string;
      a_id: string;
      b_id: string;
      basis: string;
      state: string;
      evidence: string[];
    }>(
      "select id::text, a_id::text, b_id::text, basis, state, evidence::text[] from thing_match where brain_id = $1 order by created_at, id",
      [brain],
      true,
    );
  const things = (brain: string) =>
    asOwner<{ id: string; merged_into: string | null; sensitivity: number }>(
      "select id::text, merged_into::text, sensitivity from thing where brain_id = $1 order by name, id",
      [brain],
      true,
    );
  const queue = (brain: string) =>
    asOwner<{ title: string; payload: Record<string, string>; state: string; task_id: string }>(
      "select title, payload, state, task_id::text from queue_item where brain_id = $1 and kind = 'match'",
      [brain],
      true,
    );

  it("two people with one name and no key stay apart, with a suggestion for a person", async () => {
    const b = await newBrain();
    const a1 = await thing(b, "Örnek Ayşe", "role");
    const a2 = await thing(b, "Örnek Ayşe", "role");
    const done = await run(b);
    expect(done.why).toBe("Merged 0, suggested 1, kept apart 0.");
    const m = await matches(b);
    expect(m).toHaveLength(1);
    expect(m[0]).toMatchObject({ basis: "suggested", state: "suggested" });
    expect([m[0]?.a_id, m[0]?.b_id].sort()).toEqual([a1, a2].sort());
    expect((await things(b)).every((t) => t.merged_into === null)).toBe(true);
    const q = await queue(b);
    expect(q).toHaveLength(1);
    expect(q[0]?.state).toBe("open");
    expect(q[0]?.title).toBe("Bu iki kişi aynı kişi mi?");
    expect(Object.keys(q[0]?.payload ?? {}).sort()).toEqual(["a_id", "b_id", "match_id"]);
    expect(q[0]?.payload.match_id).toBe(m[0]?.id);
  }, 10_000);

  it("the same tax number merges, the newer thing goes into the older, facts keep their first thing", async () => {
    const b = await newBrain();
    const old = await thing(b, "Örnek Yapı A.Ş.", "org");
    const young = await thing(b, "Örnek Yapi Anonim", "company");
    const c1 = await fact(b, old, await passageOf(b), ["tax_no", "1234567890"]);
    const c2 = await fact(b, young, await passageOf(b), ["tax_no", "1234567890"]);
    const done = await run(b);
    expect(done.why).toBe("Merged 1, suggested 0, kept apart 0.");
    const m = await matches(b);
    expect(m).toMatchObject([{ a_id: old, b_id: young, basis: "hard_key", state: "merged" }]);
    expect([...(m[0]?.evidence ?? [])].sort()).toEqual([c1, c2].sort());
    expect(await things(b)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: young, merged_into: old }),
        expect.objectContaining({ id: old, merged_into: null }),
      ]),
    );
    const about = await asOwner<{ id: string; about_id: string }>(
      "select id::text, about_id::text from claim where id = any($1::uuid[]) order by id",
      [[c1, c2]],
      true,
    );
    expect(Object.fromEntries(about.map((r) => [r.id, r.about_id]))).toEqual({
      [c1]: old,
      [c2]: young,
    });
    expect(await queue(b)).toEqual([]);
  });

  it("a work e-mail in a one-name passage merges two people; with two names in it, only a suggestion", async () => {
    const b = await newBrain();
    const p1 = await passageOf(b);
    const p2 = await passageOf(b);
    const p3 = await passageOf(b);
    const x = await thing(b, "Örnek Ayşe", "role");
    const y = await thing(b, "Örnek Ayşe Yıldız", "role");
    await fact(b, x, p1, ["email", "ayse@ornek-sirket.test"]);
    await fact(b, y, p2, ["email", "ayse@ornek-sirket.test"]);
    const u = await thing(b, "Örnek Veli", "role");
    const w = await thing(b, "Örnek Kemal", "role");
    await fact(b, u, p3, ["email", "ortak@ornek-sirket.test"]);
    await fact(b, w, p3, ["email", "ortak@ornek-sirket.test"]);
    await run(b);
    const m = await matches(b);
    expect(m.find((r) => r.a_id === x)).toMatchObject({
      b_id: y,
      basis: "hard_key",
      state: "merged",
    });
    const second = m.find((r) => [r.a_id, r.b_id].includes(u));
    expect(second).toMatchObject({ basis: "suggested", state: "suggested" });
    const t = await things(b);
    expect(t.find((r) => r.id === u)?.merged_into).toBeNull();
    expect(t.find((r) => r.id === w)?.merged_into).toBeNull();
  });

  it("a shared address does not merge", async () => {
    const b = await newBrain();
    const p1 = await passageOf(b);
    const p2 = await passageOf(b);
    const x = await thing(b, "Örnek Ayşe", "role");
    const y = await thing(b, "Örnek Veli", "role");
    await fact(b, x, p1, ["email", "info@ornek-sirket.test"]);
    await fact(b, y, p2, ["email", "info@ornek-sirket.test"]);
    await run(b);
    expect(await matches(b)).toEqual([]);
    expect((await things(b)).every((t) => t.merged_into === null)).toBe(true);
  });

  it("a refused pair stays refused", async () => {
    const b = await newBrain();
    await thing(b, "Örnek Ayşe", "role");
    await thing(b, "Örnek Ayşe", "role");
    await run(b);
    const person = (
      await asOwner<{ id: string }>(
        "insert into person (email, name) values ($1, 'Örnek Kişi') returning id::text",
        [`${unique()}@example.com`],
      )
    )[0]?.id;
    const first = (await matches(b))[0];
    await asOwner(
      "update thing_match set state = 'refused', decided_by = $2, decided_at = now() where id = $1",
      [first?.id, person],
      true,
    );
    await asOwner(
      "update queue_item set state = 'dismissed' where brain_id = $1 and kind = 'match'",
      [b],
      true,
    );
    const done = await run(b);
    expect(done.why).toBe("Merged 0, suggested 0, kept apart 1.");
    expect(await matches(b)).toHaveLength(1);
    expect((await matches(b))[0]?.state).toBe("refused");
    expect((await queue(b)).filter((q) => q.state === "open")).toEqual([]);
    expect(await queue(b)).toHaveLength(1);
  });

  it("running twice changes nothing", async () => {
    const b = await newBrain();
    const old = await thing(b, "Örnek Yapı A.Ş.", "org");
    const young = await thing(b, "Örnek Yapı", "org");
    await fact(b, old, await passageOf(b), ["tax_no", "5555555555"]);
    await fact(b, young, await passageOf(b), ["tax_no", "5555555555"]);
    await thing(b, "Örnek Ayşe", "role");
    await thing(b, "Örnek Ayşe", "role");
    await run(b);
    const snapshot = async () => ({
      m: await matches(b),
      t: await things(b),
      q: await queue(b),
    });
    const before = await snapshot();
    expect(before.m).toHaveLength(2);
    const again = await run(b);
    expect(again.why).toBe("Merged 0, suggested 0, kept apart 0.");
    expect(await snapshot()).toEqual(before);
  });

  it("undo of a merge restores both things exactly, levels included, and the pair stays refused", async () => {
    const b = await newBrain();
    const old = await thing(b, "Örnek Yapı A.Ş.", "org");
    const young = await thing(b, "Örnek Yapı", "org", 3); // a level stated by hand
    await fact(b, old, await passageOf(b), ["tax_no", "7777777777"]);
    await fact(b, young, await passageOf(b), ["tax_no", "7777777777"]);
    const aboutOld = await fact(b, old, null);
    const levels = async () => ({
      t: await things(b),
      c: await asOwner<{ id: string; about_id: string; sensitivity: number }>(
        "select id::text, about_id::text, sensitivity from claim where brain_id = $1 order by id",
        [b],
        true,
      ),
    });
    const before = await levels();
    expect(before.t.find((t) => t.id === old)?.sensitivity).toBe(1);
    expect(before.t.find((t) => t.id === young)?.sensitivity).toBe(3);

    await run(b);
    const merged = await levels();
    // the merge raised the survivor, and the facts about it
    expect(merged.t.find((t) => t.id === old)?.sensitivity).toBe(3);
    expect(merged.c.find((c) => c.id === aboutOld)?.sensitivity).toBe(3);
    expect(merged.c.map((c) => [c.id, c.about_id])).toEqual(
      before.c.map((c) => [c.id, c.about_id]),
    );

    const match = (await matches(b))[0];
    const person = (
      await asOwner<{ id: string }>(
        "insert into person (email, name) values ($1, 'Örnek Kişi') returning id::text",
        [`${unique()}@example.com`],
      )
    )[0]?.id as string;
    expect(await data.undoMerge(b, match?.id ?? "", person)).toBe(true);
    expect(await levels()).toEqual(before); // exactly as before the merge
    expect((await matches(b))[0]).toMatchObject({ state: "refused" });
    expect(await data.undoMerge(b, match?.id ?? "", person)).toBe(false);
    // and the key does not merge them again
    const again = await run(b);
    expect(again.why).toBe("Merged 0, suggested 0, kept apart 1.");
    expect(await levels()).toEqual(before);
  });

  it("a match across two Brains is impossible", async () => {
    const a = await newBrain();
    const other = await newBrain();
    const inA = await thing(a, "Örnek Yapı A.Ş.", "org");
    const inOther = await thing(other, "Örnek Yapı A.Ş.", "org");
    await fact(a, inA, null, ["tax_no", "9999999999"]);
    await fact(other, inOther, null, ["tax_no", "9999999999"]);
    // the run in one Brain sees nothing of the other
    expect((await run(a)).why).toBe("Merged 0, suggested 0, kept apart 0.");
    expect(await matches(a)).toEqual([]);
    expect(await matches(other)).toEqual([]);
    // a plan that names a thing of the other Brain is refused by the database, and nothing is written
    const task = (
      await asOwner<{ id: string; attempts: number }>(
        `insert into task (brain_id, worker, kind, trigger, budget_usd, state, attempts)
         values ($1, 'matcher', 'match', 'hand', 0, 'running', 1) returning id::text, attempts`,
        [a],
      )
    )[0];
    const evil = (survivor: string, merged: string): MatchAction[] => [
      { kind: "merge", survivor, merged, evidence: [], why: "evil", upgrades: null },
    ];
    for (const bad of [evil(inA, inOther), evil(inOther, inA)]) {
      await expect(
        data.matchBrain(
          a,
          { taskId: task?.id ?? "", worker: "matcher", attempts: 1 },
          SHARED,
          () => bad,
          () => [],
        ),
      ).rejects.toThrow();
    }
    expect([...(await matches(a)), ...(await matches(other))]).toEqual([]);
    expect((await things(a)).concat(await things(other)).every((t) => t.merged_into === null)).toBe(
      true,
    );
  });

  it("each run writes its steps by code: merged, flagged, skipped, all free and with no model", async () => {
    const b = await newBrain();
    const old = await thing(b, "Örnek Yapı A.Ş.", "org");
    const young = await thing(b, "Örnek Yapı", "org");
    await fact(b, old, await passageOf(b), ["tax_no", "3333333333"]);
    await fact(b, young, await passageOf(b), ["tax_no", "3333333333"]);
    await thing(b, "Örnek Ayşe", "role");
    await thing(b, "Örnek Ayşe", "role");
    const x = await thing(b, "Örnek Mavi", "org");
    const y = await thing(b, "Örnek Mavi", "org");
    await fact(b, x, await passageOf(b), ["tax_no", "1"]);
    await fact(b, y, await passageOf(b), ["tax_no", "2"]);
    const z1 = await thing(b, "Örnek Zeynep", "role");
    const z2 = await thing(b, "Örnek Zeynep", "role");
    const person = (
      await asOwner<{ id: string }>(
        "insert into person (email, name) values ($1, 'Örnek Kişi') returning id::text",
        [`${unique()}@example.com`],
      )
    )[0]?.id;
    await asOwner(
      `insert into thing_match (brain_id, a_id, b_id, basis, state, decided_by, decided_at)
       values ($1, $2, $3, 'suggested', 'refused', $4, now())`,
      [b, z1, z2, person],
      true,
    );
    const { task, why } = await run(b);
    expect(why).toBe("Merged 1, suggested 2, kept apart 1.");
    const steps = await asOwner<{
      kind: string;
      verb: string;
      cost_usd: string;
      model: string | null;
      state: string;
    }>(
      "select kind, verb, cost_usd::text, model, state from run_step where task_id = $1 order by n",
      [task],
    );
    expect(steps.map((s) => s.verb).sort()).toEqual([
      "flagged",
      "flagged",
      "merged",
      "read",
      "skipped",
    ]);
    expect(steps.every((s) => Number(s.cost_usd) === 0 && s.model === null)).toBe(true);
  });

  it("a dry run decides and writes nothing", async () => {
    const b = await newBrain();
    await thing(b, "Örnek Ayşe", "role");
    await thing(b, "Örnek Ayşe", "role");
    const done = await run(b, true);
    expect(done.why).toBe("Dry run. Merged 0, suggested 1, kept apart 0.");
    expect(await matches(b)).toEqual([]);
    expect(await queue(b)).toEqual([]);
  });

  it("undo after a suggestion became a merge restores both things, whichever has the larger id (E4 fix 1)", async () => {
    const person = (
      await asOwner<{ id: string }>(
        "insert into person (email, name) values ($1, 'Örnek Kişi') returning id::text",
        [`${unique()}@example.com`],
      )
    )[0]?.id as string;
    for (const survivorHasLargerId of [true, false, true, false, true, false]) {
      const b = await newBrain();
      const big = `ffffffff-ffff-4fff-8fff-${unique()
        .replace(/[^0-9a-f]/g, "0")
        .padEnd(12, "0")
        .slice(-12)}`;
      const small = `00000000-0000-4000-8000-${unique()
        .replace(/[^0-9a-f]/g, "0")
        .padEnd(12, "0")
        .slice(-12)}`;
      // created first: the older thing, which stays
      const old = await thing(
        b,
        "Örnek Yapı A.Ş.",
        "org",
        undefined,
        survivorHasLargerId ? big : small,
      );
      const young = await thing(
        b,
        "Örnek Yapı",
        "org",
        undefined,
        survivorHasLargerId ? small : big,
      );
      await run(b); // names alike, no key: a suggestion first
      expect((await matches(b))[0]).toMatchObject({ state: "suggested" });
      await fact(b, old, await passageOf(b), ["tax_no", "4444444444"]);
      await fact(b, young, await passageOf(b), ["tax_no", "4444444444"]);
      await run(b); // the key turns the suggestion into a merge
      const m = (await matches(b))[0];
      expect(m).toMatchObject({ basis: "hard_key", state: "merged", a_id: old, b_id: young });
      expect((await things(b)).find((t) => t.id === young)?.merged_into).toBe(old);
      expect(await data.undoMerge(b, m?.id ?? "", person)).toBe(true);
      expect((await things(b)).every((t) => t.merged_into === null)).toBe(true);
      expect((await matches(b))[0]).toMatchObject({ state: "refused" });
    }
  }, 10_000);

  it("a person's refusal while the Matcher runs wins: nothing is merged and no step is written (E4 fix 2)", async () => {
    const b = await newBrain();
    const old = await thing(b, "Örnek Yapı A.Ş.", "org");
    const young = await thing(b, "Örnek Yapı", "org");
    await run(b); // a suggestion waits
    const person = (
      await asOwner<{ id: string }>(
        "insert into person (email, name) values ($1, 'Örnek Kişi') returning id::text",
        [`${unique()}@example.com`],
      )
    )[0]?.id;
    await fact(b, old, await passageOf(b), ["tax_no", "6666666666"]);
    await fact(b, young, await passageOf(b), ["tax_no", "6666666666"]);
    const task = (
      await asOwner<{ id: string }>(
        `insert into task (brain_id, worker, kind, trigger, budget_usd, state, attempts)
         values ($1, 'matcher', 'match', 'hand', 0, 'running', 1) returning id::text`,
        [b],
      )
    )[0]?.id as string;
    await expect(
      data.matchBrain(
        b,
        { taskId: task, worker: "matcher", attempts: 1 },
        SHARED,
        async (loaded) => {
          const plan = planMatches(loaded); // read before the refusal ...
          await asOwner(
            `update thing_match set state = 'refused', decided_by = $2, decided_at = now()
              where brain_id = $1`,
            [b, person],
            true,
          );
          return plan; // ... written after it
        },
        () => [
          {
            taskId: task,
            worker: "matcher",
            workerVersion: 1,
            kind: "note",
            verb: "read",
            target: "x",
            state: "ok",
            model: null,
            tokensIn: null,
            tokensOut: null,
            tokensCacheRead: null,
            tokensCacheWrite: null,
            tokensCacheWrite1h: null,
            costUsd: "0",
            ms: null,
            error: null,
            message: null,
            at: new Date(),
          },
        ],
      ),
    ).rejects.toThrow(/decided this match/);
    expect((await things(b)).every((t) => t.merged_into === null)).toBe(true);
    expect((await matches(b))[0]).toMatchObject({ state: "refused", basis: "suggested" });
    const steps = await asOwner("select 1 from run_step where task_id = $1", [task]);
    expect(steps).toEqual([]);
  });

  it("a merge carries its keys: a chain merges in one run, and a second run changes nothing (E4 fix 5)", async () => {
    const b = await newBrain();
    const a = await thing(b, "Örnek Alfa", "org");
    const m = await thing(b, "Örnek Beta", "org");
    const c = await thing(b, "Örnek Gama", "org");
    await fact(b, a, await passageOf(b), ["tax_no", "1010101010"]);
    await fact(b, m, await passageOf(b), ["tax_no", "1010101010"]);
    await fact(b, m, await passageOf(b), ["registry_no", "r9"]);
    await fact(b, c, await passageOf(b), ["registry_no", "r9"]);
    const first = await run(b);
    expect(first.why).toBe("Merged 2, suggested 0, kept apart 0.");
    const snapshot = async () => ({ m: await matches(b), t: await things(b), q: await queue(b) });
    const before = await snapshot();
    expect((await run(b)).why).toBe("Merged 0, suggested 0, kept apart 0.");
    expect(await snapshot()).toEqual(before);
    expect(before.t.filter((t) => t.merged_into === null)).toHaveLength(1);
  });

  it('with the line at two signs (config/things.yaml): no "Aynı mı?" between two candidates, one once a side has two signs', async () => {
    const b = await newBrain();
    const twoSigns = () => 2;
    const a1 = await thing(b, "Örnek Oğuz Denizci", "role");
    const a2 = await thing(b, "Örnek Oğuz Denizci", "role");
    await fact(b, a1, null);
    await fact(b, a2, null);
    expect((await run(b, false, twoSigns)).why).toBe("Merged 0, suggested 0, kept apart 0.");
    expect(await matches(b)).toEqual([]);
    await fact(b, a2, null);
    expect((await run(b, false, twoSigns)).why).toBe("Merged 0, suggested 1, kept apart 0.");
    expect(await matches(b)).toMatchObject([{ state: "suggested" }]);
  });

  it("counts a merged group's signs as the Map does: a link between two of its things is one sign, not two (T8-5)", async () => {
    const b = await newBrain();
    const threeSigns = () => 3;
    const kept = await thing(b, "Örnek Oğuz Denizci", "role");
    const went = await thing(b, "Örnek Oğuz Denizci Bey", "role");
    const other = await thing(b, "Örnek Oğuz Denizci", "role");
    await fact(b, kept, null);
    await fact(b, other, null);
    await asOwner(
      `insert into claim (brain_id, kind, about_id, to_id, relation, section_code, short, body, origin, state)
       values ($1, 'relation', $2, $3, 'part_of', 'P', 'Örnek kısa', 'Örnek cümle.', 'hand', 'live')`,
      [b, kept, went],
      true,
    );
    await asOwner("update thing set merged_into = $2 where id = $1", [went, kept], true);
    // kept: its fact and the one link inside its group = 2 signs, under 3; other has 1. No subgroup, no card.
    expect((await run(b, false, threeSigns)).why).toBe("Merged 0, suggested 0, kept apart 0.");
    expect(await matches(b)).toEqual([]);
  });

  it("reads the Brain's own line (Ayarlar, Alanlar; brain_rule) before the file's (S6.1)", async () => {
    // Two people of one name, one fact each: 1 sign. Under the file's line 2 neither is a subgroup: no card.
    const b = await newBrain();
    const one = await thing(b, "Örnek Ece Yılmaz", "role");
    const two = await thing(b, "Örnek Ece Yılmaz", "role");
    await fact(b, one, null);
    await fact(b, two, null);
    expect((await run(b, true, () => 2)).why).toBe("Dry run. Merged 0, suggested 0, kept apart 0.");
    // The Brain's own line 1: both are subgroups, so the pair gets its "Aynı mı?" card.
    const by = await asOwner<{ id: string }>(
      "insert into person (email, name, role) values ($1, 'Örnek Kurucu', 'founder') returning id::text",
      [`${unique("ornek-cizgi")}@example.com`],
    );
    await asOwner(
      "insert into brain_rule (brain_id, key, value, set_by) values ($1, 'things.subgroup_at', '1'::jsonb, $2)",
      [b, by[0]?.id],
      true,
    );
    expect((await run(b, false, () => 2)).why).toBe("Merged 0, suggested 1, kept apart 0.");
  }, 10_000);
});
