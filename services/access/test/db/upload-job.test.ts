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
