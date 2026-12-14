// Plan 6, task S4.2: Yeniden kur, priced first. Through the S4.1 request and the door danger_clear (0067): the facts
// and what hangs on them go; files, passages and things stay; every read file gets one Reader task with the card's
// budget. The price is the most that can cost: the files to read times the Reader's budget. Since 0088 (14 Dec 2026)
// it runs at once on a customer's Brain too; a request that waited from before 0088 keeps its price and is planted
// straight in the database. Only the Brains this file makes are touched. Örnek data only; ids and counts in every message.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { apiError, dangerReply, dangerRequestReply } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { rebuildPrice } from "../../src/data/danger.js";
import type { Tx } from "../../src/data/tx.js";
import { folderStore } from "../../src/platform/node.js";
import { readHouseRules } from "../../src/rules/house-file.js";
import { devSettings } from "../support/platform.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

const houseRules = readHouseRules();
const copies = folderStore(mkdtempSync(join(tmpdir(), "hq-rebuild-copies-")));
const email = `${unique("kurucu")}@example.com`;
const emailB = `${unique("kurucu-b")}@example.com`;
let a: ReturnType<typeof harness>;
let b: ReturnType<typeof harness>;
let aId: string;
let readerUsd: number;

beforeAll(async () => {
  a = harness(devSettings(email), { copies, houseRules });
  aId = (await addPerson(a.data, { email, name: "Örnek Kurucu" })).id;
  b = harness(devSettings(emailB), { copies, houseRules });
  await addPerson(b.data, { email: emailB, name: "Örnek Ortak" });
  const have = await asOwner(
    "select 1 from worker_card where worker = 'reader' and status = 'current'",
  );
  if (have.length === 0) {
    try {
      await asOwner(
        "insert into worker_card (worker, n, card, status) values ('reader', 1, $1::jsonb, 'current')",
        [
          JSON.stringify({
            worker: "reader",
            budget: { usd: 0.25, tool_calls: 400, seconds: 900 },
            writes: ["fact"],
            starts_on: ["hand"],
            keep_messages: false,
          }),
        ],
      );
    } catch {
      // another test file wrote it at the same moment
    }
  }
  readerUsd = Number(
    (
      await asOwner<{ usd: string }>(
        "select card->'budget'->>'usd' as usd from worker_card where worker = 'reader' and status = 'current'",
      )
    )[0]?.usd,
  );
});
afterAll(async () => {
  await Promise.all([a.end(), b.end()]);
});

/** A prospect's Brain: two read files (one passage each), one file not read yet, a thing, three facts. */
async function brain(state = "prospect") {
  const slug = unique("ornek-yeniden");
  const name = `Örnek Yeniden ${slug.slice(-4)}`;
  const id = (
    await asOwner<{ id: string }>(
      "insert into brain (kind, slug, name, state) values ('company', $1, $2, $3) returning id::text",
      [slug, name, state],
      true,
    )
  )[0]?.id as string;
  const records: string[] = [];
  for (const title of ["Örnek dosya 1", "Örnek dosya 2", "Örnek dosya 3"])
    records.push(
      (
        await asOwner<{ id: string }>(
          `insert into record (brain_id, kind, origin, title, sensitivity)
           values ($1::uuid, 'file', 'upload', $2, 3) returning id::text`,
          [id, title],
          true,
        )
      )[0]?.id as string,
    );
  const passages: string[] = [];
  for (const r of records.slice(0, 2))
    passages.push(
      (
        await asOwner<{ id: string }>(
          "insert into passage (brain_id, record_id, body) values ($1::uuid, $2::uuid, 'Örnek cümle.') returning id::text",
          [id, r],
          true,
        )
      )[0]?.id as string,
    );
  const thing = (
    await asOwner<{ id: string }>(
      "insert into thing (brain_id, kind, name, section_code) values ($1::uuid, 'org', 'Örnek birim', 'B') returning id::text",
      [id],
      true,
    )
  )[0]?.id as string;
  for (const [i, short] of ["Örnek bilgi 1", "Örnek bilgi 2", "Örnek bilgi 3"].entries())
    await asOwner(
      `insert into claim (brain_id, kind, section_code, short, body, origin, record_id, passage_id, about_id, seen_by, quote)
       values ($1::uuid, 'fact', 'B', $2, 'x', 'worker', $3::uuid, $4::uuid, $5::uuid, 'room', 'x')`,
      [id, short, records[i % 2], passages[i % 2], thing],
      true,
    );
  // A read file that was removed: it is not read again.
  const gone = (
    await asOwner<{ id: string }>(
      `with r as (
         insert into record (brain_id, kind, origin, title, sensitivity, removed_at, removed_by)
         values ($1::uuid, 'file', 'upload', 'Örnek silinmiş', 3, now(), gen_random_uuid()) returning id, removed_by),
       c as (insert into change_set (id, brain_id, kind, record_id, state)
             select removed_by, $1::uuid, 'remove_file', id, 'applied' from r)
       select id::text from r`,
      [id],
      true,
    )
  )[0]?.id as string;
  await asOwner(
    "insert into passage (brain_id, record_id, body) values ($1::uuid, $2::uuid, 'Örnek cümle.')",
    [id, gone],
    true,
  );
  return { id, slug, name, read: records.slice(0, 2) };
}

/** A request from before 0088 that still waits, asked by the first founder, with the price it was shown. */
async function oldWaiting(brainId: string, price: number) {
  const counts = {
    records: 4,
    facts: 3,
    things: 1,
    links: 0,
    kept_files: 0,
    bytes: 0,
    price_usd: price,
  };
  return (
    await asOwner<{ id: string }>(
      `insert into danger_request (brain_id, action, asked_by, counts)
       values ($1::uuid, 'rebuild', $2::uuid, $3::jsonb) returning id::text`,
      [brainId, aId, JSON.stringify(counts)],
      true,
    )
  )[0]?.id as string;
}

/** One more read file: the price grows by one Reader budget. */
async function readOneMore(id: string) {
  const r = (
    await asOwner<{ id: string }>(
      `insert into record (brain_id, kind, origin, title, sensitivity)
       values ($1::uuid, 'file', 'upload', 'Örnek dosya 4', 3) returning id::text`,
      [id],
      true,
    )
  )[0]?.id as string;
  await asOwner(
    "insert into passage (brain_id, record_id, body) values ($1::uuid, $2::uuid, 'Örnek cümle.')",
    [id, r],
    true,
  );
}

const rowsOf = async (id: string) =>
  (
    await asOwner<Record<string, number>>(
      `select (select count(*)::int from claim where brain_id = $1::uuid) as facts,
              (select count(*)::int from thing where brain_id = $1::uuid) as things,
              (select count(*)::int from passage where brain_id = $1::uuid) as passages,
              (select count(*)::int from record where brain_id = $1::uuid) as records,
              (select count(*)::int from task where brain_id = $1::uuid and worker = 'reader') as jobs`,
      [id],
      true,
    )
  )[0];

const copiesOf = async (id: string) =>
  Number(
    (
      await asOwner<{ n: number }>(
        "select count(*)::int as n from brain_copy where brain_id = $1::uuid",
        [id],
        true,
      )
    )[0]?.n,
  );

describe("Yeniden kur", () => {
  it("is priced before it runs: the files to read times the Reader's budget", async () => {
    const p = await brain();
    const got = dangerReply.parse((await a.call(`/api/brains/${p.slug}/danger`)).json);
    expect(got.acts.map((x) => x.action)).toEqual(["flush", "rebuild", "erase"]);
    expect(got.acts.find((x) => x.action === "rebuild")).toMatchObject({
      closed: null,
      price_usd: Math.ceil(2 * readerUsd * 100 - 1e-9) / 100,
    });
  });

  it("drops the facts, keeps files, passages and things, and queues one Reader task per read file", async () => {
    const p = await brain();
    const other = await brain();
    const before = await rowsOf(other.id);
    const got = await a.call(`/api/brains/${p.slug}/danger`, {
      method: "POST",
      body: { action: "rebuild", name: p.name },
    });
    expect(got.status, JSON.stringify(got.json)).toBe(200);
    expect(dangerRequestReply.parse(got.json).request).toMatchObject({
      action: "rebuild",
      state: "done",
    });
    // The removed file keeps its passage and gets no job; another Brain is as it was.
    expect(await rowsOf(p.id)).toEqual({ facts: 0, things: 1, passages: 3, records: 4, jobs: 2 });
    expect(await rowsOf(other.id)).toEqual(before);
    const tasks = await asOwner<{ record: string; budget: string; state: string; trigger: string }>(
      `select input->>'record_id' as record, budget_usd::text as budget, state, trigger
         from task where brain_id = $1::uuid and worker = 'reader' order by input->>'record_id'`,
      [p.id],
      true,
    );
    expect(tasks.map((t) => t.record)).toEqual([...p.read].sort());
    expect(tasks.every((t) => Number(t.budget) === readerUsd && t.state === "queued")).toBe(true);
    expect(
      await asOwner<{ action: string; done_by: string; counts: unknown }>(
        "select action, done_by::text, counts from danger_act where brain_id = $1::uuid and action <> 'copy'",
        [p.id],
        true,
      ),
    ).toEqual([
      {
        action: "rebuild",
        done_by: aId,
        counts: { records: 0, facts: 3, things: 0, links: 0, kept_files: 0 },
      },
    ]);
  });
  it("rounds the price up to the cent, never down", async () => {
    const tx = { query: async () => [{ files: 3, usd: "0.333" }] } as unknown as Tx;
    expect(await rebuildPrice(tx, "00000000-0000-0000-0000-000000000000")).toBe(1);
    const one = { query: async () => [{ files: 1, usd: "0.331" }] } as unknown as Tx;
    expect(await rebuildPrice(one, "00000000-0000-0000-0000-000000000000")).toBe(0.34);
  });

  it("waits while a Reader job of the Brain is open, before any copy", async () => {
    const p = await brain();
    await asOwner(
      `insert into task (brain_id, worker, kind, trigger, input, state)
       values ($1::uuid, 'reader', 'research', 'hand', '{}', 'queued')`,
      [p.id],
      true,
    );
    const got = await a.call(`/api/brains/${p.slug}/danger`, {
      method: "POST",
      body: { action: "rebuild", name: p.name },
    });
    expect([got.status, apiError.parse(got.json).error]).toEqual([409, "in_queue"]);
    expect((await rowsOf(p.id))?.facts).toBe(3);
    expect(await copiesOf(p.id)).toBe(0);
  });

  it("on a customer's Brain runs at once, and the request keeps the price shown", async () => {
    const c = await brain("customer");
    const asked = dangerRequestReply.parse(
      (
        await a.call(`/api/brains/${c.slug}/danger`, {
          method: "POST",
          body: { action: "rebuild", name: c.name },
        })
      ).json,
    );
    expect(asked.request).toMatchObject({ state: "done", confirmed_by: null });
    const kept = await asOwner<{ usd: number }>(
      "select (counts->>'price_usd')::float8 as usd from danger_request where id = $1::uuid",
      [asked.request.id],
      true,
    );
    expect(kept[0]?.usd).toBe(Math.ceil(2 * readerUsd * 100 - 1e-9) / 100);
    expect(await rowsOf(c.id)).toMatchObject({ facts: 0, jobs: 2 });
  });

  it("an old request that waited keeps its price, and the other founder runs it at that price", async () => {
    const c = await brain("customer");
    const id = await oldWaiting(c.id, Math.ceil(2 * readerUsd * 100 - 1e-9) / 100);
    const yes = await b.call(`/api/brains/${c.slug}/danger/${id}/confirm`, { method: "POST" });
    expect(yes.status, JSON.stringify(yes.json)).toBe(200);
    expect(await rowsOf(c.id)).toMatchObject({ facts: 0, jobs: 2 });
  });

  it("is refused at an old request's confirm when it would now cost more than the asker was shown", async () => {
    const c = await brain("customer");
    const id = await oldWaiting(c.id, Math.ceil(2 * readerUsd * 100 - 1e-9) / 100);
    await readOneMore(c.id);
    const yes = await b.call(`/api/brains/${c.slug}/danger/${id}/confirm`, { method: "POST" });
    expect([yes.status, apiError.parse(yes.json).error]).toEqual([409, "not_allowed"]);
    expect(await rowsOf(c.id)).toMatchObject({ facts: 3, jobs: 0 });
    expect(await copiesOf(c.id)).toBe(0);
  });

  it("is offered on our own Brain, which Kalıcı sil never reaches", async () => {
    // Only offered here: the files of this run share our own Brain, and a rebuild of it would race with test/db/flush.test.ts.
    const own = (await asOwner<{ slug: string }>("select slug from brain where kind = 'own'"))[0];
    if (!own) throw new Error("no own Brain");
    const shown = dangerReply.parse((await a.call(`/api/brains/${own.slug}/danger`)).json);
    expect(shown.acts.map((x) => [x.action, x.closed])).toEqual([
      ["flush", null],
      ["rebuild", null],
      ["erase", "own"],
    ]);
  });
});
