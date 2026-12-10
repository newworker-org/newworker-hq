// Upload from the screen (api.md, C2), against a real database, signed in as hq_access.
// One file per call, multipart; the same Keep step as "pnpm file:keep".

import { createHash, randomUUID } from "node:crypto";
import { apiError, filesReply, uploadReply } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../src/app.js";
import { readNeverLoad } from "../../src/exam/folders.js";
import { nodePool } from "../../src/platform/node.js";
import type { FileStore } from "../../src/platform/types.js";
import { r2Store, workerPlatform } from "../../src/platform/worker.js";
import { readSettings } from "../../src/settings.js";
import { devSettings, ORIGIN } from "../support/platform.js";
import { ACCESS_URL, addPerson, asOwner, harness, unique } from "./support.js";

const noBucket = {
  createMultipartUpload: () => Promise.reject(new Error("no parts here")),
  resumeMultipartUpload: () => {
    throw new Error("no parts here");
  },
  head: async () => null,
  delete: async () => {},
};
const kept = new Map<string, number>();
const store: FileStore = {
  put: async (key, body, bytes) => {
    const read = (await new Response(body).arrayBuffer()).byteLength;
    if (read !== bytes) throw new Error("length differs");
    kept.set(key, bytes);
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

let me: ReturnType<typeof harness>;
let nobody: ReturnType<typeof harness>;
let guest: ReturnType<typeof harness>;
let a: { id: string; slug: string };
let b: { id: string; slug: string };

async function brain(state = "target") {
  const slug = unique("ornek-yukle");
  const rows = await asOwner<{ id: string }>(
    "insert into brain (kind, slug, name, state) values ('company', $1, $2, (case when $3::text = 'archived' then 'target' else $3::text end)) returning id",
    [slug, `Örnek ${slug}`, state],
  );
  // 0033: archived is a life, not a state: such a Brain is made as a target, then archived.
  if (state === "archived")
    await asOwner("update brain set life = 'archived' where id = $1", [rows[0]?.id]);
  return { id: rows[0]?.id ?? "", slug };
}

/** A form as a browser sends it: its bytes and its Content-Length (a Request made from FormData has none). */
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

type Sent = {
  text?: string;
  name?: string;
  path?: string;
  batch?: string;
  modified?: string | number;
  extra?: Record<string, string>;
  noFile?: boolean;
  noLength?: boolean;
};

async function send(
  h: typeof me,
  slug: string,
  s: Sent = {},
  headers: Record<string, string> = {},
) {
  const form = new FormData();
  if (!s.noFile) form.set("file", new File([s.text ?? "Örnek içerik"], s.name ?? "ornek.txt"));
  form.set("batch_id", s.batch ?? randomUUID());
  form.set("path", s.path ?? "");
  form.set("last_modified", String(s.modified ?? Date.UTC(2026, 10, 3, 9, 0, 0)));
  for (const [k, v] of Object.entries(s.extra ?? {})) form.set(k, v);
  const packed = await sized(form);
  if (s.noLength) packed.headers["content-length"] = "";
  const lengthless = s.noLength
    ? { "content-type": packed.headers["content-type"] }
    : packed.headers;
  const response = await h.app.request(`${ORIGIN}/api/brains/${slug}/files`, {
    method: "POST",
    headers: { "sec-fetch-site": "same-origin", ...lengthless, ...headers },
    body: packed.body,
  });
  const text = await response.text();
  return { status: response.status, json: text ? JSON.parse(text) : undefined };
}

const recordsOf = (brainId: string) =>
  asOwner<{
    id: string;
    title: string;
    path: string | null;
    batch_id: string;
    state: string;
    sensitivity: number;
    doc_kind: string | null;
    sorted_by: string | null;
    created_by: string | null;
    file_date: string | null;
  }>(
    `select id, title, path, batch_id, state, sensitivity, doc_kind, sorted_by, created_by,
            to_char(file_date at time zone 'UTC', 'YYYY-MM-DD') as file_date
       from record where brain_id = $1 order by title`,
    [brainId],
    true,
  );

beforeAll(async () => {
  const emails = [unique("yukle"), unique("misafir")].map((e) => `${e}@example.com`);
  const never = readNeverLoad();
  me = harness(devSettings(emails[0] ?? ""), { files: store, neverLoad: never });
  guest = harness(devSettings(emails[1] ?? ""), { files: store, neverLoad: never });
  nobody = harness(readSettings({}), { files: store, neverLoad: never });
  await addPerson(me.data, { email: emails[0], name: "Örnek Kurucu", role: "founder" });
  await addPerson(me.data, { email: emails[1], name: "Örnek Misafir", role: "guest" });
  a = await brain();
  b = await brain();
});
afterAll(async () => {
  await me.end();
  await guest.end();
  await nobody.end();
});

describe("POST /api/brains/:slug/files", () => {
  it("keeps one file: 201, a record, its parser task, the file's own date", async () => {
    const batch = randomUUID();
    const r = await send(me, a.slug, {
      text: "Örnek bir",
      name: "bir.txt",
      path: "Örnek klasör/2026",
      batch,
    });
    expect(r.status).toBe(201);
    const reply = uploadReply.parse(r.json);
    expect(reply).toMatchObject({ state: "received" });
    const rows = await recordsOf(a.id);
    const row = rows.find((x) => x.title === "bir.txt");
    expect(row).toMatchObject({
      path: "Örnek klasör/2026",
      batch_id: batch,
      state: "received",
      sensitivity: 3,
      file_date: "2026-11-03",
    });
    expect(row?.created_by).toBeTruthy();
    const sha = createHash("sha256").update("Örnek bir").digest("hex");
    expect(kept.get(`brains/${a.id}/raw/${sha}`)).toBe(Buffer.byteLength("Örnek bir"));
    const tasks = await asOwner<{
      worker: string;
      kind: string;
      dedupe: string;
      input: { record_id: string };
    }>(
      "select worker, kind, dedupe, input from task where brain_id = $1 and input->>'record_id' = $2",
      [a.id, row?.id],
      true,
    );
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({ worker: "parser", kind: "intake" });
  });

  it("a file already in the Brain answers 200 skipped seen, with no new row or task", async () => {
    const first = await send(me, a.slug, { text: "Örnek aynı", name: "ayni1.txt" });
    expect(first.status).toBe(201);
    const before = await recordsOf(a.id);
    const second = await send(me, a.slug, { text: "Örnek aynı", name: "ayni2.txt" });
    expect(second.status).toBe(200);
    expect(second.json).toEqual({ skipped: "seen" });
    expect(await recordsOf(a.id)).toHaveLength(before.length);
    expect(before.some((x) => x.title === "ayni2.txt")).toBe(false);
  });

  it("an untrusted date leaves file_date empty", async () => {
    const r = await send(me, a.slug, { text: "Örnek tarih", name: "tarih.txt", modified: 0 });
    expect(r.status).toBe(201);
    const row = (await recordsOf(a.id)).find((x) => x.title === "tarih.txt");
    expect(row?.file_date).toBeNull();
  });

  it("a transcript is labelled by hand at once", async () => {
    const r = await send(me, a.slug, {
      text: "Örnek görüşme",
      name: "gorusme.txt",
      extra: { doc_kind: "transcript" },
    });
    expect(r.status).toBe(201);
    const row = (await recordsOf(a.id)).find((x) => x.title === "gorusme.txt");
    expect(row).toMatchObject({ doc_kind: "transcript", sorted_by: "hand", state: "received" });
  });

  it("refuses bad fields: no file, bad batch, bad time, unknown doc_kind", async () => {
    for (const s of [
      { noFile: true },
      { batch: "not-a-uuid" },
      { modified: "yesterday" },
      { modified: -5 },
      { extra: { doc_kind: "offer" } },
    ] as Sent[]) {
      const r = await send(me, a.slug, s);
      expect(r.status, JSON.stringify(s)).toBe(400);
      expect(apiError.parse(r.json).error).toBe("bad_request");
    }
  });

  it("uploads through the Worker's own platform: never-load list present, hashed as a stream, kept in R2", async () => {
    const puts: { key: string; bytes: number; sha256?: string }[] = [];
    const pool = nodePool(ACCESS_URL, () => {});
    const email = `${unique("iscisi")}@example.com`;
    const base = workerPlatform({
      settings: devSettings(email),
      hyperdrive: { connectionString: "postgres://unused" },
      assets: { fetch: async () => new Response("", { status: 404 }) },
      files: {
        ...noBucket,
        put: async (key, value, options) => {
          puts.push({
            key,
            bytes: (await new Response(value).arrayBuffer()).byteLength,
            sha256: options?.sha256,
          });
        },
      },
      log: () => {},
      pool,
    });
    // FixedLengthStream exists only on a Worker: here a stream that counts and lets all through.
    const platform = {
      ...base,
      files: r2Store(
        {
          ...noBucket,
          put: async (key, value, options) =>
            void puts.push({
              key,
              bytes: (await new Response(value).arrayBuffer()).byteLength,
              sha256: options?.sha256,
            }),
        },
        () => new TransformStream(),
      ),
    };
    const app = buildApp(platform);
    await addPerson(me.data, { email, name: "Örnek İşçi", role: "founder" });
    const upload = async (path: string, text: string) => {
      const form = new FormData();
      form.set("file", new File([text], "isci.txt"));
      form.set("batch_id", randomUUID());
      form.set("path", path);
      form.set("last_modified", "1700000000000");
      const packed = await sized(form);
      const r = await app.request(`${ORIGIN}/api/brains/${a.slug}/files`, {
        method: "POST",
        headers: { "sec-fetch-site": "same-origin", ...packed.headers },
        body: packed.body,
      });
      return r.status;
    };
    expect(await upload("", "Örnek Worker dosyası")).toBe(201);
    const sha = createHash("sha256").update("Örnek Worker dosyası").digest("hex");
    expect(puts).toEqual([
      {
        key: `brains/${a.id}/raw/${sha}`,
        bytes: Buffer.byteLength("Örnek Worker dosyası"),
        sha256: sha,
      },
    ]);
    expect(await upload("Örnek/exam", "Örnek yasak Worker")).toBe(400);
    expect(puts).toHaveLength(1);
    await pool.end();
  });

  it("refuses a missing or odd last_modified, a control letter in a name or path, two file parts", async () => {
    const before = (await recordsOf(a.id)).length;
    const form = (fill: (f: FormData) => void) => {
      const f = new FormData();
      f.set("file", new File(["Örnek"], "ornek.txt"));
      f.set("batch_id", randomUUID());
      f.set("path", "");
      f.set("last_modified", "1700000000000");
      fill(f);
      return f;
    };
    const post = async (form: FormData) => {
      const packed = await sized(form);
      const r = await me.app.request(`${ORIGIN}/api/brains/${a.slug}/files`, {
        method: "POST",
        headers: { "sec-fetch-site": "same-origin", ...packed.headers },
        body: packed.body,
      });
      return r.status;
    };
    expect(await post(form((f) => f.delete("last_modified")))).toBe(400);
    expect(await post(form((f) => f.set("last_modified", "")))).toBe(400);
    expect(await post(form((f) => f.set("last_modified", "1e3")))).toBe(400);
    expect(await post(form((f) => f.set("last_modified", " 5")))).toBe(400);
    expect(await post(form((f) => f.set("file", new File(["Örnek"], "bo\u0000zuk.txt"))))).toBe(
      400,
    );
    expect(await post(form((f) => f.set("path", "klasor/bo\u0000zuk")))).toBe(400);
    expect(await post(form((f) => f.set("path", "klasor\nikinci")))).toBe(400);
    expect(await post(form((f) => f.append("file", new File(["Örnek iki"], "iki.txt"))))).toBe(400);
    expect((await recordsOf(a.id)).length).toBe(before);
  });

  it("refuses a file over 50 MB with 413 too_large and keeps nothing", async () => {
    const before = (await recordsOf(a.id)).length;
    const r = await send(me, a.slug, { text: "x".repeat(50 * 1024 * 1024 + 1), name: "buyuk.bin" });
    expect(r.status).toBe(413);
    expect(apiError.parse(r.json).error).toBe("too_large");
    expect((await recordsOf(a.id)).length).toBe(before);
  });

  it("refuses a path under a never-load folder, also in the middle of the path", async () => {
    const before = (await recordsOf(a.id)).length;
    for (const path of ["Örnek/EXAM/soru", "eval", "x/product/proof/y", "exam"]) {
      const r = await send(me, a.slug, { text: `Örnek ${path}`, name: "z.txt", path });
      expect(r.status, path).toBe(400);
      expect(r.json.error).toBe("never_load");
      expect(r.json.message).toMatch(/never loaded/);
    }
    // a folder that only starts with a listed name ("examples") is not the listed folder
    expect((await recordsOf(a.id)).length).toBe(before);
    expect(
      (await send(me, a.slug, { text: "Örnek ok", name: "ok.txt", path: "Örnek/examples" })).status,
    ).toBe(201);
  });

  it("411 length_required without a Content-Length, before the body is read", async () => {
    const r = await send(me, a.slug, { text: "Örnek uzunluk", noLength: true });
    expect(r.status).toBe(411);
    expect(apiError.parse(r.json).error).toBe("length_required");
  });

  it("writes one upload line for each file: kept, seen, refused", async () => {
    const brainX = await brain();
    const batch = randomUUID();
    const kept = await send(me, brainX.slug, { text: "Örnek satır", name: "satir.txt", batch });
    const seen = await send(me, brainX.slug, { text: "Örnek satır", name: "ikinci.txt", batch });
    const refused = await send(me, brainX.slug, { text: "Örnek yasak", path: "exam", batch });
    expect([kept.status, seen.status, refused.status]).toEqual([201, 200, 400]);
    const lines = await asOwner<{
      name: string;
      how: string;
      state: string;
      reason: string | null;
      record_id: string | null;
    }>(
      "select name, how, state, reason, record_id from upload where brain_id = $1 order by name",
      [brainX.id],
      true,
    );
    expect(lines.map((l) => [l.name, l.how, l.state, l.reason])).toEqual([
      ["ikinci.txt", "one_call", "seen", null],
      ["ornek.txt", "one_call", "refused", "never_load"],
      ["satir.txt", "one_call", "kept", null],
    ]);
    expect(lines[0]?.record_id).toBe(kept.json.id);
    expect(lines[2]?.record_id).toBe(kept.json.id);
  });

  it("a seen line says `seen`, a kept line has no reason, and `problems` leaves the seen line out; a one-call record has no hash claim", async () => {
    const brainX = await brain();
    const batch = randomUUID();
    const kept = await send(me, brainX.slug, { text: "Örnek görüldü", name: "ilk.txt", batch });
    const seen = await send(me, brainX.slug, { text: "Örnek görüldü", name: "tekrar.txt", batch });
    expect([kept.status, seen.status]).toEqual([201, 200]);
    const all = filesReply.parse(
      (await me.call(`/api/brains/${brainX.slug}/files?batch=${batch}`)).json,
    ).files;
    expect(all.map((f) => [f.name, f.reason])).toEqual([
      ["ilk.txt", undefined],
      ["tekrar.txt", "seen"],
    ]);
    const problems = filesReply.parse(
      (await me.call(`/api/brains/${brainX.slug}/files?batch=${batch}&filter=problems`)).json,
    ).files;
    expect(problems).toEqual([]);
    const metas = await asOwner<{ meta: Record<string, unknown> }>(
      "select meta from record where brain_id = $1",
      [brainX.id],
      true,
    );
    expect(metas.map((m) => "sha256_claim" in m.meta)).toEqual([false]);
  });

  it("a batch id of another Brain is refused before anything is kept", async () => {
    const other = await brain();
    const batch = randomUUID();
    expect((await send(me, other.slug, { batch, text: "Örnek diğer" })).status).toBe(201);
    const r = await send(me, b.slug, { batch, text: "Örnek başka" });
    expect(r.status).toBe(400);
    expect(await recordsOf(b.id)).toHaveLength(0);
  });

  it("refuses a path that leaves its folder", async () => {
    const r = await send(me, a.slug, { text: "Örnek yol", path: "a/../b" });
    expect(r.status).toBe(400);
  });

  it("404 for a Brain that does not exist, and 409 for an archived one", async () => {
    expect((await send(me, "yok-boyle-bir-sey")).status).toBe(404);
    const old = await brain("archived");
    const r = await send(me, old.slug);
    expect(r.status).toBe(409);
    expect(apiError.parse(r.json).error).toBe("brain_archived");
    expect(await recordsOf(old.id)).toHaveLength(0);
  });

  it("no sign-in (a share-link visitor has none): 401, nothing kept", async () => {
    const r = await send(nobody, b.slug, { text: "Örnek misafir" });
    expect(r.status).toBe(401);
    expect(await recordsOf(b.id)).toHaveLength(0);
  });

  it("a guest cannot sign in: 403 not_on_the_list", async () => {
    const r = await send(guest, b.slug, { text: "Örnek misafir" });
    expect(r.status).toBe(403);
    expect(apiError.parse(r.json).error).toBe("not_on_the_list");
    expect(await recordsOf(b.id)).toHaveLength(0);
  });

  it("a call from another site is refused before the sign-in check", async () => {
    const r = await send(nobody, b.slug, {}, { "sec-fetch-site": "cross-site" });
    expect(r.status).toBe(403);
    expect(apiError.parse(r.json).error).toBe("cross_site");
  });

  it("the seal: Brain A's upload never touches Brain B, and the same file lives in both", async () => {
    const text = "Örnek iki Brain";
    expect((await send(me, a.slug, { text, name: "iki.txt" })).status).toBe(201);
    expect(await recordsOf(b.id)).toHaveLength(0);
    expect((await send(me, b.slug, { text, name: "iki.txt" })).status).toBe(201);
    const sha = createHash("sha256").update(text).digest("hex");
    const rows = await asOwner<{ brain_id: string; storage_key: string }>(
      "select brain_id, storage_key from record where sha256 = $1 order by storage_key",
      [sha],
      true,
    );
    expect(rows.map((r) => r.brain_id).sort()).toEqual([a.id, b.id].sort());
    for (const r of rows) expect(r.storage_key).toBe(`brains/${r.brain_id}/raw/${sha}`);
  });
});

describe("GET /api/brains/:slug/files?batch=", () => {
  it("lists the batch oldest first, with state, doc_kind, claims and needs_you", async () => {
    const batch = randomUUID();
    const ids: string[] = [];
    for (const n of ["bir", "iki", "uc"]) {
      const r = await send(me, a.slug, { text: `Örnek liste ${n}`, name: `${n}.txt`, batch });
      ids.push(uploadReply.parse(r.json) && (r.json as { id: string }).id);
    }
    // Brain B has a file of another batch
    await send(me, b.slug, { text: "Örnek başka", name: "baska.txt" });
    await asOwner(
      "update record set state = 'read', doc_kind = 'offer' where id = $1",
      [ids[0]],
      true,
    );
    await asOwner(
      `insert into claim (brain_id, kind, section_code, short, body, origin, seen_by, record_id)
       values ($1, 'fact', 'B', 'Örnek', 'Örnek cümle.', 'hand', 'room', $2),
              ($1, 'fact', 'B', 'Örnek', 'Örnek cümle iki.', 'hand', 'room', $2)`,
      [a.id, ids[0]],
      true,
    );
    // A proposed claim waits for a person: it is not bilgi yet and is not counted (the Map counts live only).
    await asOwner(
      `insert into claim (brain_id, kind, section_code, short, body, origin, seen_by, record_id, state)
       values ($1, 'fact', 'B', 'Örnek', 'Örnek önerilen cümle.', 'hand', 'room', $2, 'proposed')`,
      [a.id, ids[0]],
      true,
    );
    await asOwner("update record set state = 'needs_you' where id = $1", [ids[1]], true);
    await asOwner(
      "insert into queue_item (brain_id, kind, title, record_id) values ($1, 'sort', 'Örnek hangi Brain?', $2)",
      [a.id, ids[1]],
      true,
    );
    const r = await me.call(`/api/brains/${a.slug}/files?batch=${batch}`);
    expect(r.status).toBe(200);
    const { files } = filesReply.parse(r.json);
    expect(files.map((f) => f.id)).toEqual(ids);
    expect(files[0]).toMatchObject({
      name: "bir.txt",
      state: "read",
      doc_kind: "offer",
      claims: 2,
      needs_you: false,
    });
    expect(files[1]).toMatchObject({ state: "needs_you", claims: 0, needs_you: true });
    expect(files[2]).toMatchObject({ state: "received", doc_kind: null, needs_you: false });
    // the same batch asked in Brain B shows nothing of Brain A
    const other = await me.call(`/api/brains/${b.slug}/files?batch=${batch}`);
    expect(filesReply.parse(other.json).files).toEqual([]);
  });

  it("400 for a batch that is not a uuid or is missing or given twice; 404 for no Brain; 401 without sign-in", async () => {
    expect((await me.call(`/api/brains/${a.slug}/files?batch=nope`)).status).toBe(400);
    expect((await me.call(`/api/brains/${a.slug}/files`)).status).toBe(400);
    const id = randomUUID();
    expect((await me.call(`/api/brains/${a.slug}/files?batch=${id}&batch=${id}`)).status).toBe(400);
    expect((await me.call(`/api/brains/yok-boyle/files?batch=${id}`)).status).toBe(404);
    expect((await nobody.call(`/api/brains/${a.slug}/files?batch=${id}`)).status).toBe(401);
  });
});
