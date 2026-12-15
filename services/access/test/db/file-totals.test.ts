// Running totals of files (task S10, D-F11, migration 0089): after a mixed set of changes (keep, read, fail, a Reader's
// end, remove and undo, a nested folder) the kept rows equal what the rebuild counts. Örnek data only.

import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { removeFile, undoPage } from "../../src/data/changes.js";
import {
  addFileTotals,
  changeFileTotals,
  folderChain,
  rebuildFileTotals,
  trackFile,
} from "../../src/data/file-totals.js";
import { endRun } from "../../src/data/loop.js";
import { inBrain, work } from "../../src/data/tx.js";
import { devSettings } from "../support/platform.js";
import { addPerson, asOwner, harness, OWNER_URL, unique } from "./support.js";

const email = `${unique("founder")}@example.com`;
let h: ReturnType<typeof harness>;
let me = "";
beforeAll(async () => {
  h = harness(devSettings(email));
  me = (await addPerson(h.data, { email, name: "Örnek Kurucu" })).id;
});
afterAll(() => h.end());

type Row = Record<string, number | string>;

/** The kept rows of a Brain, without the all-zero rows of a folder whose files left. */
async function kept(brain: string): Promise<Row[]> {
  return (
    await asOwner<Row>(
      `select path, files::int, bytes::int, listed, searchable, reading, read, faults from file_total
        where brain_id = $1 and files > 0 order by path`,
      [brain],
      true,
    )
  ).map((r) => ({ ...r }));
}

/** The rebuild, as the owner with all Brains on, in one transaction. Returns the rows it made. */
async function rebuilt(brain: string): Promise<Row[]> {
  const c = new pg.Client({ connectionString: OWNER_URL });
  await c.connect();
  try {
    await c.query("begin");
    await c.query("set local hq.all_brains = 'on'");
    const tx = { query: async (sql: string, v?: unknown[]) => (await c.query(sql, v)).rows };
    await rebuildFileTotals(tx, brain);
    const rows = (
      await c.query(
        `select path, files::int, bytes::int, listed, searchable, reading, read, faults from file_total
          where brain_id = $1 order by path`,
        [brain],
      )
    ).rows;
    await c.query("rollback");
    return rows;
  } finally {
    await c.end();
  }
}

async function newBrain() {
  const slug = unique("ornek-ft");
  const r = await asOwner<{ id: string }>(
    "insert into brain (kind, slug, name, state) values ('company', $1, 'Örnek Şirket', 'target') returning id::text",
    [slug],
  );
  return { id: r[0]?.id as string, slug };
}

let n = 0;
async function keep(brain: string, name: string, path: string | null, bytes: number) {
  n += 1;
  const got = await h.data.keepFile({
    brainId: brain,
    name,
    path,
    bytes,
    sha256: `${n}`.padStart(64, "a"),
    storageKey: `brains/${brain}/${n}`,
    batchId: null,
    fileDate: null,
  });
  if (!got.kept) throw new Error("not kept");
  return got.recordId;
}

describe("folderChain", () => {
  it("lists the folder and every one above it, the Brain last", () => {
    expect(folderChain("")).toEqual([""]);
    expect(folderChain("A")).toEqual(["A", ""]);
    expect(folderChain("A/B/C")).toEqual(["A/B/C", "A/B", "A", ""]);
  });
});

describe("running totals of files", () => {
  it("equal the rebuild after keep, read, fail, a Reader's end, remove, undo and a move", async () => {
    const b = await newBrain();
    const a1 = await keep(b.id, "örnek-1.txt", null, 100);
    const a2 = await keep(b.id, "örnek-2.txt", "Teklifler", 200);
    const a3 = await keep(b.id, "örnek-3.txt", "Teklifler/2026", 300);
    const a4 = await keep(b.id, "örnek-4.txt", "Teklifler/2026", 400);
    const a5 = await keep(b.id, "örnek-5.txt", "Teklifler/2026/Ocak", 500);
    expect(await kept(b.id)).toEqual(await rebuilt(b.id));
    expect((await kept(b.id)).find((r) => r.path === "")).toMatchObject({
      files: 5,
      bytes: 1500,
      listed: 5,
      faults: 0,
    });

    // A parser reads a1 and a3 into passages, a2 fails (a stand-in for the record service's own writes, which the
    // Python tests cover), a4 needs OCR.
    for (const [rec, state] of [
      [a1, "parsed"],
      [a3, "parsed"],
      [a2, "failed"],
      [a4, "needs_ocr"],
    ] as const) {
      await work(h.pool, (tx) =>
        inBrain(tx, b.id, () =>
          trackFile(tx, b.id, rec, async () => {
            if (state === "parsed")
              await tx.query(
                "insert into passage (brain_id, record_id, page, start_char, body, sensitivity) values ($1, $2, 1, 0, 'Örnek gövde', 3)",
                [b.id, rec],
              );
            return tx.query("update record set state = $3 where brain_id = $1 and id = $2", [
              b.id,
              rec,
              state,
            ]);
          }),
        ),
      );
    }
    let now = await kept(b.id);
    expect(now).toEqual(await rebuilt(b.id));
    expect(now.find((r) => r.path === "")).toMatchObject({ searchable: 2, listed: 3, faults: 2 });
    expect(now.find((r) => r.path === "Teklifler/2026")).toMatchObject({ files: 3, faults: 1 });

    // a3 gets a Reader task; the task ends done, then the Reader writes the state (endReading).
    const task = (
      await asOwner<{ id: string }>(
        `insert into task (brain_id, worker, kind, trigger, state, attempts, input)
         values ($1, 'reader', 'intake', 'event', 'running', 1, jsonb_build_object('record_id', $2::text))
         returning id::text`,
        [b.id, a3],
        true,
      )
    )[0]?.id as string;
    await work(h.pool, (tx) =>
      trackFile(
        tx,
        b.id,
        a3,
        () => tx.query("select 1"), // the task exists already: the file stands `reading` from here on
      ),
    );
    // The totals did not hear of the task above (made by the owner): the repair counts it.
    expect(await rebuilt(b.id)).not.toEqual(await kept(b.id));
    await work(h.pool, (tx) =>
      addFileTotals(tx, b.id, "Teklifler/2026", { searchable: -1, reading: 1 }),
    );
    // (one call adds to the folder and every one above it)
    expect(await kept(b.id)).toEqual(await rebuilt(b.id));
    expect((await kept(b.id)).find((r) => r.path === "")).toMatchObject({
      reading: 1,
      searchable: 1,
    });
    await h.data.endReading(b.id, a3, "read");
    await work(h.pool, (tx) => endRun(tx, { id: task, attempts: 1 }, "done", "ok"));
    now = await kept(b.id);
    expect(now).toEqual(await rebuilt(b.id));
    expect(now.find((r) => r.path === "")).toMatchObject({ read: 1, reading: 0 });

    // A removed file leaves every folder above it, and its undo brings it back.
    const done = await work(h.pool, (tx) =>
      removeFile(tx, b.slug, a5, me, {
        level: 4,
        sections: ["A", "B", "C", "D", "E", "F", "G", "H"],
      }),
    );
    expect(done.change_set_id).toBeTruthy();
    now = await kept(b.id);
    expect(now).toEqual(await rebuilt(b.id));
    expect(now.find((r) => r.path === "Teklifler/2026/Ocak")).toBeUndefined();
    expect(now.find((r) => r.path === "")).toMatchObject({ files: 4, bytes: 1000 });
    await asOwner(
      "update change_set set state = 'undoing' where id = $1",
      [done.change_set_id],
      true,
    );
    await work(h.pool, (tx) => undoPage(tx, b.id, done.change_set_id));
    now = await kept(b.id);
    expect(now).toEqual(await rebuilt(b.id));
    expect(now.find((r) => r.path === "")).toMatchObject({ files: 5, bytes: 1500 });

    // A move (S4 will call this): a1 goes from the top into "Arşiv/2025".
    await asOwner("update record set path = 'Arşiv/2025' where id = $1", [a1], true);
    await work(h.pool, (tx) =>
      changeFileTotals(
        tx,
        b.id,
        { path: "", bytes: 100, level: "searchable", fault: false },
        { path: "Arşiv/2025", bytes: 100, level: "searchable", fault: false },
      ),
    );
    now = await kept(b.id);
    expect(now).toEqual(await rebuilt(b.id));
    expect(now.find((r) => r.path === "Arşiv")).toMatchObject({ files: 1 });
  });

  it("holds the rows' checks: the levels add up to the files and a fault is a file's", async () => {
    const b = await newBrain();
    await keep(b.id, "örnek.txt", "X", 5);
    await expect(
      asOwner("update file_total set listed = 0 where brain_id = $1 and path = 'X'", [b.id], true),
    ).rejects.toThrow();
  });

  it("is sealed: the access service sees only the Brain it named", async () => {
    const x = await newBrain();
    const y = await newBrain();
    await keep(x.id, "örnek-x.txt", "Gizli", 7);
    const seen = await work(h.pool, async (tx) => {
      await tx.query("select set_config('hq.brain', $1, true)", [y.id]);
      return tx.query("select path from file_total where brain_id = $1", [x.id]);
    });
    expect(seen).toEqual([]);
  });

  it("the rebuild of every Brain fills one that has no rows", async () => {
    const b = await newBrain();
    await keep(b.id, "örnek.txt", "Y/Z", 9);
    await asOwner("delete from file_total where brain_id = $1", [b.id], true);
    expect(await kept(b.id)).toEqual([]);
    const rows = await rebuilt(b.id);
    expect(rows.map((r) => r.path)).toEqual(["", "Y", "Y/Z"]);
  });
});
