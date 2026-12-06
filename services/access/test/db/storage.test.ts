// Storage (api.md, Phase 6, "Storage"; task H2), against a real database signed in as hq_access.
// The count is the Brain's `tally_sum` row `storage:bytes`, kept by the database. A test never writes it:
// it plants records with a stored copy and the right `bytes`, and the triggers count them.

import { createHash, randomUUID } from "node:crypto";
import {
  apiError,
  STORAGE_ALLOWANCE_BYTES,
  storageLevel,
  storageReply,
  uploadReply,
  uploadStartReply,
} from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readNeverLoad } from "../../src/exam/folders.js";
import type { FileStore } from "../../src/platform/types.js";
import { devSettings, ORIGIN } from "../support/platform.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

const kept = new Map<string, number>();
const started: string[] = [];
const store: FileStore = {
  put: async (key, body, bytes) => {
    const read = (await new Response(body).arrayBuffer()).byteLength;
    if (read !== bytes) throw new Error("length differs");
    kept.set(key, bytes);
  },
  startParts: async (key) => {
    started.push(key);
    return { uploadId: "ornek-r2" };
  },
  putPart: () => Promise.reject(new Error("no parts here")),
  finishParts: () => Promise.reject(new Error("no parts here")),
  abortParts: async () => {},
  size: async (key) => kept.get(key) ?? null,
};

const ALLOWANCE = STORAGE_ALLOWANCE_BYTES;
let me: ReturnType<typeof harness>;
let personId = "";
const brains: string[] = [];

async function brain() {
  const slug = unique("ornek-depo");
  const rows = await asOwner<{ id: string }>(
    "insert into brain (kind, slug, name, state) values ('company', $1, $2, 'target') returning id",
    [slug, `Örnek ${slug}`],
  );
  const id = rows[0]?.id ?? "";
  brains.push(id);
  return { id, slug };
}

/** A record with a stored copy of `bytes` bytes: the database counts it. */
async function plant(brainId: string, bytes: number) {
  const id = randomUUID();
  await asOwner(
    `insert into record (id, brain_id, kind, origin, title, bytes, sha256, storage_key, sensitivity)
     values ($1, $2, 'file', 'upload', 'Örnek dolgu', $3, $4, $5, 3)`,
    [
      id,
      brainId,
      bytes,
      createHash("sha256").update(id).digest("hex"),
      `brains/${brainId}/raw/${id}`,
    ],
    true,
  );
  return id;
}

const sha = (text: string) => createHash("sha256").update(text).digest("hex");

async function sendFile(slug: string, text: string, name = "ornek.txt") {
  const form = new FormData();
  form.set("file", new File([text], name));
  form.set("batch_id", randomUUID());
  form.set("path", "");
  form.set("last_modified", String(Date.UTC(2026, 10, 3, 9, 0, 0)));
  const packed = new Response(form);
  const body = new Uint8Array(await packed.arrayBuffer());
  const response = await me.app.request(`${ORIGIN}/api/brains/${slug}/files`, {
    method: "POST",
    headers: {
      "sec-fetch-site": "same-origin",
      "content-type": packed.headers.get("content-type") ?? "",
      "content-length": String(body.length),
    },
    body,
  });
  return { status: response.status, json: (await response.json()) as unknown };
}

async function startUpload(slug: string, text: string, bytes: number) {
  const response = await me.app.request(`${ORIGIN}/api/brains/${slug}/uploads`, {
    method: "POST",
    headers: { "sec-fetch-site": "same-origin", "content-type": "application/json" },
    body: JSON.stringify({
      batch_id: randomUUID(),
      name: "buyuk.bin",
      path: "",
      bytes,
      last_modified: Date.UTC(2026, 10, 3, 9, 0, 0),
      sha256: sha(text),
    }),
  });
  return { status: response.status, json: (await response.json()) as unknown };
}

async function storage(slug: string) {
  const response = await me.app.request(`${ORIGIN}/api/brains/${slug}/storage`, {
    headers: { accept: "application/json" },
  });
  return { status: response.status, json: (await response.json()) as unknown };
}

const uploadRows = (brainId: string) =>
  asOwner<{ n: number }>(
    "select count(*)::int as n from upload where brain_id = $1",
    [brainId],
    true,
  ).then((r) => r[0]?.n ?? 0);
const taskRows = (brainId: string) =>
  asOwner<{ n: number }>(
    "select count(*)::int as n from task where brain_id = $1",
    [brainId],
    true,
  ).then((r) => r[0]?.n ?? 0);

beforeAll(async () => {
  const email = `${unique("depo")}@example.com`;
  me = harness(devSettings(email), { files: store, neverLoad: readNeverLoad() });
  const who = await addPerson(me.data, { email, name: "Örnek Kurucu", role: "founder" });
  personId = who.id;
});
afterAll(async () => {
  const drift = await asOwner<{ n: number }>(
    `select count(*)::int as n from (
       (select brain_id, batch_id, key, n from tally_sum where brain_id = any($1::uuid[])
          except select s.brain_id, s.batch_id, s.key, s.n from unnest($1::uuid[]) b(id), lateral tally_counts(b.id) s)
       union all
       (select s.brain_id, s.batch_id, s.key, s.n from unnest($1::uuid[]) b(id), lateral tally_counts(b.id) s
          except select brain_id, batch_id, key, n from tally_sum where brain_id = any($1::uuid[]))) z`,
    [brains],
    true,
  );
  await me.end();
  expect(drift[0]?.n, "tally_counts equals tally_sum").toBe(0);
});

describe("GET /api/brains/:slug/storage", () => {
  it("a new Brain keeps 0 and is ok; one kept file of 1,000 bytes counts 1000", async () => {
    const b = await brain();
    const first = await storage(b.slug);
    expect(first.status).toBe(200);
    expect(storageReply.parse(first.json)).toEqual({
      used_bytes: 0,
      allowance_bytes: ALLOWANCE,
      level: "ok",
    });
    expect((await sendFile(b.slug, "x".repeat(1000), "bin.txt")).status).toBe(201);
    const after = storageReply.parse((await storage(b.slug)).json);
    expect(after).toMatchObject({ used_bytes: 1000, level: "ok" });
  });

  it("an unknown Brain is 404", async () => {
    expect((await storage("yok-ornek-depo")).status).toBe(404);
  });

  it("warn starts at 80% of the allowance, just below is ok", async () => {
    const b = await brain();
    await plant(b.id, ALLOWANCE * 0.8 - 1);
    expect(storageReply.parse((await storage(b.slug)).json).level).toBe("ok");
    await plant(b.id, 1);
    const at = storageReply.parse((await storage(b.slug)).json);
    expect(at.used_bytes).toBe(ALLOWANCE * 0.8);
    expect(at.level).toBe("warn");
    expect(storageLevel(at.used_bytes)).toBe("warn");
  });
});

describe("a Brain that fills up", () => {
  it("a file that lands exactly on the allowance is taken, then it is full; one byte more is 409 storage_full", async () => {
    const b = await brain();
    const text = "Örnek içerik";
    const size = Buffer.byteLength(text);
    await plant(b.id, ALLOWANCE - size);
    const exact = await sendFile(b.slug, text);
    expect(exact.status).toBe(201);
    uploadReply.parse(exact.json);
    const full = storageReply.parse((await storage(b.slug)).json);
    expect(full).toMatchObject({ used_bytes: ALLOWANCE, level: "full" });

    const keys = new Set(kept.keys());
    const uploads = await uploadRows(b.id);
    const tasks = await taskRows(b.id);
    const more = await sendFile(b.slug, "bir bayt fazla", "fazla.txt");
    expect(more.status).toBe(409);
    expect(apiError.parse(more.json).error).toBe("storage_full");
    expect(new Set(kept.keys())).toEqual(keys);
    expect(await uploadRows(b.id)).toBe(uploads);
    expect(await taskRows(b.id)).toBe(tasks);
  });

  it("POST uploads past the allowance is 409 storage_full: no R2 upload, no row", async () => {
    const b = await brain();
    await plant(b.id, ALLOWANCE - 10);
    const before = started.length;
    const refused = await startUpload(b.slug, "Örnek büyük", 11);
    expect(refused.status).toBe(409);
    expect(apiError.parse(refused.json).error).toBe("storage_full");
    expect(started.length).toBe(before);
    expect(await uploadRows(b.id)).toBe(0);
    // The same file at exactly the room left is taken.
    const fits = await startUpload(b.slug, "Örnek sığar", 10);
    expect(fits.status).toBe(201);
    uploadStartReply.parse(fits.json);
    expect(started.length).toBe(before + 1);
  });

  it("a file the Brain already has, sent when it is full, is still 200 skipped seen", async () => {
    const b = await brain();
    const text = "Örnek eski dosya";
    expect((await sendFile(b.slug, text)).status).toBe(201);
    const used = storageReply.parse((await storage(b.slug)).json).used_bytes;
    await plant(b.id, ALLOWANCE - used);
    expect(storageReply.parse((await storage(b.slug)).json).level).toBe("full");
    const again = await sendFile(b.slug, text);
    expect(again.status).toBe(200);
    expect(uploadReply.parse(again.json)).toEqual({ skipped: "seen" });
    const viaParts = await startUpload(b.slug, text, Buffer.byteLength(text));
    expect(viaParts.status).toBe(200);
    expect(uploadStartReply.parse(viaParts.json)).toMatchObject({ skipped: "seen" });
  });

  it("a removed file still counts", async () => {
    const b = await brain();
    expect((await sendFile(b.slug, "Örnek silinecek")).status).toBe(201);
    const used = storageReply.parse((await storage(b.slug)).json).used_bytes;
    expect(used).toBe(Buffer.byteLength("Örnek silinecek"));
    const rec = await asOwner<{ id: string }>(
      "select id::text from record where brain_id = $1",
      [b.id],
      true,
    );
    await asOwner(
      `with s as (insert into change_set (brain_id, kind, state, record_id, made_by) values ($1, 'remove_file', 'applied', $2, $3) returning id)
       update record set removed_at = now(), removed_by = (select id from s) where id = $2`,
      [b.id, rec[0]?.id, personId],
      true,
    );
    expect(storageReply.parse((await storage(b.slug)).json).used_bytes).toBe(used);
  });
});
