// Drops and uploads in parts (api.md, "Drops and uploads"; task F1), against a real database and a
// folder store in a temp folder. Every refusal of the page is here, and every success.

import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  apiError,
  batchesReply,
  batchRead,
  batchReply,
  filesReply,
  partReply,
  partsMissing,
  seenReply,
  uploadFinishReply,
  uploadGetReply,
  uploadStartReply,
} from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readNeverLoad } from "../../src/exam/folders.js";
import { folderStore } from "../../src/platform/node.js";
import { readSettings } from "../../src/settings.js";
import { devSettings, ORIGIN } from "../support/platform.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

const MIB = 1024 * 1024;
const PART = 8 * MIB;
const root = mkdtempSync(join(tmpdir(), "hq-parts-"));
const store = folderStore(root);

let me: ReturnType<typeof harness>;
let nobody: ReturnType<typeof harness>;
let a: { id: string; slug: string };
let b: { id: string; slug: string };

async function brain(state = "target") {
  const slug = unique("ornek-parca");
  const rows = await asOwner<{ id: string }>(
    "insert into brain (kind, slug, name, state) values ('company', $1, $2, (case when $3::text = 'archived' then 'target' else $3::text end)) returning id",
    [slug, `Örnek ${slug}`, state],
  );
  // 0037: archived is a life, not a state: such a Brain is made as a target, then archived.
  if (state === "archived")
    await asOwner("update brain set life = 'archived' where id = $1", [rows[0]?.id]);
  return { id: rows[0]?.id ?? "", slug };
}

/** A file of `bytes` bytes that differs at every part, so a part in the wrong place shows. */
function content(bytes: number, seed = 1): Buffer {
  const out = Buffer.alloc(bytes);
  for (let i = 0; i < bytes; i += 4096) out.writeUInt32LE((i / 4096 + seed * 7919) >>> 0, i);
  return out;
}
const sha = (data: Buffer | string) => createHash("sha256").update(data).digest("hex");

async function req(
  h: typeof me,
  method: "GET" | "POST" | "PUT",
  path: string,
  options: {
    json?: unknown;
    body?: Uint8Array;
    length?: boolean;
    headers?: Record<string, string>;
  } = {},
) {
  const headers: Record<string, string> = { "sec-fetch-site": "same-origin" };
  if (options.json !== undefined) headers["content-type"] = "application/json";
  if (options.body && options.length !== false)
    headers["content-length"] = String(options.body.length);
  Object.assign(headers, options.headers);
  const response = await h.app.request(`${ORIGIN}/api/brains/${path}`, {
    method,
    headers,
    body: options.json !== undefined ? JSON.stringify(options.json) : options.body,
  });
  const text = await response.text();
  if (response.status === 500) throw new Error(String(h.logs.at(-1)));
  return {
    status: response.status,
    json: text ? (JSON.parse(text) as Record<string, unknown>) : {},
  };
}

const start = (slug: string, batch: string, file: Buffer, extra: Record<string, unknown> = {}) =>
  req(me, "POST", `${slug}/uploads`, {
    json: {
      batch_id: batch,
      name: "buyuk.bin",
      path: "Örnek klasör",
      bytes: file.length,
      last_modified: Date.UTC(2026, 10, 3, 9, 0, 0),
      sha256: sha(file),
      ...extra,
    },
  });

const sendPart = (slug: string, id: string, n: number, file: Buffer) =>
  req(me, "PUT", `${slug}/uploads/${id}/parts/${n}`, {
    body: file.subarray((n - 1) * PART, n * PART),
  });

const uploadRow = (id: string) =>
  asOwner<Record<string, unknown>>("select * from upload where id = $1", [id], true).then(
    (r) => r[0],
  );

beforeAll(async () => {
  const email = `${unique("parca")}@example.com`;
  const never = readNeverLoad();
  me = harness(devSettings(email), { files: store, neverLoad: never });
  nobody = harness(readSettings({}), { files: store, neverLoad: never });
  await addPerson(me.data, { email, name: "Örnek Kurucu", role: "founder" });
  a = await brain();
  b = await brain();
});
afterAll(async () => {
  await me.end();
  await nobody.end();
});

describe("batches", () => {
  it("makes a drop (201), answers 200 when it exists, lists newest first, reads counts", async () => {
    const id = randomUUID();
    const made = await req(me, "POST", `${a.slug}/batches`, {
      json: { batch_id: id, hint: "Örnek yükleme", files: 3, bytes: 1000 },
    });
    expect(made.status).toBe(201);
    expect(batchReply.parse(made.json).batch).toMatchObject({
      id,
      hint: "Örnek yükleme",
      files: 3,
      bytes: 1000,
    });
    const again = await req(me, "POST", `${a.slug}/batches`, { json: { batch_id: id } });
    expect(again.status).toBe(200);
    const list = batchesReply.parse((await req(me, "GET", `${a.slug}/batches?limit=1`)).json);
    expect(list.batches).toHaveLength(1);
    const read = batchRead.parse((await req(me, "GET", `${a.slug}/batches/${id}`)).json);
    expect(read).toMatchObject({ settled: true, counts: {}, summary: null });
  });

  it("refusals: bad body, another Brain's id, archived, unknown, no sign-in", async () => {
    expect((await req(me, "POST", `${a.slug}/batches`, { json: { batch_id: "x" } })).status).toBe(
      400,
    );
    const id = randomUUID();
    expect((await req(me, "POST", `${a.slug}/batches`, { json: { batch_id: id } })).status).toBe(
      201,
    );
    expect((await req(me, "POST", `${b.slug}/batches`, { json: { batch_id: id } })).status).toBe(
      400,
    );
    expect((await req(me, "GET", `${b.slug}/batches/${id}`)).status).toBe(404);
    const old = await brain("archived");
    const r = await req(me, "POST", `${old.slug}/batches`, { json: { batch_id: randomUUID() } });
    expect([r.status, apiError.parse(r.json).error]).toEqual([409, "brain_archived"]);
    expect((await req(me, "POST", "yok-boyle/batches", { json: { batch_id: id } })).status).toBe(
      404,
    );
    expect((await req(me, "GET", `${a.slug}/batches?limit=99`)).status).toBe(400);
    expect((await req(nobody, "GET", `${a.slug}/batches`)).status).toBe(401);
  });

  it("counts come from the tally, and settled follows them", async () => {
    const x = await brain();
    const batch = randomUUID();
    const file = content(3 * MIB);
    const started = await start(x.slug, batch, file);
    expect(started.status).toBe(201);
    const open = batchRead.parse((await req(me, "GET", `${x.slug}/batches/${batch}`)).json);
    expect(open.counts["upload:sending"]).toBe(1);
    expect(open.counts["upload:sent"]).toBe(1);
    expect(open.settled).toBe(false);
  });
});

describe("POST files/seen", () => {
  it("answers only hashes the server computed, never a claim", async () => {
    const x = await brain();
    const batch = randomUUID();
    const text = "Örnek bilinen dosya";
    const form = new FormData();
    form.set("file", new File([text], "bilinen.txt"));
    form.set("batch_id", batch);
    form.set("path", "");
    form.set("last_modified", "1700000000000");
    const packed = new Response(form);
    const bytes = new Uint8Array(await packed.arrayBuffer());
    const kept = await me.app.request(`${ORIGIN}/api/brains/${x.slug}/files`, {
      method: "POST",
      headers: {
        "sec-fetch-site": "same-origin",
        "content-type": packed.headers.get("content-type") ?? "",
        "content-length": String(bytes.length),
      },
      body: bytes,
    });
    expect(kept.status).toBe(201);
    const claimed = content(MIB);
    await start(x.slug, batch, claimed);
    const got = seenReply.parse(
      (
        await req(me, "POST", `${x.slug}/files/seen`, {
          json: { sha256: [sha(text), sha(claimed), "ab".repeat(32)] },
        })
      ).json,
    );
    expect(got.seen.map((s) => s.sha256)).toEqual([sha(text)]);
    expect((await req(me, "POST", `${x.slug}/files/seen`, { json: { sha256: [] } })).status).toBe(
      400,
    );
    expect(
      (await req(me, "POST", `${x.slug}/files/seen`, { json: { sha256: ["XY"] } })).status,
    ).toBe(400);
    expect(
      (
        await req(me, "POST", `${x.slug}/files/seen`, {
          json: { sha256: Array(1001).fill(sha("a")) },
        })
      ).status,
    ).toBe(400);
  });
});

describe("a file in parts", () => {
  it("9 MiB in two parts, out of order, one twice: the record has no sha256 and the object is whole", async () => {
    const batch = randomUUID();
    const file = content(9 * MIB);
    const started = await start(a.slug, batch, file);
    expect(started.status).toBe(201);
    const upload = uploadStartReply.parse(started.json);
    if (!("upload" in upload)) throw new Error("not started");
    expect(upload.upload).toMatchObject({ state: "sending", part_bytes: PART, parts: 2, done: [] });
    const id = upload.upload.id;
    const row = await uploadRow(id);
    expect(row).toMatchObject({
      how: "parts",
      storage_key: `brains/${a.id}/up/${id}`,
      sha256: sha(file),
    });

    expect(partReply.parse((await sendPart(a.slug, id, 2, file)).json)).toEqual({
      n: 2,
      bytes: MIB,
    });
    expect((await sendPart(a.slug, id, 1, file)).status).toBe(200);
    expect((await sendPart(a.slug, id, 1, file)).status).toBe(200); // sent again, it replaces
    const got = uploadGetReply.parse((await req(me, "GET", `${a.slug}/uploads/${id}`)).json);
    expect(got.upload.done).toEqual([1, 2]);

    const done = await req(me, "POST", `${a.slug}/uploads/${id}/finish`);
    expect(done.status).toBe(201);
    const finished = uploadFinishReply.parse(done.json);
    if (!("id" in finished)) throw new Error("not kept");
    expect(finished.state).toBe("received");

    const records = await asOwner<Record<string, unknown>>(
      "select * from record where id = $1",
      [finished.id],
      true,
    );
    expect(records[0]).toMatchObject({
      kind: "file",
      origin: "upload",
      title: "buyuk.bin",
      path: "Örnek klasör",
      bytes: String(file.length),
      sha256: null,
      storage_key: `brains/${a.id}/up/${id}`,
      sensitivity: 3,
      state: "received",
      batch_id: batch,
      meta: { file_name: "buyuk.bin", sha256_claim: sha(file) },
      doc_kind: null,
      sorted_by: null,
    });
    expect(String(records[0]?.file_date)).toContain("2026");
    const tasks = await asOwner<Record<string, unknown>>(
      "select worker, kind, trigger, input, dedupe from task where brain_id = $1 and dedupe = $2",
      [a.id, `parse:${finished.id}`],
      true,
    );
    expect(tasks).toEqual([
      {
        worker: "parser",
        kind: "intake",
        trigger: "event",
        input: { record_id: finished.id },
        dedupe: `parse:${finished.id}`,
      },
    ]);
    expect((await uploadRow(id))?.state).toBe("kept");
    expect((await uploadRow(id))?.record_id).toBe(finished.id);
    const kept = readFileSync(join(root, `brains/${a.id}/up/${id}`));
    expect(kept.equals(file)).toBe(true);
    expect(readdirSync(join(root, ".parts"))).not.toContain(String(row?.r2_upload_id));

    // a second finish answers as the first did
    const second = await req(me, "POST", `${a.slug}/uploads/${id}/finish`);
    expect(second.status).toBe(201);
    expect(second.json).toEqual(done.json);
    // and a part after the end is refused
    expect((await sendPart(a.slug, id, 1, file)).status).toBe(409);
  });

  it("finish with a part missing: 409 parts_missing and nothing kept", async () => {
    const file = content(17 * MIB, 2);
    const batch = randomUUID();
    const upload = uploadStartReply.parse((await start(a.slug, batch, file)).json);
    if (!("upload" in upload)) throw new Error("not started");
    const id = upload.upload.id;
    expect(upload.upload.parts).toBe(3);
    await sendPart(a.slug, id, 2, file);
    const r = await req(me, "POST", `${a.slug}/uploads/${id}/finish`);
    expect(r.status).toBe(409);
    expect(partsMissing.parse(r.json).missing).toEqual([1, 3]);
    expect((await uploadRow(id))?.state).toBe("sending");
    await sendPart(a.slug, id, 1, file);
    await sendPart(a.slug, id, 3, file);
    expect((await req(me, "POST", `${a.slug}/uploads/${id}/finish`)).status).toBe(201);
  });

  it("archive mid-upload (S2.3): the parts sent are thrown away at once, the upload ends aborted, finish is refused", async () => {
    const c = await brain();
    const file = content(17 * MIB, 3);
    const upload = uploadStartReply.parse((await start(c.slug, randomUUID(), file)).json);
    if (!("upload" in upload)) throw new Error("not started");
    const id = upload.upload.id;
    await sendPart(c.slug, id, 1, file);
    await sendPart(c.slug, id, 2, file);
    const r2 = String((await uploadRow(id))?.r2_upload_id);
    expect(existsSync(join(root, ".parts", r2))).toBe(true);
    expect((await req(me, "POST", `${c.slug}/archive`)).status).toBe(200);
    expect(existsSync(join(root, ".parts", r2))).toBe(false);
    expect((await uploadRow(id))?.state).toBe("aborted");
    await sendPart(c.slug, id, 3, file);
    const r = await req(me, "POST", `${c.slug}/uploads/${id}/finish`);
    expect(r.status).toBe(409);
    expect(r.json.error).toBe("brain_archived");
    expect(existsSync(join(root, ".parts", r2))).toBe(false);
  });

  it("refuses a part by its Content-Length before a byte is read", async () => {
    const file = content(17 * MIB, 3);
    const upload = uploadStartReply.parse((await start(a.slug, randomUUID(), file)).json);
    if (!("upload" in upload)) throw new Error("not started");
    const id = upload.upload.id;
    const put = (n: number, bytes: Uint8Array, length = true) =>
      req(me, "PUT", `${a.slug}/uploads/${id}/parts/${n}`, { body: bytes, length });
    expect((await put(1, file.subarray(0, PART), false)).status).toBe(411);
    expect((await put(1, file.subarray(0, PART + 1))).status).toBe(413);
    expect((await put(1, file.subarray(0, PART - 1))).status).toBe(400);
    expect((await put(3, file.subarray(0, MIB / 2))).status).toBe(400); // the last is 1 MiB
    expect((await put(3, file.subarray(0, 2 * MIB))).status).toBe(413);
    expect((await put(3, file.subarray(0, 1 * MIB + 1))).status).toBe(413);
    expect((await put(4, file.subarray(0, PART))).status).toBe(400);
    expect((await put(0, file.subarray(0, PART))).status).toBe(400);
    expect((await put(1, file.subarray(0, PART), true)).status).toBe(200);
    // a body that ends short of its Content-Length: nothing is written
    const short = await me.app.request(`${ORIGIN}/api/brains/${a.slug}/uploads/${id}/parts/2`, {
      method: "PUT",
      headers: { "sec-fetch-site": "same-origin", "content-length": String(PART) },
      body: file.subarray(0, PART - 5),
    });
    expect(short.status).toBe(400);
    const done = uploadGetReply.parse((await req(me, "GET", `${a.slug}/uploads/${id}`)).json);
    expect(done.upload.done).toEqual([1]);
    await req(me, "POST", `${a.slug}/uploads/${id}/abort`);
  });

  it("start: refusals in order, never_load writes a refused line, 0 bytes and too large", async () => {
    const x = await brain();
    const batch = randomUUID();
    const file = content(9 * MIB, 4);
    expect((await start(x.slug, batch, file, { bytes: 3 * 1024 * MIB })).status).toBe(413);
    expect((await start(x.slug, batch, file, { bytes: 0 })).status).toBe(400);
    expect((await start(x.slug, batch, file, { name: "bo\u0001zuk" })).status).toBe(400);
    expect((await start(x.slug, batch, file, { path: "a/../b" })).status).toBe(400);
    expect((await start(x.slug, batch, file, { sha256: "ABC" })).status).toBe(400);
    const nb = await start(x.slug, batch, file, { path: "Örnek/exam" });
    expect([nb.status, apiError.parse(nb.json).error]).toEqual([400, "never_load"]);
    const lines = await asOwner<{ state: string; reason: string | null }>(
      "select state, reason from upload where brain_id = $1",
      [x.id],
      true,
    );
    expect(lines).toEqual([{ state: "refused", reason: "never_load" }]);
    const old = await brain("archived");
    expect((await start(old.slug, randomUUID(), file)).status).toBe(409);
    expect((await start("yok-boyle", batch, file)).status).toBe(404);
    expect((await req(nobody, "POST", `${x.slug}/uploads`, { json: {} })).status).toBe(401);
    expect(readdirSync(join(root, ".parts")).length).toBeGreaterThanOrEqual(0);
  });

  it("seen at start: a record with that computed hash is there", async () => {
    const x = await brain();
    const file = content(9 * MIB, 5);
    const rec = await asOwner<{ id: string }>(
      `insert into record (brain_id, kind, origin, title, bytes, sha256, storage_key, sensitivity, state)
       values ($1, 'file', 'upload', 'Örnek var', $2, $3, $4, 3, 'parsed') returning id`,
      [x.id, file.length, sha(file), `brains/${x.id}/raw/${sha(file)}`],
      true,
    );
    const r = await start(x.slug, randomUUID(), file);
    expect(r.status).toBe(200);
    expect(uploadStartReply.parse(r.json)).toEqual({ skipped: "seen", record_id: rec[0]?.id });
    const lines = await asOwner<{ state: string; record_id: string }>(
      "select state, record_id from upload where brain_id = $1",
      [x.id],
      true,
    );
    expect(lines).toEqual([{ state: "seen", record_id: rec[0]?.id }]);
  });

  it("seen at finish: the same file arrived meanwhile, so the parts are thrown away", async () => {
    const x = await brain();
    const file = content(9 * MIB, 6);
    const upload = uploadStartReply.parse((await start(x.slug, randomUUID(), file)).json);
    if (!("upload" in upload)) throw new Error("not started");
    const id = upload.upload.id;
    await sendPart(x.slug, id, 1, file);
    await sendPart(x.slug, id, 2, file);
    const rec = await asOwner<{ id: string }>(
      `insert into record (brain_id, kind, origin, title, bytes, sha256, storage_key, sensitivity, state)
       values ($1, 'file', 'upload', 'Örnek aynı', $2, $3, $4, 3, 'parsed') returning id`,
      [x.id, file.length, sha(file), `brains/${x.id}/raw/${sha(file)}`],
      true,
    );
    const r = await req(me, "POST", `${x.slug}/uploads/${id}/finish`);
    expect(r.status).toBe(200);
    expect(uploadFinishReply.parse(r.json)).toEqual({ skipped: "seen", record_id: rec[0]?.id });
    expect((await uploadRow(id))?.state).toBe("seen");
    expect(existsSync(join(root, `brains/${x.id}/up/${id}`))).toBe(false);
    expect(readdirSync(join(root, ".parts"))).not.toContain(
      String((await uploadRow(id))?.r2_upload_id),
    );
  });

  // SW3 review 2, finding 7: only a hash the server or the record service checked makes a file "seen". A parts
  // upload's claim never makes another file be skipped, so no file is ever lost.
  const sendOne = async (slug: string, batch: string, text: string, name: string) => {
    const form = new FormData();
    form.set("file", new File([text], name));
    form.set("batch_id", batch);
    form.set("path", "");
    form.set("last_modified", String(Date.UTC(2026, 10, 3, 9, 0, 0)));
    const packed = new Response(form);
    const body = new Uint8Array(await packed.arrayBuffer());
    return req(me, "POST", `${slug}/files`, {
      body,
      headers: { "content-type": packed.headers.get("content-type") ?? "" },
    });
  };
  const finishParts = async (slug: string, id: string, file: Buffer) => {
    await sendPart(slug, id, 1, file);
    await sendPart(slug, id, 2, file);
    return req(me, "POST", `${slug}/uploads/${id}/finish`);
  };
  const lines = async (slug: string, batch: string, filter = "") =>
    filesReply.parse(
      (
        await req(
          me,
          "GET",
          `${slug}/files?batch=${batch}&limit=50${filter && `&filter=${filter}`}`,
        )
      ).json,
    ).files;

  it("a false claim on a received file never drops the real file with that hash; its hash_mismatch leaves it alone", async () => {
    const x = await brain();
    const real = "Örnek gerçek dosya: bu içerik başka bir dosyanın iddiasında geçiyor.";
    const batch = randomUUID();
    const liar = content(9 * MIB, 10);
    const claimed = uploadStartReply.parse(
      (
        await start(x.slug, batch, liar, {
          name: "yalan.bin",
          sha256: sha(real),
        })
      ).json,
    );
    if (!("upload" in claimed)) throw new Error("not started");
    expect((await finishParts(x.slug, claimed.upload.id, liar)).status).toBe(201);
    const liarRecord = String((await uploadRow(claimed.upload.id))?.record_id);

    // (1) The claim is unchecked: the preflight does not call the real file seen, and the server keeps it.
    const asked = seenReply.parse(
      (
        await req(me, "POST", `${x.slug}/files/seen`, {
          json: { sha256: [sha(real)] },
        })
      ).json,
    );
    expect(asked.seen).toEqual([]);
    const sent = await sendOne(x.slug, batch, real, "gercek.txt");
    expect(sent.status).toBe(201);
    const kept = sent.json as { id: string; state: string };
    expect(kept.state).toBe("received");
    const tasks = await asOwner<{ dedupe: string }>(
      "select dedupe from task where brain_id = $1 and dedupe = $2",
      [x.id, `parse:${kept.id}`],
      true,
    );
    expect(tasks).toHaveLength(1);
    const before = await asOwner<Record<string, unknown>>(
      "select state, sha256, storage_key, removed_at from record where id = $1",
      [kept.id],
      true,
    );
    expect(before[0]).toMatchObject({
      state: "received",
      sha256: sha(real),
      removed_at: null,
    });

    // (2) The record service finds the claim false, as runner.py does: hash_mismatch, its bytes dropped.
    await asOwner(
      `update record set state = 'failed', storage_key = null,
              meta = meta || jsonb_build_object('reason', 'hash_mismatch')
        where id = $1`,
      [liarRecord],
      true,
    );
    const after = await asOwner<Record<string, unknown>>(
      "select state, sha256, storage_key, removed_at from record where id = $1",
      [kept.id],
      true,
    );
    expect(after[0]).toEqual(before[0]);
    const problems = await lines(x.slug, batch, "problems");
    expect(problems.map((l) => l.id)).toEqual([liarRecord]);
  });

  it("a second true copy sent in parts while the first is unread is kept, then counted under Tekrar, not Okunamayan", async () => {
    // (3) The first copy has no checked hash yet, so the second is kept; the record service ends it
    // skipped, reason duplicate (`_end_duplicate`), and the review counts that as a repeat.
    const x = await brain();
    const file = content(9 * MIB, 8);
    const first = uploadStartReply.parse((await start(x.slug, randomUUID(), file)).json);
    if (!("upload" in first)) throw new Error("not started");
    expect((await finishParts(x.slug, first.upload.id, file)).status).toBe(201);
    const firstRecord = String((await uploadRow(first.upload.id))?.record_id);
    const asked = seenReply.parse(
      (
        await req(me, "POST", `${x.slug}/files/seen`, {
          json: { sha256: [sha(file)] },
        })
      ).json,
    );
    expect(asked.seen).toEqual([]);

    const batch = randomUUID();
    const fresh = content(9 * MIB, 9);
    const other = uploadStartReply.parse(
      (await start(x.slug, batch, fresh, { name: "yeni.bin" })).json,
    );
    expect("upload" in other).toBe(true);
    const again = uploadStartReply.parse(
      (await start(x.slug, batch, file, { name: "kopya.bin" })).json,
    );
    if (!("upload" in again)) throw new Error("the second copy was not kept");
    expect((await finishParts(x.slug, again.upload.id, file)).status).toBe(201);
    const copyRecord = String((await uploadRow(again.upload.id))?.record_id);

    // The record service reads the first copy, then finds the second's content is already in the Brain.
    await asOwner(
      "update record set state = 'read', sha256 = $2 where id = $1",
      [firstRecord, sha(file)],
      true,
    );
    await asOwner(
      `update record set state = 'skipped',
              meta = meta || jsonb_build_object('reason', 'duplicate', 'duplicate_of', $2::text)
        where id = $1`,
      [copyRecord, firstRecord],
      true,
    );

    const read = batchRead.parse((await req(me, "GET", `${x.slug}/batches/${batch}`)).json);
    expect(read.counts["upload:seen"]).toBe(1);
    expect(read.counts["file:skipped"] ?? 0).toBe(0);
    expect(Object.keys(read.counts).filter((k) => k.startsWith("upload:refused:"))).toEqual([]);
    expect(await lines(x.slug, batch, "problems")).toEqual([]);
    const all = await lines(x.slug, batch);
    expect(all.find((l) => l.id === copyRecord)?.reason).toBe("duplicate");
  });

  it("abort twice: 200 both times, the parts are gone, a closed upload takes no part", async () => {
    const x = await brain();
    const file = content(9 * MIB, 7);
    const upload = uploadStartReply.parse((await start(x.slug, randomUUID(), file)).json);
    if (!("upload" in upload)) throw new Error("not started");
    const id = upload.upload.id;
    await sendPart(x.slug, id, 1, file);
    const first = await req(me, "POST", `${x.slug}/uploads/${id}/abort`);
    expect(first.status).toBe(200);
    expect(uploadGetReply.parse(first.json).upload.state).toBe("aborted");
    expect((await req(me, "POST", `${x.slug}/uploads/${id}/abort`)).status).toBe(200);
    expect((await uploadRow(id))?.ended_at).not.toBeNull();
    expect((await sendPart(x.slug, id, 2, file)).status).toBe(409);
    expect((await req(me, "POST", `${x.slug}/uploads/${id}/finish`)).status).toBe(409);
  });

  it("an archived Brain takes no part and no finish, but still lets an upload be aborted", async () => {
    const x = await brain();
    const file = content(9 * MIB, 11);
    const upload = uploadStartReply.parse((await start(x.slug, randomUUID(), file)).json);
    if (!("upload" in upload)) throw new Error("not started");
    const id = upload.upload.id;
    expect((await sendPart(x.slug, id, 1, file)).status).toBe(200);
    expect((await sendPart(x.slug, id, 2, file)).status).toBe(200);
    await asOwner("update brain set life = 'archived' where id = $1", [x.id]);
    const late = await sendPart(x.slug, id, 2, file);
    expect([late.status, apiError.parse(late.json).error]).toEqual([409, "brain_archived"]);
    const done = await req(me, "POST", `${x.slug}/uploads/${id}/finish`);
    expect([done.status, apiError.parse(done.json).error]).toEqual([409, "brain_archived"]);
    const records = await asOwner<{ n: string }>(
      "select count(*)::text as n from record where brain_id = $1",
      [x.id],
      true,
    );
    const tasks = await asOwner<{ n: string }>(
      "select count(*)::text as n from task where brain_id = $1 and kind <> 'upload'",
      [x.id],
      true,
    );
    expect([records[0]?.n, tasks[0]?.n, (await uploadRow(id))?.state]).toEqual([
      "0",
      "0",
      "sending",
    ]);
    expect((await req(me, "POST", `${x.slug}/uploads/${id}/abort`)).status).toBe(200);
  });

  it("a name with NUL or a slash is a 400, never a 500, and a folder in a name is not a way round never-load", async () => {
    const x = await brain();
    const file = content(9 * MIB, 12);
    const batch = randomUUID();
    expect((await start(x.slug, batch, file, { name: "a\u0000b.bin" })).status).toBe(400);
    expect((await start(x.slug, batch, file, { name: "Örnek/exam/x.pdf", path: "" })).status).toBe(
      400,
    );
    expect((await start(x.slug, batch, file, { name: "a\\b.pdf", path: "" })).status).toBe(400);
    const lines = await asOwner<{ n: string }>(
      "select count(*)::text as n from upload where brain_id = $1",
      [x.id],
      true,
    );
    expect(lines[0]?.n).toBe("0");
  });

  it("a part whose body is short or long is 400 by its kind, and keeps nothing", async () => {
    const x = await brain();
    const file = content(9 * MIB, 13);
    const upload = uploadStartReply.parse((await start(x.slug, randomUUID(), file)).json);
    if (!("upload" in upload)) throw new Error("not started");
    const id = upload.upload.id;
    // The header says the right length; the body is a different one.
    const short = await req(me, "PUT", `${x.slug}/uploads/${id}/parts/2`, {
      body: file.subarray(0, MIB - 10),
      length: false,
      headers: { "content-length": String(MIB) },
    }).catch((e: unknown) => ({ status: 500, error: String(e) }));
    expect(short.status).toBe(400);
    const got = uploadGetReply.parse((await req(me, "GET", `${x.slug}/uploads/${id}`)).json);
    expect(got.upload.done).toEqual([]);
    await req(me, "POST", `${x.slug}/uploads/${id}/abort`);
  });

  it("seen lines of a drop show the dropped file, with their own id and no old reason", async () => {
    const x = await brain();
    const batch = randomUUID();
    const file = content(9 * MIB, 14);
    const rec = await asOwner<{ id: string }>(
      `insert into record (brain_id, kind, origin, title, bytes, sha256, storage_key, sensitivity, state, meta)
       values ($1, 'file', 'upload', 'Örnek eski ad', $2, $3, $4, 3, 'parsed', '{"reason":"unreadable"}') returning id`,
      [x.id, file.length, sha(file), `brains/${x.id}/raw/${sha(file)}`],
      true,
    );
    expect((await start(x.slug, batch, file, { name: "yeni-ad-1.bin" })).status).toBe(200);
    expect((await start(x.slug, batch, file, { name: "yeni-ad-2.bin" })).status).toBe(200);
    const all = filesReply.parse((await req(me, "GET", `${x.slug}/files?batch=${batch}`)).json);
    expect(all.files.map((f) => f.name)).toEqual(["yeni-ad-1.bin", "yeni-ad-2.bin"]);
    expect(new Set(all.files.map((f) => f.id)).size).toBe(2);
    expect(all.files.map((f) => f.id)).not.toContain(rec[0]?.id);
    expect(all.files.every((f) => f.reason === "seen" && !f.needs_you)).toBe(true);
    const problems = filesReply.parse(
      (await req(me, "GET", `${x.slug}/files?batch=${batch}&filter=problems`)).json,
    );
    expect(problems.files).toEqual([]);
  });

  it("another Brain's upload id answers 404 on every call", async () => {
    const file = content(9 * MIB, 8);
    const upload = uploadStartReply.parse((await start(a.slug, randomUUID(), file)).json);
    if (!("upload" in upload)) throw new Error("not started");
    const id = upload.upload.id;
    expect((await req(me, "GET", `${b.slug}/uploads/${id}`)).status).toBe(404);
    expect((await sendPart(b.slug, id, 1, file)).status).toBe(404);
    expect((await req(me, "POST", `${b.slug}/uploads/${id}/finish`)).status).toBe(404);
    expect((await req(me, "POST", `${b.slug}/uploads/${id}/abort`)).status).toBe(404);
    expect((await req(me, "GET", `${a.slug}/uploads/not-an-id`)).status).toBe(404);
    expect((await req(nobody, "GET", `${a.slug}/uploads/${id}`)).status).toBe(401);
    await req(me, "POST", `${a.slug}/uploads/${id}/abort`);
  });
});

describe("GET files, with uploads", () => {
  it("pages across three pages, oldest first, and filters problems and waiting", async () => {
    const x = await brain();
    const batch = randomUUID();
    const sendOne = async (name: string, text: string, path = "") => {
      const form = new FormData();
      form.set("file", new File([text], name));
      form.set("batch_id", batch);
      form.set("path", path);
      form.set("last_modified", "1700000000000");
      const packed = new Response(form);
      const bytes = new Uint8Array(await packed.arrayBuffer());
      return me.app.request(`${ORIGIN}/api/brains/${x.slug}/files`, {
        method: "POST",
        headers: {
          "sec-fetch-site": "same-origin",
          "content-type": packed.headers.get("content-type") ?? "",
          "content-length": String(bytes.length),
        },
        body: bytes,
      });
    };
    for (let i = 0; i < 6; i++) expect((await sendOne(`d${i}.txt`, `Örnek ${i}`)).status).toBe(201);
    expect((await sendOne("yasak.txt", "Örnek yasak", "exam")).status).toBe(400);
    const big = content(9 * MIB, 9);
    const pending = uploadStartReply.parse(
      (await start(x.slug, batch, big, { name: "d7.bin" })).json,
    );
    if (!("upload" in pending)) throw new Error("not started");

    const names: string[] = [];
    let after: string | undefined;
    let pages = 0;
    do {
      const query = `batch=${batch}&limit=3${after ? `&after=${after}` : ""}`;
      const page = filesReply.parse((await req(me, "GET", `${x.slug}/files?${query}`)).json);
      names.push(...page.files.map((f) => f.name));
      after = page.next;
      pages++;
    } while (after && pages < 5);
    expect(pages).toBe(3);
    expect(names).toEqual([
      "d0.txt",
      "d1.txt",
      "d2.txt",
      "d3.txt",
      "d4.txt",
      "d5.txt",
      "yasak.txt",
      "d7.bin",
    ]);

    const all = filesReply.parse((await req(me, "GET", `${x.slug}/files?batch=${batch}`)).json);
    const line = (n: string) => all.files.find((f) => f.name === n);
    expect(line("d0.txt")).toMatchObject({
      state: "received",
      bytes: Buffer.byteLength("Örnek 0"),
    });
    expect(line("d0.txt")?.upload_id).toBeDefined();
    expect(line("yasak.txt")).toMatchObject({ state: "skipped", reason: "never_load" });
    expect(line("d7.bin")).toMatchObject({
      state: "received",
      bytes: big.length,
      upload_id: pending.upload.id,
    });

    // a record's own reason that is not a code is shown as "other"; a code stays
    const d1 = line("d1.txt");
    const d2 = line("d2.txt");
    await asOwner(
      "update record set state = 'failed', meta = meta || '{\"reason\":\"damaged\"}' where id = $1",
      [d1?.id],
      true,
    );
    await asOwner(
      'update record set meta = meta || \'{"reason":"kırık, sözcüklerle"}\' where id = $1',
      [d2?.id],
      true,
    );
    await asOwner(
      "insert into queue_item (brain_id, kind, title, record_id) values ($1, 'sort', 'Örnek hangi Brain?', $2)",
      [x.id, line("d3.txt")?.id],
      true,
    );
    const problems = filesReply.parse(
      (await req(me, "GET", `${x.slug}/files?batch=${batch}&filter=problems`)).json,
    );
    expect(problems.files.map((f) => [f.name, f.reason])).toEqual([
      ["d1.txt", "damaged"],
      ["d2.txt", "other"],
      ["yasak.txt", "never_load"],
    ]);
    const waiting = filesReply.parse(
      (await req(me, "GET", `${x.slug}/files?batch=${batch}&filter=waiting`)).json,
    );
    expect(waiting.files.map((f) => f.name)).toEqual(["d3.txt"]);
    expect((await req(me, "GET", `${x.slug}/files?batch=${batch}&after=zzzz`)).status).toBe(400);
    expect((await req(me, "GET", `${x.slug}/files?batch=${batch}&limit=501`)).status).toBe(400);
    await req(me, "POST", `${x.slug}/uploads/${pending.upload.id}/abort`);
  });

  it("a drop made before uploads were written reads its records, with the same cursor", async () => {
    const x = await brain();
    const batch = randomUUID();
    for (let i = 0; i < 4; i++) {
      await asOwner(
        `insert into record (brain_id, kind, origin, title, bytes, sha256, storage_key, sensitivity, state, batch_id)
         values ($1, 'file', 'upload', $2, 5, $3, $4, 3, 'received', $5)`,
        [x.id, `eski${i}.txt`, sha(`eski ${i}`), `brains/${x.id}/raw/${sha(`eski ${i}`)}`, batch],
        true,
      );
    }
    const first = filesReply.parse(
      (await req(me, "GET", `${x.slug}/files?batch=${batch}&limit=3`)).json,
    );
    expect(first.files).toHaveLength(3);
    expect(first.next).toBeDefined();
    const second = filesReply.parse(
      (await req(me, "GET", `${x.slug}/files?batch=${batch}&limit=3&after=${first.next}`)).json,
    );
    expect(second.files).toHaveLength(1);
    expect(second.next).toBeUndefined();
    expect(first.files[0]?.upload_id).toBeUndefined();
  });
});
