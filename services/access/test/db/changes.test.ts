// Change sets and Kaldır (B10A), against a real database, through the real app with a signed-in founder.
// A set is planted by SQL (as the owner), the way queue.test.ts plants items. Made-up "Örnek" data only.
// The scale test prints its times.

import { randomUUID } from "node:crypto";
import {
  apiError,
  changeDismissReply,
  changeLinesReply,
  changeRead,
  changesReply,
  removeReply,
} from "@hq/contracts";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { changeLines, changeRead as readSet, removeFile } from "../../src/data/changes.js";
import { writeClaims } from "../../src/data/knowledge.js";
import { work, workAgain } from "../../src/data/tx.js";
import { changeApplyHandler } from "../../src/work/change-apply.js";
import { tick } from "../../src/work/run.js";
import { FakeModel } from "../support/model.js";
import { devSettings } from "../support/platform.js";
import { addPerson, asOwner, harness, OWNER_URL, unique } from "./support.js";

const email = `${unique("founder")}@example.com`;
let h: ReturnType<typeof harness>;
let me = "";

beforeAll(async () => {
  h = harness(devSettings(email));
  me = (await addPerson(h.data, { email, name: "Örnek Kurucu" })).id;
  const have = await asOwner(
    "select 1 from worker_card where worker = 'change-apply' and status = 'current'",
  );
  if (have.length === 0) {
    try {
      await asOwner(
        "insert into worker_card (worker, n, card, status) values ('change-apply', 1, $1::jsonb, 'current')",
        [
          JSON.stringify({
            worker: "change-apply",
            budget: { usd: 0, tool_calls: 0, seconds: 600 },
            writes: [],
            starts_on: ["hand"],
            keep_messages: false,
          }),
        ],
      );
    } catch {
      // another test file wrote it at the same moment
    }
  }
});
afterAll(() => h.end());

const err = (json: unknown) => apiError.parse(json).error;

// ---------- making two transactions really meet ----------
/** An owner transaction that holds a row lock until `release`. */
async function holdLock(sql: string, values: unknown[]) {
  const client = new pg.Client({ connectionString: OWNER_URL });
  await client.connect();
  await client.query("begin");
  await client.query("set local hq.all_brains = 'on'");
  await client.query(sql, values);
  let done = false;
  return {
    release: async () => {
      if (done) return;
      done = true;
      try {
        await client.query("commit");
      } finally {
        await client.end();
      }
    },
  };
}

/** Waits until `n` backends of this database wait for a lock (a lock not granted in pg_locks), or fails after `ms`. */
async function waitForLocks(n: number, ms = 8000) {
  const until = Date.now() + ms;
  let seen = 0;
  while (Date.now() < until) {
    seen = Number(
      (
        await asOwner<{ n: string }>(
          `select count(distinct l.pid)::int as n from pg_locks l
             join pg_stat_activity a on a.pid = l.pid
            where not l.granted and a.datname = current_database() and l.pid <> pg_backend_pid()`,
        )
      )[0]?.n ?? 0,
    );
    if (seen >= n) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(`only ${seen} of ${n} transactions were waiting for a lock after ${ms} ms`);
}

/**
 * Starts the calls while an owner transaction holds `lockSql`, waits until every call is blocked on a lock, then lets
 * the lock go: so the transactions are in flight together, whatever the timing. Answers the calls' results in order.
 */
async function meet<T extends (() => Promise<unknown>)[]>(
  lockSql: string,
  values: unknown[],
  calls: T,
): Promise<Awaited<ReturnType<T[number]>>[]> {
  const held = await holdLock(lockSql, values);
  const started = calls.map((f) => f());
  try {
    await waitForLocks(calls.length);
  } finally {
    await held.release();
  }
  return Promise.all(started) as Promise<Awaited<ReturnType<T[number]>>[]>;
}
const ITEM = "select id from queue_item where id = $1 for update";
const FACT = "select id from claim where id = $1 for no key update";

// ---------- planting, as the owner past the seal ----------
const row = async <T>(sql: string, values: unknown[]) =>
  (await asOwner<T & Record<string, unknown>>(sql, values, true))[0] as T;
const rows = <T>(sql: string, values: unknown[]) =>
  asOwner<T & Record<string, unknown>>(sql, values, true);

async function brain() {
  const slug = unique("ornek-chg");
  const r = await asOwner<{ id: string }>(
    "insert into brain (kind, slug, name, state) values ('company', $1, 'Örnek Şirket', 'target') returning id::text",
    [slug],
  );
  return { id: r[0]?.id as string, slug };
}

async function record(b: string, title = "Örnek belge", level = 2) {
  const rec = (
    await asOwner<{ id: string }>(
      `insert into record (brain_id, kind, origin, title, sensitivity) values ($1, 'note', 'typed', $2, $3) returning id::text`,
      [b, title, level],
      true,
    )
  )[0]?.id as string;
  const passage = (
    await asOwner<{ id: string }>(
      "insert into passage (brain_id, record_id, page, start_char, body, sensitivity) values ($1, $2, 1, 0, 'Örnek gövde sözcüğü', 2) returning id::text",
      [b, rec],
      true,
    )
  )[0]?.id as string;
  return { rec, passage };
}

async function claim(
  b: string,
  src: { rec: string; passage: string },
  state = "live",
  extra: { trust?: string; by?: string | null } = {},
) {
  const trust = extra.trust ?? "checked";
  return (
    await asOwner<{ id: string }>(
      `insert into claim (brain_id, kind, section_code, short, body, origin, record_id, passage_id, quote, state, trust,
                          created_by, worker, worker_version, sensitivity,
                          check_verdict, checked_by_worker, checked_by_version, checked_at)
       values ($1, 'fact', 'B', 'Örnek', 'Örnek cümle.', 'worker', $2, $3, 'Örnek', $4, $5, $6, 'ornek-reader', 1, 2,
               case when $5 = 'checked' then 'holds' end, case when $5 = 'checked' then 'ornek-checker' end,
               case when $5 = 'checked' then 1 end, case when $5 = 'checked' then now() end)
       returning id::text`,
      [b, src.rec, src.passage, state, trust, extra.by ?? null],
      true,
    )
  )[0]?.id as string;
}

async function item(
  b: string,
  o: {
    kind: string;
    claim?: string | null;
    record?: string | null;
    payload?: Record<string, unknown>;
    group?: string | null;
  },
) {
  return (
    await asOwner<{ id: string }>(
      `insert into queue_item (brain_id, kind, title, payload, claim_id, record_id, group_id)
       values ($1, $2, 'Örnek başlık', $3::jsonb, $4, $5, $6) returning id::text`,
      [
        b,
        o.kind,
        JSON.stringify(o.payload ?? {}),
        o.claim ?? null,
        o.record ?? null,
        o.group ?? null,
      ],
      true,
    )
  )[0]?.id as string;
}

const claimOf = (id: string) =>
  row<{ state: string; trust: string; retired_reason: string | null; replaces: string | null }>(
    "select state, trust, retired_reason, replaces::text from claim where id = $1",
    [id],
  );
const itemOf = (id: string) =>
  row<{
    state: string;
    decision: string | null;
    payload: Record<string, unknown>;
    decided_by: string | null;
  }>("select state, decision, payload, decided_by::text from queue_item where id = $1", [id]);
const setOf = (id: string) =>
  row<{
    state: string;
    lines: number;
    applied_at: string | null;
    undo_until: string | null;
    undone_at: string | null;
    decided_by: string | null;
    task_id: string | null;
    note: string | null;
  }>(
    "select state, lines, applied_at::text, undo_until::text, undone_at::text, decided_by::text, task_id::text, note from change_set where id = $1",
    [id],
  );
const linesOf = (id: string) =>
  rows<{
    n: number;
    claim_id: string;
    new_claim_id: string | null;
    before_state: string;
    state: string;
    action: string;
  }>(
    "select n, claim_id::text, new_claim_id::text, before_state, state, action from change_set_line where set_id = $1 order by n",
    [id],
  );

/** The table equals a recount from the rows, for this Brain (as tally.test.ts and queue.test.ts check). */
async function noDrift(b: string) {
  const r = await row<{ n: number }>(
    `select count(*)::int as n from (
       (select brain_id, batch_id, key, n from tally_sum where brain_id = $1
          except select brain_id, batch_id, key, n from tally_counts($1))
       union all
       (select brain_id, batch_id, key, n from tally_counts($1)
          except select brain_id, batch_id, key, n from tally_sum where brain_id = $1)) z`,
    [b],
  );
  expect(r.n, "tally_counts equals tally_sum").toBe(0);
}

type Spec = { action: "retire" | "replace"; old?: string; news?: boolean };
type Planted = Awaited<ReturnType<typeof plant>>;

/** A fix set `proposed` with its open item. One line for each spec: the old fact in the state it says. */
async function plant(specs: Spec[], b?: { id: string; slug: string }) {
  const br = b ?? (await brain());
  const src = await record(br.id);
  const note = await record(br.id, "Örnek düzeltme isteği");
  const olds: string[] = [];
  const news: (string | null)[] = [];
  for (const s of specs) {
    olds.push(await claim(br.id, src, s.old ?? "live"));
    news.push(
      s.action === "replace" ? await claim(br.id, src, "proposed", { trust: "draft" }) : null,
    );
  }
  const set = (
    await asOwner<{ id: string }>(
      `insert into change_set (brain_id, kind, state, instruction_record_id, lines, made_by)
       values ($1, 'fix', 'proposed', $2, $3, $4) returning id::text`,
      [br.id, note.rec, specs.length, me],
      true,
    )
  )[0]?.id as string;
  for (const [i, s] of specs.entries()) {
    await asOwner(
      `insert into change_set_line (brain_id, set_id, n, claim_id, action, new_claim_id, before_state)
       values ($1, $2, $3, $4, $5, $6, $7)`,
      [br.id, set, i + 1, olds[i], s.action, news[i], s.old ?? "live"],
      true,
    );
  }
  const it = await item(br.id, {
    kind: "approve",
    record: note.rec,
    payload: { change_set_id: set },
  });
  return { b: br, src, note, olds, news, set, it };
}

const base = (p: { b: { slug: string } }) => `/api/brains/${p.b.slug}`;
const approve = (p: Planted) => h.call(`${base(p)}/changes/${p.set}/approve`, { method: "POST" });
const dismiss = (p: Planted) => h.call(`${base(p)}/changes/${p.set}/dismiss`, { method: "POST" });
const undo = (p: Planted) => h.call(`${base(p)}/changes/${p.set}/undo`, { method: "POST" });
const decideQueue = (id: string, decision: string, extra: Record<string, unknown> = {}) =>
  h.call(`/api/queue/${id}/decide`, { method: "POST", body: { decision, ...extra } });

/** Runs the pages of an apply or an undo until none is left, as the task does. Answers the totals. */
async function run(p: { b: { id: string }; set: string }, what: "apply" | "undo") {
  let pages = 0;
  let applied = 0;
  let skipped = 0;
  for (;;) {
    const r = await h.data.changes.page(p.b.id, p.set, what);
    if (r.done) break;
    pages += 1;
    applied += r.applied;
    skipped += r.skipped;
    if (pages > 100) throw new Error("pages never ended");
  }
  return { pages, applied, skipped };
}

const count = async (b: string) =>
  row<{ claims: number; lines: number; sets: number; items: number; ties: number }>(
    `select (select count(*) from claim where brain_id = $1)::int as claims,
            (select count(*) from change_set_line where brain_id = $1)::int as lines,
            (select count(*) from change_set where brain_id = $1)::int as sets,
            (select count(*) from queue_item where brain_id = $1)::int as items,
            (select count(*) from claim_tie where brain_id = $1)::int as ties`,
    [b],
  );

/** What must hold after any two acts at once: counts agree, and no open item sits on a retired fact. */
async function agree(b: string) {
  await noDrift(b);
  const stale = await row<{ n: number }>(
    `select count(*)::int as n from queue_item q join claim c on c.id = q.claim_id
      where q.brain_id = $1 and q.state = 'open' and c.state in ('rejected', 'superseded')`,
    [b],
  );
  expect(stale.n, "no open item on a retired fact").toBe(0);
  // A fact `proposed` by a set that is no longer proposed would wait with no item.
  const waiting = await row<{ n: number }>(
    `select count(*)::int as n from change_set_line l
       join change_set s on s.id = l.set_id join claim c on c.id = l.new_claim_id
      where l.brain_id = $1 and c.state = 'proposed' and s.state not in ('proposed', 'applying')`,
    [b],
  );
  expect(waiting.n, "no new fact left proposed by a decided set").toBe(0);
}

/** A fix of `n` retire lines on live facts, planted in a few statements. */
async function plantMany(n: number) {
  const b = await brain();
  const src = await record(b.id);
  const note = await record(b.id, "Örnek düzeltme isteği");
  const set = (
    await asOwner<{ id: string }>(
      `insert into change_set (brain_id, kind, state, instruction_record_id, lines, made_by) values ($1, 'fix', 'proposed', $2, $3, $4) returning id::text`,
      [b.id, note.rec, n, me],
      true,
    )
  )[0]?.id as string;
  await asOwner(
    `with olds as (
       insert into claim (brain_id, kind, section_code, short, body, origin, record_id, passage_id, quote, state, trust, worker, worker_version, sensitivity,
                          check_verdict, checked_by_worker, checked_by_version, checked_at)
       select $1, 'fact', 'B', 'Örnek', 'Örnek.', 'worker', $2, $3, 'Örnek', 'live', 'checked', 'ornek-reader', 1, 2, 'holds', 'ornek-checker', 1, now()
         from generate_series(1, $5::int) returning id)
     insert into change_set_line (brain_id, set_id, n, claim_id, action, before_state)
     select $1, $4, row_number() over (order by id), id, 'retire', 'live' from olds`,
    [b.id, src.rec, src.passage, set, n],
    true,
  );
  const it = await item(b.id, {
    kind: "approve",
    record: note.rec,
    payload: { change_set_id: set },
  });
  return { b, src, note, set, it };
}

describe("what approve and undo do", () => {
  it("each row of the table: states, reasons, before_state, times; nothing is deleted", async () => {
    const p = await plant([
      { action: "retire" }, // live
      { action: "retire", old: "proposed" },
      { action: "replace" }, // live -> superseded, new live
      { action: "replace", old: "proposed" },
      { action: "retire", old: "rejected" }, // changed since: nothing
      { action: "replace", old: "superseded" }, // changed since: new fact rejected 'stale'
    ]);
    const before = await count(p.b.id);
    const r = await approve(p);
    expect(r.status, JSON.stringify(r.json)).toBe(202);
    const task = (r.json as { task_id: string }).task_id;
    expect((await setOf(p.set)).state).toBe("applying");
    expect((await setOf(p.set)).decided_by).toBe(me);
    expect(await itemOf(p.it)).toMatchObject({
      state: "done",
      decision: "approve",
      decided_by: me,
    });
    const t = await row<{ input: Record<string, unknown>; worker: string }>(
      "select input, worker from task where id = $1",
      [task],
    );
    expect(t).toMatchObject({
      worker: "change-apply",
      input: { change_set_id: p.set, do: "apply" },
    });

    const out = await run(p, "apply");
    expect(out).toMatchObject({ pages: 1, applied: 4, skipped: 2 });
    const s = await setOf(p.set);
    expect(s.state).toBe("applied");
    expect(s.applied_at).not.toBeNull();
    const days = await row<{ d: number }>(
      "select round(extract(epoch from (undo_until - applied_at)) / 86400)::int as d from change_set where id = $1",
      [p.set],
    );
    expect(days.d).toBe(30);

    expect(await claimOf(p.olds[0] as string)).toMatchObject({
      state: "rejected",
      retired_reason: "change_set",
    });
    expect(await claimOf(p.olds[1] as string)).toMatchObject({
      state: "rejected",
      retired_reason: "change_set",
    });
    expect(await claimOf(p.olds[2] as string)).toMatchObject({
      state: "superseded",
      retired_reason: "change_set",
    });
    expect(await claimOf(p.news[2] as string)).toMatchObject({ state: "live", trust: "draft" });
    expect(await claimOf(p.olds[3] as string)).toMatchObject({
      state: "superseded",
      retired_reason: "change_set",
    });
    expect(await claimOf(p.news[3] as string)).toMatchObject({ state: "live", trust: "draft" });
    expect(await claimOf(p.olds[4] as string)).toMatchObject({
      state: "rejected",
      retired_reason: null,
    });
    expect(await claimOf(p.olds[5] as string)).toMatchObject({
      state: "superseded",
      retired_reason: null,
    });
    expect(await claimOf(p.news[5] as string)).toMatchObject({
      state: "rejected",
      retired_reason: "stale",
    });
    const lines = await linesOf(p.set);
    expect(lines.map((l) => [l.state, l.before_state])).toEqual([
      ["applied", "live"],
      ["applied", "proposed"],
      ["applied", "live"],
      ["applied", "proposed"],
      ["applied", "rejected"],
      ["applied", "superseded"],
    ]);

    // Undo.
    const u = await undo(p);
    expect(u.status, JSON.stringify(u.json)).toBe(202);
    expect((await setOf(p.set)).state).toBe("undoing");
    expect(await run(p, "undo")).toMatchObject({ pages: 1 });
    expect((await setOf(p.set)).state).toBe("undone");
    expect((await setOf(p.set)).undone_at).not.toBeNull();
    expect(await claimOf(p.olds[0] as string)).toMatchObject({
      state: "live",
      retired_reason: null,
    });
    expect(await claimOf(p.olds[1] as string)).toMatchObject({
      state: "proposed",
      retired_reason: null,
    });
    expect(await claimOf(p.olds[2] as string)).toMatchObject({
      state: "live",
      retired_reason: null,
    });
    expect(await claimOf(p.news[2] as string)).toMatchObject({
      state: "rejected",
      retired_reason: "undone",
    });
    expect(await claimOf(p.olds[3] as string)).toMatchObject({ state: "proposed" });
    // The lines that did nothing undo nothing.
    expect(await claimOf(p.olds[4] as string)).toMatchObject({ state: "rejected" });
    expect(await claimOf(p.olds[5] as string)).toMatchObject({ state: "superseded" });
    expect((await linesOf(p.set)).every((l) => l.state === "undone")).toBe(true);
    // Once: an undone set is taken by no call.
    expect(err((await undo(p)).json)).toBe("already_decided");
    expect(err((await approve(p)).json)).toBe("already_decided");
    // Nothing deleted: only the two tasks and the same rows.
    const after = await count(p.b.id);
    expect(after).toEqual(before);
    await agree(p.b.id);
  });

  it("an item on a retired fact is closed and marked, and opened again by the undo", async () => {
    const p = await plant([{ action: "retire" }, { action: "retire", old: "proposed" }]);
    const score = await item(p.b.id, { kind: "score", claim: p.olds[0] as string });
    const waits = await item(p.b.id, {
      kind: "approve",
      claim: p.olds[1] as string,
      record: p.src.rec,
    });
    expect((await approve(p)).status).toBe(202);
    await run(p, "apply");
    for (const i of [score, waits]) {
      const x = await itemOf(i);
      expect(x).toMatchObject({ state: "dismissed", decision: "superseded", decided_by: me });
      expect(x.payload).toMatchObject({ closed_by_set: p.set });
    }
    expect((await undo(p)).status).toBe(202);
    await run(p, "undo");
    for (const i of [score, waits]) {
      const x = await itemOf(i);
      expect(x).toMatchObject({ state: "open", decision: null, decided_by: null });
      expect(x.payload.closed_by_set).toBeUndefined();
    }
    await agree(p.b.id);
  });

  it("undo after undo_until is 409 too_late and writes nothing", async () => {
    const p = await plant([{ action: "replace" }]);
    expect((await approve(p)).status).toBe(202);
    await run(p, "apply");
    await asOwner(
      "update change_set set undo_until = now() - interval '1 second' where id = $1",
      [p.set],
      true,
    );
    const r = await undo(p);
    expect(r.status).toBe(409);
    expect(err(r.json)).toBe("too_late");
    expect((await setOf(p.set)).state).toBe("applied");
    expect(await claimOf(p.news[0] as string)).toMatchObject({ state: "live" });
  });

  it("dismiss: the set and its item close, the new facts are rejected; then nothing can be approved", async () => {
    const p = await plant([{ action: "replace" }, { action: "replace" }]);
    const r = await dismiss(p);
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    expect(changeDismissReply.parse(r.json).set).toMatchObject({ id: p.set, state: "dismissed" });
    expect(await itemOf(p.it)).toMatchObject({ state: "dismissed", decision: "dismiss" });
    for (const n of p.news)
      expect(await claimOf(n as string)).toMatchObject({
        state: "rejected",
        retired_reason: "dismissed",
      });
    for (const o of p.olds) expect((await claimOf(o)).state).toBe("live");
    expect(err((await approve(p)).json)).toBe("already_decided");
    expect(err((await dismiss(p)).json)).toBe("already_decided");
    await agree(p.b.id);
  });

  it("a proposed set with no open item is not approved", async () => {
    const p = await plant([{ action: "retire" }]);
    await asOwner("update queue_item set state = 'dismissed' where id = $1", [p.it], true);
    expect(err((await approve(p)).json)).toBe("already_decided");
    expect((await setOf(p.set)).state).toBe("proposed");
  });

  it("the Bekleyen road does what the change call does", async () => {
    const p = await plant([{ action: "replace" }]);
    const r = await decideQueue(p.it, "approve");
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    expect((await setOf(p.set)).state).toBe("applying");
    expect(await itemOf(p.it)).toMatchObject({ state: "done", decision: "approve" });
    const tasks = await row<{ n: number }>(
      "select count(*)::int as n from task where input->>'change_set_id' = $1",
      [p.set],
    );
    expect(tasks.n).toBe(1);
    const q = await plant([{ action: "replace" }]);
    expect((await decideQueue(q.it, "dismiss")).status).toBe(200);
    expect((await setOf(q.set)).state).toBe("dismissed");
    expect(await claimOf(q.news[0] as string)).toMatchObject({ state: "rejected" });
    // Decided twice: the second is a clean refusal.
    expect((await decideQueue(q.it, "approve")).status).toBe(409);
  });

  it("the reads: list, one set with its counts and ten examples, lines by key", async () => {
    const specs: Spec[] = Array.from({ length: 25 }, (_, i) => ({
      action: i % 5 === 0 ? "retire" : "replace",
    }));
    const p = await plant(specs);
    const list = changesReply.parse((await h.call(`${base(p)}/changes?limit=5`)).json);
    expect(list.sets.map((s) => s.id)).toContain(p.set);
    expect(changesReply.parse((await h.call(`${base(p)}/changes?state=undone`)).json).sets).toEqual(
      [],
    );
    const one = changeRead.parse((await h.call(`${base(p)}/changes/${p.set}`)).json);
    expect(one.by_action).toEqual({ retire: 5, replace: 20 });
    expect(one.examples).toHaveLength(10);
    expect(one.examples.map((e) => e.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    const page1 = changeLinesReply.parse(
      (await h.call(`${base(p)}/changes/${p.set}/lines?limit=10`)).json,
    );
    expect(page1.lines).toHaveLength(10);
    expect(page1.next).toBe(10);
    const page3 = changeLinesReply.parse(
      (await h.call(`${base(p)}/changes/${p.set}/lines?after=20&limit=10`)).json,
    );
    expect(page3.lines).toHaveLength(5);
    expect(page3.next).toBeNull();
    expect((await h.call(`${base(p)}/changes/${p.set}/lines?limit=201`)).status).toBe(400);
    expect((await h.call(`${base(p)}/changes?state=nope`)).status).toBe(400);
    expect((await h.call(`${base(p)}/changes/${randomUUID()}`)).status).toBe(404);
  }, 10_000);

  it("the seal: a set of Brain A under Brain B's slug is 404, and nothing of it moves", async () => {
    const p = await plant([{ action: "retire" }]);
    const other = await brain();
    const wrong = `/api/brains/${other.slug}/changes/${p.set}`;
    expect((await h.call(wrong)).status).toBe(404);
    expect((await h.call(`${wrong}/lines`)).status).toBe(404);
    for (const verb of ["approve", "dismiss", "undo"]) {
      expect((await h.call(`${wrong}/${verb}`, { method: "POST" })).status, verb).toBe(404);
    }
    expect((await setOf(p.set)).state).toBe("proposed");
    expect((await claimOf(p.olds[0] as string)).state).toBe("live");
    // A line may not name a fact of another Brain: the database refuses the row.
    const foreign = await claim(other.id, await record(other.id));
    await expect(
      asOwner(
        "insert into change_set_line (brain_id, set_id, n, claim_id, action, before_state) values ($1, $2, 9, $3, 'retire', 'live')",
        [p.b.id, p.set, foreign],
        true,
      ),
    ).rejects.toThrow();
  });
});

describe("levels: a person below a fact's level learns nothing of it", () => {
  const SECTIONS = ["A", "B", "C", "D", "E", "F", "G", "H"];
  it("lines and counts leave out facts above the asker's level, and a file's title is kept back", async () => {
    const p = await plant([{ action: "retire" }, { action: "replace" }, { action: "retire" }]);
    // The second line's new fact is above level 2: the line is hidden from a level 2 asker.
    await asOwner("update claim set sensitivity_stated = 3 where id = $1", [p.news[1]], true);
    await asOwner("update claim set sensitivity_stated = 3 where id = $1", [p.olds[2]], true);
    const low = { level: 2, sections: SECTIONS };
    const high = { level: 3, sections: SECTIONS };
    const asLow = await work(h.pool, (tx) => readSet(tx, p.b.slug, p.set, 10, low));
    expect(asLow?.by_action).toEqual({ retire: 1, replace: 0 });
    expect(asLow?.examples.map((e) => e.n)).toEqual([1]);
    const asHigh = await work(h.pool, (tx) => readSet(tx, p.b.slug, p.set, 10, high));
    expect(asHigh?.by_action).toEqual({ retire: 2, replace: 1 });
    const page = await work(h.pool, (tx) => changeLines(tx, p.b.slug, p.set, 0, 2, low));
    expect(page?.lines.map((l) => l.n)).toEqual([1]); // a short page, never a gap
    expect(page?.next).toBe(2);
    const rest = await work(h.pool, (tx) => changeLines(tx, p.b.slug, p.set, 2, 5, low));
    expect(rest?.lines).toEqual([]);
    // A file above the asker's level: Kaldır says 404, and the set's note is empty for a lower asker.
    const b = await brain();
    const secret = await record(b.id, "Örnek gizli belge", 3);
    await expect(
      work(h.pool, (tx) => removeFile(tx, b.slug, secret.rec, me, low)),
    ).rejects.toMatchObject({ code: "not_found" });
    const done = await work(h.pool, (tx) => removeFile(tx, b.slug, secret.rec, me, high));
    expect(done.change_set_id).toBeTruthy();
    expect(
      (await work(h.pool, (tx) => readSet(tx, b.slug, done.change_set_id, 10, low)))?.set.note,
    ).toBeNull();
    expect(
      (await work(h.pool, (tx) => readSet(tx, b.slug, done.change_set_id, 10, high)))?.set.note,
    ).toBe("Örnek gizli belge");
  });
});

describe("two acts at once, two real transactions", () => {
  const ROUNDS = 6;

  it("approve against approve (the change call twice): one winner, one 409, one task", async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const p = await plant([{ action: "replace" }, { action: "retire" }]);
      const out = await meet(ITEM, [p.it], [() => approve(p), () => approve(p)]);
      expect(out.map((r) => r.status).sort()).toEqual([202, 409]);
      expect(err(out.find((r) => r.status === 409)?.json)).toBe("already_decided");
      const tasks = await row<{ n: number }>(
        "select count(*)::int as n from task where input->>'change_set_id' = $1",
        [p.set],
      );
      expect(tasks.n).toBe(1);
      await run(p, "apply");
      await agree(p.b.id);
    }
  }, 60_000);

  it("approve by the change call against approve by Bekleyen, in both orders", async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const p = await plant([{ action: "replace" }]);
      const go = [() => approve(p), () => decideQueue(p.it, "approve")];
      if (round % 2) go.reverse();
      const out = await meet(ITEM, [p.it], go);
      expect(out.map((r) => r.status).filter((s) => s === 409)).toHaveLength(1);
      expect(out.filter((r) => r.status === 202 || r.status === 200)).toHaveLength(1);
      const tasks = await row<{ n: number }>(
        "select count(*)::int as n from task where input->>'change_set_id' = $1",
        [p.set],
      );
      expect(tasks.n).toBe(1);
      await run(p, "apply");
      await agree(p.b.id);
    }
  }, 60_000);

  it("approve against dismiss", async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const p = await plant([{ action: "replace" }, { action: "replace" }]);
      const go = [() => approve(p), () => dismiss(p)];
      if (round % 2) go.reverse();
      const out = await meet(ITEM, [p.it], go);
      expect(out.map((r) => r.status).filter((s) => s === 409)).toHaveLength(1);
      const s = (await setOf(p.set)).state;
      expect(["applying", "dismissed"]).toContain(s);
      if (s === "applying") await run(p, "apply");
      else for (const n of p.news) expect((await claimOf(n as string)).state).toBe("rejected");
      await agree(p.b.id);
    }
  }, 60_000);

  it("two undos at once: one 202, one 409", async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const p = await plant([{ action: "replace" }]);
      await approve(p);
      await run(p, "apply");
      const out = await meet(
        "select id from change_set where id = $1 for no key update",
        [p.set],
        [() => undo(p), () => undo(p)],
      );
      expect(out.map((r) => r.status).sort()).toEqual([202, 409]);
      await run(p, "undo");
      expect((await claimOf(p.olds[0] as string)).state).toBe("live");
      await agree(p.b.id);
    }
  }, 60_000);

  it("undo while the last page runs is 409; approve of a set that is applying is 409", async () => {
    const p = await plant([{ action: "retire" }]);
    await approve(p);
    expect(err((await undo(p)).json)).toBe("already_decided"); // `applying`
    await run(p, "apply");
    expect((await undo(p)).status).toBe(202);
    expect(err((await undo(p)).json)).toBe("already_decided"); // `undoing`
    await run(p, "undo");
  });

  it("the approving page against a decision on an item of one of its facts, in both orders", async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const p = await plant([
        { action: "retire", old: "proposed" },
        { action: "retire", old: "proposed" },
      ]);
      const waits = await item(p.b.id, {
        kind: "approve",
        claim: p.olds[0] as string,
        record: p.src.rec,
      });
      await approve(p);
      const go = [
        () => h.data.changes.page(p.b.id, p.set, "apply"),
        () =>
          decideQueue(
            waits,
            round % 3 === 0 ? "dismiss" : "approve",
            round % 3 === 0 ? { reason: "misread" } : {},
          ),
      ] as const;
      const out = await meet(ITEM, [waits], round % 2 ? [go[1], go[0]] : [go[0], go[1]]);
      for (const r of out) if ("status" in r) expect([200, 409]).toContain(r.status);
      await run(p, "apply");
      const i = await itemOf(waits);
      const f = await claimOf(p.olds[0] as string);
      // Decided first: the fact was live (or rejected by a dismiss) and the page then retired it. Page first: the item
      // was closed as superseded and the decision was refused.
      expect(i.state).not.toBe("open");
      expect(f.state).toBe("rejected");
      await agree(p.b.id);
    }
  }, 60_000);

  it("the approving page against a decision on a clash group that holds one of its facts", async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const p = await plant([{ action: "retire" }, { action: "retire" }]);
      const other = await record(p.b.id, "Örnek öteki");
      const g = (
        await asOwner<{ id: string }>(
          `insert into clash_group (brain_id, record_a, record_b) values ($1, least($2::uuid, $3::uuid), greatest($2::uuid, $3::uuid)) returning id::text`,
          [p.b.id, p.src.rec, other.rec],
          true,
        )
      )[0]?.id as string;
      // The older facts are the set's; the newer ones wait in the group.
      const waiting: string[] = [];
      const clashItems: string[] = [];
      for (const old of p.olds) {
        const nw = await claim(p.b.id, other, "proposed", { trust: "draft" });
        waiting.push(nw);
        const ci = await item(p.b.id, {
          kind: "clash",
          claim: nw,
          group: g,
          payload: { other_claim_ids: [old] },
        });
        clashItems.push(ci);
      }
      await approve(p);
      const decideGroup = () =>
        h.call(`${base(p)}/clash-groups/${g}/decide`, {
          method: "POST",
          body: { decision: round % 2 ? "keep_old" : "take_new" },
        });
      const page = () => h.data.changes.page(p.b.id, p.set, "apply");
      const out = await meet(
        ITEM,
        [clashItems[0]],
        round % 2 ? [decideGroup, page] : [page, decideGroup],
      );
      for (const r of out) if ("status" in r) expect([200, 409]).toContain(r.status);
      await run(p, "apply");
      // The older facts of the set are retired whatever the group decided.
      for (const o of p.olds) expect((await claimOf(o)).state).toMatch(/rejected|superseded/);
      await noDrift(p.b.id);
      // Each decided item agrees with its fact.
      const items = await rows<{ claim_id: string; state: string; decision: string | null }>(
        "select claim_id::text, state, decision from queue_item where group_id = $1",
        [g],
      );
      for (const i of items) {
        const f = await claimOf(i.claim_id);
        if (i.state === "done" && i.decision === "take_new") expect(f.state).toBe("live");
        if (i.state === "done" && i.decision === "keep_old") expect(f.state).toBe("rejected");
      }
    }
  }, 90_000);

  it("the approving page against a hand fix of one of its facts, in both orders", async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const p = await plant([{ action: "replace" }, { action: "replace" }]);
      await approve(p);
      const fix = () =>
        h.call(`${base(p)}/claims/${p.olds[0]}/replace`, {
          method: "POST",
          body: { body: "Örnek yeni cümle." },
        });
      const page = () => h.data.changes.page(p.b.id, p.set, "apply");
      const out = await meet(FACT, [p.olds[0]], round % 2 ? [fix, page] : [page, fix]);
      for (const r of out) if ("status" in r) expect([201, 400]).toContain(r.status);
      await run(p, "apply");
      const old = await claimOf(p.olds[0] as string);
      expect(old.state).toBe("superseded");
      // Whoever came first wins that one fact: either the hand fix (its new fact is live, the set's new fact is
      // stale) or the set (its new fact is live and the hand fix was refused). Never both live, never none.
      const byHand = await row<{ n: number }>(
        "select count(*)::int as n from claim where replaces = $1 and origin = 'hand' and state = 'live'",
        [p.olds[0]],
      );
      const bySet = (await claimOf(p.news[0] as string)).state === "live" ? 1 : 0;
      expect(byHand.n + bySet).toBe(1);
      expect(old.retired_reason).toBe(byHand.n === 1 ? "hand_fix" : "change_set");
      await agree(p.b.id);
    }
  }, 60_000);

  it("two sets on one fact: apply A, apply B, undo A, undo B", async () => {
    const a = await plant([{ action: "replace" }]);
    // Set B on the same old fact.
    const bNew = await claim(a.b.id, a.src, "proposed", { trust: "draft" });
    const bNote = await record(a.b.id, "Örnek ikinci istek");
    const bSet = (
      await asOwner<{ id: string }>(
        `insert into change_set (brain_id, kind, state, instruction_record_id, lines, made_by) values ($1, 'fix', 'proposed', $2, 1, $3) returning id::text`,
        [a.b.id, bNote.rec, me],
        true,
      )
    )[0]?.id as string;
    await asOwner(
      `insert into change_set_line (brain_id, set_id, n, claim_id, action, new_claim_id, before_state) values ($1, $2, 1, $3, 'replace', $4, 'live')`,
      [a.b.id, bSet, a.olds[0], bNew],
      true,
    );
    await item(a.b.id, { kind: "approve", record: bNote.rec, payload: { change_set_id: bSet } });
    const bp = { b: a.b, set: bSet };
    await approve(a);
    await run(a, "apply");
    expect((await h.call(`${base(a)}/changes/${bSet}/approve`, { method: "POST" })).status).toBe(
      202,
    );
    await run(bp, "apply");
    // B found the fact retired: its line did nothing and its new fact is stale.
    expect(await claimOf(bNew)).toMatchObject({ state: "rejected", retired_reason: "stale" });
    expect((await linesOf(bSet))[0]?.before_state).toBe("superseded");
    expect(await claimOf(a.news[0] as string)).toMatchObject({ state: "live" });
    // Undo A: the old fact is back and A's new fact rejected.
    expect((await undo(a)).status).toBe(202);
    await run(a, "undo");
    expect(await claimOf(a.olds[0] as string)).toMatchObject({ state: "live" });
    expect(await claimOf(a.news[0] as string)).toMatchObject({
      state: "rejected",
      retired_reason: "undone",
    });
    // Undo B: nothing to put back.
    expect((await h.call(`${base(a)}/changes/${bSet}/undo`, { method: "POST" })).status).toBe(202);
    await run(bp, "undo");
    expect(await claimOf(a.olds[0] as string)).toMatchObject({ state: "live" });
    expect(await claimOf(bNew)).toMatchObject({ state: "rejected", retired_reason: "stale" });
    await agree(a.b.id);
  });

  it("an undo leaves a new fact someone built on since (a hand fix of it)", async () => {
    const p = await plant([{ action: "replace" }]);
    await approve(p);
    await run(p, "apply");
    const fix = await h.call(`${base(p)}/claims/${p.news[0]}/replace`, {
      method: "POST",
      body: { body: "Örnek elle düzeltme." },
    });
    expect(fix.status).toBe(201);
    await undo(p);
    await run(p, "undo");
    expect((await claimOf(p.news[0] as string)).state).toBe("superseded"); // left as it is
    expect((await claimOf(p.olds[0] as string)).state).toBe("superseded"); // not put back over their work
    expect((await linesOf(p.set))[0]?.state).toBe("undone");
    await agree(p.b.id);
  });

  it("a forced deadlock (40P01) is run again once and succeeds", async () => {
    const p = await plant([{ action: "replace" }]);
    let tries = 0;
    const done = await workAgain(h.pool, async (tx) => {
      tries += 1;
      if (tries === 1) throw Object.assign(new Error("deadlock detected"), { code: "40P01" });
      const { approveChange } = await import("../../src/data/changes.js");
      return approveChange(tx, p.b.slug, p.set, me);
    });
    expect(tries).toBe(2);
    expect(done.task_id).toBeTruthy();
    expect((await setOf(p.set)).state).toBe("applying");
  });
});

describe("run twice safely", () => {
  it("a run stopped after page 1 of 4 and started again ends as one run would, each line moved once", async () => {
    const p = (await plantMany(1700)) as unknown as Planted;
    const r = await approve(p);
    const task = (r.json as { task_id: string }).task_id;
    const first = await h.data.changes.page(p.b.id, p.set, "apply");
    expect(first).toMatchObject({ done: false, applied: 500 });
    expect((await linesOf(p.set)).filter((l) => l.state === "applied")).toHaveLength(500);
    // The handler takes the task and goes on from the lines' states.
    const done = await tick(
      {
        data: h.data,
        provider: new FakeModel(),
        clock: h.clock,
        log: () => {},
        handlers: { "change-apply": changeApplyHandler(h.data) },
        settleMs: 100,
      },
      task,
    );
    expect(done).toMatchObject({ kind: "ran", state: "done" });
    const s = await setOf(p.set);
    expect(s.state).toBe("applied");
    const ls = await linesOf(p.set);
    expect(ls).toHaveLength(1700);
    expect(ls.every((l) => l.state === "applied" && l.before_state === "live")).toBe(true);
    const n = await row<{ n: number }>(
      "select count(*)::int as n from claim where brain_id = $1 and state = 'rejected'",
      [p.b.id],
    );
    expect(n.n).toBe(1700);
    const steps = await row<{ n: number }>(
      "select count(*)::int as n from run_step where task_id = $1",
      [task],
    );
    expect(steps.n).toBe(3 + 1); // pages 2, 3, 4 and the closing one; page 1 ran without a task
    await agree(p.b.id);
  }, 90_000);

  it("a page for a set that is not applying writes nothing", async () => {
    const p = await plant([{ action: "retire" }]);
    expect(await h.data.changes.page(p.b.id, p.set, "apply")).toMatchObject({
      done: true,
      lines: 0,
    });
    expect((await claimOf(p.olds[0] as string)).state).toBe("live");
    expect(await h.data.changes.page(p.b.id, p.set, "undo")).toMatchObject({ done: true });
  });

  it("resume queues a fresh task for a set left applying", async () => {
    const p = await plant([{ action: "retire" }]);
    await approve(p);
    const t = await h.data.changes.resume(p.b.id, p.set);
    expect(t).toBeTruthy();
    expect(await h.data.changes.brainOfSet(p.set)).toBe(p.b.id);
    const q = await plant([{ action: "retire" }]);
    expect(await h.data.changes.resume(q.b.id, q.set)).toBeNull(); // still proposed
  });
});

describe("Kaldır", () => {
  async function file(facts = 3) {
    const b = await brain();
    const src = await record(b.id, "Örnek fiyat listesi");
    const claims: string[] = [];
    for (let i = 0; i < facts; i++)
      claims.push(await claim(b.id, src, i === 0 ? "proposed" : "live"));
    return { b, src, claims };
  }
  const remove = (f: { b: { slug: string }; src: { rec: string } }) =>
    h.call(`/api/brains/${f.b.slug}/files/${f.src.rec}/remove`, { method: "POST" });

  it("removes at once, retires the facts by the set's lines, and undo brings every read back", async () => {
    const f = await file();
    const batch = randomUUID();
    await asOwner("update record set batch_id = $2 where id = $1", [f.src.rec, batch], true);
    const words = { words: ["gövde"] };
    const find = () =>
      h.data.findPassages(
        f.b.id,
        { level: 4, sections: ["A", "B", "C", "D", "E", "F", "G", "H"] },
        words,
      );
    const sees = async () => ({
      passages: (await h.data.passagesOf(f.b.id, f.src.rec)).length,
      drafts: (await h.data.draftsOf(f.b.id, f.src.rec)).passages.length,
      sheet: (await h.call(`/api/brains/${f.b.slug}/records/${f.src.rec}`)).status,
      files: (await h.data.dropLines(f.b.id, batch, "all", null, 50)).lines.length,
      search: JSON.stringify(await find()).includes(f.src.passage),
    });
    expect(await sees()).toEqual({ passages: 1, drafts: 1, sheet: 200, files: 1, search: true });

    const r = await remove(f);
    expect(r.status, JSON.stringify(r.json)).toBe(202);
    const out = removeReply.parse(r.json);
    const s = await setOf(out.change_set_id);
    expect(s).toMatchObject({
      state: "applying",
      lines: 3,
      note: "Örnek fiyat listesi",
      decided_by: me,
    });
    const rec = await row<{ removed_at: string | null; removed_by: string | null }>(
      "select removed_at::text, removed_by::text from record where id = $1",
      [f.src.rec],
    );
    expect(rec.removed_by).toBe(out.change_set_id);
    // Hidden from every read from this commit, before any page ran.
    expect(await sees()).toEqual({ passages: 0, drafts: 0, sheet: 404, files: 0, search: false });
    // A fact written for it afterwards is refused.
    await expect(
      h.data.writeClaims(
        f.b.id,
        { taskId: randomUUID(), worker: "ornek-reader", version: 1, attempts: 1 },
        [
          {
            kind: "fact",
            section: "B",
            short: "Örnek",
            body: "Örnek",
            recordId: f.src.rec,
            passageId: f.src.passage,
            quote: "Örnek",
          },
        ],
        {} as never,
      ),
    ).rejects.toThrow();
    const none = await row<{ n: number }>(
      "select count(*)::int as n from claim where record_id = $1",
      [f.src.rec],
    );
    expect(none.n).toBe(3);

    // Removed twice: 409. A set that is busy: 409.
    expect(err((await remove(f)).json)).toBe("already_decided");
    await run({ b: f.b, set: out.change_set_id }, "apply");
    expect((await setOf(out.change_set_id)).state).toBe("applied");
    for (const c of f.claims)
      expect(await claimOf(c)).toMatchObject({ state: "rejected", retired_reason: "change_set" });
    expect((await linesOf(out.change_set_id)).map((l) => l.before_state).sort()).toEqual([
      "live",
      "live",
      "proposed",
    ]);
    await agree(f.b.id);

    // Undo clears removed_at and puts the facts back.
    expect(
      (
        await h.call(`/api/brains/${f.b.slug}/changes/${out.change_set_id}/undo`, {
          method: "POST",
        })
      ).status,
    ).toBe(202);
    await run({ b: f.b, set: out.change_set_id }, "undo");
    expect(await sees()).toEqual({ passages: 1, drafts: 1, sheet: 200, files: 1, search: true });
    const states = await Promise.all(f.claims.map((c) => claimOf(c)));
    expect(states.map((x) => x.state).sort()).toEqual(["live", "live", "proposed"]);
    await agree(f.b.id);
  });

  it("a fact written while the file was removed is swept by the last page", async () => {
    const f = await file(2);
    const r = removeReply.parse((await remove(f)).json);
    // A Reader that was writing when the file was removed: its fact lands after the lines were made.
    const late = await claim(f.b.id, f.src, "live");
    await run({ b: f.b, set: r.change_set_id }, "apply");
    expect((await claimOf(late)).state).toBe("rejected");
    expect((await setOf(r.change_set_id)).lines).toBe(3);
    expect((await setOf(r.change_set_id)).state).toBe("applied");
    await agree(f.b.id);
  });

  it("refusals: unknown file 404, another Brain's file 404, a file under a busy set 409", async () => {
    const f = await file(1);
    expect(
      (await h.call(`/api/brains/${f.b.slug}/files/${randomUUID()}/remove`, { method: "POST" }))
        .status,
    ).toBe(404);
    const other = await brain();
    expect(
      (await h.call(`/api/brains/${other.slug}/files/${f.src.rec}/remove`, { method: "POST" }))
        .status,
    ).toBe(404);
    // A replacement set that is proposed names the file.
    await asOwner(
      `insert into change_set (brain_id, kind, state, record_id, new_record_id, made_by) values ($1, 'replace_file', 'proposed', $2, $2, $3)`,
      [f.b.id, f.src.rec, me],
      true,
    );
    expect((await remove(f)).status).toBe(409);
    expect(
      (
        await row<{ removed_at: string | null }>(
          "select removed_at::text from record where id = $1",
          [f.src.rec],
        )
      ).removed_at,
    ).toBeNull();
  });

  it("two removes of one file at once: one 202, one 409; a remove and a Sorter page of that record", async () => {
    for (let round = 0; round < 4; round++) {
      const f = await file(2);
      const out = await meet(
        "select id from record where id = $1 for no key update",
        [f.src.rec],
        [() => remove(f), () => remove(f)],
      );
      expect(out.map((r) => r.status).sort()).toEqual([202, 409]);
      const sets = await row<{ n: number }>(
        "select count(*)::int as n from change_set where record_id = $1",
        [f.src.rec],
      );
      expect(sets.n).toBe(1);
    }
    for (let round = 0; round < 4; round++) {
      const f = await file(2);
      const page = () =>
        h.data.sorting.read(f.b.id, {
          recordId: f.src.rec,
          parentTaskId: null,
          after: null,
          page: 50,
          readPerFact: 3,
        });
      const out = await Promise.all(round % 2 ? [remove(f), page()] : [page(), remove(f)]);
      expect((out.find((x) => "status" in x) as { status: number }).status).toBe(202);
      // After the commit the Sorter's page gives nothing for the record.
      expect((await page()).facts).toEqual([]);
      await agree(f.b.id);
    }
  }, 60_000);
});

describe("the ties a fix carries", () => {
  it("a hand fix of a fact that closes a gap keeps the gap closed, and an open clash item names the new fact", async () => {
    const b = await brain();
    const src = await record(b.id);
    const gap = await claim(b.id, src, "live");
    const closer = await claim(b.id, src, "live");
    const newer = await claim(b.id, src, "proposed", { trust: "draft" });
    await asOwner(
      "insert into claim_tie (brain_id, from_id, to_id, tie) values ($1, $2, $3, 'closes'), ($1, $2, $4, 'clashes')",
      [b.id, closer, gap, newer],
      true,
    );
    const clash = await item(b.id, {
      kind: "clash",
      claim: newer,
      payload: { other_claim_ids: [closer] },
    });
    const r = await h.call(`/api/brains/${b.slug}/claims/${closer}/replace`, {
      method: "POST",
      body: { body: "Örnek elle." },
    });
    expect(r.status, JSON.stringify(r.json)).toBe(201);
    const fresh = (r.json as { claim: { id: string } }).claim.id;
    const ties = await rows<{ to_id: string; tie: string }>(
      "select to_id::text, tie from claim_tie where from_id = $1 order by tie",
      [fresh],
    );
    expect(ties).toEqual([{ to_id: gap, tie: "closes" }]);
    const x = await itemOf(clash);
    expect(x.state).toBe("open");
    expect(x.payload.other_claim_ids).toEqual([fresh]);
    const tie = await rows<{ tie: string }>(
      "select tie from claim_tie where from_id = $1 and to_id = $2",
      [newer, fresh],
    );
    expect(tie).toEqual([{ tie: "clashes" }]);
    // The hole is still closed: a live fact closes the gap.
    const closed = await row<{ n: number }>(
      "select count(*)::int as n from claim_tie t join claim c on c.id = t.from_id where t.to_id = $1 and t.tie = 'closes' and c.state = 'live'",
      [gap],
    );
    expect(closed.n).toBe(1);
    await agree(b.id);
  });

  it("a set's replace line carries the same, and undo swaps the clash item back", async () => {
    const p = await plant([{ action: "replace" }]);
    const gap = await claim(p.b.id, p.src, "live");
    const newer = await claim(p.b.id, p.src, "proposed", { trust: "draft" });
    await asOwner(
      "insert into claim_tie (brain_id, from_id, to_id, tie) values ($1, $2, $3, 'closes'), ($1, $2, $4, 'rests_on'), ($1, $2, $5, 'settled')",
      [p.b.id, p.olds[0], gap, gap, newer],
      true,
    );
    const clash = await item(p.b.id, {
      kind: "clash",
      claim: newer,
      payload: { other_claim_ids: [p.olds[0]] },
    });
    await approve(p);
    await run(p, "apply");
    const nw = p.news[0] as string;
    const ties = await rows<{ to_id: string; tie: string }>(
      "select to_id::text, tie from claim_tie where from_id = $1 order by tie",
      [nw],
    );
    expect(ties.map((t) => t.tie)).toEqual(["closes", "rests_on"]); // never settled
    expect((await itemOf(clash)).payload.other_claim_ids).toEqual([nw]);
    expect(
      (
        await rows(
          "select 1 from claim_tie where from_id = $1 and to_id = $2 and tie = 'clashes'",
          [newer, nw],
        )
      ).length,
    ).toBe(1);
    await undo(p);
    await run(p, "undo");
    expect((await itemOf(clash)).payload.other_claim_ids).toEqual([p.olds[0]]);
    await agree(p.b.id);
  });
});

describe("at scale", () => {
  async function counted<T>(go: () => Promise<T>) {
    let statements = 0;
    const wrapped = new WeakSet<object>();
    const real = h.pool.connect.bind(h.pool);
    (h.pool as { connect: unknown }).connect = async () => {
      const client = await real();
      if (wrapped.has(client)) return client;
      wrapped.add(client);
      const q = client.query.bind(client) as (...a: unknown[]) => unknown;
      (client as { query: unknown }).query = (...a: unknown[]) => {
        statements += 1;
        return q(...a);
      };
      return client;
    };
    const at = Date.now();
    try {
      const out = await go();
      return { out, ms: Date.now() - at, statements };
    } finally {
      (h.pool as { connect: unknown }).connect = real;
    }
  }

  it("a fix of 2,000 lines applied and undone: fixed statements a page, each page under 3 s", async () => {
    const b = await brain();
    const src = await record(b.id);
    const note = await record(b.id, "Örnek düzeltme isteği");
    const set = (
      await asOwner<{ id: string }>(
        `insert into change_set (brain_id, kind, state, instruction_record_id, lines, made_by) values ($1, 'fix', 'proposed', $2, 2000, $3) returning id::text`,
        [b.id, note.rec, me],
        true,
      )
    )[0]?.id as string;
    await asOwner(
      `with olds as (
         insert into claim (brain_id, kind, section_code, short, body, origin, record_id, passage_id, quote, state, trust, worker, worker_version, sensitivity,
                            check_verdict, checked_by_worker, checked_by_version, checked_at)
         select $1, 'fact', 'B', 'Örnek', 'Örnek.', 'worker', $2, $3, 'Örnek', 'live', 'checked', 'ornek-reader', 1, 2, 'holds', 'ornek-checker', 1, now()
           from generate_series(1, 2000) returning id),
       news as (
         insert into claim (brain_id, kind, section_code, short, body, origin, record_id, passage_id, quote, state, trust, worker, worker_version, sensitivity)
         select $1, 'fact', 'B', 'Örnek', 'Örnek.', 'worker', $2, $3, 'Örnek', 'proposed', 'draft', 'ornek-reader', 1, 2 from generate_series(1, 2000) returning id),
       o as (select id, row_number() over (order by id) n from olds), nw as (select id, row_number() over (order by id) n from news)
       insert into change_set_line (brain_id, set_id, n, claim_id, action, new_claim_id, before_state)
       select $1, $4, o.n, o.id, 'replace', nw.id, 'live' from o join nw using (n)`,
      [b.id, src.rec, src.passage, set],
      true,
    );
    await item(b.id, { kind: "approve", record: note.rec, payload: { change_set_id: set } });
    const p = { b, set, slug: b.slug } as unknown as Planted;
    expect((await approve(p)).status).toBe(202);
    const times: string[] = [];
    for (const what of ["apply", "undo"] as const) {
      if (what === "undo") expect((await undo(p)).status).toBe(202);
      let pages = 0;
      for (;;) {
        const r = await counted(() => h.data.changes.page(b.id, set, what));
        times.push(`${what} page ${pages + 1}: ${r.ms} ms, ${r.statements} statements`);
        expect(r.ms, `${what} page ${pages + 1}`).toBeLessThan(3000);
        expect(r.statements).toBeLessThan(25);
        if (r.out.done) break;
        pages += 1;
      }
      expect(pages).toBe(4);
    }
    console.log(times.join("\n"));
    expect((await setOf(set)).state).toBe("undone");
    const live = await row<{ n: number }>(
      "select count(*)::int as n from claim where brain_id = $1 and state = 'live'",
      [b.id],
    );
    expect(live.n).toBe(2000);
    await noDrift(b.id);
    // The read of one set stays fast: the fastest of five reads, as other test files run beside
    // this one and their work only ever adds to a single reading.
    await h.call(`/api/brains/${b.slug}/changes/${set}`);
    const readTimes: number[] = [];
    for (let i = 0; i < 5; i++) {
      const at = performance.now();
      const read = await h.call(`/api/brains/${b.slug}/changes/${set}`);
      readTimes.push(Math.round(performance.now() - at));
      expect(read.status).toBe(200);
    }
    console.log(`GET changes/:id on 2,000 lines: ${readTimes.join(", ")} ms`);
    expect(Math.min(...readTimes)).toBeLessThan(100);
  }, 180_000);

  it("a file of 10,000 facts removed, applied in pages and undone", async () => {
    const b = await brain();
    const src = await record(b.id, "Örnek büyük dosya");
    await asOwner(
      `insert into claim (brain_id, kind, section_code, short, body, origin, record_id, passage_id, quote, state, trust, worker, worker_version, sensitivity,
                          check_verdict, checked_by_worker, checked_by_version, checked_at)
       select $1, 'fact', 'B', 'Örnek', 'Örnek.', 'worker', $2, $3, 'Örnek', 'live', 'checked', 'ornek-reader', 1, 2, 'holds', 'ornek-checker', 1, now()
         from generate_series(1, 10000)`,
      [b.id, src.rec, src.passage],
      true,
    );
    const first = await counted(() =>
      h.call(`/api/brains/${b.slug}/files/${src.rec}/remove`, { method: "POST" }),
    );
    expect(first.out.status).toBe(202);
    const set = removeReply.parse(first.out.json).change_set_id;
    const times = [`remove: ${first.ms} ms, ${first.statements} statements`];
    expect((await setOf(set)).lines).toBe(10000);
    for (const what of ["apply", "undo"] as const) {
      if (what === "undo")
        expect(
          (await h.call(`/api/brains/${b.slug}/changes/${set}/undo`, { method: "POST" })).status,
        ).toBe(202);
      let pages = 0;
      for (;;) {
        const r = await counted(() => h.data.changes.page(b.id, set, what));
        times.push(`${what} page ${pages + 1}: ${r.ms} ms, ${r.statements} statements`);
        expect(r.ms).toBeLessThan(3000);
        expect(r.statements).toBeLessThan(25);
        if (r.out.done) break;
        pages += 1;
      }
      expect(pages).toBe(20);
    }
    console.log(times.join("\n"));
    expect((await setOf(set)).state).toBe("undone");
    await noDrift(b.id);
  }, 300_000);
});

// ---------- what the review of B10A asked for ----------
const VIEW = { level: 4, sections: ["A", "B", "C", "D", "E", "F", "G", "H"] };
const taskFor = async (b: string) =>
  (
    await asOwner<{ id: string }>(
      "insert into task (brain_id, worker, kind, trigger, state, attempts) values ($1, 'sorter', 'intake', 'hand', 'running', 1) returning id::text",
      [b],
      true,
    )
  )[0]?.id as string;
const removeOf = (b: { slug: string }, rec: string) =>
  h.call(`/api/brains/${b.slug}/files/${rec}/remove`, { method: "POST" });

describe("a replace line whose new fact is gone, and the busy check", () => {
  it("leaves the old fact alone and counts the line as skipped; undo leaves it too", async () => {
    const p = await plant([{ action: "replace" }, { action: "replace" }]);
    // The first line's new fact was retired before the approval (a later set, or its file was removed).
    await asOwner(
      "update claim set state = 'rejected', retired_reason = 'change_set' where id = $1",
      [p.news[0]],
      true,
    );
    expect((await approve(p)).status).toBe(202);
    const r = await run(p, "apply");
    expect(r).toMatchObject({ applied: 1, skipped: 1 });
    expect((await claimOf(p.olds[0] as string)).state).toBe("live");
    expect(await claimOf(p.olds[1] as string)).toMatchObject({
      state: "superseded",
      retired_reason: "change_set",
    });
    expect((await claimOf(p.news[1] as string)).state).toBe("live");
    expect((await linesOf(p.set))[0]).toMatchObject({ state: "applied", before_state: "live" });
    expect((await undo(p)).status).toBe(202);
    await run(p, "undo");
    expect((await claimOf(p.olds[0] as string)).state).toBe("live");
    expect((await claimOf(p.olds[1] as string)).state).toBe("live");
    expect((await claimOf(p.news[0] as string)).state).toBe("rejected");
    await agree(p.b.id);
  }, 30_000);

  it("Kaldır of a fix's own instruction note is busy while the fix is proposed", async () => {
    const p = await plant([{ action: "replace" }]);
    expect((await removeOf(p.b, p.note.rec)).status).toBe(409);
    const gone = await row<{ removed_at: string | null }>(
      "select removed_at::text from record where id = $1",
      [p.note.rec],
    );
    expect(gone.removed_at).toBeNull();
    // Dismissed: no longer busy.
    expect((await dismiss(p)).status).toBe(200);
    expect((await removeOf(p.b, p.note.rec)).status).toBe(202);
  }, 30_000);
});

describe("undo and a file removed since", () => {
  it("leaves a fact whose file was removed, and Ask's fact search never returns it", async () => {
    const p = await plant([{ action: "retire" }, { action: "replace" }]);
    const find = () => h.data.findFacts(p.b.id, VIEW, { names: [], words: ["cümle"] });
    const ids = async () => (await find()).facts.map((f) => f.id);
    // Control: both old facts are read before the fix.
    expect(await ids()).toEqual(expect.arrayContaining([p.olds[0], p.olds[1]]));
    expect((await approve(p)).status).toBe(202);
    await run(p, "apply");
    expect(await ids()).not.toContain(p.olds[0]);
    // Their file is removed (the set has no line for a fact that is already retired), then the fix is undone.
    const gone = removeReply.parse((await removeOf(p.b, p.src.rec)).json);
    await run({ b: p.b, set: gone.change_set_id }, "apply");
    expect((await undo(p)).status).toBe(202);
    await run(p, "undo");
    expect((await claimOf(p.olds[0] as string)).state).toBe("rejected");
    expect(await claimOf(p.olds[1] as string)).toMatchObject({ state: "superseded" });
    expect(await ids()).not.toContain(p.olds[0]);
    expect(await ids()).not.toContain(p.olds[1]);
    expect((await linesOf(p.set)).map((l) => l.state)).toEqual(["undone", "undone"]);
    await agree(p.b.id);
  }, 30_000);
});

describe("undo closes the items on the new facts it rejects", () => {
  it("a spot check opened on a new fact after the apply is closed, marked, and never opened again", async () => {
    const p = await plant([{ action: "replace" }]);
    expect((await approve(p)).status).toBe(202);
    await run(p, "apply");
    const spot = await item(p.b.id, {
      kind: "score",
      claim: p.news[0] as string,
      record: p.src.rec,
    });
    expect((await undo(p)).status).toBe(202);
    await run(p, "undo");
    expect((await claimOf(p.news[0] as string)).state).toBe("rejected");
    const i = await itemOf(spot);
    expect(i).toMatchObject({ state: "dismissed", decision: "superseded", decided_by: me });
    expect(i.payload.closed_by_set).toBe(p.set);
    await agree(p.b.id);
  }, 30_000);
});

describe("the Reader's claim write against Kaldır, two real transactions", () => {
  const claimFor = (src: { rec: string; passage: string }) => ({
    kind: "fact" as const,
    section: "B",
    short: "Örnek",
    body: "Örnek cümle.",
    recordId: src.rec,
    passageId: src.passage,
    quote: "Örnek",
  });
  const gate = () => {
    let open: () => void = () => {};
    const wait = new Promise<void>((r) => {
      open = r;
    });
    return { wait, open };
  };

  it("a remove that is not yet committed makes the write wait, then refuse", async () => {
    const b = await brain();
    const src = await record(b.id);
    await claim(b.id, src);
    const task = await taskFor(b.id);
    const g = gate();
    const ready = gate();
    const remover = work(h.pool, async (tx) => {
      const out = await removeFile(tx, b.slug, src.rec, me);
      ready.open();
      await g.wait;
      return out;
    });
    await ready.wait;
    const writer = work(h.pool, (tx) =>
      writeClaims(tx, b.id, { taskId: task, worker: "ornek-reader", version: 1 }, [claimFor(src)]),
    );
    const settled = writer.then(
      () => "written",
      (e: Error) => e.message,
    );
    try {
      await waitForLocks(1);
    } finally {
      g.open();
    }
    const out = await remover;
    expect(await settled).toMatch(/file is removed/);
    await run({ b, set: out.change_set_id }, "apply");
    const live = await row<{ n: number }>(
      "select count(*)::int as n from claim where record_id = $1 and state in ('live', 'proposed')",
      [src.rec],
    );
    expect(live.n).toBe(0);
    await agree(b.id);
  }, 30_000);

  it("a write that is not yet committed makes the remove wait, and the remove's lines hold its fact", async () => {
    const b = await brain();
    const src = await record(b.id);
    await claim(b.id, src);
    const task = await taskFor(b.id);
    const g = gate();
    const ready = gate();
    const writer = work(h.pool, async (tx) => {
      const ids = await writeClaims(
        tx,
        b.id,
        { taskId: task, worker: "ornek-reader", version: 1 },
        [claimFor(src)],
      );
      ready.open();
      await g.wait;
      return ids;
    });
    await ready.wait;
    const remover = work(h.pool, (tx) => removeFile(tx, b.slug, src.rec, me));
    try {
      await waitForLocks(1);
    } finally {
      g.open();
    }
    const [written] = await writer;
    const out = await remover;
    const lines = await linesOf(out.change_set_id);
    expect(lines.map((l) => l.claim_id)).toContain(written);
    await run({ b, set: out.change_set_id }, "apply");
    expect((await claimOf(written as string)).state).toBe("rejected");
    await agree(b.id);
  }, 30_000);
});

describe("Kaldır against the Sorter's write (its locks, not its read)", () => {
  it("a page and a write of one fact meet in both orders and end in agreement, or run again", async () => {
    for (let round = 0; round < 4; round++) {
      const b = await brain();
      const src = await record(b.id, "Örnek fiyat listesi");
      const other = await record(b.id, "Örnek öteki");
      const a = await claim(b.id, src, "live");
      const bb = await claim(b.id, src, "live");
      const old = await claim(b.id, other, "live");
      const spot = await item(b.id, { kind: "score", claim: bb, record: src.rec });
      const task = await taskFor(b.id);
      const out = removeReply.parse((await removeOf(b, src.rec)).json);
      const page = () => h.data.changes.page(b.id, out.change_set_id, "apply");
      const write = () =>
        h.data.sorting.write(
          b.id,
          { taskId: task, worker: "sorter", attempts: 1 },
          {
            recordId: src.rec,
            batchId: null,
            waiting: [
              {
                claimId: bb,
                otherIds: [old],
                kind: "clash" as const,
                title: "Çelişki",
                reasons: ["clash"],
                area: "B",
                clashesWith: [old],
                changeKind: "clash" as const,
              },
            ],
            live: [{ id: a, area: "B", changeKind: "clash" as const }],
          },
          () => [],
          { perBatch: 10 },
        );
      await meet(ITEM, [spot], round % 2 ? [write, page] : [page, write]);
      await run({ b, set: out.change_set_id }, "apply");
      expect((await claimOf(a)).state).toBe("rejected");
      expect((await claimOf(bb)).state).toBe("rejected");
      expect((await setOf(out.change_set_id)).state).toBe("applied");
      await agree(b.id);
    }
  }, 90_000);
});
