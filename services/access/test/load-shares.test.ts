// B3: shares of passages, the worker that needs no database, and the import's refusals.
// The fake meaning provider only: no model is downloaded. Made-up "Örnek" text only.

import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  existingShares,
  importVectors,
  PIECE_SIZE,
  readShare,
  type ShareLine,
  textHash,
  workShare,
  writeShares,
} from "../src/load/shares.js";
import { fakeMeaning, type MeaningProvider } from "../src/model/meaning.js";

const META = { model: "ornek-model", build: "ornek-build" };
const dirOf = () => mkdtempSync(join(tmpdir(), "hq-shares-"));
const rowsOf = (n: number, from = 0): ShareLine[] =>
  Array.from({ length: n }, (_, i) => {
    const text = `Örnek cümle ${from + i} ${"söz ".repeat((from + i) % 7)}`.trim();
    return {
      id: `00000000-0000-4000-8000-${String(from + i).padStart(12, "0")}`,
      hash: textHash(text),
      text,
    };
  });
const say = () => {};

describe("export of a share with a line of context (task S3)", () => {
  it("names the way the text was made in the header, and the hash is of the text with the line", () => {
    const dir = dirOf();
    const row = { id: "00000000-0000-4000-8000-000000000001", text: "Örnek belge\nÖrnek gövde" };
    writeShares(dir, [{ ...row, hash: textHash(row.text) }], 1, { ...META, textBuild: "line-1" });
    const got = readShare(join(dir, "shares", "share-001.jsonl"));
    expect(got.header.textBuild).toBe("line-1");
    expect(got.rows[0]?.hash).not.toBe(textHash("Örnek gövde"));
  });
});

describe("export", () => {
  it("deals the passages out in turn and never puts one passage in two shares", () => {
    const dir = dirOf();
    const first = writeShares(dir, rowsOf(10), 3, META);
    expect(first.written.map((w) => [w.share, w.count])).toEqual([
      ["share-001", 4],
      ["share-002", 3],
      ["share-003", 3],
    ]);
    expect(readShare(join(dir, "shares", "share-001.jsonl")).header).toMatchObject({
      ...META,
      count: 4,
    });
    // Ten again and five new: only the five new ones are written, in shares after the highest.
    const second = writeShares(dir, rowsOf(15), 2, META);
    expect(second.leftOut).toBe(10);
    expect(second.written.map((w) => [w.share, w.count])).toEqual([
      ["share-004", 3],
      ["share-005", 2],
    ]);
    expect(existingShares(dir).ids.size).toBe(15);
    // Nothing new: nothing written.
    expect(writeShares(dir, rowsOf(15), 2, META).written).toEqual([]);
  });
});

describe("the worker", () => {
  const prepare = (n: number) => {
    const dir = dirOf();
    writeShares(dir, rowsOf(n), 1, META);
    return { dir, file: join(dir, "shares", "share-001.jsonl"), out: join(dir, "vectors") };
  };
  const counting = () => {
    const sent: string[] = [];
    const inner = fakeMeaning();
    const provider: MeaningProvider = {
      embed: async (texts) => {
        sent.push(...texts);
        return inner.embed(texts);
      },
    };
    return { provider, sent };
  };

  it("writes pieces and a DONE mark; a second launch does nothing more", async () => {
    const { file, out } = prepare(PIECE_SIZE * 2 + 5);
    const a = counting();
    const done = await workShare({
      shareFile: file,
      outDir: out,
      embed: a.provider,
      serverBuild: META.build,
      maxMs: 1e9,
      say,
    });
    expect(done).toMatchObject({ finished: true, pieces: 3, written: 3 });
    expect(a.sent).toHaveLength(PIECE_SIZE * 2 + 5);
    expect(readdirSync(join(out, "share-001")).sort()).toEqual([
      "00000.jsonl",
      "00001.jsonl",
      "00002.jsonl",
      "DONE",
    ]);
    const again = counting();
    const second = await workShare({
      shareFile: file,
      outDir: out,
      embed: again.provider,
      serverBuild: META.build,
      maxMs: 1e9,
      say,
    });
    expect(second).toMatchObject({ finished: true, written: 0 });
    expect(again.sent).toEqual([]);
  });

  it("stops at its time limit and goes on from the last whole piece", async () => {
    const { file, out } = prepare(PIECE_SIZE * 3);
    let clock = 0;
    const a = counting();
    const slow: MeaningProvider = {
      embed: async (t) => {
        clock += 10; // each call to the server takes 10 ms
        return a.provider.embed(t);
      },
    };
    const first = await workShare({
      shareFile: file,
      outDir: out,
      embed: slow,
      serverBuild: META.build,
      maxMs: 100,
      say,
      now: () => clock,
    });
    expect(first.finished).toBe(false);
    expect(first.piecesDone).toBeLessThan(3);
    expect(existsSync(join(out, "share-001", "DONE"))).toBe(false);
    // A piece cut short (a half-written file) is not whole and is worked again.
    const half = join(out, "share-001", "00002.jsonl");
    writeFileSync(
      half,
      `${readFileSync(join(out, "share-001", "00000.jsonl"), "utf8")
        .split("\n")
        .slice(0, 3)
        .join("\n")}\n`,
    );
    const b = counting();
    const second = await workShare({
      shareFile: file,
      outDir: out,
      embed: b.provider,
      serverBuild: META.build,
      maxMs: 1e9,
      say,
    });
    expect(second.finished).toBe(true);
    expect(a.sent.length + b.sent.length).toBeGreaterThanOrEqual(PIECE_SIZE * 3);
    expect(b.sent.length).toBeLessThan(PIECE_SIZE * 3);
    expect(existsSync(join(out, "share-001", "DONE"))).toBe(true);
  });

  it("refuses a share with a line whose text does not match its hash, and writes nothing", async () => {
    const { file, out } = prepare(5);
    const all = readFileSync(file, "utf8").split("\n");
    const row = JSON.parse(all[2] as string) as ShareLine;
    all[2] = JSON.stringify({ ...row, text: `${row.text} değişti` });
    writeFileSync(file, all.join("\n"));
    await expect(
      workShare({
        shareFile: file,
        outDir: out,
        embed: fakeMeaning(),
        serverBuild: META.build,
        maxMs: 1e9,
        say,
      }),
    ).rejects.toThrow(/does not match its hash/);
    expect(existsSync(join(out, "share-001"))).toBe(false);
  });

  it("writes the same vectors as embedding the texts directly (cosine 1 to seven places)", async () => {
    const { dir, file, out } = prepare(40);
    await workShare({
      shareFile: file,
      outDir: out,
      embed: fakeMeaning(),
      serverBuild: META.build,
      maxMs: 1e9,
      say,
    });
    const texts = new Map(readShare(file).rows.map((r) => [r.id, r.text]));
    let checked = 0;
    for (const piece of readdirSync(join(out, "share-001")).filter((f) => f.endsWith(".jsonl"))) {
      const lines = readFileSync(join(out, "share-001", piece), "utf8")
        .split("\n")
        .filter(Boolean)
        .slice(1);
      for (const l of lines) {
        const { id, vector } = JSON.parse(l) as { id: string; vector: number[] };
        const direct = (await fakeMeaning().embed([texts.get(id) as string]))
          .vectors[0] as number[];
        const dot = direct.reduce((a, x, i) => a + x * (vector[i] ?? 0), 0);
        const na = Math.sqrt(direct.reduce((a, x) => a + x * x, 0));
        const nb = Math.sqrt(vector.reduce((a, x) => a + x * x, 0));
        expect(dot / (na * nb)).toBeGreaterThan(0.9999999);
        checked++;
      }
    }
    expect(checked).toBe(40);
    expect(dir).toBeTruthy();
  });

  it("refuses a meaning server that runs another build", async () => {
    const { file, out } = prepare(3);
    await expect(
      workShare({
        shareFile: file,
        outDir: out,
        embed: fakeMeaning(),
        serverBuild: "baska-build",
        maxMs: 1e9,
        say,
      }),
    ).rejects.toThrow(/baska-build/);
    expect(existsSync(join(out, "share-001"))).toBe(false);
  });
});

describe("the import", () => {
  async function made(n: number) {
    const dir = dirOf();
    const rows = rowsOf(n);
    writeShares(dir, rows, 1, META);
    await workShare({
      shareFile: join(dir, "shares", "share-001.jsonl"),
      outDir: join(dir, "vectors"),
      embed: fakeMeaning(),
      serverBuild: META.build,
      maxMs: 1e9,
      say,
    });
    return { dir, rows };
  }
  const run = async (
    dir: string,
    current: Map<string, string>,
    over: Partial<typeof META> = {},
  ) => {
    const written: string[] = [];
    const result = await importVectors({
      dir,
      model: over.model ?? META.model,
      build: over.build ?? META.build,
      texts: async (ids) =>
        ids.flatMap((id) => (current.has(id) ? [{ id, text: current.get(id) as string }] : [])),
      write: async (rows) => {
        written.push(...rows.map((r) => r.id));
        return rows.length;
      },
      say,
    });
    return { result, written };
  };

  it("writes the vectors whose passage text is the one that was exported", async () => {
    const { dir, rows } = await made(20);
    const { result, written } = await run(dir, new Map(rows.map((r) => [r.id, r.text])));
    expect(result.written).toBe(20);
    expect(written).toHaveLength(20);
  });

  it("refuses a vector whose passage text changed, and one whose passage is gone", async () => {
    const { dir, rows } = await made(20);
    const current = new Map(rows.map((r) => [r.id, r.text]));
    current.set(rows[3]?.id as string, "Örnek başka bir metin");
    current.delete(rows[4]?.id as string);
    const { result, written } = await run(dir, current);
    expect(result.refused).toEqual({ model: 0, hash: 1, gone: 1, size: 0 });
    expect(written).toHaveLength(18);
    expect(written).not.toContain(rows[3]?.id);
  });

  it("refuses every vector when the model name or the build differs", async () => {
    const { dir, rows } = await made(20);
    const current = new Map(rows.map((r) => [r.id, r.text]));
    for (const over of [{ model: "baska-model" }, { build: "baska-build" }]) {
      const { result, written } = await run(dir, current, over);
      expect(result.refused.model).toBe(20);
      expect(written).toEqual([]);
    }
  });

  it("with a list of shares, reads only their folders", async () => {
    const { dir, rows } = await made(20);
    const current = new Map(rows.map((r) => [r.id, r.text]));
    const none = await importVectors({
      dir,
      ...META,
      shares: ["share-002"],
      texts: async (ids) => ids.map((id) => ({ id, text: current.get(id) as string })),
      write: async (r) => r.length,
      say,
    });
    expect(none).toMatchObject({ written: 0, pieces: 0 });
    const one = await importVectors({
      dir,
      ...META,
      shares: ["share-001"],
      texts: async (ids) => ids.map((id) => ({ id, text: current.get(id) as string })),
      write: async (r) => r.length,
      say,
    });
    expect(one.written).toBe(20);
  });
});
