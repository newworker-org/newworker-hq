// Dosyalar D-F3: GET files/:id/view against a real database and a store of our own. Örnek data only.

import { fileViewReply, newBrainReply } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { devSettings, noFiles } from "../support/platform.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

const email = `${unique("founder")}@example.com`;
const kept = new Map<string, string>();
let h: ReturnType<typeof harness>;

beforeAll(async () => {
  h = harness(devSettings(email), {
    files: {
      ...noFiles,
      read: async (key) => (kept.has(key) ? new TextEncoder().encode(kept.get(key)) : null),
    },
  });
  await addPerson(h.data, { email, name: "Örnek Kurucu" });
});
afterAll(() => h.end());

async function brain() {
  const reply = await h.call("/api/brains", {
    method: "POST",
    body: { name: `Örnek Dosya ${unique("x")}`, kind: "company" },
  });
  expect(reply.status).toBe(201);
  return newBrainReply.parse(reply.json).brain;
}

async function file(
  brainId: string,
  fields: { origin?: string; meta?: Record<string, string>; removed?: boolean } = {},
) {
  const rows = await asOwner<{ id: string }>(
    `insert into record (brain_id, kind, origin, title, sensitivity, state, path, meta)
     values ($1, 'file', $2, 'Örnek Belge', 3, 'parsed', 'Örnek/belge.docx', $3::jsonb) returning id::text`,
    [brainId, fields.origin ?? "upload", JSON.stringify(fields.meta ?? {})],
    true,
  );
  const id = rows[0]?.id ?? "";
  if (fields.removed) {
    await asOwner(
      `with s as (insert into change_set (brain_id, kind, state, record_id, made_by)
                  values ($1, 'remove_file', 'applied', $2, (select id from person where email = $3)) returning id)
       update record set removed_at = now(), removed_by = (select id from s) where id = $2`,
      [brainId, id, email],
      true,
    );
  }
  return id;
}

const view = (slug: string, id: string) => h.call(`/api/brains/${slug}/files/${id}/view`);
// `no_view` is not yet in the contract's apiError list, so the code is read as it stands.
const code = (json: unknown) => (json as { error: string }).error;

describe("GET files/:id/view", () => {
  it("answers each kind of view as fileViewReply", async () => {
    const b = await brain();
    const word = await file(b.id);
    const wordKey = `brains/${b.id}/view/${word}/${"a".repeat(64)}.html`;
    kept.set(wordKey, "<h1>Örnek</h1><p>Metin</p>");
    await asOwner(
      "update record set meta = $2::jsonb where id = $1",
      [word, JSON.stringify({ view_key: wordKey })],
      true,
    );

    const reply = await view(b.slug, word);
    expect(reply.status, reply.text).toBe(200);
    expect(reply.headers.get("cache-control")).toBe("private, no-store");
    expect(fileViewReply.parse(reply.json)).toEqual({
      kind: "html",
      html: "<h1>Örnek</h1><p>Metin</p>",
    });

    const sheet = await file(b.id);
    const sheetKey = `brains/${b.id}/view/${sheet}/${"b".repeat(64)}.json`;
    const grid = { kind: "grid", sheets: [{ name: "Ocak", rows: [["a", "b"]], cut: false }] };
    kept.set(sheetKey, JSON.stringify(grid));
    await asOwner(
      "update record set meta = $2::jsonb where id = $1",
      [sheet, JSON.stringify({ view_key: sheetKey })],
      true,
    );
    expect((await view(b.slug, sheet)).json).toEqual(grid);

    const deck = await file(b.id);
    const deckKey = `brains/${b.id}/view/${deck}/${"c".repeat(64)}.json`;
    const slides = { kind: "slides", slides: [{ n: 1, text: "Başlık" }] };
    kept.set(deckKey, JSON.stringify(slides));
    await asOwner(
      "update record set meta = $2::jsonb where id = $1",
      [deck, JSON.stringify({ view_key: deckKey })],
      true,
    );
    expect((await view(b.slug, deck)).json).toEqual(slides);
  });

  it("answers 404 no_view for a file with no view, a missing object, a wrong shape or a key out of place", async () => {
    const b = await brain();
    const none = await file(b.id);
    const gone = await file(b.id, {
      meta: { view_key: `brains/${b.id}/view/x/${"d".repeat(64)}.html` },
    });
    const reply = await view(b.slug, none);
    expect([reply.status, code(reply.json)]).toEqual([404, "no_view"]);

    const missing = await file(b.id);
    await asOwner(
      "update record set meta = $2::jsonb where id = $1",
      [
        missing,
        JSON.stringify({ view_key: `brains/${b.id}/view/${missing}/${"e".repeat(64)}.html` }),
      ],
      true,
    );
    expect(code((await view(b.slug, missing)).json)).toBe("no_view");

    expect(code((await view(b.slug, gone)).json)).toBe("no_view"); // a key under another record's folder

    const bad = await file(b.id);
    const badKey = `brains/${b.id}/view/${bad}/${"f".repeat(64)}.json`;
    kept.set(badKey, JSON.stringify({ kind: "grid", sheets: [] }));
    await asOwner(
      "update record set meta = $2::jsonb where id = $1",
      [bad, JSON.stringify({ view_key: badKey })],
      true,
    );
    expect(code((await view(b.slug, bad)).json)).toBe("no_view");

    const other = await brain();
    const elsewhere = await file(b.id);
    const foreignKey = `brains/${other.id}/view/${elsewhere}/${"1".repeat(64)}.html`;
    kept.set(foreignKey, "<p>başka</p>");
    await asOwner(
      "update record set meta = $2::jsonb where id = $1",
      [elsewhere, JSON.stringify({ view_key: foreignKey })],
      true,
    );
    expect(code((await view(b.slug, elsewhere)).json)).toBe("no_view");
  });

  it("answers 404 not_found for a removed file, a record that is not a file, another Brain's file, a bad id", async () => {
    const b = await brain();
    const other = await brain();
    const key = (brainId: string, id: string) =>
      `brains/${brainId}/view/${id}/${"2".repeat(64)}.html`;
    const ids = {
      removed: await file(b.id, { removed: true }),
      typed: await file(b.id, { origin: "typed" }),
      foreign: await file(other.id),
    };
    for (const [name, id] of Object.entries(ids)) {
      const k = key(name === "foreign" ? other.id : b.id, id);
      kept.set(k, "<p>Örnek</p>");
      await asOwner(
        "update record set meta = $2::jsonb where id = $1",
        [id, JSON.stringify({ view_key: k })],
        true,
      );
    }
    for (const id of Object.values(ids)) {
      const reply = await view(b.slug, id);
      expect([reply.status, code(reply.json)], id).toEqual([404, "not_found"]);
    }
    expect((await view(b.slug, "nope")).status).toBe(404);
    expect((await view("yok-" + unique(), ids.typed)).status).toBe(404);
  });
});
