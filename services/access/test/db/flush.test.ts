// Plan 6, task S4.2: Boşalt, through the S4.1 request and the door danger_clear (migration 0067). Since 0088 (14 Dec
// 2026) it runs at once on every Brain, a customer's and our own too; a request that waited from before 0088 can still
// be confirmed by a second founder (planted straight in the database). After it: no fact,
// link, thing, passage or record of the Brain, its kept files gone from the store; its name, sections and package as
// they were; every other Brain as it was; one line in the log of danger acts, which the door writes. Only the Brains
// this file makes are touched. Örnek data only; ids and counts in every message.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { apiError, dangerReply, dangerRequestReply } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { folderStore } from "../../src/platform/node.js";
import { readHouseRules } from "../../src/rules/house-file.js";
import { devSettings } from "../support/platform.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

const houseRules = readHouseRules();
const copies = folderStore(mkdtempSync(join(tmpdir(), "hq-flush-copies-")));
const files = folderStore(mkdtempSync(join(tmpdir(), "hq-flush-files-")));
const emails = {
  a: `${unique("kurucu-a")}@example.com`,
  b: `${unique("kurucu-b")}@example.com`,
};
let a: ReturnType<typeof harness>;
let b: ReturnType<typeof harness>;
let aId: string;
let bId: string;

beforeAll(async () => {
  a = harness(devSettings(emails.a), { copies, files, houseRules });
  aId = (await addPerson(a.data, { email: emails.a, name: "Örnek Kurucu" })).id;
  b = harness(devSettings(emails.b), { copies, files, houseRules });
  bId = (await addPerson(b.data, { email: emails.b, name: "Örnek Ortak" })).id;
});
afterAll(async () => {
  await Promise.all([a, b].map((h) => h.end()));
});

const bytes = (text: string) => new TextEncoder().encode(text);
async function keep(key: string) {
  const body = bytes("Örnek içerik");
  await files.put(key, new Blob([body]).stream(), body.byteLength);
}

/** A Brain with one kept file, a passage, a thing, two facts, a section of its own and a package. */
async function brain(state: string) {
  const slug = unique("ornek-bosalt");
  const name = `Örnek Boşalt ${slug.slice(-4)}`;
  const id = (
    await asOwner<{ id: string }>(
      "insert into brain (kind, slug, name, state) values ('company', $1, $2, $3) returning id::text",
      [slug, name, state],
      true,
    )
  )[0]?.id as string;
  const fileKey = `brains/${id}/files/ornek`;
  await keep(fileKey);
  const record = (
    await asOwner<{ id: string }>(
      `insert into record (brain_id, kind, origin, title, sensitivity, storage_key)
       values ($1::uuid, 'file', 'upload', 'Örnek dosya', 3, $2) returning id::text`,
      [id, fileKey],
      true,
    )
  )[0]?.id as string;
  const passage = (
    await asOwner<{ id: string }>(
      "insert into passage (brain_id, record_id, body) values ($1::uuid, $2::uuid, 'Örnek cümle.') returning id::text",
      [id, record],
      true,
    )
  )[0]?.id as string;
  const thing = (
    await asOwner<{ id: string }>(
      "insert into thing (brain_id, kind, name, section_code) values ($1::uuid, 'org', 'Örnek birim', 'B') returning id::text",
      [id],
      true,
    )
  )[0]?.id as string;
  for (const short of ["Örnek bilgi 1", "Örnek bilgi 2"])
    await asOwner(
      `insert into claim (brain_id, kind, section_code, short, body, origin, record_id, passage_id, about_id, seen_by, quote)
       values ($1::uuid, 'fact', 'B', $2, 'x', 'worker', $3::uuid, $4::uuid, $5::uuid, 'room', 'x')`,
      [id, short, record, passage, thing],
      true,
    );
  await asOwner(
    "insert into brain_section (brain_id, code, name) values ($1::uuid, 'B', 'Örnek Pazar')",
    [id],
    true,
  );
  await asOwner(
    `insert into package (brain_id, month_usd, storage_bytes, starts_on)
     values ($1::uuid, 10, 1000000000, '2026-12-01')`,
    [id],
    true,
  );
  return { id, slug, name, fileKey };
}

const rowsOf = async (id: string) =>
  (
    await asOwner<Record<string, number>>(
      `select (select count(*)::int from claim where brain_id = $1::uuid) as facts,
              (select count(*)::int from thing where brain_id = $1::uuid) as things,
              (select count(*)::int from passage where brain_id = $1::uuid) as passages,
              (select count(*)::int from record where brain_id = $1::uuid) as records,
              (select count(*)::int from brain_section where brain_id = $1::uuid) as sections,
              (select count(*)::int from package where brain_id = $1::uuid) as packages,
              (select count(*)::int from brain where id = $1::uuid) as brain`,
      [id],
      true,
    )
  )[0];
const actsOf = async (id: string) =>
  asOwner<{ action: string; done_by: string; confirmed_by: string | null; counts: unknown }>(
    `select action, done_by::text, confirmed_by::text, counts from danger_act
      where brain_id = $1::uuid and action <> 'copy' order by at, id`,
    [id],
    true,
  );
const flush = (h: ReturnType<typeof harness>, slug: string, name: string) =>
  h.call(`/api/brains/${slug}/danger`, { method: "POST", body: { action: "flush", name } });
const errorOf = (json: unknown) => apiError.parse(json).error;

describe("Boşalt", () => {
  it("is offered on an active Brain with its numbers", async () => {
    const p = await brain("prospect");
    const got = dangerReply.parse((await a.call(`/api/brains/${p.slug}/danger`)).json);
    expect(got.acts.find((x) => x.action === "flush")).toMatchObject({
      closed: null,
      numbers: { records: 1, facts: 2, things: 1, kept_files: 1 },
    });
  });

  it("empties a prospect's Brain and keeps its shell; every other Brain stays as it was", async () => {
    const p = await brain("prospect");
    const other = await brain("prospect");
    const before = await rowsOf(other.id);
    const got = await flush(a, p.slug, p.name);
    expect(got.status, JSON.stringify(got.json)).toBe(200);
    expect(dangerRequestReply.parse(got.json).request).toMatchObject({
      action: "flush",
      state: "done",
    });
    expect(await rowsOf(p.id)).toEqual({
      facts: 0,
      things: 0,
      passages: 0,
      records: 0,
      sections: 1,
      packages: 1,
      brain: 1,
    });
    expect(await files.size(p.fileKey)).toBeNull();
    expect(await files.size(other.fileKey)).not.toBeNull();
    expect(await rowsOf(other.id)).toEqual(before);
    expect(await actsOf(p.id)).toEqual([
      {
        action: "flush",
        done_by: aId,
        confirmed_by: null,
        counts: { records: 1, facts: 2, things: 1, links: 0, kept_files: 1 },
      },
    ]);
    const lines = await asOwner<{ act: string }>(
      "select act from history_line where brain_id = $1::uuid and kind = 'danger' order by at, id",
      [p.id],
      true,
    );
    expect(lines.map((l) => l.act)).toContain("flush");
    // Once is enough: a second Boşalt asks again from the start, with a new copy.
    const again = await flush(a, p.slug, p.name);
    expect(again.status).toBe(200);
    expect((await actsOf(p.id)).map((x) => x.action)).toEqual(["flush", "flush"]);
  });

  it("stops a job that waits for a person on a card it removes, instead of failing", async () => {
    const p = await brain("prospect");
    const card = (
      await asOwner<{ id: string }>(
        "insert into queue_item (brain_id, kind, title) values ($1::uuid, 'question', 'Örnek soru') returning id::text",
        [p.id],
        true,
      )
    )[0]?.id as string;
    const job = (
      await asOwner<{ id: string }>(
        `insert into task (brain_id, worker, kind, trigger, input, state, wait_reason, wait_since, wait_until, wait_item)
         values ($1::uuid, 'reader', 'research', 'hand', '{}', 'person', 'question', now(), now() + interval '7 days', $2::uuid)
         returning id::text`,
        [p.id, card],
        true,
      )
    )[0]?.id as string;
    const got = await flush(a, p.slug, p.name);
    expect(got.status, JSON.stringify(got.json)).toBe(200);
    expect(
      (
        await asOwner<{ state: string; stop_reason: string | null; wait_item: string | null }>(
          "select state, stop_reason, wait_item::text from task where id = $1::uuid",
          [job],
          true,
        )
      )[0],
    ).toEqual({ state: "stopped", stop_reason: "brain", wait_item: null });
  });

  it("on a customer's Brain runs at once: no second founder, no card, one line with no confirm", async () => {
    const c = await brain("customer");
    const got = await flush(a, c.slug, c.name);
    expect(got.status, JSON.stringify(got.json)).toBe(200);
    expect(dangerRequestReply.parse(got.json).request).toMatchObject({
      state: "done",
      confirmed_by: null,
    });
    expect((await rowsOf(c.id))?.facts).toBe(0);
    expect(await files.size(c.fileKey)).toBeNull();
    expect((await actsOf(c.id)).map((x) => [x.action, x.done_by, x.confirmed_by])).toEqual([
      ["flush", aId, null],
    ]);
    expect(
      await asOwner(
        "select 1 from queue_item where brain_id = $1::uuid and kind = 'danger'",
        [c.id],
        true,
      ),
    ).toEqual([]);
  });

  it("an old request that waited for a second founder is still run by the other founder's Onayla", async () => {
    const c = await brain("customer");
    const id = (
      await asOwner<{ id: string }>(
        `insert into danger_request (brain_id, action, asked_by, counts)
         values ($1::uuid, 'flush', $2::uuid, '{"records":1,"facts":2,"things":1,"links":0,"kept_files":1,"bytes":0}'::jsonb)
         returning id::text`,
        [c.id, aId],
        true,
      )
    )[0]?.id as string;
    expect((await rowsOf(c.id))?.facts).toBe(2);
    const yes = await b.call(`/api/brains/${c.slug}/danger/${id}/confirm`, { method: "POST" });
    expect(yes.status, JSON.stringify(yes.json)).toBe(200);
    expect((await rowsOf(c.id))?.facts).toBe(0);
    expect((await actsOf(c.id)).map((x) => [x.action, x.done_by, x.confirmed_by])).toEqual([
      ["flush", aId, bId],
    ]);
  });

  it("empties our own Brain too, and no other Brain", async () => {
    const own = (
      await asOwner<{ id: string; slug: string; name: string }>(
        "select id::text, slug, name from brain where kind = 'own'",
      )
    )[0];
    if (!own) throw new Error("no own Brain");
    const other = await brain("prospect");
    const before = await rowsOf(other.id);
    // Something in our own Brain to empty: a record, a passage, a thing and a fact.
    const record = (
      await asOwner<{ id: string }>(
        `insert into record (brain_id, kind, origin, title, sensitivity)
         values ($1::uuid, 'file', 'upload', 'Örnek kendi dosya', 3) returning id::text`,
        [own.id],
        true,
      )
    )[0]?.id as string;
    const passage = (
      await asOwner<{ id: string }>(
        "insert into passage (brain_id, record_id, body) values ($1::uuid, $2::uuid, 'Örnek cümle.') returning id::text",
        [own.id, record],
        true,
      )
    )[0]?.id as string;
    // A section our own kind of Brain has (its code is not the company's).
    const code = (
      await asOwner<{ code: string }>(
        "select code from section where brain_kind = 'own' and sensitivity_floor <= 3 order by code limit 1",
      )
    )[0]?.code as string;
    const thing = (
      await asOwner<{ id: string }>(
        "insert into thing (brain_id, kind, name, section_code) values ($1::uuid, 'org', 'Örnek birim', $2) returning id::text",
        [own.id, code],
        true,
      )
    )[0]?.id as string;
    await asOwner(
      `insert into claim (brain_id, kind, section_code, short, body, origin, record_id, passage_id, about_id, seen_by, quote)
       values ($1::uuid, 'fact', $5, 'Örnek bilgi', 'x', 'worker', $2::uuid, $3::uuid, $4::uuid, 'room', 'x')`,
      [own.id, record, passage, thing, code],
      true,
    );
    expect((await rowsOf(own.id))?.facts).toBeGreaterThan(0);
    const got = await flush(a, own.slug, own.name);
    expect(got.status, JSON.stringify(got.json)).toBe(200);
    expect(dangerRequestReply.parse(got.json).request.state).toBe("done");
    expect(await rowsOf(own.id)).toMatchObject({
      facts: 0,
      things: 0,
      passages: 0,
      records: 0,
      brain: 1,
    });
    expect(await rowsOf(other.id)).toEqual(before);
    expect((await actsOf(own.id)).map((x) => [x.action, x.done_by, x.confirmed_by])).toEqual([
      ["flush", aId, null],
    ]);
  });

  it("is refused on an archived Brain, and nothing goes", async () => {
    const p = await brain("prospect");
    await asOwner("update brain set life = 'archived' where id = $1::uuid", [p.id], true);
    const got = await flush(a, p.slug, p.name);
    expect([got.status, errorOf(got.json)]).toEqual([409, "not_allowed"]);
    expect((await rowsOf(p.id))?.facts).toBe(2);
    expect(await actsOf(p.id)).toEqual([]);
  });
});
