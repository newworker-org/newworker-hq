// D-F2: GET files/:id/raw against a real database, as hq_access, with a store that counts what it was asked for.

import { randomUUID } from "node:crypto";
import { newBrainReply, RAW_INLINE_MIMES, RAW_MIMES } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FileStore } from "../../src/platform/types.js";
import { devSettings, noFiles } from "../support/platform.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

const email = `${unique("founder")}@example.com`;
const CHUNK = 64 * 1024;
const CHUNKS = 8;

/** A store of kept objects whose body is pulled one chunk at a time, so a test can see it is not read whole. */
const kept = new Map<string, { chunks: number }>();
let pulls = 0;
let opened: string[] = [];
const store: FileStore = {
  ...noFiles,
  open: async (key) => {
    opened.push(key);
    const o = kept.get(key);
    if (o === undefined) return null;
    let n = 0;
    return {
      body: new ReadableStream<Uint8Array>(
        {
          pull(controller) {
            pulls += 1;
            if (n >= o.chunks) return controller.close();
            n += 1;
            controller.enqueue(new Uint8Array(CHUNK).fill(65));
          },
        },
        { highWaterMark: 0 },
      ),
    };
  },
};

let h: ReturnType<typeof harness>;
beforeAll(async () => {
  h = harness(devSettings(email), { files: store });
  await addPerson(h.data, { email, name: "Örnek Kurucu" });
});
afterAll(() => h.end());

async function made() {
  const reply = await h.call("/api/brains", {
    method: "POST",
    body: { name: `Örnek Dosya ${unique("x")}`, kind: "company", state: "customer" },
  });
  expect(reply.status).toBe(201);
  return newBrainReply.parse(reply.json).brain;
}

async function file(
  brainId: string,
  o: {
    mime?: string | null;
    title?: string;
    origin?: string;
    kind?: string;
    removed?: boolean;
    level?: number;
    stored?: boolean;
  } = {},
) {
  const key = `brains/${brainId}/raw/${unique("k")}`;
  if (o.stored !== false) kept.set(key, { chunks: CHUNKS });
  const rows = await asOwner<{ id: string }>(
    `with r as (
       insert into record (brain_id, kind, origin, title, mime, bytes, storage_key, sensitivity, state, removed_at, removed_by)
       values ($1, $2, $3, $4, $5, $6, $7, $8, 'read', case when $9::boolean then now() end,
               case when $9::boolean then $10::uuid end)
       returning id),
     c as (
       insert into change_set (id, brain_id, kind, record_id, state)
       select $10::uuid, $1, 'remove_file', id, 'applied' from r where $9::boolean)
     select id::text from r`,
    [
      brainId,
      o.kind ?? "file",
      o.origin ?? "upload",
      o.title ?? "Örnek Teklif.pdf",
      o.mime === undefined ? "application/pdf" : o.mime,
      CHUNK * CHUNKS,
      o.stored === false ? null : key,
      o.level ?? 3,
      o.removed ?? false,
      randomUUID(),
    ],
    true,
  );
  return rows[0]?.id ?? "";
}

const raw = (slug: string, id: string, headers: Record<string, string> = {}) =>
  h.call(`/api/brains/${slug}/files/${id}/raw`, { headers });

describe("GET files/:id/raw", () => {
  it("serves a PDF inline with every header of the contract", async () => {
    const b = await made();
    const id = await file(b.id, { title: "Örnek Teklif (özel) 'x'.pdf" });
    const r = await raw(b.slug, id);
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("application/pdf");
    expect(r.headers.get("content-length")).toBe(String(CHUNK * CHUNKS));
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(r.headers.get("content-security-policy")).toBe("sandbox");
    expect(r.headers.get("cache-control")).toBe("private, no-store");
    expect(r.headers.get("referrer-policy")).toBe("no-referrer");
    expect(r.headers.get("content-disposition")).toBe(
      "inline; filename*=UTF-8''%C3%96rnek%20Teklif%20%28%C3%B6zel%29%20%27x%27.pdf",
    );
    expect(r.text.length).toBe(CHUNK * CHUNKS);
  });

  it("is inline for exactly RAW_INLINE_MIMES and an attachment for every other served type", async () => {
    const b = await made();
    for (const mime of RAW_MIMES) {
      const id = await file(b.id, { mime, title: "Örnek.bin" });
      const r = await raw(b.slug, id);
      expect(r.status, mime).toBe(200);
      expect(r.headers.get("content-type"), mime).toBe(mime);
      const want = (RAW_INLINE_MIMES as readonly string[]).includes(mime) ? "inline" : "attachment";
      expect(r.headers.get("content-disposition")?.startsWith(`${want};`), mime).toBe(true);
    }
  });

  it("streams: the body is pulled as it is read, not before", async () => {
    const b = await made();
    const id = await file(b.id);
    pulls = 0;
    const response = await h.app.request(
      `http://hq.example.com/api/brains/${b.slug}/files/${id}/raw`,
    );
    expect(response.status).toBe(200);
    const reader = (response.body as ReadableStream<Uint8Array>).getReader();
    await reader.read();
    // One chunk read: the store has not been drained into memory.
    expect(pulls).toBeLessThan(CHUNKS);
    await reader.cancel();
  });

  it("answers 415 for a type off the list, or none", async () => {
    const b = await made();
    const html = await file(b.id, { mime: "text/html" });
    const none = await file(b.id, { mime: null });
    for (const id of [html, none]) {
      const r = await raw(b.slug, id);
      expect(r.status).toBe(415);
      expect(r.json).toEqual({ error: "unsupported_type" });
    }
  });

  it("answers 404 for removed, not a file, another Brain, no stored copy, a missing object, a bad id", async () => {
    const b = await made();
    const other = await made();
    const removed = await file(b.id, { removed: true });
    const page = await file(b.id, { origin: "crawl", kind: "web" });
    const typed = await file(b.id, { origin: "typed", kind: "note" });
    const unstored = await file(b.id, { stored: false });
    const gone = await file(b.id);
    kept.delete(
      (
        await asOwner<{ k: string }>(
          "select storage_key as k from record where id = $1",
          [gone],
          true,
        )
      )[0]?.k ?? "",
    );
    const mine = await file(b.id);
    for (const id of [removed, page, typed, unstored, gone]) {
      expect((await raw(b.slug, id)).status, id).toBe(404);
    }
    // Another Brain's file through this Brain's path, and an unknown Brain.
    expect((await raw(other.slug, mine)).status).toBe(404);
    expect((await raw("ornek-yok", mine)).status).toBe(404);
    expect((await raw(b.slug, "not-an-id")).status).toBe(404);
    expect((await raw(b.slug, mine)).status).toBe(200);
  });

  it("opens an import and a share_link file too", async () => {
    const b = await made();
    for (const origin of ["import", "share_link"]) {
      const id = await file(b.id, { origin });
      expect((await raw(b.slug, id)).status, origin).toBe(200);
    }
  });

  it("does not open the store for a file it refuses", async () => {
    const b = await made();
    const id = await file(b.id, { mime: "text/html" });
    opened = [];
    expect((await raw(b.slug, id)).status).toBe(415);
    expect(opened).toEqual([]);
  });

  it("is open to a customer on a file their record read opens, and 404 on one only we see", async () => {
    const b = await made();
    const open = await file(b.id);
    const ours = await file(b.id);
    await asOwner(
      `insert into claim (brain_id, kind, section_code, short, body, origin, state, record_id)
       values ($1, 'fact', 'H', 'Örnek kısa', 'Örnek cümle.', 'hand', 'live', $2)`,
      [b.id, ours],
      true,
    );
    const as = { "x-hq-view": "owner" };
    const r = await raw(b.slug, open, as);
    expect(r.status).toBe(200);
    expect(r.headers.get("content-disposition")?.startsWith("inline;")).toBe(true);
    expect((await raw(b.slug, ours, as)).status).toBe(404);
    expect((await raw(b.slug, ours)).status).toBe(200);
    // The other new calls stay closed to them.
    expect(
      (
        await h.call(`/api/brains/${b.slug}/files/${open}/move`, {
          method: "POST",
          body: {},
          headers: as,
        })
      ).status,
    ).toBe(403);
  });
});
