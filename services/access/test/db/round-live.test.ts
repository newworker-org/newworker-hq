// R2.1 (plan 1; contract list 5, L1 to L7; migration 0068): one research round as it runs. A recorded round, made up
// here ("Örnek Havayolu A.Ş." on invented hosts), is written through the real writers (writeClaims, findOrMakeThing,
// writeVerdicts) by tasks under a round's root, and read back through GET /api/brains/:slug/research/:id/live.
// Nothing here prints a name, a host or a fact: counts and ids only.

import { roundLiveReply } from "@hq/contracts";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { writeVerdicts } from "../../src/data/checks.js";
import { writeClaims } from "../../src/data/knowledge.js";
import { findOrMakeThing } from "../../src/data/reading.js";
import { liveRound } from "../../src/data/round-live.js";
import { queueFetches } from "../../src/data/search.js";
import { work } from "../../src/data/tx.js";
import { nodePool } from "../../src/platform/node.js";
import { devSettings } from "../support/platform.js";
import { ACCESS_URL, addPerson, asOwner, harness, OWNER_URL, unique } from "./support.js";

// No real person has a role that may not see money yet: as teams-money.test.ts, the rule is "founder only" here.
vi.mock("../../src/auth/money-role.js", () => ({
  seesMoney: (role: string) => role === "founder",
}));

const founder = `${unique("founder")}@example.com`;
const engineer = `${unique("engineer")}@example.com`;
const pool = nodePool(ACCESS_URL, () => {});
const owner = <R extends Record<string, unknown>>(sql: string, values: unknown[] = []) =>
  asOwner<R>(sql, values, true);
const first = async (sql: string, values: unknown[] = []) =>
  (await owner<{ id: string }>(sql, values))[0]?.id as string;

/** The invented sites of the recorded round, and how many pages of each. The last one is refused. */
const SITES = [
  { host: "ornekhavayolu.com.tr", pages: ["/", "/hakkimizda", "/filo"] },
  {
    host: "ornek-haber.com.tr",
    pages: ["/ekonomi/ornek-havayolu-yeni-hat", "/ekonomi/ornek-filo"],
  },
  { host: "ornek-blog.com.tr", pages: ["/yazi/1"] },
];

let brain: { id: string; slug: string };
let root: string;
/** What the round wrote, counted as it was written. */
const wrote = { topics: 0, facts: 0, links: 0, passed: 0, thrown: 0 };

async function newBrain(name: string) {
  const slug = unique("ornek-tur");
  const id = await first(
    "insert into brain (kind, slug, name, state) values ('company', $1, $2, 'target') returning id::text",
    [slug, name],
  );
  return { id, slug };
}

async function newRoot(brainId: string) {
  return first(
    `insert into task (brain_id, worker, kind, trigger, input, budget_usd)
     values ($1, 'research-plan', 'research', 'ask', '{"depth": "light"}', 0.5) returning id::text`,
    [brainId],
  );
}

beforeAll(async () => {
  const h = harness(devSettings(founder));
  try {
    await addPerson(h.data, { email: founder, role: "founder" });
    await addPerson(h.data, { email: engineer, role: "engineer" });
  } finally {
    await h.end();
  }
  brain = await newBrain("Örnek Havayolu A.Ş.");
  root = await newRoot(brain.id);
  await owner(
    `insert into run_step (task_id, n, brain_id, worker, kind, verb, target) values ($1, 1, $2, 'research-plan', 'note', 'queued', 'round pass 1')`,
    [root, brain.id],
  );
  // The pages, queued as the round queues them: a placeholder record and a fetcher task under the root each.
  const queued = await work(pool, (tx) =>
    queueFetches(tx, {
      brainId: brain.id,
      foundBy: root,
      rootId: root,
      addresses: SITES.flatMap((s) => s.pages.map((p) => ({ url: `https://www.${s.host}${p}` }))),
    }),
  );
  expect(queued.queued).toHaveLength(6);
  await owner(
    `insert into run_step (task_id, n, brain_id, worker, kind, verb, target) values ($1, 2, $2, 'research-plan', 'note', 'queued', 'round pass 1 reads')`,
    [root, brain.id],
  );
  const pageOf = new Map(queued.queued.map((q) => [q.url, q]));
  const at = (host: string, path: string) =>
    pageOf.get(`https://www.${host}${path}`) ?? (pageOf.get(`https://${host}${path}`) as never);
  // Each page: fetched (the blog refused), a passage, its fetcher done and a Reader under it.
  for (const q of queued.queued) {
    const refused = q.url.includes("ornek-blog");
    await owner(
      "update record set state = $3, fetched_at = clock_timestamp() where brain_id = $1 and id = $2",
      [brain.id, q.recordId, refused ? "failed" : "read"],
    );
    await owner("update task set state = 'done' where id = $1", [q.taskId]);
  }
  const readerOf = async (page: { recordId: string; taskId: string }) => {
    const passage = await first(
      "insert into passage (brain_id, record_id, page, start_char, body, sensitivity) values ($1, $2, 1, 0, 'Örnek Havayolu filo sözcüğü', 1) returning id::text",
      [brain.id, page.recordId],
    );
    const task = await first(
      `insert into task (brain_id, worker, kind, trigger, input, parent_id, state)
       values ($1, 'reader', 'intake', 'event', jsonb_build_object('record_id', $2::text), $3, 'done') returning id::text`,
      [brain.id, page.recordId, page.taskId],
    );
    return { passage, task, record: page.recordId };
  };
  const home = await readerOf(at(SITES[0]!.host, "/"));
  const about = await readerOf(at(SITES[0]!.host, "/hakkimizda"));
  const news = await readerOf(at(SITES[1]!.host, "/ekonomi/ornek-havayolu-yeni-hat"));
  const fact = (r: typeof home, about: string, extra: Record<string, unknown> = {}) => ({
    kind: "fact" as const,
    section: "B",
    short: "Örnek",
    body: "Örnek Havayolu filo cümlesi.",
    recordId: r.record,
    passageId: r.passage,
    quote: "Örnek",
    aboutId: about,
    ...extra,
  });
  // The Reader of each page: its topics first, then its facts, each in one piece of work.
  const ids: string[] = [];
  let company = "";
  let fleet = "";
  for (const [r, n] of [
    [home, 4],
    [about, 3],
    [news, 5],
  ] as const) {
    const made = await work(pool, async (tx) => {
      const by = { taskId: r.task, worker: "reader", version: 1 };
      const before = company;
      company = await findOrMakeThing(tx, brain.id, {
        name: "Örnek Havayolu A.Ş.",
        kind: "org",
        section: "B",
        madeBy: r.task,
      });
      if (before === "") wrote.topics += 1;
      if (fleet === "") {
        fleet = await findOrMakeThing(tx, brain.id, {
          name: "Örnek Filo",
          kind: "other",
          section: "B",
          madeBy: r.task,
        });
        wrote.topics += 1;
      }
      const claims = Array.from({ length: n }, (_, i) =>
        fact(r, i % 2 === 0 ? company : fleet, i === 0 ? { questionCode: "B3" } : {}),
      );
      // A gap is never an event.
      claims.push({
        kind: "gap",
        section: "B",
        short: "Örnek",
        body: "Örnek soru?",
        recordId: r.record,
      } as never);
      wrote.facts += n;
      return writeClaims(tx, brain.id, by, claims);
    });
    ids.push(...made.slice(0, n));
  }
  // The link step: one link between the two topics, written by a task under a Reader.
  const linker = await first(
    `insert into task (brain_id, worker, kind, trigger, input, parent_id, state)
     values ($1, 'linker', 'intake', 'event', jsonb_build_object('record_id', $2::text), $3, 'done') returning id::text`,
    [brain.id, news.record, news.task],
  );
  await work(pool, (tx) =>
    writeClaims(tx, brain.id, { taskId: linker, worker: "linker", version: 1 }, [
      fact(news, company, { kind: "relation", toId: fleet, relation: "works_in" }),
    ]),
  );
  wrote.links += 1;
  // The Checker: nine pass, three are thrown out.
  const checker = await first(
    `insert into task (brain_id, worker, kind, trigger, input, parent_id, state)
     values ($1, 'checker', 'intake', 'event', jsonb_build_object('record_id', $2::text), $3, 'running') returning id::text`,
    [brain.id, home.record, home.task],
  );
  const verdicts = ids.map((claimId, i) => ({
    claimId,
    verdict: i % 4 === 3 ? ("broken" as const) : ("holds" as const),
    reason: "Örnek",
  }));
  await work(pool, (tx) =>
    writeVerdicts(
      tx,
      brain.id,
      { taskId: checker, worker: "checker", version: 1, at: new Date() },
      verdicts,
    ),
  );
  wrote.thrown = verdicts.filter((v) => v.verdict === "broken").length;
  wrote.passed = verdicts.length - wrote.thrown;
}, 30_000);

afterAll(async () => {
  // Our rounds hold their cap against the month while open: end them, so no other file finds the month full.
  await owner(
    "update task set state = 'stopped', wait_reason = null, wait_since = null, wait_until = null, wait_item = null where worker = 'research-plan' and brain_id in (select id from brain where slug like 'ornek-tur-%') and state not in ('done', 'failed', 'stopped')",
  );
  await pool.end();
});

async function call(path: string, email = founder) {
  const h = harness(devSettings(email), {
    research: (await import("../../src/work/research-config.js")).readResearchConfig(),
  });
  try {
    return await h.call(path);
  } finally {
    await h.end();
  }
}

/**
 * Every event of the round, from the first, a page at a time. Other tests share the database: one of their open
 * transactions holds every event back for a moment (the feed sends only what ended before the oldest open one), so
 * ask until all `want` rows the table holds have come.
 */
async function wholeFeed(rootId = root) {
  const want = Number(
    (
      await owner<{ n: string }>("select count(*)::text as n from round_event where root_id = $1", [
        rootId,
      ])
    )[0]?.n ?? 0,
  );
  const events: ReturnType<typeof roundLiveReply.parse>["events"] = [];
  let cursor = "0";
  for (let i = 0; i < 200 && events.length < want; i++) {
    const reply = await call(`/api/brains/${brain.slug}/research/${rootId}/live?after=${cursor}`);
    expect(reply.status).toBe(200);
    const body = roundLiveReply.parse(reply.json);
    const seen = new Set(events.map((e) => e.seq));
    events.push(...body.events.filter((e) => !seen.has(e.seq)));
    cursor = body.cursor;
    if (body.events.length === 0) await new Promise((r) => setTimeout(r, 50));
  }
  return events;
}

describe("GET /api/brains/:slug/research/:id/live", () => {
  it("gives the same counts through the feed as through the tables", async () => {
    const reply = await call(`/api/brains/${brain.slug}/research/${root}/live`);
    expect(reply.status).toBe(200);
    const body = roundLiveReply.parse(reply.json);
    const events = await wholeFeed();
    const n = (k: string) => events.filter((e) => e.kind === k).length;
    expect({
      topics: n("topic"),
      facts: n("fact"),
      links: n("link"),
      passed: n("passed"),
      thrown: n("thrown"),
    }).toEqual(wrote);
    // L4, L7 from the tables: facts the second reader threw out are not counted.
    expect(body.round.counts).toEqual({
      sites: 3,
      pages: 5,
      facts: n("fact") - n("thrown"),
      links: n("link"),
      // Contract list X5: what Denetle let stand and threw out.
      passed: wrote.passed,
      thrown: wrote.thrown,
    });
    expect(wrote.passed + wrote.thrown).toBeGreaterThan(0);
    // The order written: each topic before the first fact about it; seq only goes up.
    const seqs = events.map((e) => BigInt(e.seq));
    expect([...seqs].sort((a, b) => (a < b ? -1 : 1))).toEqual(seqs);
    const topicAt = new Map(
      events.filter((e) => e.kind === "topic").map((e, i) => [e.topic_id, i]),
    );
    for (const [i, e] of events.entries()) {
      if (e.kind === "fact")
        expect(events.findIndex((x) => x.topic_id === e.topic_id)).toBeLessThan(i);
    }
    expect(topicAt.size).toBe(2);
    // A fact names its topic, area and host; one answers a question; a link names its two topics.
    const facts = events.filter((e) => e.kind === "fact");
    expect(facts.every((e) => e.topic_id && e.area === "B" && e.host?.endsWith(".com.tr"))).toBe(
      true,
    );
    expect(facts.filter((e) => e.question === "B3")).toHaveLength(3);
    const link = events.find((e) => e.kind === "link");
    expect(link?.topic_id && link.to_topic_id && link.topic_id !== link.to_topic_id).toBeTruthy();
    expect(events.filter((e) => e.kind === "topic").every((e) => (e.name?.length ?? 0) > 0)).toBe(
      true,
    );
  });

  it("names the step, the pass, the sites with their state and the money against the cap", async () => {
    const body = roundLiveReply.parse(
      (await call(`/api/brains/${brain.slug}/research/${root}/live`)).json,
    );
    expect(body.round.pass).toBe(1);
    expect(body.round.passes).toBeGreaterThan(0);
    expect(body.round.step).toBe("check");
    expect(body.round.waits).toBeNull();
    expect(body.round.cap_usd).toBe(0.5);
    expect(body.round.cost_usd).toBe(0);
    const states = Object.fromEntries(body.sites.map((s) => [s.host, [s.pages, s.state]]));
    expect(states).toEqual({
      "ornekhavayolu.com.tr": [3, "done"],
      "ornek-haber.com.tr": [2, "done"],
      "ornek-blog.com.tr": [1, "blocked"],
    });
    // No cursor: nothing from before, the cursor at the top.
    expect(body.events).toEqual([]);
    expect(body.reset).toBe(false);
  });

  it("names the page read now: host, the address after it, and which page of that site", async () => {
    const page = await owner<{ id: string }>(
      `select t.id::text from task t join record r on r.id = (t.input ->> 'record_id')::uuid
        where t.root_id = $1 and t.worker = 'fetcher' and r.url like '%/hakkimizda'`,
      [root],
    );
    await owner(
      "update task set state = 'running', lease_until = now() + interval '5 minutes' where id = $1",
      [page[0]?.id],
    );
    try {
      const body = roundLiveReply.parse(
        (await call(`/api/brains/${brain.slug}/research/${root}/live`)).json,
      );
      expect(body.round.step).toBe("read");
      expect(body.round.now).toEqual({
        host: "ornekhavayolu.com.tr",
        address: "/hakkimizda",
        page: 2,
      });
      expect(body.sites[0]).toMatchObject({ host: "ornekhavayolu.com.tr", state: "reading" });
    } finally {
      await owner("update task set state = 'done', lease_until = null where id = $1", [
        page[0]?.id,
      ]);
    }
  });

  it("gives no money to a role that sees none: null, never 0", async () => {
    const body = roundLiveReply.parse(
      (await call(`/api/brains/${brain.slug}/research/${root}/live`, engineer)).json,
    );
    expect(body.round.cost_usd).toBeNull();
    expect(body.round.cap_usd).toBeNull();
  });

  it("names why a round that has not started waits, and when it is stuck", async () => {
    const other = await newBrain("Örnek Kargo A.Ş.");
    const queued = await newRoot(other.id);
    const read = (now: Date) =>
      work(pool, (tx) =>
        liveRound(tx, { slug: other.slug, rootId: queued, after: null, now, passesOf: () => 2 }),
      );
    const made = (
      await owner<{ at: Date }>("select created_at as at from task where id = $1", [queued])
    )[0]?.at as Date;
    const fresh = await read(new Date(made.getTime() + 60_000));
    expect(fresh?.step).toBeNull();
    expect(["worker", "queue"]).toContain(fresh?.waits?.reason);
    expect(fresh?.waits?.stuck).toBe(false);
    const late = await read(new Date(made.getTime() + 11 * 60_000));
    expect(late?.waits?.stuck).toBe(true);
    // A round waiting for its cap says so.
    const capped = await newRoot(other.id);
    await owner(
      `update task set state = 'person', wait_reason = 'cap', wait_since = now(), wait_until = now() + interval '7 days'
        where id = $1`,
      [capped],
    );
    const atCap = await work(pool, (tx) =>
      liveRound(tx, {
        slug: other.slug,
        rootId: capped,
        after: null,
        now: new Date(),
        passesOf: () => 2,
      }),
    );
    expect(atCap?.waits).toMatchObject({ reason: "cap", stuck: false });
  });

  it("sends an event that a long transaction saved late, once, after it ends", async () => {
    const live = async (after: string) =>
      roundLiveReply.parse(
        (await call(`/api/brains/${brain.slug}/research/${root}/live?after=${after}`)).json,
      );
    const claim = (
      await owner<{ claim_id: string; task_id: string }>(
        "select claim_id::text, task_id::text from round_event where root_id = $1 and kind = 'fact' limit 1",
        [root],
      )
    )[0];
    // The round's last event before this test writes: the feed must catch up to it first.
    const before = BigInt(
      (
        await owner<{ s: string }>(
          "select coalesce(max(seq), 0)::text as s from round_event where root_id = $1",
          [root],
        )
      )[0]?.s ?? "0",
    );
    // A slow writer takes its event number first and commits last.
    const slow = new pg.Client({ connectionString: OWNER_URL });
    await slow.connect();
    try {
      await slow.query("begin");
      await slow.query("set local hq.all_brains = 'on'");
      const [{ seq: lateSeq }] = (
        await slow.query<{ seq: string }>(
          `insert into round_event (brain_id, root_id, task_id, kind, claim_id, host)
           values ($1, $2, $3, 'fact', $4, 'ornekhavayolu.com.tr') returning seq::text`,
          [brain.id, root, claim?.task_id, claim?.claim_id],
        )
      ).rows as [{ seq: string }];
      // A quick writer after it, committed at once.
      const [{ seq: quickSeq }] = (await owner<{ seq: string }>(
        `insert into round_event (brain_id, root_id, task_id, kind, claim_id, host)
         values ($1, $2, $3, 'fact', $4, 'ornekhavayolu.com.tr') returning seq::text`,
        [brain.id, root, claim?.task_id, claim?.claim_id],
      )) as [{ seq: string }];
      expect(BigInt(quickSeq)).toBeGreaterThan(BigInt(lateSeq));
      // Catch up on everything written before the slow one, however long other tests hold it back.
      let cursor = "0";
      for (let i = 0; i < 200 && BigInt(cursor.split(".")[0] ?? "0") < before; i++) {
        const next = await live(cursor);
        cursor = next.cursor;
        if (next.events.length === 0) await new Promise((r) => setTimeout(r, 50));
      }
      expect(BigInt(cursor.split(".")[0] ?? "0")).toBeGreaterThanOrEqual(before);
      // While the slow one is open, neither goes: the quick one waits too, so the cursor cannot pass the slow one.
      const open = await live(cursor);
      expect(open.events.map((e) => e.seq)).toEqual([]);
      await slow.query("commit");
      // Other tests share the database and may hold a transaction open a moment longer, which holds every event
      // back with it: ask until both have come, and count each one.
      const got: string[] = [];
      let next = open.cursor;
      for (let i = 0; i < 50 && got.length < 2; i++) {
        const after = await live(next);
        got.push(...after.events.map((e) => e.seq));
        next = after.cursor;
        if (got.length < 2) await new Promise((r) => setTimeout(r, 100));
      }
      expect(got.sort()).toEqual([lateSeq, quickSeq].sort());
      expect((await live(next)).events).toEqual([]);
    } finally {
      await slow.query("rollback").catch(() => {});
      await slow.end();
      await owner(
        "delete from round_event where root_id = $1 and seq > (select max(seq) - 2 from round_event where root_id = $1)",
        [root],
      );
    }
  });

  it("answers a cursor from before a restore with reset, and a wrong cursor with 400", async () => {
    const body = roundLiveReply.parse(
      (await call(`/api/brains/${brain.slug}/research/${root}/live`)).json,
    );
    const top = body.cursor.split(".")[0] as string;
    // The events above the cursor's own are gone, as after a restore from an older copy: the cursor's event too.
    const gone = await owner<{ seq: string }>(
      "delete from round_event where root_id = $1 and seq >= $2::bigint - 3 returning seq::text",
      [root, top],
    );
    expect(gone.length).toBeGreaterThan(0);
    const after = roundLiveReply.parse(
      (await call(`/api/brains/${brain.slug}/research/${root}/live?after=${body.cursor}`)).json,
    );
    expect(after.reset).toBe(true);
    expect(after.events).toEqual([]);
    expect(BigInt(after.cursor.split(".")[0] as string)).toBeLessThan(BigInt(top));
    for (const bad of ["x", "1.2.3", "-1", ""]) {
      const r = await call(`/api/brains/${brain.slug}/research/${root}/live?after=${bad}`);
      expect(r.status, bad).toBe(400);
    }
    expect(
      (await call(`/api/brains/${brain.slug}/research/${crypto.randomUUID()}/live`)).status,
    ).toBe(404);
  });

  it("stays under 50 ms on a round of 5,000 events", async () => {
    const big = await newBrain("Örnek Büyük A.Ş.");
    const bigRoot = await newRoot(big.id);
    await owner(
      `insert into run_step (task_id, n, brain_id, worker, kind, verb, target) values ($1, 1, $2, 'research-plan', 'note', 'queued', 'round pass 1')`,
      [bigRoot, big.id],
    );
    const topic = await first(
      "insert into thing (brain_id, kind, name, section_code) values ($1, 'org', 'Örnek Büyük A.Ş.', 'B') returning id::text",
      [big.id],
    );
    await owner(
      `with c as (
         insert into claim (brain_id, kind, section_code, short, body, origin, about_id, task_id, worker, worker_version, trust)
         select $1, 'lesson', 'B', 'Örnek', 'Örnek cümle ' || g, 'worker', $2, $3, 'reader', 1, 'draft'
           from generate_series(1, 5000) g
         returning id)
       insert into round_event (brain_id, root_id, task_id, kind, claim_id, host)
       select $1, $3, $3, 'fact', id, 'ornekhavayolu.com.tr' from c`,
      [big.id, topic, bigRoot],
    );
    const time = async (after: string | null) => {
      const started = performance.now();
      const got = await work(pool, (tx) =>
        liveRound(tx, {
          slug: big.slug,
          rootId: bigRoot,
          after,
          now: new Date(),
          passesOf: () => 2,
        }),
      );
      return { ms: performance.now() - started, got };
    };
    await time(null); // warm
    const tail = await time(null);
    // Another test's open transaction holds the new events back for a moment: ask until they come, time the last.
    let full = await time("0");
    for (let i = 0; i < 100 && full.got?.events.length !== 200; i++) {
      await new Promise((r) => setTimeout(r, 50));
      full = await time("0");
    }
    expect(full.got?.events).toHaveLength(200);
    expect(full.got?.counts.facts).toBe(5000);
    const late = await time(full.got?.cursor ?? "0");
    const worst = Math.max(tail.ms, full.ms, late.ms);
    console.log(`round-live read, 5000 events: ${worst.toFixed(1)} ms`);
    expect(worst).toBeLessThan(50);
  }, 30_000);
});
