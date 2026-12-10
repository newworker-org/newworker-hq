// Task P9: links of old against new, in the database. Who may see (record_seen) is the rule; a link is written only
// when both records are seen alike, it is read only when both are inside the asker's view, and the retired-quote
// rule leaves a relation claim alone. Made-up "Örnek" text only. Needs the database (pnpm with-db ...).
// Not yet run on this machine when written: the test databases were down.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createData } from "../../src/data/index.js";
import { nodePool } from "../../src/platform/node.js";
import { ACCESS_URL, asOwner, unique } from "./support.js";

const PHRASES = [
  "Bu liste yerine geçer.",
  "Bu liste yerine geçmek üzere hazırlandı.",
  "Eski liste yürürlükten kaldırılmıştır.",
  "(Değişik: 12.03.2025 tarihli karar ile) yeni hüküm.",
  "Eski liste iptal edilmiştir.",
  "This list supersedes the old one.",
  "This list replaces the old one.",
];

const pool = nodePool(ACCESS_URL, () => {});
const data = createData(pool);
afterAll(() => pool.end());

let brain = "";
const rec: Record<string, string> = {};
const pas: Record<string, string> = {};

async function makeRecord(key: string, title: string, level: number, area: string, text?: string) {
  rec[key] = (
    await asOwner<{ id: string }>(
      `insert into record (brain_id, kind, origin, title, state, sha256, sensitivity, sorted_by) values ($1, 'file', 'upload', $2, 'read', $3, 1, 'rule') returning id::text`,
      [brain, title, unique("sha")],
      true,
    )
  )[0]?.id as string;
  pas[key] = (
    await asOwner<{ id: string }>(
      `insert into passage (brain_id, record_id, body, start_char, end_char, sensitivity) values ($1, $2, $3, 0, 40, 1) returning id::text`,
      [brain, rec[key], text ?? `Örnek metin ${title}, Madde 1, fiyat kuralları burada yazılıdır.`],
      true,
    )
  )[0]?.id as string;
  // A fact gives the record its record_seen row (area and level).
  await asOwner(
    `insert into claim (brain_id, kind, section_code, short, body, origin, record_id, state, sensitivity_stated)
     values ($1, 'fact', $2, 'Örnek olgu', 'Örnek olgu', 'hand', $3, 'live', $4)`,
    [brain, area, rec[key], level > 1 ? level : null],
    true,
  );
}

beforeAll(async () => {
  brain = (
    await asOwner<{ id: string }>(
      "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Şirket') returning id::text",
      [unique("p9")],
    )
  )[0]?.id as string;
  await makeRecord("oldA", "Örnek Liste Sürüm 1", 1, "D");
  await makeRecord("newA", "Örnek Liste Sürüm 2", 1, "D");
  await makeRecord("hiB", "Örnek Gizli Liste Sürüm 3", 4, "D");
  await makeRecord("otherArea", "Örnek Liste Sürüm 4", 1, "B");
  await makeRecord("raceOld", "Örnek Yarış Liste Sürüm 1", 1, "D");
  await makeRecord("raceNew1", "Örnek Yarış Liste Sürüm 2", 1, "D");
  await makeRecord("raceNew2", "Örnek Yarış Liste Sürüm 3", 1, "D");
  await makeRecord("raceNew3", "Örnek Yarış Liste Sürüm 4", 1, "D");
  await makeRecord("secretOld", "Örnek Sır Liste Sürüm 1", 4, "D");
  await makeRecord("secretNew", "Örnek Sır Liste Sürüm 2", 4, "D");
  for (const [i, phrase] of PHRASES.entries())
    await makeRecord(
      `ph${i}`,
      `Örnek Karar ${i}`,
      1,
      "D",
      `Örnek karar metni. ${phrase} Başka söz yok burada.`,
    );
});

const link = (o: string, n: string) => ({
  oldRecordId: rec[o] as string,
  newRecordId: rec[n] as string,
  proofPassageId: pas[n] as string,
  quote: "Madde 1, fiyat kuralları burada yazılıdır.",
  date: "2025-03-12",
  worker: "links",
  version: 1,
  taskId: null,
  by: "version" as const,
});

describe("writing and reading links", () => {
  it("refuses records seen differently (level or areas)", async () => {
    expect(await data.writeLink(brain, link("oldA", "hiB"))).toEqual({
      written: false,
      why: "seen_differs",
    });
    expect(await data.writeLink(brain, link("oldA", "otherArea"))).toEqual({
      written: false,
      why: "seen_differs",
    });
  });
  it("0045: two records with no fact yet (early rows, seen alike) are not scanned and get no link", async () => {
    for (const key of ["bareOld", "bareNew"]) {
      rec[key] = (
        await asOwner<{ id: string }>(
          `insert into record (brain_id, kind, origin, title, state, sha256, sensitivity, sorted_by) values ($1, 'file', 'upload', $2, 'sorted', $3, 1, 'rule') returning id::text`,
          [brain, `Örnek Boş Liste ${key}`, unique("sha")],
          true,
        )
      )[0]?.id as string;
      pas[key] = (
        await asOwner<{ id: string }>(
          `insert into passage (brain_id, record_id, body, start_char, end_char, sensitivity) values ($1, $2, 'Örnek metin, Madde 1, fiyat kuralları burada yazılıdır.', 0, 40, 1) returning id::text`,
          [brain, rec[key]],
          true,
        )
      )[0]?.id as string;
    }
    const early = await asOwner<{ n: number }>(
      "select count(*)::int as n from record_seen where record_id = any($1::uuid[]) and early",
      [[rec.bareOld, rec.bareNew]],
      true,
    );
    expect(early[0]?.n).toBe(2);
    expect(await data.writeLink(brain, link("bareOld", "bareNew"))).toEqual({
      written: false,
      why: "no_seen_row",
    });
    const scanned = (await data.scanRecords(brain)).map((r) => r.id);
    expect(scanned).not.toContain(rec.bareOld);
    expect(scanned).not.toContain(rec.bareNew);
  });
  it("writes one link between records seen alike, once, and keeps paper_thing", async () => {
    const r = await data.writeLink(brain, link("oldA", "newA"));
    expect(r.written).toBe(true);
    expect(await data.writeLink(brain, link("oldA", "newA"))).toEqual({
      written: false,
      why: "exists",
    });
    const metas = await asOwner<{ meta: { paper_thing?: string } }>(
      "select meta from record where id = any($1::uuid[])",
      [[rec.oldA, rec.newA]],
      true,
    );
    expect(metas.every((m) => typeof m.meta.paper_thing === "string")).toBe(true);
  });
  it("shows the link to an asker who may see both, and to nobody else", async () => {
    const seen = await data.linksSeenBy(brain, { level: 2, sections: ["D"] }, [rec.oldA as string]);
    expect(seen).toHaveLength(1);
    expect(seen[0]?.newRecordId).toBe(rec.newA);
    expect(seen[0]?.checked).toBe(false);
    expect(
      await data.linksSeenBy(brain, { level: 2, sections: ["B"] }, [rec.oldA as string]),
    ).toEqual([]);
  });
  it("a hidden title never reaches a lower asker", async () => {
    // hiB is level 4: no asker below 4 reads a link that touches it, and its title is in no returned row.
    const all = await data.linksSeenBy(brain, { level: 2, sections: ["D"] }, [
      rec.oldA as string,
      rec.hiB as string,
    ]);
    expect(JSON.stringify(all)).not.toContain("Gizli");
  });
  it("leaves the proof sentence usable: retiredQuotes ignores a relation claim, even a superseded one", async () => {
    await asOwner(
      "update claim set state = 'superseded', retired_reason = 'test' where brain_id = $1 and kind = 'relation'",
      [brain],
      true,
    );
    const q = await data.retiredQuotes(brain, [pas.newA as string]);
    expect(q.get(pas.newA as string) ?? []).toEqual([]);
  });

  it("F6e: a link between two level-4 records is seen by a level-4 asker only, and no title leaks below", async () => {
    const r = await data.writeLink(brain, link("secretOld", "secretNew"));
    expect(r.written).toBe(true);
    const low = await data.linksSeenBy(brain, { level: 2, sections: ["D"] }, [
      rec.secretOld as string,
      rec.secretNew as string,
    ]);
    expect(low).toEqual([]);
    const high = await data.linksSeenBy(brain, { level: 4, sections: ["D"] }, [
      rec.secretOld as string,
    ]);
    expect(high).toHaveLength(1);
  });
  it("F6f: extraPassages returns nothing above the asker's level or outside their areas", async () => {
    const ids = [pas.hiB, pas.secretOld, pas.otherArea] as string[];
    expect(await data.extraPassages(brain, { level: 2, sections: ["D"] }, { ids })).toEqual([]);
    const ok = await data.extraPassages(
      brain,
      { level: 2, sections: ["D"] },
      { ids: [pas.oldA as string] },
    );
    expect(ok.map((p) => p.id)).toEqual([pas.oldA]);
    expect(
      await data.extraPassages(
        brain,
        { level: 2, sections: ["D"] },
        { recordIds: [rec.hiB as string, rec.otherArea as string] },
      ),
    ).toEqual([]);
  });
  it("F2: every replace phrase is found in the stored word form", async () => {
    const found = new Set((await data.replaceWordPassages(brain, null)).map((p) => p.id));
    for (const [i, phrase] of PHRASES.entries()) {
      expect(found.has(pas[`ph${i}`] as string), phrase).toBe(true);
    }
  });

  it("two links written at once for one record leave no paper thing that no record names", async () => {
    await Promise.all(
      ["raceNew1", "raceNew2", "raceNew3"].map((n) => data.writeLink(brain, link("raceOld", n))),
    );
    const things = await asOwner<{ n: number }>(
      "select count(*)::int as n from thing where brain_id = $1 and name = $2",
      [brain, "Örnek Yarış Liste Sürüm 1"],
      true,
    );
    expect(things[0]?.n).toBe(1);
    const meta = await asOwner<{ t: string }>(
      "select meta->>'paper_thing' as t from record where id = $1",
      [rec.raceOld],
      true,
    );
    const named = await asOwner<{ n: number }>(
      "select count(*)::int as n from thing t where t.brain_id = $1 and t.id::text = $2",
      [brain, meta[0]?.t],
      true,
    );
    expect(named[0]?.n).toBe(1);
  });
});
