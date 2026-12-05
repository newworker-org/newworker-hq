// Upload from the screen (api.md, C2), against a real database, signed in as hq_access.
// One file per call, multipart; the same Keep step as "pnpm file:keep".

import { createHash, randomUUID } from "node:crypto";
import { apiError, filesReply, uploadReply } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readNeverLoad } from "../../src/exam/folders.js";
import type { FileStore } from "../../src/platform/types.js";
import { readSettings } from "../../src/settings.js";
import { devSettings, ORIGIN } from "../support/platform.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

const kept = new Map<string, number>();
const store: FileStore = {
  put: async (key, body, bytes) => {
    const read = (await new Response(body).arrayBuffer()).byteLength;
    if (read !== bytes) throw new Error("length differs");
    kept.set(key, bytes);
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
    "insert into brain (kind, slug, name, state) values ('company', $1, $2, $3) returning id",
    [slug, `Örnek ${slug}`, state],
  );
  return { id: rows[0]?.id ?? "", slug };
}

type Sent = {
  text?: string;
  name?: string;
  path?: string;
  batch?: string;
  modified?: string | number;
  extra?: Record<string, string>;
  noFile?: boolean;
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
  const response = await h.app.request(`${ORIGIN}/api/brains/${slug}/files`, {
    method: "POST",
    headers: { "sec-fetch-site": "same-origin", ...headers },
    body: form,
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
      expect(r.json.message).toMatch(/never loaded/);
    }
    // the file name alone does not count as a folder... but a folder named like one does
    expect((await recordsOf(a.id)).length).toBe(before);
    expect(
      (await send(me, a.slug, { text: "Örnek ok", name: "ok.txt", path: "Örnek/examples" })).status,
    ).toBe(201);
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
