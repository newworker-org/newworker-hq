// What the loop does besides tasks (task F1): it folds the count deltas, and it aborts uploads that
// have been sending for 7 days. Against a real database and a folder store.

import { mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createData } from "../../src/data/index.js";
import { folderStore, nodePool } from "../../src/platform/node.js";
import type { ModelProvider } from "../../src/platform/types.js";
import { type LoopDeps, tick } from "../../src/work/run.js";
import { TestClock } from "../support/platform.js";
import { ACCESS_URL, asOwner, OWNER_URL, unique } from "./support.js";

const noProvider: ModelProvider = {
  complete: () => Promise.reject(new Error("this test calls no model")),
} as unknown as ModelProvider;

let pool: ReturnType<typeof nodePool>;
// The Brains this file made. The suite shares one database, and a tick folds every Brain it is given: run late,
// after other files left thousands of deltas behind, a fold of them all passed 60 s in CI. So the loop here is
// shown only this file's Brains; what a tick does with them is unchanged.
const mine = new Set<string>();
const brain = async () => {
  const id = (
    await asOwner<{ id: string }>(
      "insert into brain (kind, slug, name, state) values ('company', $1, 'Örnek Yük A.Ş.', 'customer') returning id::text",
      [unique("ornek-yuk")],
    )
  )[0]?.id as string;
  mine.add(id);
  return id;
};

const deltas = async (brainId: string) =>
  Number(
    (
      await asOwner<{ n: string }>(
        "select count(*)::text as n from tally_delta where brain_id = $1",
        [brainId],
        true,
      )
    )[0]?.n,
  );
const sums = (brainId: string) =>
  asOwner<{ key: string; n: string }>(
    "select key, sum(n)::text as n from tally_sum where brain_id = $1 group by key order by key",
    [brainId],
    true,
  );

beforeAll(() => {
  pool = nodePool(ACCESS_URL, () => {});
});
afterAll(() => pool.end());

function onlyMine(data: ReturnType<typeof createData>): ReturnType<typeof createData> {
  return {
    ...data,
    brainsForDrift: async () => (await data.brainsForDrift()).filter((b) => mine.has(b.id)),
  };
}

function loopDeps(clock: TestClock, files?: ReturnType<typeof folderStore>): LoopDeps {
  return {
    data: onlyMine(createData(pool)),
    provider: noProvider,
    clock,
    log: () => {},
    handlers: {},
    ...(files ? { files } : {}),
  };
}

describe("the counts are folded by the loop", () => {
  it("one tick folds a Brain with more than 1,000 deltas and leaves another's alone", async () => {
    const a = await brain();
    const b = await brain();
    const owner = new pg.Client({ connectionString: OWNER_URL });
    await owner.connect();
    try {
      await owner.query("begin");
      await owner.query("set local hq.all_brains = 'on'");
      // One statement for each fact: a statement makes its own delta rows.
      for (let i = 0; i < 1200; i++) {
        await owner.query(
          `insert into claim (brain_id, kind, section_code, short, body, origin, seen_by)
           values ($1, 'fact', 'B', 'Örnek', $2, 'hand', 'room')`,
          [a, `Örnek cümle ${i}.`],
        );
      }
      for (let i = 0; i < 5; i++) {
        await owner.query(
          `insert into claim (brain_id, kind, section_code, short, body, origin, seen_by)
           values ($1, 'fact', 'B', 'Örnek', $2, 'hand', 'room')`,
          [b, `Örnek B cümle ${i}.`],
        );
      }
      await owner.query("commit");
    } finally {
      await owner.end();
    }
    const beforeA = await deltas(a);
    const beforeB = await deltas(b);
    expect(beforeA).toBeGreaterThan(1000);
    expect(beforeB).toBeGreaterThan(0);
    const sumA = await sums(a);
    const sumB = await sums(b);
    expect(sumA.some((s) => s.n === "1200")).toBe(true);

    const clock = new TestClock();
    expect((await tick(loopDeps(clock))).kind).toBe("idle");

    expect(await deltas(a)).toBe(0);
    expect(await sums(a)).toEqual(sumA);
    // Brain B has too few to be worth a fold: its deltas stay, and its counts read the same.
    expect(await deltas(b)).toBe(beforeB);
    expect(await sums(b)).toEqual(sumB);
  }, 60_000);

  it("is looked at once a minute, not at every tick", async () => {
    const a = await brain();
    const clock = new TestClock();
    const deps = loopDeps(clock);
    await tick(deps);
    await asOwner(
      "insert into claim (brain_id, kind, section_code, short, body, origin, seen_by) values ($1, 'fact', 'B', 'Örnek', 'Örnek.', 'hand', 'room')",
      [a],
      true,
    );
    const before = await deltas(a);
    await tick(deps);
    expect(await deltas(a)).toBe(before);
  });
});

describe("uploads left sending are aborted by the loop", () => {
  it("an 8-day-old upload ends aborted and its parts are gone; a 6-day-old one stays", async () => {
    const root = mkdtempSync(join(tmpdir(), "hq-abort-"));
    const store = folderStore(root);
    const x = await brain();
    const batch = "00000000-0000-4000-8000-0000000000b9";
    await asOwner("insert into batch (id, brain_id) values ($1, $2)", [batch, x], true);
    const make = async (days: number) => {
      const key = `brains/${x}/up/${unique("u")
        .replace(/[^0-9a-f]/g, "0")
        .padEnd(36, "0")}`;
      const { uploadId } = await store.startParts(key, "ab".repeat(32));
      const rows = await asOwner<{ id: string }>(
        `insert into upload (brain_id, batch_id, name, bytes, sha256, how, storage_key, r2_upload_id,
                             part_bytes, parts, made_at)
         values ($1, $2, 'buyuk.bin', 9437184, $3, 'parts', $4, $5, 8388608, 2,
                 now() - make_interval(days => $6))
         returning id`,
        [x, batch, "ab".repeat(32), key, uploadId, days],
        true,
      );
      return { id: rows[0]?.id as string, uploadId };
    };
    const old = await make(8);
    const fresh = await make(6);
    expect(readdirSync(join(root, ".parts")).sort()).toEqual([old.uploadId, fresh.uploadId].sort());

    await tick(loopDeps(new TestClock(), store));

    const state = async (id: string) =>
      (
        await asOwner<{ state: string; ended: boolean }>(
          "select state, ended_at is not null as ended from upload where id = $1",
          [id],
          true,
        )
      )[0];
    expect(await state(old.id)).toEqual({ state: "aborted", ended: true });
    expect(await state(fresh.id)).toEqual({ state: "sending", ended: false });
    expect(readdirSync(join(root, ".parts"))).toEqual([fresh.uploadId]);
  });
});
