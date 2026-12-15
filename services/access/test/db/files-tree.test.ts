// Dosyalar, the tree read (contract line D-F1, with D-F6 health and D-F8 read_level). Against the real database.
// Örnek data only. file_total is empty until task S10 writes it, so the tests write its rows as the owner.

import { filesTreeReply } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { devSettings } from "../support/platform.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

const owner = <R extends Record<string, unknown> = Record<string, unknown>>(
  sql: string,
  values: unknown[] = [],
) => asOwner<R>(sql, values, true);

const founder = `${unique("kurucu")}@example.com`;
const guest = `${unique("misafir")}@example.com`;
let h: ReturnType<typeof harness>;
let hg: ReturnType<typeof harness>;
let who: { id: string };
let brain: { id: string; slug: string };
let other: { id: string; slug: string };

async function newBrain() {
  const slug = unique("ornek-dosya");
  const rows = await owner<{ id: string }>(
    "insert into brain (kind, slug, name, state) values ('company', $1, 'Örnek Dosya A.Ş.', 'target') returning id::text",
    [slug],
  );
  return { id: rows[0]?.id ?? "", slug };
}

async function file(
  b: { id: string },
  o: {
    title: string;
    path?: string | null;
    state?: string;
    bytes?: number;
    level?: number;
    origin?: string;
    removed?: boolean;
    by?: string | null;
    at?: string;
    docDate?: string | null;
    passages?: number;
    pii?: boolean;
  },
) {
  const state = o.state ?? "read";
  const rows = await owner<{ id: string }>(
    `insert into record (brain_id, kind, origin, title, path, mime, bytes, sensitivity, state, created_by,
                         fetched_at, sorted_by, doc_date)
     values ($1, 'file', $2, $3, $4, 'application/pdf', $5, $6, $7, $8, coalesce($9::timestamptz, now()), 'hand', $10)
     returning id::text`,
    [
      b.id,
      o.origin ?? "upload",
      o.title,
      o.path ?? null,
      o.bytes ?? 100,
      o.level ?? 2,
      state,
      o.by ?? null,
      o.at ?? null,
      o.docDate === undefined ? "2026-01-01" : o.docDate,
    ],
  );
  const id = rows[0]?.id ?? "";
  for (let i = 0; i < (o.passages ?? (state === "read" || state === "parsed" ? 1 : 0)); i++) {
    await owner(
      `insert into passage (brain_id, record_id, page, body, sensitivity, pii)
       values ($1, $2, $3, 'Örnek metin', $4, $5::jsonb)`,
      [
        b.id,
        id,
        i + 1,
        o.level ?? 2,
        o.pii && i === 0 ? JSON.stringify([{ kind: "phone", start: 0, end: 3 }]) : null,
      ],
    );
  }
  if (o.removed) {
    await owner(
      `with s as (insert into change_set (brain_id, kind, record_id, state) values ($1, 'remove_file', $2, 'applied') returning id)
       update record set removed_at = now(), removed_by = (select id from s) where id = $2`,
      [b.id, id],
    );
  }
  return id;
}

async function claim(b: { id: string }, recordId: string, kind = "fact", state = "live") {
  await owner(
    `insert into claim (brain_id, kind, section_code, short, body, origin, state, record_id)
     values ($1, $2, 'B', 'Örnek kısa', 'Örnek cümle.', 'hand', $3, $4)`,
    [b.id, kind, state, recordId],
  );
}

async function total(
  b: { id: string },
  path: string,
  files: number,
  extra: Record<string, number> = {},
) {
  await owner(
    `insert into file_total (brain_id, path, files, bytes, listed, searchable, reading, read, faults)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      b.id,
      path,
      files,
      extra.bytes ?? files * 100,
      extra.listed ?? 0,
      extra.searchable ?? 0,
      extra.reading ?? 0,
      extra.read ?? files,
      extra.faults ?? 0,
    ],
  );
}

const tree = async (query = "", b = brain, which = h) => {
  const r = await which.call(`/api/brains/${b.slug}/files/tree${query}`);
  return r;
};
const names = (json: unknown) => filesTreeReply.parse(json).files.map((f) => f.name);

beforeAll(async () => {
  h = harness(devSettings(founder));
  const p = await addPerson(h.data, { email: founder, name: "Örnek Kurucu", role: "founder" });
  who = { id: p.id };
  hg = harness(devSettings(guest));
  await addPerson(hg.data, { email: guest, name: "Örnek Misafir", role: "guest" });
  brain = await newBrain();
  other = await newBrain();
});
afterAll(async () => {
  await h.end();
  await hg.end();
});

describe("GET files/tree", () => {
  it("answers the folder, its subfolders and its files, with the line's fields", async () => {
    const b = await newBrain();
    const id = await file(b, { title: "Örnek teklif.pdf", path: null, by: who.id, passages: 2 });
    await claim(b, id);
    const t = await owner<{ id: string }>(
      "insert into thing (brain_id, name, section_code) values ($1, 'Örnek şey', 'B') returning id::text",
      [b.id],
    );
    await owner(
      `insert into claim (brain_id, kind, about_id, to_id, relation, section_code, short, body, origin, record_id)
       values ($1, 'relation', $2, $2, 'part_of', 'B', 'Örnek', 'Örnek.', 'hand', $3)`,
      [b.id, t[0]?.id, id],
    );
    await claim(b, id, "fact", "rejected");
    await file(b, { title: "a.pdf", path: "Teklifler" });
    await file(b, { title: "b.pdf", path: "Teklifler/2026" });
    await file(b, { title: "c.pdf", path: "Arşiv" });
    await total(b, "", 4);
    await total(b, "Teklifler", 2);
    await total(b, "Teklifler/2026", 1);
    await total(b, "Arşiv", 1);
    const r = await tree("", b);
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    const body = filesTreeReply.parse(r.json);
    expect(body.folder?.files).toBe(4);
    expect(body.folder?.name).toBe("");
    expect(body.folders.map((f) => f.path)).toEqual(["Arşiv", "Teklifler"]);
    expect(body.folders_more).toBe(false);
    expect(body.files).toHaveLength(1);
    const line = body.files[0];
    expect(line).toMatchObject({
      name: "Örnek teklif.pdf",
      path: "",
      mime: "application/pdf",
      bytes: 100,
      claims: 2,
      links: 1,
      read_level: "read",
      created_by: { id: who.id, name: "Örnek Kurucu" },
      health: [],
    });
    expect(body.next).toBeNull();
    const sub = filesTreeReply.parse((await tree("?path=Teklifler", b)).json);
    expect(sub.folder?.path).toBe("Teklifler");
    expect(sub.folders.map((f) => f.path)).toEqual(["Teklifler/2026"]);
    expect(sub.folders[0]?.name).toBe("2026");
    expect(names(sub)).toEqual(["a.pdf"]);
    const none = filesTreeReply.parse((await tree("?path=Yok", b)).json);
    expect(none.folder).toBeNull();
    expect(none.files).toEqual([]);
  });

  it("pages by a keyed cursor in every sort", async () => {
    const b = await newBrain();
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) {
      const id = await file(b, {
        title: ["çay", "Zeytin", "arı", "Ilık", "ışık"][i] ?? "x",
        bytes: [50, 400, 300, 100, 200][i],
        at: `2026-12-0${i + 1}T10:00:00Z`,
      });
      ids.push(id);
      for (let k = 0; k < [2, 0, 4, 1, 3][i]!; k++) await claim(b, id);
    }
    const walk = async (sort: string) => {
      const out: string[] = [];
      let after = "";
      for (let n = 0; n < 4; n++) {
        const r = await tree(`?sort=${sort}&limit=2${after}`, b);
        expect(r.status).toBe(200);
        const body = filesTreeReply.parse(r.json);
        out.push(...body.files.map((f) => f.name));
        if (!body.next) break;
        after = `&after=${body.next}`;
      }
      return out;
    };
    // Turkish order: a, arı... ç after c; ı before i; Z last.
    expect(await walk("name")).toEqual(["arı", "çay", "Ilık", "ışık", "Zeytin"]);
    expect(await walk("bytes")).toEqual(["Zeytin", "arı", "ışık", "Ilık", "çay"]);
    expect(await walk("added")).toEqual(["ışık", "Ilık", "arı", "Zeytin", "çay"]);
    expect(await walk("facts")).toEqual(["arı", "ışık", "çay", "Ilık", "Zeytin"]);
    const first = filesTreeReply.parse((await tree("?limit=2", b)).json);
    expect(first.next).not.toBeNull();
    expect((await tree("?after=nonsense", b)).status).toBe(400);
    expect((await tree(`?after=${other.id}`, b)).status).toBe(400);
  });

  it("filters: faults, reading, no_facts, read_level and by; and the health marks", async () => {
    const b = await newBrain();
    await file(b, { title: "failed", state: "failed" });
    await file(b, { title: "ocr", state: "needs_ocr" });
    const part = await file(b, { title: "partial", state: "parsed", passages: 1 });
    await owner(
      `insert into record_part (brain_id, record_id, n, page_from, page_to, state)
       values ($1, $2, 0, 7, 8, 'failed'), ($1, $2, 1, 12, 12, 'failed'), ($1, $2, 2, 1, 6, 'parsed')`,
      [b.id, part],
    );
    const readOk = await file(b, { title: "okundu", pii: true });
    await claim(b, readOk);
    await file(b, { title: "bilgisiz", docDate: null });
    const reading = await file(b, { title: "okunuyor", state: "parsed" });
    await owner(
      `insert into task (brain_id, worker, kind, trigger, input, state, root_id)
       values ($1, 'reader', 'research', 'hand', $2::jsonb, 'running', gen_random_uuid())`,
      [b.id, JSON.stringify({ record_id: reading })],
    );
    const ended = await file(b, { title: "bitti", state: "parsed" });
    await owner(
      `insert into task (brain_id, worker, kind, trigger, input, state, root_id)
       values ($1, 'reader', 'research', 'hand', $2::jsonb, 'done', gen_random_uuid())`,
      [b.id, JSON.stringify({ record_id: ended })],
    );
    await file(b, { title: "benim", by: who.id });

    const all = filesTreeReply.parse((await tree("?limit=50", b)).json);
    const by = Object.fromEntries(all.files.map((f) => [f.name, f]));
    expect(by.failed?.read_level).toBe("listed");
    expect(by.failed?.health).toEqual([{ code: "failed" }]);
    expect(by.ocr?.health).toEqual([{ code: "needs_ocr" }]);
    expect(by.partial?.health).toEqual([{ code: "partial", pages: [7, 8, 12] }]);
    expect(by.partial?.read_level).toBe("searchable");
    expect(by.okundu?.health).toEqual([{ code: "pii" }]);
    expect(by.bilgisiz?.health?.map((x) => x.code)).toEqual(["no_facts", "no_date"]);
    expect(by.okunuyor?.read_level).toBe("reading");
    expect(by.bitti?.read_level).toBe("searchable");

    const sorted = async (q: string) => names((await tree(`?${q}`, b)).json).sort();
    expect(await sorted("filter=faults")).toEqual(["failed", "ocr", "partial"]);
    expect(await sorted("filter=reading")).toEqual(["okunuyor"]);
    expect(await sorted("read_level=reading")).toEqual(["okunuyor"]);
    expect(await sorted("filter=no_facts")).toEqual(["benim", "bilgisiz"]);
    expect(await sorted("read_level=listed")).toEqual(["failed", "ocr"]);
    expect(await sorted("read_level=searchable")).toEqual(["bitti", "partial"]);
    expect(await sorted(`by=${who.id}`)).toEqual(["benim"]);
    expect(await sorted("filter=faults&read_level=listed")).toEqual(["failed", "ocr"]);
  });

  it("leaves out removed files, non-files and another Brain's files; hides a level above the asker", async () => {
    const b = await newBrain();
    const o = await newBrain();
    await file(b, { title: "kalan" });
    await file(b, { title: "silinen", removed: true });
    await file(b, { title: "not", origin: "typed" });
    await file(b, { title: "gizli", level: 4 });
    await file(o, { title: "ötekinin" });
    await total(o, "", 1);
    const r = filesTreeReply.parse((await tree("", b)).json);
    expect(r.files.map((f) => f.name).sort()).toEqual(["gizli", "kalan"]);
    // Another Brain's totals and files are never seen from this one.
    expect(r.folder).toBeNull();
    // An asker at level 3 does not see the level 4 file.
    const low = await h.data.fileTree(b.id, {
      path: "",
      sort: "name",
      filter: "all",
      readLevel: null,
      by: null,
      after: null,
      limit: 50,
      level: 3,
    });
    expect(low?.files.map((f) => f.name)).toEqual(["kalan"]);
    // A cursor from another Brain's file is refused, never read.
    const foreign = await owner<{ id: string }>(
      "select id::text from record where brain_id = $1 limit 1",
      [o.id],
    );
    expect((await tree(`?after=${foreign[0]?.id}`, b)).status).toBe(400);
  });

  it("refuses bad parameters, an unknown Brain and a customer's face", async () => {
    for (const q of [
      "?sort=size",
      "?filter=x",
      "?read_level=x",
      "?by=nope",
      "?limit=0",
      "?limit=51",
      "?path=/a",
      "?path=a//b",
      "?path=a/",
      "?limit=1&limit=2",
    ]) {
      expect((await tree(q)).status, q).toBe(400);
    }
    expect((await tree("", { id: "", slug: "yok-boyle-bir" })).status).toBe(404);
    expect((await tree("", brain, hg)).status).toBe(403);
    const onlar = await h.call(`/api/brains/${brain.slug}/files/tree`, {
      headers: { "x-hq-view": "owner" },
    });
    expect(onlar.status).toBe(403);
    expect((await h.call(`/api/brains/${brain.slug}/files/tree`, { headers: {} })).status).toBe(
      200,
    );
  });

  it("is sealed: a read with another Brain's id finds none of the first Brain's rows", async () => {
    const b = await newBrain();
    await file(b, { title: "mühürlü" });
    const r = await h.data.fileTree(other.id, {
      path: "",
      sort: "name",
      filter: "all",
      readLevel: null,
      by: null,
      after: null,
      limit: 50,
      level: 4,
    });
    expect(r?.files.map((f) => f.name)).not.toContain("mühürlü");
  });
});
