// pnpm file:keep, signed in as hq_access: the Keep step of a file drop from a laptop.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  symlinkSync,
  truncateSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fileKeep } from "../../src/cli/files.js";
import { createData } from "../../src/data/index.js";
import { nodePool } from "../../src/platform/node.js";
import { ACCESS_URL, asOwner, OWNER_URL, unique } from "./support.js";

const REPO = join(import.meta.dirname, "..", "..", "..", "..");

const sha = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");

async function keep(
  slug: string,
  target: string,
  store: string,
  url = ACCESS_URL,
  more: string[] = [],
) {
  const lines: string[] = [];
  const status = await fileKeep(
    ["keep", slug, target, ...more],
    { ACCESS_DATABASE_URL: url, STORAGE_DIR: store },
    (line) => lines.push(line),
  );
  return { status, lines };
}

async function newBrain(state = "target") {
  const slug = unique();
  const rows = await asOwner<{ id: string }>(
    "insert into brain (kind, slug, name, state) values ('company', $1, $2, (case when $3::text = 'archived' then 'target' else $3::text end)) returning id",
    [slug, `Örnek ${slug}`, state],
  );
  // 0037: archived is a life, not a state: such a Brain is made as a target, then archived.
  if (state === "archived")
    await asOwner("update brain set life = 'archived' where id = $1", [rows[0]?.id]);
  const id = rows[0]?.id;
  if (!id) throw new Error("no Brain");
  return { id, slug };
}

type RecordRow = {
  id: string;
  title: string;
  path: string | null;
  origin: string;
  kind: string;
  sensitivity: number;
  state: string;
  sha256: string;
  bytes: string;
  storage_key: string;
  batch_id: string | null;
  meta: Record<string, string>;
  file_date: string | null;
};

const recordsOf = (brainId: string) =>
  asOwner<RecordRow>(
    `select id, title, path, origin, kind, sensitivity, state, sha256, bytes, storage_key,
            batch_id, meta,
            to_char(file_date at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as file_date
       from record where brain_id = $1 order by title`,
    [brainId],
    true,
  );

const tasksOf = (brainId: string) =>
  asOwner<{
    worker: string;
    kind: string;
    trigger: string;
    state: string;
    input: unknown;
    dedupe: string;
  }>(
    "select worker, kind, trigger, state, input, dedupe from task where brain_id = $1 order by created_at",
    [brainId],
  );

/** A folder to drop: Örnek/Teklifler/2026/teklif.txt, Örnek/not.md, a hidden file and folder, a link. */
function folder() {
  const root = mkdtempSync(join(tmpdir(), "hq-drop-"));
  const top = join(root, "Örnek");
  mkdirSync(join(top, "Teklifler", "2026"), { recursive: true });
  mkdirSync(join(top, ".git"));
  writeFileSync(join(top, "Teklifler", "2026", "teklif.txt"), "Örnek teklif: 12 kalem.");
  writeFileSync(join(top, "not.md"), "# Örnek not\n\nToplantı notu.");
  writeFileSync(join(top, ".gizli.txt"), "gizli");
  writeFileSync(join(top, ".git", "config"), "x");
  symlinkSync(join(top, "not.md"), join(top, "bağlantı.md"));
  const day = new Date("2024-01-05T00:00:00.250Z");
  utimesSync(join(top, "Teklifler", "2026", "teklif.txt"), day, day);
  const other = new Date("2023-06-01T08:30:15.000Z");
  utimesSync(join(top, "not.md"), other, other);
  return { root, top };
}

describe("pnpm file:keep", () => {
  it("a date that cannot be right is left empty and said", async () => {
    const brain = await newBrain();
    const store = mkdtempSync(join(tmpdir(), "hq-store-"));
    const dir = mkdtempSync(join(tmpdir(), "hq-bad-"));
    const epoch = join(dir, "sifir.txt");
    const future = join(dir, "gelecek.txt");
    writeFileSync(epoch, "Örnek sıfır tarih");
    writeFileSync(future, "Örnek gelecek tarih");
    utimesSync(epoch, new Date(0), new Date(0));
    utimesSync(future, new Date("2100-01-01T00:00:00Z"), new Date("2100-01-01T00:00:00Z"));
    const done = await keep(brain.slug, dir, store);
    expect(done.status).toBe(0);
    expect(done.lines.filter((l) => l.startsWith("no usable date, left empty:"))).toHaveLength(2);
    for (const r of await recordsOf(brain.id)) {
      expect(r.file_date).toBeNull();
      expect(r.meta.file_date).toBeUndefined();
    }
  });

  it("a single file: record.file_date is the file's own modified time, not today", async () => {
    const brain = await newBrain();
    const store = mkdtempSync(join(tmpdir(), "hq-store-"));
    const dir = mkdtempSync(join(tmpdir(), "hq-one-"));
    const file = join(dir, "eski.txt");
    writeFileSync(file, "Örnek eski dosya.");
    const old = new Date("2019-03-04T10:20:30.000Z");
    utimesSync(file, old, old);
    expect((await keep(brain.slug, file, store)).status).toBe(0);
    const [row] = await recordsOf(brain.id);
    expect(row?.file_date).toBe("2019-03-04T10:20:30.000Z");
  });

  it("keeps a folder as one batch: copies, records at level 3 and a parser task each", async () => {
    const brain = await newBrain();
    const other = await newBrain();
    const store = mkdtempSync(join(tmpdir(), "hq-store-"));
    const { top } = folder();
    const done = await keep(brain.slug, top, store);
    expect(done.status).toBe(0);
    expect(done.lines.slice(0, 2)).toEqual([
      "kept: Örnek/Teklifler/2026/teklif.txt",
      "kept: Örnek/not.md",
    ]);
    expect(done.lines).toContain("left out, hidden: 2");
    expect(done.lines).toContain("left out, links: 1");

    const records = await recordsOf(brain.id);
    expect(records.map((r) => [r.title, r.path])).toEqual([
      ["not.md", "Örnek"],
      ["teklif.txt", "Örnek/Teklifler/2026"],
    ]);
    const batch = records[0]?.batch_id;
    expect(batch).toMatch(/^[0-9a-f-]{36}$/);
    expect(done.lines.at(-1)).toBe(
      `Brain ${brain.slug}: 2 kept, 0 seen before, 0 too large. Batch ${batch}.`,
    );
    for (const r of records) {
      expect(r).toMatchObject({
        origin: "upload",
        kind: "file",
        sensitivity: 3,
        state: "received",
      });
      expect(r.batch_id).toBe(batch);
      expect(r.storage_key).toBe(`brains/${brain.id}/raw/${r.sha256}`);
      const copy = readFileSync(join(store, r.storage_key), "utf8");
      expect(sha(copy)).toBe(r.sha256);
      expect(Number(r.bytes)).toBe(Buffer.byteLength(copy));
      expect(r.meta.file_name).toBe(r.title);
    }
    // The record service reads the column. Nothing goes into meta.file_date any more.
    for (const r of records) expect(r.meta.file_date).toBeUndefined();
    // The column holds each file's own modified time, to the second, never today.
    expect(records[0]?.file_date).toBe("2023-06-01T08:30:15.000Z");
    expect(records[1]?.file_date).toBe("2024-01-05T00:00:00.250Z");

    const tasks = await tasksOf(brain.id);
    const byDedupe = (a: { dedupe: string }, b: { dedupe: string }) =>
      a.dedupe < b.dedupe ? -1 : 1;
    expect(tasks.sort(byDedupe)).toEqual(
      records
        .map((r) => ({
          worker: "parser",
          kind: "intake",
          trigger: "event",
          state: "queued",
          input: { record_id: r.id },
          dedupe: `parse:${r.id}`,
        }))
        .sort(byDedupe),
    );
    // The seal: nothing landed in another Brain.
    expect(await recordsOf(other.id)).toEqual([]);
    const audit = await asOwner<{ detail: Record<string, unknown> }>(
      "select detail from audit where action = 'files.keep' and object = $1",
      [`brain:${brain.id}`],
    );
    expect(audit.map((a) => a.detail)).toEqual([
      { kept: 2, seen_before: 0, too_large: 0, batch_id: batch },
    ]);
  });

  it("skips a file seen before in the same Brain and says so; another Brain keeps it", async () => {
    const brain = await newBrain();
    const store = mkdtempSync(join(tmpdir(), "hq-store-"));
    const { top } = folder();
    writeFileSync(join(top, "kopya.md"), readFileSync(join(top, "not.md")));
    const first = await keep(brain.slug, top, store);
    expect(first.lines).toContain(
      'seen before, skipped: Örnek/not.md (the same file as "kopya.md")',
    );
    const again = await keep(brain.slug, top, store);
    expect(again.status).toBe(0);
    expect(again.lines.at(-1)).toMatch(
      new RegExp(
        `^Brain ${brain.slug}: 0 kept, 3 seen before, 0 too large\\. Batch [0-9a-f-]{36}\\.$`,
      ),
    );
    expect(await recordsOf(brain.id)).toHaveLength(2);
    expect(await tasksOf(brain.id)).toHaveLength(2);

    const other = await newBrain();
    expect((await keep(other.slug, top, store)).status).toBe(0);
    expect(await recordsOf(other.id)).toHaveLength(2);
  });

  it("a single file is no batch and has no folder path", async () => {
    const brain = await newBrain();
    const store = mkdtempSync(join(tmpdir(), "hq-store-"));
    const file = join(mkdtempSync(join(tmpdir(), "hq-drop-")), "örnek.txt");
    writeFileSync(file, `Örnek ${unique()}`);
    const done = await keep(brain.slug, file, store);
    expect(done.lines).toEqual([
      "kept: örnek.txt",
      `Brain ${brain.slug}: 1 kept, 0 seen before, 0 too large.`,
    ]);
    const records = await recordsOf(brain.id);
    expect(records.map((r) => [r.path, r.batch_id])).toEqual([[null, null]]);
  });

  it("keeps the contract's limits: 50 MB a file, 500 files a drop", async () => {
    const brain = await newBrain();
    const store = mkdtempSync(join(tmpdir(), "hq-store-"));
    const root = mkdtempSync(join(tmpdir(), "hq-drop-"));
    const top = join(root, "Örnek");
    mkdirSync(top);
    writeFileSync(join(top, "büyük.bin"), "");
    truncateSync(join(top, "büyük.bin"), 50 * 1024 * 1024 + 1);
    writeFileSync(join(top, "küçük.txt"), "Örnek");
    const big = await keep(brain.slug, top, store);
    expect(big.lines[0]).toBe("not kept, too large: Örnek/büyük.bin (50.0 MB, the limit is 50 MB)");
    expect((await recordsOf(brain.id)).map((r) => r.title)).toEqual(["küçük.txt"]);

    const many = join(root, "Çok");
    mkdirSync(many);
    for (let n = 0; n < 501; n += 1) writeFileSync(join(many, `${n}.txt`), `Örnek ${n}`);
    const refused = await keep(brain.slug, many, store);
    expect(refused).toEqual({
      status: 1,
      lines: ["501 files: a drop may hold 500 at most. Nothing was kept."],
    });
    expect(await recordsOf(brain.id)).toHaveLength(1);
  });

  it("refuses a Brain that is not there or is archived, and wrong use", async () => {
    const store = mkdtempSync(join(tmpdir(), "hq-store-"));
    const { top } = folder();
    expect(await keep("ornek-yok", top, store)).toEqual({
      status: 1,
      lines: ["no Brain with the slug ornek-yok"],
    });
    const archived = await newBrain("archived");
    expect((await keep(archived.slug, top, store)).status).toBe(1);
    expect(await recordsOf(archived.id)).toEqual([]);
    expect((await keep(archived.slug, join(top, "yok"), store)).lines).toEqual([
      `nothing at ${join(top, "yok")}`,
    ]);
    for (const args of [[], ["keep"], ["keep", "x"], ["keep", "x", "y", "z"], ["drop", "x", "y"]]) {
      const lines: string[] = [];
      expect(await fileKeep(args, { ACCESS_DATABASE_URL: ACCESS_URL }, (l) => lines.push(l))).toBe(
        2,
      );
      expect(lines).toEqual([
        "usage: pnpm file:keep <brain-slug> <file-or-folder> [--passages-only]",
      ]);
    }
  });

  it("marks a file kept with --passages-only so that no Reader follows it (B3)", async () => {
    const brain = await newBrain();
    const store = mkdtempSync(join(tmpdir(), "hq-store-"));
    const drop = mkdtempSync(join(tmpdir(), "hq-drop-"));
    writeFileSync(join(drop, "örnek-toplu.txt"), `Örnek toplu ${unique()}`);
    writeFileSync(join(drop, "örnek-tek.txt"), `Örnek tek ${unique()}`);
    const bulk = await keep(brain.slug, join(drop, "örnek-toplu.txt"), store, ACCESS_URL, [
      "--passages-only",
    ]);
    const plain = await keep(brain.slug, join(drop, "örnek-tek.txt"), store);
    expect([bulk.status, plain.status]).toEqual([0, 0]);
    const rows = await recordsOf(brain.id);
    expect(rows.map((r) => [r.title, r.meta.passages_only ?? null])).toEqual([
      ["örnek-tek.txt", null],
      ["örnek-toplu.txt", "yes"],
    ]);
    // Both still get the parser's task: the flag changes only what follows the reading.
    expect((await tasksOf(brain.id)).filter((t) => t.worker === "parser")).toHaveLength(2);
  });

  it("does not follow a link given as the file or folder to keep", async () => {
    const brain = await newBrain();
    const store = mkdtempSync(join(tmpdir(), "hq-store-"));
    const drop = mkdtempSync(join(tmpdir(), "hq-drop-"));
    const file = join(drop, "örnek.txt");
    writeFileSync(file, `Örnek ${unique()}`);
    const link = join(drop, "bağlantı.txt");
    symlinkSync(file, link);
    const done = await keep(brain.slug, link, store);
    expect(done).toEqual({
      status: 0,
      lines: ["left out, links: 1", `Brain ${brain.slug}: 0 kept, 0 seen before, 0 too large.`],
    });
    expect(await recordsOf(brain.id)).toEqual([]);
  });

  it("keeps one file dropped twice at the same moment once, and says the other was seen", async () => {
    const brain = await newBrain();
    const pool = nodePool(ACCESS_URL, () => undefined);
    try {
      const data = createData(pool);
      const sha256 = sha(`Örnek ${unique()}`);
      const file = (name: string) => ({
        brainId: brain.id,
        name,
        path: null,
        bytes: 5,
        sha256,
        storageKey: `brains/${brain.id}/raw/${sha256}`,
        batchId: null,
        fileDate: null,
      });
      const both = await Promise.all([
        data.keepFile(file("örnek-1.txt")),
        data.keepFile(file("örnek-2.txt")),
      ]);
      expect(both.filter((r) => r.kept)).toHaveLength(1);
      const other = both.find((r) => !r.kept);
      const winner = (await recordsOf(brain.id)).map((r) => r.title);
      expect(winner).toHaveLength(1);
      expect(other).toEqual({ kept: false, sameAs: winner[0] });
      expect(await tasksOf(brain.id)).toHaveLength(1);
    } finally {
      await pool.end();
    }
  });

  it("refuses the owner's login: it signs in as the service, never as the owner", async () => {
    const brain = await newBrain();
    const store = mkdtempSync(join(tmpdir(), "hq-store-"));
    await expect(keep(brain.slug, folder().top, store, OWNER_URL)).rejects.toThrow(
      /can skip the Brain seal/,
    );
    expect(await recordsOf(brain.id)).toEqual([]);
  });

  it("runs from the repository root as pnpm file:keep", async () => {
    const brain = await newBrain();
    const store = mkdtempSync(join(tmpdir(), "hq-store-"));
    const file = join(mkdtempSync(join(tmpdir(), "hq-drop-")), "örnek.txt");
    writeFileSync(file, `Örnek ${unique()}`);
    const done = spawnSync("pnpm", ["--silent", "file:keep", brain.slug, file], {
      cwd: REPO,
      env: { ...process.env, ACCESS_DATABASE_URL: ACCESS_URL, STORAGE_DIR: store },
      encoding: "utf8",
      timeout: 30_000,
    });
    expect(done.stderr).toBe("");
    expect(done.stdout.trim().split("\n")[0]).toBe("kept: örnek.txt");
    expect(done.status).toBe(0);
  }, 10_000);

  describe("the exam's folders are never loaded (E6)", () => {
    const drop = () => mkdtempSync(join(tmpdir(), "hq-drop-"));

    it.each([["exam"], ["product/proof"], ["Exam"]])(
      "refuses a file under %s, and keeps nothing",
      async (folder) => {
        const brain = await newBrain();
        const store = mkdtempSync(join(tmpdir(), "hq-store-"));
        const dir = join(drop(), ...folder.split("/"));
        mkdirSync(dir, { recursive: true });
        const file = join(dir, "sorular.yaml");
        writeFileSync(file, `Örnek ${unique()} gerçek cevap burada yazıyor`);
        const done = await keep(brain.slug, file, store);
        expect(done.status).toBe(1);
        expect(done.lines.join("\n")).toMatch(/never loaded into a Brain/);
        expect(await recordsOf(brain.id)).toEqual([]);
        // The same folder as a whole, too.
        expect((await keep(brain.slug, dir, store)).status).toBe(1);
        expect(await recordsOf(brain.id)).toEqual([]);
      },
    );

    it("refuses a path that reaches the folder through a link", async () => {
      const brain = await newBrain();
      const store = mkdtempSync(join(tmpdir(), "hq-store-"));
      const root = drop();
      mkdirSync(join(root, "exam"));
      writeFileSync(join(root, "exam", "a.txt"), `Örnek ${unique()}`);
      symlinkSync(join(root, "exam"), join(root, "gunluk"));
      const done = await keep(brain.slug, join(root, "gunluk", "a.txt"), store);
      expect(done.status).toBe(1);
      expect(await recordsOf(brain.id)).toEqual([]);
    });

    it("a parent folder is loaded without its exam folder, and says so", async () => {
      const brain = await newBrain();
      const store = mkdtempSync(join(tmpdir(), "hq-store-"));
      const root = join(drop(), "ornek-klasor");
      mkdirSync(join(root, "exam"), { recursive: true });
      mkdirSync(join(root, "notlar"));
      writeFileSync(join(root, "exam", "cevap.txt"), `Örnek cevap ${unique()}`);
      writeFileSync(join(root, "notlar", "not.txt"), `Örnek not ${unique()}`);
      const done = await keep(brain.slug, root, store);
      expect(done.status).toBe(0);
      expect(done.lines).toContain("left out, exam folders: 1");
      expect((await recordsOf(brain.id)).map((r) => r.title)).toEqual(["not.txt"]);
    });

    it("a folder that only looks like an exam folder is loaded", async () => {
      const brain = await newBrain();
      const store = mkdtempSync(join(tmpdir(), "hq-store-"));
      const dir = join(drop(), "examples");
      mkdirSync(dir);
      const file = join(dir, "a.txt");
      writeFileSync(file, `Örnek ${unique()}`);
      expect((await keep(brain.slug, file, store)).status).toBe(0);
    });
  });
});
