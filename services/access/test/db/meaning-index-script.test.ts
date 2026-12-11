// B3: the owner script that makes a Brain's meaning index builds it CONCURRENTLY (writes go on), and finds and
// rebuilds an INVALID leftover. Made-up "Örnek" text only.

import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { buildMeaningIndex } from "../../../../scripts/meaning-index.js";
import { meaningIndexName } from "../../src/data/passages.js";
import { asOwner, OWNER_URL, unique } from "./support.js";

const clients: pg.Client[] = [];
const owner = async () => {
  const c = new pg.Client({ connectionString: OWNER_URL });
  await c.connect();
  clients.push(c);
  return c;
};
afterAll(async () => {
  await Promise.all(clients.map((c) => c.end().catch(() => undefined)));
});

describe("the meaning index script (B3)", () => {
  it("builds concurrently while a write to passage goes on, leaves a valid index, and is safe to repeat", async () => {
    const slug = unique("ornek-index");
    const brain = (
      await asOwner<{ id: string }>(
        "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Şirket') returning id::text",
        [slug],
      )
    )[0]?.id as string;
    const record = (
      await asOwner<{ id: string }>(
        `insert into record (brain_id, kind, origin, title, state, sensitivity) values ($1, 'note', 'typed', 'Örnek', 'parsed', 1) returning id::text`,
        [brain],
        true,
      )
    )[0]?.id as string;
    await asOwner(
      "insert into passage (record_id, brain_id, body, sensitivity) values ($1, $2, 'Örnek paragraf', 1)",
      [record, brain],
      true,
    );
    const c = await owner();
    const lines: string[] = [];
    // One session holds a write open. The build has to wait for it. A plain "create index" would then also make
    // every NEW write to passage wait behind it (a table lock); the concurrent build must not.
    const open = await owner();
    await open.query("begin");
    await open.query("set local hq.all_brains = 'on'");
    await open.query(
      "insert into passage (record_id, brain_id, body, sensitivity) values ($1, $2, 'Örnek açık yazma', 1)",
      [record, brain],
    );
    const build = buildMeaningIndex(c, slug, (l) => lines.push(l));
    for (let i = 0; i < 100; i++) {
      const waiting = await asOwner<{ n: number }>(
        "select count(*)::int as n from pg_locks where not granted",
      );
      if ((waiting[0]?.n ?? 0) >= 1) break;
      await new Promise((r) => setTimeout(r, 50));
    }
    const writer = await owner();
    await writer.query("set lock_timeout = '2s'");
    await writer.query("begin");
    await writer.query("set local hq.all_brains = 'on'");
    await writer.query(
      "insert into passage (record_id, brain_id, body, sensitivity) values ($1, $2, 'Örnek ikinci', 1)",
      [record, brain],
    );
    await writer.query("commit");
    await open.query("commit");
    expect(await build).toBe("made");
    const state = await asOwner<{ valid: boolean; ready: boolean }>(
      "select indisvalid as valid, indisready as ready from pg_class c join pg_index i on i.indexrelid = c.oid where c.relname = $1",
      [meaningIndexName(brain)],
    );
    expect(state).toEqual([{ valid: true, ready: true }]);
    expect(await buildMeaningIndex(c, slug, (l) => lines.push(l))).toBe("exists");
    expect(lines.at(-1)).toMatch(/exists already/);
    expect(await buildMeaningIndex(c, "ornek-yok-yok", (l) => lines.push(l))).toBe("no_brain");
  }, 60_000); // an index build over a loaded machine took more than the default 5 s (a full local run, 11 Dec)

  it("finds an index left INVALID by a cut build, drops it and builds again", async () => {
    const slug = unique("ornek-index");
    const brain = (
      await asOwner<{ id: string }>(
        "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Şirket') returning id::text",
        [slug],
      )
    )[0]?.id as string;
    const record = (
      await asOwner<{ id: string }>(
        `insert into record (brain_id, kind, origin, title, state, sensitivity) values ($1, 'note', 'typed', 'Örnek', 'parsed', 1) returning id::text`,
        [brain],
        true,
      )
    )[0]?.id as string;
    for (let i = 0; i < 2; i++) {
      await asOwner(
        "insert into passage (record_id, brain_id, body, sensitivity) values ($1, $2, 'Örnek aynı metin', 1)",
        [record, brain],
        true,
      );
    }
    const c = await owner();
    const lines: string[] = [];
    // A concurrent build that fails half way leaves an INVALID index of its name behind. A unique index over
    // two equal texts fails that way.
    await expect(
      c.query(
        `create unique index concurrently ${c.escapeIdentifier(meaningIndexName(brain))} on passage (body) where brain_id = ${c.escapeLiteral(brain)}`,
      ),
    ).rejects.toThrow();
    const bad = await asOwner<{ valid: boolean }>(
      "select indisvalid as valid from pg_class c join pg_index i on i.indexrelid = c.oid where c.relname = $1",
      [meaningIndexName(brain)],
    );
    expect(bad).toEqual([{ valid: false }]);
    expect(await buildMeaningIndex(c, slug, (l) => lines.push(l))).toBe("remade");
    expect(lines.join("\n")).toMatch(/not valid/);
    const state = await asOwner<{ valid: boolean; ready: boolean }>(
      "select indisvalid as valid, indisready as ready from pg_class c join pg_index i on i.indexrelid = c.oid where c.relname = $1",
      [meaningIndexName(brain)],
    );
    expect(state).toEqual([{ valid: true, ready: true }]);
  }, 60_000);
});
