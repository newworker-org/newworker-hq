// 0010: an answer's level is worked out once per statement that writes its facts, not once per fact.
// The level must come out as 0006 and 0008 gave it: the highest level of the answer's facts, never
// below 2. One insert of many rows and one insert per row must agree. The writes run as the access
// service runs them: signed in as hq_access, the role hq_app picked with SET LOCAL ROLE, the Brain
// named with set_config(..., true). Made-up "Örnek" text only.

import pg from "pg";
import { beforeAll, describe, expect, it } from "vitest";
import { ACCESS_URL, asOwner, unique } from "./support.js";

type Fact = { claim: string; use?: "seen" | "used"; sentence?: number };

/** One piece of work as the access service does it, in the Brain it names. */
async function asApp<R>(brain: string, work: (c: pg.Client) => Promise<R>): Promise<R> {
  const client = new pg.Client({ connectionString: ACCESS_URL });
  await client.connect();
  try {
    await client.query("begin");
    await client.query("set local role hq_app");
    await client.query("select set_config('hq.brain', $1, true)", [brain]);
    const result = await work(client);
    await client.query("commit");
    return result;
  } catch (e) {
    await client.query("rollback").catch(() => {});
    throw e;
  } finally {
    await client.end();
  }
}

/** All facts in one statement, as the answer's write does after B2. */
async function oneInsert(c: pg.Client, brain: string, answer: string, facts: Fact[]) {
  await c.query(
    `insert into answer_fact (brain_id, answer_id, claim_id, use, sentence)
     select $1, $2, f.claim, f.use, f.sentence
       from unnest($3::uuid[], $4::text[], $5::int[]) as f(claim, use, sentence)`,
    [
      brain,
      answer,
      facts.map((f) => f.claim),
      facts.map((f) => f.use ?? "seen"),
      facts.map((f) => f.sentence ?? null),
    ],
  );
}

/** One statement per fact, as the answer's write did before B2. */
async function rowInserts(c: pg.Client, brain: string, answer: string, facts: Fact[]) {
  for (const f of facts) {
    await c.query(
      "insert into answer_fact (brain_id, answer_id, claim_id, use, sentence) values ($1, $2, $3, $4, $5)",
      [brain, answer, f.claim, f.use ?? "seen", f.sentence ?? null],
    );
  }
}

describe("an answer's level, once per statement (0010)", () => {
  const brains = { a: "", b: "" };
  // Facts of Brain A by level: 1 and 2 in area B (floor 1), 3 in area P (floor 3), 4 stated.
  const a = { one: "", two: "", three: "", four: "", alsoOne: "" };
  let bFour = "";

  async function makeBrain(slug: string) {
    return (
      await asOwner<{ id: string }>(
        "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Şirket') returning id::text",
        [unique(slug)],
      )
    )[0]?.id as string;
  }

  // A fact with no record is our own thinking, level 2 at least; on a level-1 record it can be level 1.
  async function makeClaim(brain: string, section: string, stated: number | null) {
    const record = (
      await asOwner<{ id: string }>(
        `insert into record (brain_id, kind, origin, title, state, sensitivity)
         values ($1, 'note', 'typed', 'Örnek belge', 'parsed', 1) returning id::text`,
        [brain],
        true,
      )
    )[0]?.id;
    return (
      await asOwner<{ id: string }>(
        `insert into claim (brain_id, kind, section_code, short, body, origin, record_id, sensitivity_stated)
         values ($1, 'fact', $2, 'Örnek', 'Örnek bilgi.', 'hand', $3, $4) returning id::text`,
        [brain, section, record, stated],
        true,
      )
    )[0]?.id as string;
  }

  async function makeAnswer(brain: string) {
    return (
      await asOwner<{ id: string }>(
        `with t as (insert into task (brain_id, worker, kind, trigger, state)
                    values ($1, 'answerer', 'ask', 'hand', 'done') returning id)
         insert into answer (brain_id, task_id, question, found, sensitivity)
         select $1, t.id, 'Örnek soru?', true, 2 from t returning id::text`,
        [brain],
        true,
      )
    )[0]?.id as string;
  }

  async function level(answer: string) {
    return (
      await asOwner<{ s: number }>(
        "select sensitivity::int as s from answer where id = $1",
        [answer],
        true,
      )
    )[0]?.s;
  }

  beforeAll(async () => {
    brains.a = await makeBrain("ornek-level-a");
    brains.b = await makeBrain("ornek-level-b");
    a.one = await makeClaim(brains.a, "B", null);
    a.alsoOne = await makeClaim(brains.a, "B", 1);
    a.two = await makeClaim(brains.a, "B", 2);
    a.three = await makeClaim(brains.a, "P", null);
    a.four = await makeClaim(brains.a, "B", 4);
    bFour = await makeClaim(brains.b, "B", 4);
    const levels = await asOwner<{ s: number }>(
      "select sensitivity::int as s from claim where id = any($1::uuid[]) order by sensitivity",
      [[a.one, a.alsoOne, a.two, a.three, a.four]],
      true,
    );
    expect(levels.map((r) => r.s)).toEqual([1, 1, 2, 3, 4]);
  });

  it("one insert and row inserts give the same level, for facts of mixed levels and areas", async () => {
    const cases: { facts: Fact[]; want: number }[] = [
      { facts: [{ claim: a.one }], want: 2 },
      { facts: [{ claim: a.one }, { claim: a.alsoOne, use: "used", sentence: 0 }], want: 2 },
      { facts: [{ claim: a.one }, { claim: a.two }], want: 2 },
      { facts: [{ claim: a.two }, { claim: a.three, use: "used", sentence: 1 }], want: 3 },
      {
        facts: [
          { claim: a.one },
          { claim: a.two },
          { claim: a.three },
          { claim: a.three, use: "used", sentence: 0 },
        ],
        want: 3,
      },
      {
        facts: [{ claim: a.one }, { claim: a.four }, { claim: a.three }, { claim: a.two }],
        want: 4,
      },
    ];
    for (const { facts, want } of cases) {
      const byOne = await makeAnswer(brains.a);
      const byRows = await makeAnswer(brains.a);
      await asApp(brains.a, (c) => oneInsert(c, brains.a, byOne, facts));
      await asApp(brains.a, (c) => rowInserts(c, brains.a, byRows, facts));
      expect([await level(byOne), await level(byRows)]).toEqual([want, want]);
    }
  });

  it("an answer is raised at once, by a later statement, inside the same piece of work", async () => {
    const answer = await makeAnswer(brains.a);
    const seen = await asApp(brains.a, async (c) => {
      const read = async () =>
        (
          await c.query<{ s: number }>("select sensitivity::int as s from answer where id = $1", [
            answer,
          ])
        ).rows[0]?.s;
      await oneInsert(c, brains.a, answer, [{ claim: a.one }]);
      const first = await read();
      await rowInserts(c, brains.a, answer, [{ claim: a.three }]);
      return [first, await read()];
    });
    expect(seen).toEqual([2, 3]);
  });

  it("one statement for many answers gives each answer its own level", async () => {
    const low = await makeAnswer(brains.a);
    const mid = await makeAnswer(brains.a);
    const high = await makeAnswer(brains.a);
    await asApp(brains.a, (c) =>
      c.query(
        `insert into answer_fact (brain_id, answer_id, claim_id, use)
         select $1, f.answer, f.claim, 'seen' from unnest($2::uuid[], $3::uuid[]) as f(answer, claim)`,
        [brains.a, [low, mid, mid, high, high], [a.one, a.one, a.three, a.two, a.four]],
      ),
    );
    expect([await level(low), await level(mid), await level(high)]).toEqual([2, 3, 4]);
  });

  it("a changed fact moves its answer, as 0006 did on update", async () => {
    const answer = await makeAnswer(brains.a);
    await asApp(brains.a, (c) => oneInsert(c, brains.a, answer, [{ claim: a.one }]));
    expect(await level(answer)).toBe(2);
    await asApp(brains.a, (c) =>
      c.query("update answer_fact set claim_id = $1 where brain_id = $2 and answer_id = $3", [
        a.three,
        brains.a,
        answer,
      ]),
    );
    expect(await level(answer)).toBe(3);
  });

  it("another Brain's facts never count, and cannot be named", async () => {
    const mine = await makeAnswer(brains.a);
    const theirs = await makeAnswer(brains.b);
    await asApp(brains.b, (c) => oneInsert(c, brains.b, theirs, [{ claim: bFour }]));
    await asApp(brains.a, (c) => oneInsert(c, brains.a, mine, [{ claim: a.one }]));
    expect([await level(mine), await level(theirs)]).toEqual([2, 4]);
    // A fact of Brain B in Brain A's answer: the same-Brain key refuses it.
    await expect(
      asApp(brains.a, (c) => oneInsert(c, brains.a, mine, [{ claim: bFour }])),
    ).rejects.toMatchObject({ code: "23503" });
    // A row written in Brain A that says Brain B: the seal refuses it.
    await expect(
      asApp(brains.a, (c) => oneInsert(c, brains.b, theirs, [{ claim: bFour }])),
    ).rejects.toMatchObject({ code: "42501" });
    expect([await level(mine), await level(theirs)]).toEqual([2, 4]);
  });

  it("the owner's own writes move the answer too", async () => {
    const answer = await makeAnswer(brains.a);
    await asOwner(
      "insert into answer_fact (brain_id, answer_id, claim_id, use) values ($1, $2, $3, 'seen'), ($1, $2, $4, 'seen')",
      [brains.a, answer, a.one, a.three],
      true,
    );
    expect(await level(answer)).toBe(3);
  });

  it("answer_fact moves answers by statement triggers only, on insert and on update", async () => {
    const rows = await asOwner<{ name: string; row: boolean; on: string; fn: string }>(
      `select t.tgname as name, (t.tgtype & 1) = 1 as row, p.proname as fn,
              case when (t.tgtype & 4) <> 0 then 'insert' when (t.tgtype & 16) <> 0 then 'update' else 'other' end as on
         from pg_trigger t join pg_proc p on p.oid = t.tgfoid
        where t.tgrelid = 'public.answer_fact'::regclass and not t.tgisinternal
        order by t.tgname`,
    );
    expect(rows).toEqual([
      { name: "answer_facts_added", row: false, on: "insert", fn: "answer_facts_added" },
      { name: "answer_facts_changed", row: false, on: "update", fn: "answer_facts_added" },
    ]);
  });
});
