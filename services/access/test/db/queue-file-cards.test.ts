// Contract line E4 (14 Dec 2026): what the Sorter still asks comes as one card a file, an upload with questions in
// several files as one group, and "Hepsini onayla" decides all of a file's items in one piece of work.
// Örnek data only.

import { fileAskReply, fileDecideReply, queueReply } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { devSettings } from "../support/platform.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

const owner = <R extends Record<string, unknown> = Record<string, unknown>>(
  sql: string,
  values: unknown[] = [],
) => asOwner<R>(sql, values, true);

const email = `${unique("founder")}@example.com`;
let h: ReturnType<typeof harness>;

beforeAll(async () => {
  h = harness(devSettings(email));
  await addPerson(h.data, { email, name: "Örnek Kurucu", role: "founder" });
});
afterAll(() => h.end());

async function brain() {
  const slug = unique("ornek-dosya");
  const rows = await owner<{ id: string }>(
    "insert into brain (kind, slug, name, state) values ('company', $1, 'Örnek Dosya A.Ş.', 'target') returning id::text",
    [slug],
  );
  return { id: rows[0]?.id ?? "", slug };
}

async function file(brainId: string, title: string, batch: string | null = null) {
  const rows = await owner<{ id: string }>(
    `insert into record (brain_id, kind, origin, title, path, batch_id, sensitivity)
     values ($1, 'file', 'upload', $2, 'Örnek klasör', $3, 3) returning id::text`,
    [brainId, title, batch],
  );
  return rows[0]?.id ?? "";
}

async function fact(brainId: string, record: string, body: string, state: "live" | "proposed") {
  const rows = await owner<{ id: string }>(
    `insert into claim (brain_id, kind, section_code, short, body, origin, record_id, state)
     values ($1, 'fact', 'B', 'Örnek kısa', $2, 'hand', $3, $4) returning id::text`,
    [brainId, body, record, state],
  );
  return rows[0]?.id ?? "";
}

/** A Sorter item as the Sorter writes it: one open item for a waiting fact. */
async function item(
  brainId: string,
  record: string,
  claim: string,
  reasons: string[],
  older: string[] = [],
) {
  await owner(
    `insert into queue_item (brain_id, kind, title, claim_id, record_id, payload)
     values ($1, $2, 'Örnek', $3, $4, $5::jsonb)`,
    [
      brainId,
      reasons.includes("clash") ? "clash" : "approve",
      claim,
      record,
      JSON.stringify({
        claim_id: claim,
        record_id: record,
        reasons,
        other_claim_ids: older,
        area: "B",
      }),
    ],
  );
}

describe("one card a file", () => {
  it("gives one file line for 5 waiting facts and 1 clash, with the counts, and none for a file with no questions", async () => {
    const b = await brain();
    const old = await file(b.id, "Örnek eski.pdf");
    const oldFact = await fact(b.id, old, "Örnek'in 40 çalışanı var.", "live");
    const rec = await file(b.id, "Örnek ek protokol 3.pdf");
    for (let i = 0; i < 3; i++) await fact(b.id, rec, `Örnek canlı ${i}`, "live");
    for (let i = 0; i < 5; i++) {
      const c = await fact(b.id, rec, `Örnek bekleyen ${i}`, "proposed");
      await item(b.id, rec, c, i < 2 ? ["touches_confirmed"] : ["low_confidence"]);
    }
    const clash = await fact(b.id, rec, "Örnek'in 55 çalışanı var.", "proposed");
    await item(b.id, rec, clash, ["clash"], [oldFact]);
    const quiet = await file(b.id, "Örnek sessiz.pdf");
    await fact(b.id, quiet, "Örnek sessiz bilgi", "live");

    const r = await h.call(`/api/queue?brain=${b.slug}`);
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    const reply = queueReply.parse(r.json);
    const lines = reply.items.filter((i) => i.kind === "file");
    expect(lines).toHaveLength(1);
    expect(reply.items.some((i) => i.kind === "approve" || i.kind === "clash")).toBe(false);
    expect(reply.total).toBe(1);
    const line = lines[0];
    expect(line?.title).toBe("Örnek ek protokol 3.pdf");
    expect(line?.file).toMatchObject({
      record_id: rec,
      folder: "Örnek klasör",
      live_facts: 3,
      questions: 6,
      by_reason: { clash: 1, touches_confirmed: 2, low_confidence: 3, not_compared: 0 },
      spot_checks: 0,
      would: { live: 6, retire: 1 },
    });
    expect(line?.file?.item_ids).toHaveLength(6);

    const w = await h.call(`/api/queue/file/${rec}`);
    expect(w.status, JSON.stringify(w.json)).toBe(200);
    const window = fileAskReply.parse(w.json);
    expect(window.items).toHaveLength(6);
    const clashItem = window.items.find((i) => i.reason === "clash");
    expect(clashItem).toMatchObject({
      new: "Örnek'in 55 çalışanı var.",
      pick: "new",
      old: { sentence: "Örnek'in 40 çalışanı var.", file: "Örnek eski.pdf" },
    });
    expect(window.items.find((i) => i.reason === "low_confidence")?.note).toBeTruthy();
  });

  it("gives one upload line for questions in two files of one upload, and none for one file alone", async () => {
    const b = await brain();
    const batch = (
      await owner<{ id: string }>(
        "insert into batch (id, brain_id, files) values (gen_random_uuid(), $1, 3) returning id::text",
        [b.id],
      )
    )[0]?.id;
    const a = await file(b.id, "Örnek bir.pdf", batch);
    const c = await file(b.id, "Örnek iki.pdf", batch);
    const d = await file(b.id, "Örnek üç.pdf", batch);
    await fact(b.id, a, "Örnek canlı", "live");
    await fact(b.id, d, "Örnek canlı üç", "live");
    await item(b.id, a, await fact(b.id, a, "Örnek bekleyen bir", "proposed"), ["low_confidence"]);
    await item(b.id, c, await fact(b.id, c, "Örnek bekleyen iki", "proposed"), ["not_compared"]);
    const r = await h.call(`/api/queue?brain=${b.slug}`);
    const reply = queueReply.parse(r.json);
    expect(reply.items.filter((i) => i.kind === "file")).toHaveLength(0);
    const up = reply.items.filter((i) => i.kind === "upload");
    expect(up).toHaveLength(1);
    expect(up[0]?.upload?.id).toBe(batch);
    expect(up[0]?.upload?.rows.map((x) => x.title).sort()).toEqual([
      "Örnek bir.pdf",
      "Örnek iki.pdf",
    ]);
    expect(up[0]?.upload?.files).toBe(3);
    expect(up[0]?.upload?.live_facts).toBe(2);
    expect(reply.total).toBe(1);
  });

  it("Hepsini onayla decides all the file's items, the line leaves, and a decided item never returns", async () => {
    const b = await brain();
    const old = await file(b.id, "Örnek eski.pdf");
    const oldFact = await fact(b.id, old, "Örnek eski bilgi", "live");
    const rec = await file(b.id, "Örnek yeni.pdf");
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) {
      const c = await fact(b.id, rec, `Örnek bekleyen ${i}`, "proposed");
      ids.push(c);
      await item(b.id, rec, c, ["touches_confirmed"]);
    }
    const clash = await fact(b.id, rec, "Örnek yeni bilgi", "proposed");
    await item(b.id, rec, clash, ["clash"], [oldFact]);

    const done = await h.call(`/api/queue/file/${rec}/decide`, { method: "POST", body: {} });
    expect(done.status, JSON.stringify(done.json)).toBe(200);
    expect(fileDecideReply.parse(done.json)).toEqual({ decided: 6, went_live: 6, retired: 1 });
    const after = queueReply.parse((await h.call(`/api/queue?brain=${b.slug}`)).json);
    expect(after.items).toHaveLength(0);
    expect(after.total).toBe(0);
    const states = await owner<{ state: string }>(
      "select state from claim where id = any($1::uuid[]) or id = $2::uuid order by id",
      [[...ids, clash], oldFact],
    );
    expect(states.filter((s) => s.state === "live")).toHaveLength(6);
    expect(states.filter((s) => s.state === "superseded")).toHaveLength(1);
    const again = await h.call(`/api/queue/file/${rec}/decide`, { method: "POST", body: {} });
    expect(again.status).toBe(404);
    expect((await h.call(`/api/queue/file/${rec}`)).status).toBe(404);
  });

  it("leaves every other kind as a line of its own, and a kind filter still gives the items", async () => {
    const b = await brain();
    const rec = await file(b.id, "Örnek dosya.pdf");
    await item(b.id, rec, await fact(b.id, rec, "Örnek bekleyen", "proposed"), ["low_confidence"]);
    await owner(
      `insert into queue_item (brain_id, kind, title, payload) values ($1, 'allowance', 'Örnek', '{"level":80,"month":"2026-12-01"}')`,
      [b.id],
    );
    const all = queueReply.parse((await h.call(`/api/queue?brain=${b.slug}`)).json);
    expect(all.items.map((i) => i.kind).sort()).toEqual(["allowance", "file"]);
    expect(all.total).toBe(2);
    const approve = queueReply.parse(
      (await h.call(`/api/queue?brain=${b.slug}&kind=approve`)).json,
    );
    expect(approve.items.map((i) => i.kind)).toEqual(["approve"]);
  });
});
