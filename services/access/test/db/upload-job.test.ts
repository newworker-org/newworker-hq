// An upload is a job of its own (contract line C6, migration 0042; api.md "Jobs"): a new drop writes one first task of
// kind upload, its result is the drop, and its state is read from the drop's counts. Against the real database; only
// the Brains this file makes are touched. Örnek data only.

import { randomUUID } from "node:crypto";
import { jobReply, jobsReply } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FileStore } from "../../src/platform/types.js";
import { devSettings, ORIGIN } from "../support/platform.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

const kept = new Map<string, number>();
const store: FileStore = {
  put: async (key, body) => {
    kept.set(key, (await new Response(body).arrayBuffer()).byteLength);
  },
  startParts: () => Promise.reject(new Error("no parts here")),
  putPart: () => Promise.reject(new Error("no parts here")),
  finishParts: () => Promise.reject(new Error("no parts here")),
  abortParts: () => Promise.reject(new Error("no parts here")),
  size: async (key) => kept.get(key) ?? null,
  remove: async (key) => {
    kept.delete(key);
  },
};

const email = `${unique("yukleme-isi")}@example.com`;
let h: ReturnType<typeof harness>;
let brain: { id: string; slug: string };

beforeAll(async () => {
  h = harness(devSettings(email), { files: store });
  await addPerson(h.data, { email, name: "Örnek Kurucu", role: "founder" });
  const slug = unique("ornek-yukleme");
  const rows = await asOwner<{ id: string }>(
    "insert into brain (kind, slug, name, state) values ('company', $1, 'Örnek Yükleme A.Ş.', 'target') returning id::text",
    [slug],
  );
  brain = { id: rows[0]?.id ?? "", slug };
});
afterAll(() => h.end());

/** One file in one call, as the screen sends it. */
async function send(batch: string, text: string) {
  const form = new FormData();
  form.set("file", new File([text], `${unique("ornek")}.txt`));
  form.set("batch_id", batch);
  form.set("path", "");
  form.set("last_modified", String(Date.UTC(2026, 11, 10, 9, 0, 0)));
  const packed = new Response(form);
  const bytes = new Uint8Array(await packed.arrayBuffer());
  const r = await h.app.request(`${ORIGIN}/api/brains/${brain.slug}/files`, {
    method: "POST",
    headers: {
      "sec-fetch-site": "same-origin",
      "content-type": packed.headers.get("content-type") ?? "",
      "content-length": String(bytes.length),
    },
    body: bytes,
  });
  expect(r.status, await r.clone().text()).toBe(201);
  return ((await r.json()) as { id: string }).id;
}

const jobOfBatch = async (batch: string) =>
  (
    await asOwner<{ id: string }>("select id::text from task where dedupe = $1", [
      `upload:${batch}`,
    ])
  ).map((r) => r.id);

const read = async (id: string) => {
  const r = await h.call(`/api/jobs/${id}`);
  expect(r.status, JSON.stringify(r.json)).toBe(200);
  return jobReply.parse(r.json).job;
};
const listed = async () => jobsReply.parse((await h.call("/api/jobs")).json).jobs;

describe("an upload job", () => {
  it("is written once with its drop, names the drop as its result, and starts as queued until a file is sent", async () => {
    const batch = randomUUID();
    for (let i = 0; i < 2; i++) {
      const r = await h.call(`/api/brains/${brain.slug}/batches`, {
        method: "POST",
        body: { batch_id: batch, files: 2 },
      });
      expect(r.status).toBe(i === 0 ? 201 : 200);
    }
    const ids = await jobOfBatch(batch);
    expect(ids).toHaveLength(1);
    const job = await read(ids[0] ?? "");
    expect(job).toMatchObject({
      worker: "upload",
      kind: "upload",
      state: "queued",
      result: { kind: "batch", id: batch },
      upload: { files: 0, at_rest: 0, needs_you: 0, problems: 0 },
      started_by: { name: "Örnek Kurucu" },
      at: null,
      steps: [{ worker: "upload", state: "done" }],
    });
    expect((await listed()).map((j) => j.id)).toContain(job.id);
    // A drop no file reached within an hour has ended, and leaves the strip.
    await asOwner("update task set created_at = now() - interval '2 hours' where id = $1", [
      job.id,
    ]);
    expect((await read(job.id)).state).toBe("done");
    expect((await listed()).map((j) => j.id)).not.toContain(job.id);
  });

  it("runs while a file is read, waits for the person when one file waits, ends done when all rest, and leaves the strip", async () => {
    const batch = randomUUID();
    const one = await send(batch, "Örnek içerik bir");
    const two = await send(batch, "Örnek içerik iki");
    const id = (await jobOfBatch(batch))[0] ?? "";
    expect(await read(id)).toMatchObject({
      state: "running",
      upload: { files: 2, at_rest: 0, needs_you: 0, problems: 0 },
    });
    const line = (await listed()).find((j) => j.id === id);
    expect(line).toMatchObject({
      kind: "upload",
      state: "running",
      result: { kind: "batch", id: batch },
    });

    await asOwner("update record set state = 'read' where id = $1", [one], true);
    await asOwner("update record set state = 'needs_you' where id = $1", [two], true);
    expect(await read(id)).toMatchObject({
      state: "person",
      upload: { files: 2, at_rest: 2, needs_you: 1 },
    });
    expect((await listed()).map((j) => j.id)).toContain(id);

    await asOwner("update record set state = 'read' where id = $1", [two], true);
    expect(await read(id)).toMatchObject({ state: "done", upload: { at_rest: 2, needs_you: 0 } });
    expect((await listed()).map((j) => j.id)).not.toContain(id);
  });

  it("gives the drop's result in numbers: changed, unreadable, links and the four steps (contract line F3.4)", async () => {
    const batch = randomUUID();
    const files = [
      await send(batch, "Örnek sonuç bir"),
      await send(batch, "Örnek sonuç iki"),
      await send(batch, "Örnek sonuç üç"),
      await send(batch, "Örnek sonuç dört"),
      await send(batch, "Örnek sonuç beş"),
    ];
    const [a, b, c, d, e] = files;
    const id = (await jobOfBatch(batch))[0] ?? "";
    expect((await read(id)).upload).toMatchObject({
      files: 5,
      changed: 0,
      unreadable: 0,
      links_added: 0,
      steps: { arrived: 5, read: 0, sorted: 0, understood: 0 },
    });

    // a: understood; b: sorted; c: waits for a person; d: unreadable; e: a duplicate the record service skipped
    await asOwner("update record set state = 'read' where id = $1", [a], true);
    await asOwner("update record set state = 'sorted' where id = $1", [b], true);
    await asOwner("update record set state = 'needs_you' where id = $1", [c], true);
    await asOwner("update record set state = 'needs_ocr' where id = $1", [d], true);
    await asOwner(
      `update record set state = 'skipped', meta = meta || '{"reason": "duplicate"}' where id = $1`,
      [e],
      true,
    );
    const things = await asOwner<{ id: string }>(
      `insert into thing (brain_id, kind, name, section_code)
       values ($1, 'org', 'Örnek Birim', 'B'), ($1, 'org', 'Örnek Ekip', 'B') returning id::text`,
      [brain.id],
      true,
    );
    const [t1, t2] = things.map((t) => t.id);
    await asOwner(
      `insert into claim (brain_id, kind, section_code, short, body, origin, record_id, about_id, to_id, relation, state, change_kind)
       values ($1, 'relation', 'B', 'Örnek bağ 1', 'x', 'hand', $2, $3, $4, 'manages', 'live', null),
              ($1, 'relation', 'B', 'Örnek bağ 2', 'x', 'hand', $2, $4, $3, 'manages', 'live', null),
              ($1, 'relation', 'B', 'Örnek bağ 3', 'x', 'hand', $2, $3, $4, 'works_in', 'proposed', null),
              ($1, 'fact', 'B', 'Örnek bilgi', 'x', 'hand', $2, $3, null, null, 'live', 'updated')`,
      [brain.id, a, t1, t2],
      true,
    );
    const job = await read(id);
    expect(job.upload).toMatchObject({
      files: 5,
      needs_you: 1,
      facts_added: 3,
      facts_waiting: 1,
      changed: 1,
      unreadable: 1,
      links_added: 2,
      steps: { arrived: 5, read: 3, sorted: 2, understood: 1 },
    });

    // a link that leaves live leaves the count; the counts still equal a recount, and the owner's rebuild changes nothing
    await asOwner(
      "update claim set state = 'rejected' where record_id = $1 and short = 'Örnek bağ 1'",
      [a],
      true,
    );
    expect((await read(id)).upload?.links_added).toBe(1);
    const drift = `select count(*)::int as n from (
       (select brain_id, batch_id, key, n from tally_sum where brain_id = $1
          except select brain_id, batch_id, key, n from tally_counts($1))
       union all
       (select brain_id, batch_id, key, n from tally_counts($1)
          except select brain_id, batch_id, key, n from tally_sum where brain_id = $1)) z`;
    expect((await asOwner<{ n: number }>(drift, [brain.id], true))[0]?.n).toBe(0);
    await asOwner("select tally_rebuild($1)", [brain.id], true);
    expect((await asOwner<{ n: number }>(drift, [brain.id], true))[0]?.n).toBe(0);
    expect(
      await asOwner<{ n: string }>(
        "select n::text from tally_sum where brain_id = $1 and batch_id = $2 and key = 'links:live'",
        [brain.id, batch],
        true,
      ),
    ).toEqual([{ n: "1" }]);
  });

  it("an open drop behind twenty finished newer ones is still on the strip", async () => {
    const batch = randomUUID();
    await send(batch, "Örnek içerik eski");
    const open = (await jobOfBatch(batch))[0] ?? "";
    const person = (
      await asOwner<{ id: string }>("select id::text from person where email = $1", [email])
    )[0]?.id;
    for (let i = 0; i < 21; i++) {
      const b = randomUUID();
      await asOwner("insert into batch (id, brain_id) values ($1, $2)", [b, brain.id], true);
      await asOwner(
        `insert into task (brain_id, worker, kind, trigger, asked_by, input, state, dedupe, result_kind, result_id, created_at)
         values ($1, 'upload', 'upload', 'hand', $3, jsonb_build_object('batch_id', $2::text), 'done', 'upload:' || $2::text,
                 'batch', $2::uuid, now() + make_interval(secs => $4))`,
        [brain.id, b, person, i + 1],
      );
      await asOwner(
        "insert into tally_delta (brain_id, batch_id, key, n) values ($1, $2, 'upload:sent', 1), ($1, $2, 'file:read', 1)",
        [brain.id, b],
        true,
      );
    }
    expect((await listed()).map((j) => j.id)).toContain(open);
  });

  it("takes no note and no İşi bitir: a drop is stopped by aborting its files", async () => {
    const batch = randomUUID();
    await send(batch, "Örnek içerik üç");
    const id = (await jobOfBatch(batch))[0] ?? "";
    const end = await h.call(`/api/jobs/${id}/end`, { method: "POST", body: {} });
    expect(end.status).toBe(409);
    const note = await h.call(`/api/jobs/${id}/notes`, {
      method: "POST",
      body: { body: "Örnek not" },
    });
    expect(note.status).toBe(409);
  });

  it("a job that is not an upload has no upload field, and its result stays null until written", async () => {
    const rows = await asOwner<{ id: string }>(
      `insert into task (brain_id, worker, kind, trigger, state) values ($1, 'research-plan', 'research', 'ask', 'done')
       returning id::text`,
      [brain.id],
    );
    const job = await read(rows[0]?.id ?? "");
    expect(job.result).toBeNull();
    expect(job.upload).toBeUndefined();
  });
});
