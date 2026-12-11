// Plan 6, task S4.2: Yeniden kur, priced first. Through the S4.1 request and the door danger_clear (0067): the facts
// and what hangs on them go; files, passages and things stay; every read file gets one Reader task with the card's
// budget. The price is the most that can cost: the files to read times the Reader's budget. Only the Brains this file
// makes are touched. Örnek data only; ids and counts in every message.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dangerReply, dangerRequestReply } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { folderStore } from "../../src/platform/node.js";
import { readHouseRules } from "../../src/rules/house-file.js";
import { devSettings } from "../support/platform.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

const houseRules = readHouseRules();
const copies = folderStore(mkdtempSync(join(tmpdir(), "hq-rebuild-copies-")));
const email = `${unique("kurucu")}@example.com`;
let a: ReturnType<typeof harness>;
let aId: string;
let readerUsd: number;

beforeAll(async () => {
  a = harness(devSettings(email), { copies, houseRules });
  aId = (await addPerson(a.data, { email, name: "Örnek Kurucu" })).id;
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
afterAll(() => a.end());

/** A prospect's Brain: two read files (one passage each), one file not read yet, a thing, three facts. */
async function brain() {
  const slug = unique("ornek-yeniden");
  const name = `Örnek Yeniden ${slug.slice(-4)}`;
  const id = (
    await asOwner<{ id: string }>(
      "insert into brain (kind, slug, name, state) values ('company', $1, $2, 'prospect') returning id::text",
      [slug, name],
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
  return { id, slug, name, read: records.slice(0, 2) };
}

const rowsOf = async (id: string) =>
  (
    await asOwner<Record<string, number>>(
      `select (select count(*)::int from claim where brain_id = $1::uuid) as facts,
              (select count(*)::int from thing where brain_id = $1::uuid) as things,
              (select count(*)::int from passage where brain_id = $1::uuid) as passages,
              (select count(*)::int from record where brain_id = $1::uuid) as records`,
      [id],
      true,
    )
  )[0];

describe("Yeniden kur", () => {
  it("is priced before it runs: the files to read times the Reader's budget", async () => {
    const p = await brain();
    const got = dangerReply.parse((await a.call(`/api/brains/${p.slug}/danger`)).json);
    expect(got.acts.map((x) => x.action)).toEqual(["flush", "rebuild", "erase"]);
    expect(got.acts.find((x) => x.action === "rebuild")).toMatchObject({
      closed: null,
      price_usd: Math.round(2 * readerUsd * 100) / 100,
    });
  });

  it("drops the facts, keeps files, passages and things, and queues one Reader task per read file", async () => {
    const p = await brain();
    const got = await a.call(`/api/brains/${p.slug}/danger`, {
      method: "POST",
      body: { action: "rebuild", name: p.name },
    });
    expect(got.status, JSON.stringify(got.json)).toBe(200);
    expect(dangerRequestReply.parse(got.json).request).toMatchObject({
      action: "rebuild",
      state: "done",
    });
    expect(await rowsOf(p.id)).toEqual({ facts: 0, things: 1, passages: 2, records: 3 });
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
});
