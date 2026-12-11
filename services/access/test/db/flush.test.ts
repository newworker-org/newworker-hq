// Plan 6, task S4.2: Boşalt, through the S4.1 request and the door danger_clear (migration 0067). After it: no fact,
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

  it("on a customer's Brain waits for a second founder, then empties it", async () => {
    const c = await brain("customer");
    const asked = dangerRequestReply.parse((await flush(a, c.slug, c.name)).json);
    expect(asked.request.state).toBe("waiting");
    expect((await rowsOf(c.id))?.facts).toBe(2);
    const yes = await b.call(`/api/brains/${c.slug}/danger/${asked.request.id}/confirm`, {
      method: "POST",
    });
    expect(yes.status, JSON.stringify(yes.json)).toBe(200);
    expect((await rowsOf(c.id))?.facts).toBe(0);
    expect((await actsOf(c.id)).map((x) => [x.action, x.done_by, x.confirmed_by])).toEqual([
      ["flush", aId, bId],
    ]);
  });

  it("is refused on an archived Brain and on our own, and nothing goes", async () => {
    const p = await brain("prospect");
    await asOwner("update brain set life = 'archived' where id = $1::uuid", [p.id], true);
    const got = await flush(a, p.slug, p.name);
    expect([got.status, errorOf(got.json)]).toEqual([409, "not_allowed"]);
    expect((await rowsOf(p.id))?.facts).toBe(2);
    const own = (
      await asOwner<{ slug: string; name: string }>(
        "select slug, name from brain where kind = 'own'",
      )
    )[0];
    if (!own) throw new Error("no own Brain");
    expect((await flush(a, own.slug, own.name)).status).toBe(403);
  });
});
