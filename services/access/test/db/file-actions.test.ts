// Yeni sürüm and Yeniden ayır (B10C), against a real database, through the real app with a signed-in founder.
// Made-up "Örnek" data only. The scale test prints its times.

import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { apiError, changeStarted, uploadReply, uploadStartReply } from "@hq/contracts";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startReplaceOrKeep } from "../../src/data/file-actions.js";
import { inBrain, work } from "../../src/data/tx.js";
import { folderStore } from "../../src/platform/node.js";
import { changeApplyHandler } from "../../src/work/change-apply.js";
import { tick } from "../../src/work/run.js";
import { FakeModel } from "../support/model.js";
import { devSettings } from "../support/platform.js";
import { addPerson, asOwner, harness, OWNER_URL, unique } from "./support.js";

const email = `${unique("founder")}@example.com`;
let h: ReturnType<typeof harness>;
let me = "";
const store = folderStore(mkdtempSync(join(tmpdir(), "hq-file-actions-")));

beforeAll(async () => {
  h = harness(devSettings(email), { files: store });
  countStatements();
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

/** Counts the statements the pool's clients send while `on` (each client is wrapped once). */
const counter = { on: false, n: 0 };
function countStatements() {
  const wrapped = new WeakSet<object>();
  const real = h.pool.connect.bind(h.pool);
  (h.pool as { connect: unknown }).connect = async () => {
    const client = await real();
    if (wrapped.has(client)) return client;
    wrapped.add(client);
    const q = client.query.bind(client) as (...a: unknown[]) => unknown;
    (client as { query: unknown }).query = (...a: unknown[]) => {
      if (counter.on) counter.n += 1;
      return q(...a);
    };
    return client;
  };
}
async function counted<T>(go: () => Promise<T>) {
  counter.n = 0;
  counter.on = true;
  try {
    return { out: await go(), statements: counter.n };
  } finally {
    counter.on = false;
  }
}

const err = (json: unknown) => apiError.parse(json).error;

// ---------- making two transactions really meet ----------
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
/** Starts the calls while an owner transaction holds a lock, waits until each is blocked, lets it go. */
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
const RECORD = "select id from record where id = $1 for no key update";
const FACT = "select id from claim where id = $1 for no key update";

// ---------- planting, as the owner past the seal ----------
const row = async <T>(sql: string, values: unknown[]) =>
  (await asOwner<T & Record<string, unknown>>(sql, values, true))[0] as T;
const rows = <T>(sql: string, values: unknown[]) =>
  asOwner<T & Record<string, unknown>>(sql, values, true);

async function brain() {
  const slug = unique("ornek-fa");
  const r = await asOwner<{ id: string }>(
    "insert into brain (kind, slug, name, state) values ('company', $1, 'Örnek Şirket', 'target') returning id::text",
    [slug],
  );
  return { id: r[0]?.id as string, slug };
}

async function record(b: string, title = "Örnek belge", state = "read") {
  const rec = (
    await asOwner<{ id: string }>(
      `insert into record (brain_id, kind, origin, title, sensitivity, state) values ($1, 'note', 'typed', $2, 2, $3) returning id::text`,
      [b, title, state],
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
  extra: { section?: string; question?: string | null; seen?: string; trust?: string } = {},
) {
  const trust = extra.trust ?? "checked";
  return (
    await asOwner<{ id: string }>(
      `insert into claim (brain_id, kind, section_code, question_code, seen_by, short, body, origin, record_id, passage_id,
                          quote, state, trust, worker, worker_version, sensitivity, true_from, date_basis,
                          check_verdict, checked_by_worker, checked_by_version, checked_at)
       values ($1, 'fact', $6, $7, $8, 'Örnek', 'Örnek cümle.', 'worker', $2, $3, 'Örnek', $4, $5, 'ornek-reader', 1, 2,
               '2026-01-15', 'stated',
               case when $5 = 'checked' then 'holds' end, case when $5 = 'checked' then 'ornek-checker' end,
               case when $5 = 'checked' then 1 end, case when $5 = 'checked' then now() end)
       returning id::text`,
      [
        b,
        src.rec,
        src.passage,
        state,
        trust,
        extra.section ?? "B",
        extra.question ?? null,
        extra.seen ?? "us",
      ],
      true,
    )
  )[0]?.id as string;
}

const claimOf = (id: string) =>
  row<{
    state: string;
    trust: string;
    retired_reason: string | null;
    replaces: string | null;
    section_code: string;
    question_code: string | null;
    seen_by: string;
    record_id: string;
    passage_id: string;
    quote: string;
    worker: string;
    true_from: string | null;
  }>(
    `select state, trust, retired_reason, replaces::text, section_code, question_code, seen_by, record_id::text,
            passage_id::text, quote, worker, true_from::text from claim where id = $1`,
    [id],
  );
const setOf = (id: string) =>
  row<{
    kind: string;
    state: string;
    lines: number;
    record_id: string | null;
    new_record_id: string | null;
    task_id: string | null;
    note: string | null;
    made_by: string | null;
    applied_at: string | null;
  }>(
    "select kind, state, lines, record_id::text, new_record_id::text, task_id::text, note, made_by::text, applied_at::text from change_set where id = $1",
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
const itemsOf = (setId: string) =>
  rows<{ id: string; state: string; kind: string; title: string; record_id: string }>(
    "select id::text, state, kind, title, record_id::text from queue_item where payload->>'change_set_id' = $1",
    [setId],
  );
const removedOf = (rec: string) =>
  row<{ removed_at: string | null; removed_by: string | null }>(
    "select removed_at::text, removed_by::text from record where id = $1",
    [rec],
  );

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

const base = (b: { slug: string }) => `/api/brains/${b.slug}`;
const decideQueue = (id: string, decision: string) =>
  h.call(`/api/queue/${id}/decide`, { method: "POST", body: { decision } });
const undo = (b: { slug: string }, set: string) =>
  h.call(`${base(b)}/changes/${set}/undo`, { method: "POST" });

async function run(b: { id: string }, set: string, what: "apply" | "undo") {
  let pages = 0;
  for (;;) {
    const r = await h.data.changes.page(b.id, set, what);
    if (r.done) break;
    pages += 1;
    if (pages > 100) throw new Error("pages never ended");
  }
  return pages;
}

// ---------- the uploads ----------
async function sized(form: FormData) {
  const packed = new Response(form);
  const bytes = new Uint8Array(await packed.arrayBuffer());
  return {
    body: bytes,
    headers: {
      "content-type": packed.headers.get("content-type") ?? "",
      "content-length": String(bytes.length),
    },
  };
}
const ORIGIN = "http://localhost";
async function sendFile(slug: string, text: string, replaces?: string) {
  const form = new FormData();
  form.set("file", new File([text], "yeni-surum.txt"));
  form.set("batch_id", randomUUID());
  form.set("path", "");
  form.set("last_modified", String(Date.UTC(2026, 10, 3, 9, 0, 0)));
  if (replaces !== undefined) form.set("replaces", replaces);
  const packed = await sized(form);
  const response = await h.app.request(`${ORIGIN}/api/brains/${slug}/files`, {
    method: "POST",
    headers: { "sec-fetch-site": "same-origin", ...packed.headers },
    body: packed.body,
  });
  const t = await response.text();
  return { status: response.status, json: t ? JSON.parse(t) : undefined };
}

/** An old file with facts, and the same Brain. */
async function oldFile(facts = 3) {
  const b = await brain();
  const old = await record(b.id, "Örnek eski sürüm");
  const claims: string[] = [];
  for (let i = 0; i < facts; i++)
    claims.push(await claim(b.id, old, i === 0 ? "proposed" : "live"));
  return { b, old, claims };
}

/** The new record as the pipeline leaves it: read, with a fact, and no task of it running. */
async function readIt(b: { id: string }, recordId: string, facts = 1) {
  const passage = (
    await row<{ id: string }>(
      "insert into passage (brain_id, record_id, page, start_char, body, sensitivity) values ($1, $2, 1, 0, 'Örnek yeni gövde', 2) returning id::text",
      [b.id, recordId],
    )
  ).id;
  const made: string[] = [];
  for (let i = 0; i < facts; i++)
    made.push(await claim(b.id, { rec: recordId, passage }, "live", { trust: "draft" }));
  await asOwner("update record set state = 'read' where id = $1", [recordId], true);
  await asOwner(
    "update task set state = 'done' where brain_id = $1 and input->>'record_id' = $2",
    [b.id, recordId],
    true,
  );
  return made;
}

describe("Yeni sürüm", () => {
  it("one call: the upload writes the set and the fill task; fill waits, then writes the lines and one item", async () => {
    const f = await oldFile();
    const r = await sendFile(f.b.slug, "Örnek yeni sürüm bir", f.old.rec);
    expect(r.status, JSON.stringify(r.json)).toBe(201);
    const newId = uploadReply.parse(r.json) as { id: string };
    const set = await row<{ id: string }>(
      "select id::text from change_set where brain_id = $1 and kind = 'replace_file'",
      [f.b.id],
    );
    const s = await setOf(set.id);
    expect(s).toMatchObject({
      kind: "replace_file",
      state: "proposed",
      lines: 0,
      record_id: f.old.rec,
      new_record_id: newId.id,
      note: "Örnek eski sürüm",
      made_by: me,
    });
    const up = await row<{ replaces: string; state: string }>(
      "select replaces::text, state from upload where record_id = $1",
      [newId.id],
    );
    expect(up).toMatchObject({ replaces: f.old.rec, state: "kept" });
    const task = await row<{
      id: string;
      worker: string;
      input: Record<string, string>;
      dedupe: string;
    }>("select id::text, worker, input, dedupe from task where id = $1", [s.task_id]);
    expect(task).toMatchObject({
      worker: "change-apply",
      input: { change_set_id: set.id, do: "fill" },
      dedupe: `change:fill:${set.id}`,
    });
    // Not ready to approve: no item, and a decision on it is refused.
    expect(await itemsOf(set.id)).toHaveLength(0);

    // Still in the pipeline: the parser's task is queued and the record is `received`.
    expect(await h.data.changes.fill(f.b.id, set.id)).toEqual({ state: "waiting" });
    // The record is read but a task of it still waits: still waiting.
    await asOwner("update record set state = 'read' where id = $1", [newId.id], true);
    expect(await h.data.changes.fill(f.b.id, set.id)).toEqual({ state: "waiting" });
    expect((await setOf(set.id)).lines).toBe(0);

    const news = await readIt(f.b, newId.id, 2);
    const done = await h.data.changes.fill(f.b.id, set.id);
    expect(done).toEqual({ state: "done", lines: 3, failed: false });
    const lines = await linesOf(set.id);
    expect(lines.map((l) => [l.action, l.state, l.before_state].join())).toEqual([
      expect.stringMatching(/^retire,waiting,(live|proposed)$/),
      expect.stringMatching(/^retire,waiting,(live|proposed)$/),
      expect.stringMatching(/^retire,waiting,(live|proposed)$/),
    ]);
    expect(lines.map((l) => l.claim_id).sort()).toEqual([...f.claims].sort());
    const items = await itemsOf(set.id);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      kind: "approve",
      state: "open",
      title: "Yeni sürüm önerisi",
      record_id: newId.id,
    });
    // Run again: the same, one set of lines, one item.
    expect(await h.data.changes.fill(f.b.id, set.id)).toEqual({
      state: "done",
      lines: 0,
      failed: false,
    });
    expect(await linesOf(set.id)).toHaveLength(3);
    expect(await itemsOf(set.id)).toHaveLength(1);
    expect((await setOf(set.id)).lines).toBe(3);

    // A fact written to the old file after the fill (a rerun) is swept by the last page too.
    const late = await claim(f.b.id, f.old, "live");
    // Approve in Bekleyen: the old facts retire, the old file is hidden, the new file's facts stay as they are.
    const decided = await decideQueue(items[0]?.id as string, "approve");
    expect(decided.status, JSON.stringify(decided.json)).toBeLessThan(300);
    expect((await setOf(set.id)).state).toBe("applying");
    const seesOld = async () => ({
      passages: (await h.data.passagesOf(f.b.id, f.old.rec)).length,
      sheet: (await h.call(`${base(f.b)}/records/${f.old.rec}`)).status,
      // The Ask search (word search) reads the old file's passage only while the file is not removed.
      ask: (
        await h.data.findPassages(
          f.b.id,
          { level: 3, sections: ["I", "B", "D", "N", "P", "Y", "H", "F"] },
          { words: ["sözcüğü"] },
        )
      ).passages.filter((x) => x.recordId === f.old.rec).length,
    });
    expect(await seesOld()).toEqual({ passages: 1, sheet: 200, ask: 1 });
    await run(f.b, set.id, "apply");
    expect((await setOf(set.id)).state).toBe("applied");
    expect((await removedOf(f.old.rec)).removed_by).toBe(set.id);
    expect(await seesOld()).toEqual({ passages: 0, sheet: 404, ask: 0 });
    for (const c of f.claims)
      expect(await claimOf(c)).toMatchObject({ state: "rejected", retired_reason: "change_set" });
    expect((await claimOf(late)).state).toBe("rejected");
    for (const c of news) expect((await claimOf(c)).state).toBe("live");
    expect((await itemsOf(set.id))[0]?.state).toBe("done");
    await noDrift(f.b.id);

    // Undo: the old file is read again, its facts are back, the new file's facts are as they were.
    expect((await undo(f.b, set.id)).status).toBe(202);
    await run(f.b, set.id, "undo");
    expect((await setOf(set.id)).state).toBe("undone");
    expect(await removedOf(f.old.rec)).toEqual({ removed_at: null, removed_by: null });
    expect(await seesOld()).toEqual({ passages: 1, sheet: 200, ask: 1 });
    const back = await Promise.all(f.claims.map((c) => claimOf(c)));
    expect(back.map((x) => x.state).sort()).toEqual(["live", "live", "proposed"]);
    for (const c of news) expect((await claimOf(c)).state).toBe("live");
    await noDrift(f.b.id);
  });

  it("the applier's fill task waits (comes back later) until the file is at rest, then writes the lines once", async () => {
    const f = await oldFile(2);
    const r = await sendFile(f.b.slug, "Örnek görev sınaması", f.old.rec);
    const newId = (uploadReply.parse(r.json) as { id: string }).id;
    const set = await row<{ id: string; task_id: string }>(
      "select id::text, task_id::text from change_set where brain_id = $1 and kind = 'replace_file'",
      [f.b.id],
    );
    const run1 = () =>
      tick(
        {
          data: h.data,
          provider: new FakeModel(),
          clock: h.clock,
          log: () => {},
          handlers: { "change-apply": changeApplyHandler(h.data) },
          settleMs: 100,
        },
        set.task_id,
      );
    const first = await run1();
    expect(first).toMatchObject({ kind: "ran" });
    const waiting = await row<{ state: string; wake_in: number }>(
      "select state, extract(epoch from wake_at - now())::int as wake_in from task where id = $1",
      [set.task_id],
    );
    expect(waiting.state).not.toBe("done");
    expect(waiting.wake_in).toBeGreaterThan(30);
    expect((await setOf(set.id)).lines).toBe(0);
    await readIt(f.b, newId);
    await asOwner(
      "update task set wake_at = now(), state = 'queued' where id = $1",
      [set.task_id],
      true,
    );
    expect(await run1()).toMatchObject({ kind: "ran", state: "done" });
    expect((await setOf(set.id)).lines).toBe(2);
    expect(await itemsOf(set.id)).toHaveLength(1);
    const steps = await row<{ n: number }>(
      "select count(*)::int as n from run_step where task_id = $1 and verb = 'proposed'",
      [set.task_id],
    );
    expect(steps.n).toBe(1);
  }, 15_000);

  it("dismissed in Bekleyen: nothing is hidden, nothing moves", async () => {
    const f = await oldFile(2);
    const r = await sendFile(f.b.slug, "Örnek yeni sürüm iki", f.old.rec);
    const newId = (uploadReply.parse(r.json) as { id: string }).id;
    const set = (
      await row<{ id: string }>(
        "select id::text from change_set where brain_id = $1 and kind = 'replace_file'",
        [f.b.id],
      )
    ).id;
    await readIt(f.b, newId);
    await h.data.changes.fill(f.b.id, set);
    const item = (await itemsOf(set))[0]?.id as string;
    expect((await decideQueue(item, "dismiss")).status).toBeLessThan(300);
    expect((await setOf(set)).state).toBe("dismissed");
    expect(await removedOf(f.old.rec)).toEqual({ removed_at: null, removed_by: null });
    for (const c of f.claims) expect((await claimOf(c)).state).not.toBe("rejected");
  });

  it("the new file gave no fact, or is not read after 6 hours: the set fails with 'not_read'", async () => {
    const f = await oldFile(2);
    const r = await sendFile(f.b.slug, "Örnek yeni sürüm üç", f.old.rec);
    const newId = (uploadReply.parse(r.json) as { id: string }).id;
    const set = (
      await row<{ id: string }>(
        "select id::text from change_set where brain_id = $1 and kind = 'replace_file'",
        [f.b.id],
      )
    ).id;
    // At rest, but no fact came out of it.
    await asOwner("update record set state = 'read' where id = $1", [newId], true);
    await asOwner(
      "update task set state = 'done' where brain_id = $1 and input->>'record_id' = $2",
      [f.b.id, newId],
      true,
    );
    expect(await h.data.changes.fill(f.b.id, set)).toEqual({
      state: "done",
      lines: 0,
      failed: true,
    });
    expect(await setOf(set)).toMatchObject({ state: "failed", note: "not_read", lines: 0 });
    expect(await itemsOf(set)).toHaveLength(0);

    // Never read: still waiting inside 6 hours, failed after.
    const g = await oldFile(1);
    const r2 = await sendFile(g.b.slug, "Örnek yeni sürüm dört", g.old.rec);
    expect(r2.status).toBe(201);
    const set2 = (
      await row<{ id: string }>(
        "select id::text from change_set where brain_id = $1 and kind = 'replace_file'",
        [g.b.id],
      )
    ).id;
    expect(await h.data.changes.fill(g.b.id, set2)).toEqual({ state: "waiting" });
    await asOwner(
      "update change_set set made_at = now() - interval '7 hours' where id = $1",
      [set2],
      true,
    );
    expect((await h.data.changes.fill(g.b.id, set2)).state).toBe("done");
    expect(await setOf(set2)).toMatchObject({ state: "failed", note: "not_read" });
  });

  it("replaces naming another Brain's record, an unknown one, a removed one or one under a busy set: 400, nothing kept", async () => {
    const f = await oldFile(1);
    const other = await oldFile(1);
    const before = async () =>
      (
        await row<{ n: number }>(
          "select (select count(*) from record where brain_id = $1)::int + (select count(*) from change_set where brain_id = $1)::int as n",
          [f.b.id],
        )
      ).n;
    const n0 = await before();
    for (const bad of [other.old.rec, randomUUID()]) {
      const r = await sendFile(f.b.slug, `Örnek ${bad}`, bad);
      expect(r.status).toBe(400);
      expect(err(r.json)).toBe("bad_request");
    }
    const notUuid = await sendFile(f.b.slug, "Örnek bozuk", "yok");
    expect(notUuid.status).toBe(400);
    // Removed.
    await asOwner(
      `with s as (insert into change_set (brain_id, kind, state, record_id, made_by) values ($1, 'remove_file', 'applied', $2, $3) returning id)
       update record set removed_at = now(), removed_by = (select id from s) where id = $2`,
      [f.b.id, f.old.rec, me],
      true,
    );
    expect((await sendFile(f.b.slug, "Örnek silinmiş", f.old.rec)).status).toBe(400);
    // Busy: a proposed set names the record.
    const g = await oldFile(1);
    await asOwner(
      `insert into change_set (brain_id, kind, state, record_id, new_record_id, made_by)
       values ($1, 'replace_file', 'proposed', $2, $3, $4)`,
      [g.b.id, g.old.rec, (await record(g.b.id, "Örnek öteki")).rec, me],
      true,
    );
    expect((await sendFile(g.b.slug, "Örnek meşgul", g.old.rec)).status).toBe(400);
    expect(await before()).toBe(n0 + 1);
    // A file the Brain already has makes no set (skipped: seen), and the same file sent as a new version too.
    const h1 = await oldFile(1);
    expect((await sendFile(h1.b.slug, "Örnek aynı içerik")).status).toBe(201);
    const again = await sendFile(h1.b.slug, "Örnek aynı içerik", h1.old.rec);
    expect(again.status).toBe(200);
    expect(again.json).toEqual({ skipped: "seen" });
    expect(
      (
        await row<{ n: number }>("select count(*)::int as n from change_set where brain_id = $1", [
          h1.b.id,
        ])
      ).n,
    ).toBe(0);
  });

  it("a file that stopped being replaceable between the check and the lock is kept as an ordinary file: no throw, no set", async () => {
    const f = await oldFile(1);
    const fresh = await record(f.b.id, "Örnek yeni sürüm");
    await asOwner(
      "insert into change_set (brain_id, kind, state, record_id) values ($1, 'remove_file', 'proposed', $2)",
      [f.b.id, f.old.rec],
      true,
    );
    const made = await work(h.pool, (tx) =>
      inBrain(tx, f.b.id, () => startReplaceOrKeep(tx, f.b.id, f.old.rec, fresh.rec, me)),
    );
    expect(made).toBe(false);
    expect(
      await rows("select 1 from change_set where brain_id = $1 and kind = 'replace_file'", [
        f.b.id,
      ]),
    ).toHaveLength(0);
  });

  it("two uploads that replace one file at once: one is kept as a version, the other is refused", async () => {
    const f = await oldFile(1);
    const out = await meet(
      RECORD,
      [f.old.rec],
      [
        () => sendFile(f.b.slug, "Örnek eşzamanlı bir", f.old.rec),
        () => sendFile(f.b.slug, "Örnek eşzamanlı iki", f.old.rec),
      ],
    );
    expect(out.map((o) => o.status).sort()).toEqual([201, 400]);
    const n = await row<{ sets: number; records: number }>(
      `select (select count(*) from change_set where brain_id = $1)::int as sets,
              (select count(*) from record where brain_id = $1)::int as records`,
      [f.b.id],
    );
    expect(n).toEqual({ sets: 1, records: 2 });
  });

  it("a file sent in parts keeps replaces to its finish, where the set is written", async () => {
    const f = await oldFile(1);
    const text = Buffer.from("Örnek parçalı yeni sürüm");
    const { createHash } = await import("node:crypto");
    const sha = createHash("sha256").update(text).digest("hex");
    const body = {
      batch_id: randomUUID(),
      name: "parca.bin",
      path: "",
      bytes: text.length,
      last_modified: Date.UTC(2026, 10, 3, 9, 0, 0),
      sha256: sha,
    };
    const post = (path: string, json: unknown) =>
      h.app.request(`${ORIGIN}/api/brains/${path}`, {
        method: "POST",
        headers: { "sec-fetch-site": "same-origin", "content-type": "application/json" },
        body: JSON.stringify(json),
      });
    // Another Brain's record: 400 before anything is made.
    const other = await oldFile(1);
    expect((await post(`${f.b.slug}/uploads`, { ...body, replaces: other.old.rec })).status).toBe(
      400,
    );
    const started = await post(`${f.b.slug}/uploads`, { ...body, replaces: f.old.rec });
    expect(started.status).toBe(201);
    const view = uploadStartReply.parse(await started.json());
    const upload = (view as { upload: { id: string } }).upload.id;
    expect(
      (await row<{ replaces: string }>("select replaces::text from upload where id = $1", [upload]))
        .replaces,
    ).toBe(f.old.rec);
    // Between start and finish nothing is written to change sets.
    expect(
      (
        await row<{ n: number }>("select count(*)::int as n from change_set where brain_id = $1", [
          f.b.id,
        ])
      ).n,
    ).toBe(0);
    const put = await h.app.request(`${ORIGIN}/api/brains/${f.b.slug}/uploads/${upload}/parts/1`, {
      method: "PUT",
      headers: { "sec-fetch-site": "same-origin", "content-length": String(text.length) },
      body: text,
    });
    expect(put.status).toBe(200);
    const fin = await post(`${f.b.slug}/uploads/${upload}/finish`, undefined);
    expect(fin.status).toBe(201);
    const set = await row<{ id: string; new_record_id: string }>(
      "select id::text, new_record_id::text from change_set where brain_id = $1 and kind = 'replace_file'",
      [f.b.id],
    );
    expect(await setOf(set.id)).toMatchObject({
      state: "proposed",
      lines: 0,
      record_id: f.old.rec,
      note: "Örnek eski sürüm",
    });
    // A finish asked again writes no second set.
    expect((await post(`${f.b.slug}/uploads/${upload}/finish`, undefined)).status).toBe(201);
    expect(
      (
        await row<{ n: number }>("select count(*)::int as n from change_set where brain_id = $1", [
          f.b.id,
        ])
      ).n,
    ).toBe(1);
  });

  it("Kaldır of the old file is refused while the new version waits, and the new file cannot be removed either", async () => {
    const f = await oldFile(1);
    const r = await sendFile(f.b.slug, "Örnek kaldır sınaması", f.old.rec);
    const newId = (uploadReply.parse(r.json) as { id: string }).id;
    for (const rec of [f.old.rec, newId]) {
      const res = await h.call(`${base(f.b)}/files/${rec}/remove`, { method: "POST" });
      expect(res.status).toBe(409);
    }
  });
});

describe("Yeniden ayır", () => {
  /** A file with: a live fact in B (a D question), a proposed fact seen by the room, one already in D, one rejected. */
  async function file() {
    const b = await brain();
    const src = await record(b.id, "Örnek ayrılacak dosya");
    const live = await claim(b.id, src, "live", { question: "D1", trust: "checked" });
    const proposed = await claim(b.id, src, "proposed", { seen: "room", trust: "draft" });
    const already = await claim(b.id, src, "live", { section: "D" });
    const rejected = await claim(b.id, src, "rejected");
    return { b, src, live, proposed, already, rejected };
  }
  const resort = (f: { b: { slug: string }; src: { rec: string } }, hint: string) =>
    h.call(`${base(f.b)}/files/${f.src.rec}/resort`, { method: "POST", body: { hint } });

  it("moves each fact of another area as a full copy in the new area, one replace line each; undo puts it back", async () => {
    const f = await file();
    const r = await resort(f, "D");
    expect(r.status, JSON.stringify(r.json)).toBe(202);
    const task = changeStarted.parse(r.json).task_id;
    const set = await row<{ id: string }>(
      "select id::text from change_set where brain_id = $1 and kind = 'resort_file'",
      [f.b.id],
    );
    expect(await setOf(set.id)).toMatchObject({
      state: "applying",
      lines: 2,
      record_id: f.src.rec,
      note: "Örnek ayrılacak dosya",
      made_by: me,
      task_id: task,
    });
    const lines = await linesOf(set.id);
    expect(lines.map((l) => l.action)).toEqual(["replace", "replace"]);
    expect(lines.map((l) => l.claim_id).sort()).toEqual([f.live, f.proposed].sort());
    const newOf = (old: string) => lines.find((l) => l.claim_id === old)?.new_claim_id as string;
    // Nothing changed in place: the old facts are as they were; the copies wait as proposed.
    expect((await claimOf(f.live)).state).toBe("live");
    const copy = await claimOf(newOf(f.live));
    expect(copy).toMatchObject({
      state: "proposed",
      replaces: f.live,
      section_code: "D",
      question_code: "D1",
      seen_by: "us",
      record_id: f.src.rec,
      quote: "Örnek",
      worker: "ornek-reader",
      trust: "checked",
      true_from: "2026-01-15",
    });
    expect((await claimOf(newOf(f.live))).passage_id).toBe((await claimOf(f.live)).passage_id);
    // The room's fact stays seen by the room in a section that is not ours only; the question of another area is dropped.
    expect(await claimOf(newOf(f.proposed))).toMatchObject({
      section_code: "D",
      seen_by: "room",
      question_code: null,
      trust: "draft",
    });
    await run(f.b, set.id, "apply");
    expect((await setOf(set.id)).state).toBe("applied");
    expect(await claimOf(f.live)).toMatchObject({
      state: "superseded",
      retired_reason: "change_set",
    });
    expect((await claimOf(newOf(f.live))).state).toBe("live");
    // A fact nobody reviewed stays proposed when it moves.
    expect((await claimOf(newOf(f.proposed))).state).toBe("proposed");
    expect((await claimOf(f.proposed)).state).toBe("superseded");
    // Facts of the area already, and a rejected one, are not in the set.
    expect((await claimOf(f.already)).state).toBe("live");
    expect((await claimOf(f.rejected)).state).toBe("rejected");
    await noDrift(f.b.id);
    expect((await undo(f.b, set.id)).status).toBe(202);
    await run(f.b, set.id, "undo");
    expect((await claimOf(f.live)).state).toBe("live");
    expect((await claimOf(f.proposed)).state).toBe("proposed");
    expect(await claimOf(newOf(f.live))).toMatchObject({
      state: "rejected",
      retired_reason: "undone",
    });
    await noDrift(f.b.id);
  });

  it("a moved proposed fact stays proposed, its open item and clash tie follow it, undo points them back", async () => {
    const f = await file();
    const other = await claim(f.b.id, f.src, "live", { section: "D" });
    const item = await asOwner<{ id: string }>(
      `insert into queue_item (brain_id, kind, title, payload, claim_id, record_id)
       values ($1, 'clash', 'Örnek başlık', $2::jsonb, $3, $4) returning id::text`,
      [f.b.id, JSON.stringify({ other_claim_ids: [other] }), f.proposed, f.src.rec],
      true,
    );
    const itemId = item[0]?.id as string;
    await asOwner(
      "insert into claim_tie (brain_id, from_id, to_id, tie) values ($1, $2, $3, 'clashes')",
      [f.b.id, f.proposed, other],
      true,
    );
    const itemOf = () =>
      row<{ state: string; claim_id: string; payload: Record<string, unknown> }>(
        "select state, claim_id::text, payload from queue_item where id = $1",
        [itemId],
      );
    const orphans = () =>
      row<{ n: number }>(
        `select count(*)::int as n from claim c where c.brain_id = $1 and c.state = 'proposed' and c.section_code = 'D'
            and c.record_id = $2 and c.id <> $3
            and not exists (select 1 from queue_item q where q.claim_id = c.id and q.state = 'open')`,
        [f.b.id, f.src.rec, other],
      );
    expect((await resort(f, "D")).status).toBe(202);
    const set = await row<{ id: string }>(
      "select id::text from change_set where brain_id = $1 and kind = 'resort_file'",
      [f.b.id],
    );
    const lines = await linesOf(set.id);
    const copy = lines.find((l) => l.claim_id === f.proposed)?.new_claim_id as string;
    await run(f.b, set.id, "apply");
    expect((await claimOf(copy)).state).toBe("proposed");
    expect((await claimOf(f.proposed)).state).toBe("superseded");
    expect(await itemOf()).toMatchObject({ state: "open", claim_id: copy });
    expect((await itemOf()).payload).toMatchObject({
      moved_by_set: set.id,
      moved_from: f.proposed,
    });
    expect(
      await rows("select 1 from claim_tie where from_id = $1 and to_id = $2 and tie = 'clashes'", [
        copy,
        other,
      ]),
    ).toHaveLength(1);
    // No proposed fact of the move is left without an open item.
    expect((await orphans()).n).toBe(0);
    expect((await undo(f.b, set.id)).status).toBe(202);
    await run(f.b, set.id, "undo");
    expect((await claimOf(f.proposed)).state).toBe("proposed");
    expect(await claimOf(copy)).toMatchObject({ state: "rejected", retired_reason: "undone" });
    const back = await itemOf();
    expect(back).toMatchObject({ state: "open", claim_id: f.proposed });
    expect(back.payload).not.toHaveProperty("moved_by_set");
    expect(back.payload).not.toHaveProperty("moved_from");
    await noDrift(f.b.id);
  });

  it("a moved fact never drops below the old level and never widens who sees it", async () => {
    const f = await file();
    const personal = await claim(f.b.id, f.src, "live", { section: "P" });
    await asOwner("update claim set seen_by = 'room' where id = $1", [f.live], true);
    expect((await resort(f, "B")).status).toBe(202);
    const set = await row<{ id: string }>(
      "select id::text from change_set where brain_id = $1 and kind = 'resort_file'",
      [f.b.id],
    );
    const lv = (id: string) =>
      row<{ sensitivity: number }>("select sensitivity from claim where id = $1", [id]);
    const copy = (await linesOf(set.id)).find((l) => l.claim_id === personal)
      ?.new_claim_id as string;
    expect((await lv(copy)).sensitivity).toBeGreaterThanOrEqual((await lv(personal)).sensitivity);
    expect((await lv(personal)).sensitivity).toBeGreaterThanOrEqual(3);
    // Out of an area that is ours only into an open one: seen by us stays seen by us.
    const g = await file();
    const hidden = await claim(g.b.id, g.src, "live", { section: "H", seen: "us" });
    expect((await resort(g, "B")).status).toBe(202);
    const s2 = await row<{ id: string }>(
      "select id::text from change_set where brain_id = $1 and kind = 'resort_file'",
      [g.b.id],
    );
    const moved = (await linesOf(s2.id)).find((l) => l.claim_id === hidden)?.new_claim_id as string;
    expect((await claimOf(moved)).seen_by).toBe("us");
  });

  it("into an area that is ours only: the copies are seen by us, never widened", async () => {
    const f = await file();
    await asOwner("update claim set seen_by = 'room' where id = $1", [f.live], true);
    expect((await resort(f, "H")).status).toBe(202);
    const set = await row<{ id: string }>(
      "select id::text from change_set where brain_id = $1 and kind = 'resort_file'",
      [f.b.id],
    );
    for (const l of await linesOf(set.id)) {
      expect(await claimOf(l.new_claim_id as string)).toMatchObject({
        section_code: "H",
        seen_by: "us",
      });
    }
    // The Brain's Brain-kind rules: an old fact seen by us stays so when it moves to an open area.
    const g = await file();
    expect((await resort(g, "N")).status).toBe(202);
    const s2 = await row<{ id: string }>(
      "select id::text from change_set where brain_id = $1 and kind = 'resort_file'",
      [g.b.id],
    );
    for (const l of await linesOf(s2.id))
      expect((await claimOf(l.new_claim_id as string)).seen_by).toBe(
        (await claimOf(l.claim_id)).seen_by,
      );
  });

  it("the ties of the old fact are carried by the apply page", async () => {
    const f = await file();
    const gap = await claim(f.b.id, f.src, "live", { section: "D" });
    await asOwner(
      "insert into claim_tie (brain_id, from_id, to_id, tie) values ($1, $2, $3, 'closes')",
      [f.b.id, f.live, gap],
      true,
    );
    expect((await resort(f, "N")).status).toBe(202);
    const set = await row<{ id: string }>(
      "select id::text from change_set where brain_id = $1 and kind = 'resort_file'",
      [f.b.id],
    );
    await run(f.b, set.id, "apply");
    const copy = (await linesOf(set.id)).find((l) => l.claim_id === f.live)?.new_claim_id;
    const tie = await rows(
      "select 1 from claim_tie where from_id = $1 and to_id = $2 and tie = 'closes'",
      [copy, gap],
    );
    expect(tie).toHaveLength(1);
  });

  it("refusals: a hint that is not an area code, a doc kind, nothing to move, unknown, another Brain's, removed, busy", async () => {
    const f = await file();
    for (const hint of ["ZZ", "transcript", "d", ""]) {
      const r = await resort(f, hint);
      expect(r.status, hint).toBe(400);
    }
    expect(
      (await h.call(`${base(f.b)}/files/${f.src.rec}/resort`, { method: "POST", body: {} })).status,
    ).toBe(400);
    expect(
      (
        await h.call(`${base(f.b)}/files/${randomUUID()}/resort`, {
          method: "POST",
          body: { hint: "D" },
        })
      ).status,
    ).toBe(404);
    // Nothing to move: every fact that counts is in the area already.
    const flat = await brain();
    const flatSrc = await record(flat.id);
    await claim(flat.id, flatSrc, "live", { section: "N" });
    expect(
      (
        await h.call(`${base(flat)}/files/${flatSrc.rec}/resort`, {
          method: "POST",
          body: { hint: "N" },
        })
      ).status,
    ).toBe(400);
    const other = await file();
    expect((await resort({ b: f.b, src: other.src }, "D")).status).toBe(404);
    expect(
      (
        await h.call(`${base(f.b)}/files/${f.src.rec}/resort`, {
          method: "POST",
          body: { hint: "D" },
        })
      ).status,
    ).toBe(202);
    // The set is busy now.
    expect((await resort(f, "N")).status).toBe(409);
    expect(
      (await h.call(`${base(f.b)}/files/${f.src.rec}/remove`, { method: "POST" })).status,
    ).toBe(409);
    // Removed: 404.
    const g = await file();
    expect(
      (await h.call(`${base(g.b)}/files/${g.src.rec}/remove`, { method: "POST" })).status,
    ).toBe(202);
    expect((await resort(g, "D")).status).toBe(404);
    // Nothing was written by the refusals.
    const n = await row<{ n: number }>(
      "select count(*)::int as n from change_set where brain_id = $1 and kind = 'resort_file'",
      [other.b.id],
    );
    expect(n.n).toBe(0);
  });

  it("two resorts of one file at once: one 202, one 409", async () => {
    const f = await file();
    const out = await meet(RECORD, [f.src.rec], [() => resort(f, "D"), () => resort(f, "N")]);
    expect(out.map((o) => o.status).sort()).toEqual([202, 409]);
    const n = await row<{ n: number }>(
      "select count(*)::int as n from change_set where brain_id = $1 and kind = 'resort_file'",
      [f.b.id],
    );
    expect(n.n).toBe(1);
    // Each fact is moved once: as many copies as the one set has lines, no more.
    const copies = await row<{ n: number; lines: number }>(
      `select (select count(*) from claim where brain_id = $1 and replaces is not null)::int as n,
              (select lines from change_set where brain_id = $1 and kind = 'resort_file') as lines`,
      [f.b.id],
    );
    expect(copies.n).toBe(copies.lines);
  });

  it("a resort and a hand fix of one of its facts at once: the fix wins that fact, the set still ends", async () => {
    const f = await file();
    const out = await meet(
      FACT,
      [f.live],
      [
        () => resort(f, "D"),
        () =>
          h.call(`${base(f.b)}/claims/${f.live}/replace`, {
            method: "POST",
            body: { body: "Örnek yeni cümle." },
          }),
      ],
    );
    expect(out[0]?.status).toBe(202);
    const set = await row<{ id: string }>(
      "select id::text from change_set where brain_id = $1 and kind = 'resort_file'",
      [f.b.id],
    );
    await run(f.b, set.id, "apply");
    expect((await setOf(set.id)).state).toBe("applied");
    // Whatever order they ran in, no fact is live twice for one thing: the old fact is not live.
    expect((await claimOf(f.live)).state).toBe("superseded");
    await noDrift(f.b.id);
  });

  it("5,000 facts in one write: a fixed number of statements, pages under 3 s", async () => {
    const b = await brain();
    const src = await record(b.id, "Örnek büyük dosya");
    await asOwner(
      `insert into claim (brain_id, kind, section_code, short, body, origin, record_id, passage_id, quote, state, trust, worker, worker_version, sensitivity,
                          check_verdict, checked_by_worker, checked_by_version, checked_at)
       select $1, 'fact', 'B', 'Örnek', 'Örnek.', 'worker', $2, $3, 'Örnek', 'live', 'checked', 'ornek-reader', 1, 2, 'holds', 'ornek-checker', 1, now()
         from generate_series(1, 5001)`,
      [b.id, src.rec, src.passage],
      true,
    );
    // 5,001 is one too many.
    expect(
      (await h.call(`${base(b)}/files/${src.rec}/resort`, { method: "POST", body: { hint: "D" } }))
        .status,
    ).toBe(400);
    await asOwner(
      "update claim set state = 'rejected' where id = (select id from claim where record_id = $1 order by id limit 1)",
      [src.rec],
      true,
    );
    const live = await row<{ n: number }>(
      "select count(*)::int as n from claim where record_id = $1 and state = 'live'",
      [src.rec],
    );
    if (live.n > 5000) throw new Error("the test could not make 5,000 live facts");
    const at = Date.now();
    const big = await counted(() =>
      h.call(`${base(b)}/files/${src.rec}/resort`, { method: "POST", body: { hint: "D" } }),
    );
    const r = big.out;
    const took = Date.now() - at;
    console.log(`resort of ${live.n} facts: ${took} ms, ${big.statements} statements`);
    expect(r.status, JSON.stringify(r.json)).toBe(202);
    // A fixed number of statements: the same as a resort of three facts.
    const small = await file();
    const few = await counted(() => resort(small, "D"));
    expect(few.out.status).toBe(202);
    expect(big.statements).toBe(few.statements);
    const set = await row<{ id: string }>(
      "select id::text from change_set where brain_id = $1 and kind = 'resort_file'",
      [b.id],
    );
    expect((await setOf(set.id)).lines).toBe(live.n);
    const times: number[] = [];
    for (;;) {
      const t = Date.now();
      const p = await h.data.changes.page(b.id, set.id, "apply");
      times.push(Date.now() - t);
      if (p.done) break;
    }
    console.log(`resort apply pages (ms): ${times.join(", ")}`);
    for (const t of times) expect(t).toBeLessThan(3000);
    expect((await setOf(set.id)).state).toBe("applied");
    await noDrift(b.id);
  }, 180_000);
});
