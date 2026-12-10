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
const finished: string[] = [];
const aborted: string[] = [];
const removed: string[] = [];
let removeFails = false;
const partBytes = new Map<string, number>();
let nextR2 = 0;
const store: FileStore = {
  put: async (key, body, bytes) => {
    const read = (await new Response(body).arrayBuffer()).byteLength;
    if (read !== bytes) throw new Error("length differs");
    kept.set(key, bytes);
  },
  startParts: async (key) => {
    started.push(key);
    nextR2 += 1;
    return { uploadId: `ornek-r2-${nextR2}` };
  },
  putPart: async (_key, uploadId, n, body, bytes) => {
    const read = (await new Response(body).arrayBuffer()).byteLength;
    if (read !== bytes) throw new Error("length differs");
    partBytes.set(uploadId, (partBytes.get(uploadId) ?? 0) + bytes);
    return { etag: `ornek-${n}` };
  },
  finishParts: async (key, uploadId) => {
    finished.push(key);
    kept.set(key, partBytes.get(uploadId) ?? 0);
  },
  abortParts: async (key) => {
    aborted.push(key);
  },
  size: async (key) => kept.get(key) ?? null,
  remove: async (key) => {
    removed.push(key);
    if (removeFails) throw new Error("no delete");
    kept.delete(key);
  },
};

const ALLOWANCE = STORAGE_ALLOWANCE_BYTES;
let me: ReturnType<typeof harness>;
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
    "select count(*)::int as n from task where brain_id = $1 and kind <> 'upload'",
    [brainId],
    true,
  ).then((r) => r[0]?.n ?? 0);

beforeAll(async () => {
  const email = `${unique("depo")}@example.com`;
  me = harness(devSettings(email), { files: store, neverLoad: readNeverLoad() });
  await addPerson(me.data, { email, name: "Örnek Kurucu", role: "founder" });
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
    // The real path: the route, which writes the set and its task and marks the record removed.
    const gone = await me.app.request(`${ORIGIN}/api/brains/${b.slug}/files/${rec[0]?.id}/remove`, {
      method: "POST",
      headers: { "sec-fetch-site": "same-origin" },
    });
    expect(gone.status).toBe(202);
    const marked = await asOwner<{ gone: boolean }>(
      "select removed_at is not null as gone from record where id = $1",
      [rec[0]?.id],
      true,
    );
    expect(marked[0]?.gone).toBe(true);
    expect(storageReply.parse((await storage(b.slug)).json).used_bytes).toBe(used);
  });
});

describe("two keeps at the same moment (the check is made again under the Brain's lock)", () => {
  it("two one-call files that together pass the allowance: one is kept, one is 409 storage_full", async () => {
    const b = await brain();
    const a = "Örnek A içerik";
    const c = "Örnek B içerik";
    expect(Buffer.byteLength(a)).toBe(Buffer.byteLength(c));
    await plant(b.id, ALLOWANCE - Buffer.byteLength(a));
    const both = await Promise.all([sendFile(b.slug, a, "a.txt"), sendFile(b.slug, c, "b.txt")]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    const refused = both.find((r) => r.status === 409);
    expect(apiError.parse(refused?.json).error).toBe("storage_full");
    const now = storageReply.parse((await storage(b.slug)).json);
    expect(now.used_bytes).toBe(ALLOWANCE);
    const records = await asOwner<{ n: number }>(
      "select count(*)::int as n from record where brain_id = $1 and origin = 'upload' and title <> 'Örnek dolgu'",
      [b.id],
      true,
    );
    expect(records[0]?.n).toBe(1);
  });

  async function send(slug: string, text: string) {
    const bytes = Buffer.byteLength(text);
    const started = await startUpload(slug, text, bytes);
    expect(started.status).toBe(201);
    const reply = uploadStartReply.parse(started.json);
    if (!("upload" in reply)) throw new Error("expected an upload");
    const uploadId = reply.upload.id;
    const put = await me.app.request(`${ORIGIN}/api/brains/${slug}/uploads/${uploadId}/parts/1`, {
      method: "PUT",
      headers: {
        "sec-fetch-site": "same-origin",
        "content-type": "application/octet-stream",
        "content-length": String(bytes),
      },
      body: new TextEncoder().encode(text),
    });
    expect(put.status).toBe(200);
    return uploadId;
  }
  const finish = (slug: string, id: string) =>
    me.app.request(`${ORIGIN}/api/brains/${slug}/uploads/${id}/finish`, {
      method: "POST",
      headers: { "sec-fetch-site": "same-origin" },
    });

  it("two parts uploads that together pass the allowance: one is kept, the other is 409 storage_full and aborted", async () => {
    const b = await brain();
    const a = "Örnek parça A";
    const c = "Örnek parça B";
    expect(Buffer.byteLength(a)).toBe(Buffer.byteLength(c));
    await plant(b.id, ALLOWANCE - Buffer.byteLength(a));
    // Both pass the start: uploads on the way are not counted.
    const ids = [await send(b.slug, a), await send(b.slug, c)];
    const keysOf = await asOwner<{ id: string; storage_key: string }>(
      "select id::text, storage_key from upload where brain_id = $1",
      [b.id],
      true,
    );
    const done = await Promise.all(ids.map((id) => finish(b.slug, id)));
    expect(done.map((r) => r.status).sort()).toEqual([201, 409]);
    const loser = ids[done.findIndex((r) => r.status === 409)] ?? "";
    expect(apiError.parse(await done.find((r) => r.status === 409)?.json()).error).toBe(
      "storage_full",
    );
    expect(aborted).toContain(keysOf.find((k) => k.id === loser)?.storage_key);
    const state = await asOwner<{ state: string }>(
      "select state from upload where brain_id = $1 and id = $2",
      [b.id, loser],
      true,
    );
    expect(state[0]?.state).toBe("aborted");
    expect(storageReply.parse((await storage(b.slug)).json)).toMatchObject({
      used_bytes: ALLOWANCE,
      level: "full",
    });
  });

  it("a finish asked when the Brain filled meanwhile is 409 storage_full and joins nothing", async () => {
    const b = await brain();
    const id = await send(b.slug, "Örnek geç kalan");
    await plant(b.id, ALLOWANCE - 1);
    const joined = finished.length;
    const r = await finish(b.slug, id);
    expect(r.status).toBe(409);
    expect(apiError.parse(await r.json()).error).toBe("storage_full");
    expect(finished.length).toBe(joined);
  });

  // Migration 0038: the Brain's package decides the allowance. A 1 GB package with 1 GB minus 5 bytes kept.
  const GB = 1_000_000_000;
  async function oneGbPackage() {
    const b = await brain();
    const set = await me.call(`/api/brains/${b.slug}/package`, {
      method: "PUT",
      body: { month_usd: 10, storage_bytes: GB },
    });
    expect(set.status).toBe(200);
    return b;
  }

  it("a 1 GB package: POST files refuses a file past it, and takes one that fits", async () => {
    const b = await oneGbPackage();
    await plant(b.id, GB - 5);
    expect(Buffer.byteLength("Örnek")).toBe(6);
    const past = await sendFile(b.slug, "Örnek", "fazla.txt");
    expect(past.status).toBe(409);
    expect(apiError.parse(past.json).error).toBe("storage_full");
    expect((await sendFile(b.slug, "12345", "sigar.txt")).status).toBe(201);
    expect(storageReply.parse((await storage(b.slug)).json)).toEqual({
      used_bytes: GB,
      allowance_bytes: GB,
      level: "full",
    });
  });

  it("a 1 GB package: a parts upload that would pass it is 409 storage_full at its finish", async () => {
    const b = await oneGbPackage();
    const id = await send(b.slug, "Örnek paket sonu");
    await plant(b.id, GB - 5);
    const joined = finished.length;
    const r = await finish(b.slug, id);
    expect(r.status).toBe(409);
    expect(apiError.parse(await r.json()).error).toBe("storage_full");
    expect(finished.length).toBe(joined);
  });

  it("a finish repeated after the file was kept is never storage_full (the state is looked at before the room)", async () => {
    const b = await brain();
    const id = await send(b.slug, "Örnek tek kez");
    await plant(b.id, ALLOWANCE - Buffer.byteLength("Örnek tek kez"));
    expect((await finish(b.slug, id)).status).toBe(201);
    // The Brain is full now. A second finish that got past the route's first look meets the data call.
    const again = await me.data.keepFinishedWithin(b.id, id, null, ALLOWANCE);
    expect(again).toEqual({ kept: false, why: "closed" });
    const r = await finish(b.slug, id);
    expect(r.status).toBe(201);
  });

  it("a refusal after the parts were joined deletes the joined object and ends the upload aborted", async () => {
    const b = await brain();
    const id = await send(b.slug, "Örnek birleşen");
    const key = (
      await asOwner<{ storage_key: string }>(
        "select storage_key from upload where id = $1",
        [id],
        true,
      )
    )[0]?.storage_key;
    // The room is there at the route's first look and gone at the keep: plant between the two.
    const real = store.finishParts;
    store.finishParts = async (k, u, p) => {
      await real(k, u, p);
      await plant(b.id, ALLOWANCE - 1);
    };
    try {
      const r = await finish(b.slug, id);
      expect(r.status).toBe(409);
      expect(apiError.parse(await r.json()).error).toBe("storage_full");
    } finally {
      store.finishParts = real;
    }
    expect(removed).toContain(key);
    expect(kept.has(key ?? "")).toBe(false);
    const state = await asOwner<{ state: string }>(
      "select state from upload where id = $1",
      [id],
      true,
    );
    expect(state[0]?.state).toBe("aborted");
  });

  it("when that delete fails the object stays and the upload stays sending, for the clean-up of unfinished uploads", async () => {
    const b = await brain();
    const id = await send(b.slug, "Örnek kalan");
    const real = store.finishParts;
    store.finishParts = async (k, u, p) => {
      await real(k, u, p);
      await plant(b.id, ALLOWANCE - 1);
    };
    removeFails = true;
    try {
      const r = await finish(b.slug, id);
      expect(r.status).toBe(409);
      expect(apiError.parse(await r.json()).error).toBe("storage_full");
    } finally {
      store.finishParts = real;
      removeFails = false;
    }
    const state = await asOwner<{ state: string }>(
      "select state from upload where id = $1",
      [id],
      true,
    );
    expect(state[0]?.state).toBe("sending");
  });
});
