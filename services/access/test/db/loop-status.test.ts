// pnpm loop:status, against a real database, signed in as hq_access: counts and times, and no seeded name.
// Rows are made as the owner with names that start with "Örnek". Other test files write tasks at the same
// moment, so each check looks at this file's own worker names (made unique) and never at a total.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loopStatusCommand } from "../../src/cli/loop-status.js";
import { createData } from "../../src/data/index.js";
import { nodePool } from "../../src/platform/node.js";
import { ACCESS_URL, asOwner, unique } from "./support.js";

const pool = nodePool(ACCESS_URL, () => {});
const data = createData(pool);

describe("loop status", () => {
  const w = unique("ornek-w");
  const others = unique("ornek-v");
  let brain = "";
  const secrets = [
    "Örnek Gizli Şirket",
    "Örnek dosya adı.pdf",
    "Örnek not metni",
    "Örnek hata cümlesi",
    "ornek-gizli.example.com",
    "Örnek hedef",
  ];

  /** One task, made as the owner. "ago" is how long ago it was made; "lease" how long ago its lease ended. */
  async function task(worker: string, state: string, ago: string, lease: string | null = null) {
    const rows = await asOwner<{ id: string }>(
      `insert into task (brain_id, worker, trigger, state, handover, created_at, lease_until)
       values ($1, $2, 'hand', $3, 'Örnek not metni', now() - $4::interval,
               case when $5::text is null then null else now() - $5::interval end) returning id::text`,
      [brain, worker, state, ago, lease],
    );
    return rows[0]?.id ?? "";
  }

  beforeAll(async () => {
    brain =
      (
        await asOwner<{ id: string }>(
          "insert into brain (kind, slug, name) values ('company', $1, $2) returning id::text",
          [unique("ornek-gizli-slug"), secrets[0]],
        )
      )[0]?.id ?? "";
    // 2 queued (the oldest 2 hours old), 1 running with a lease that ran out, 1 done, 2 failed.
    await task(w, "queued", "2 hours");
    await task(w, "queued", "1 minute");
    const running = await task(w, "running", "3 hours", "1 minute");
    const done = await task(w, "done", "10 minutes");
    const failed = await task(w, "failed", "20 minutes");
    await task(others, "failed", "30 minutes");
    await asOwner(
      `insert into worker_beat (worker, task_id, state, target, at)
       values ($1, $2, 'working', $3, now() - interval '12 seconds')`,
      [w, running, secrets[5]],
    );
    await asOwner(
      `insert into run_step (task_id, n, brain_id, worker, kind, verb, target, state, error, reason)
       values ($1, 1, $2, $3, 'tool', 'read', $4, 'ok', null, null),
              ($5, 1, $2, $3, 'tool', 'read', $4, 'failed', $6, 'timeout'),
              ($5, 2, $2, $3, 'note', 'failed', 'round pass 1 PLAN', 'failed',
               'The worker''s code failed: Error: The file gate answered 502. ' || $6, null)`,
      [done, brain, w, secrets[1], failed, secrets[3]],
    );
  });

  afterAll(async () => {
    await pool.end();
  });

  it("counts tasks by state, the oldest queued, the beat, the failed task and its code", async () => {
    const s = await data.loopStatus();
    const mine = s.tasks.filter((t) => t.worker === w);
    expect(Object.fromEntries(mine.map((t) => [t.state, t.count]))).toEqual({
      queued: 2,
      running: 1,
      done: 1,
      failed: 1,
    });
    expect(s.queued.oldestSeconds ?? 0).toBeGreaterThanOrEqual(7200);
    expect(s.queued.due).toBeGreaterThanOrEqual(2);
    expect(s.oldestRunning?.ageSeconds ?? 0).toBeGreaterThanOrEqual(10800);
    expect(s.oldestRunning?.leaseRanOut).toBe(true);
    expect(s.createdLastHour).toBeGreaterThanOrEqual(4);
    expect(s.endedLastHour).toBeGreaterThanOrEqual(2);
    const beat = s.beats.find((b) => b.worker === w);
    expect(beat?.rows).toBe(1);
    expect(beat?.secondsSince).toBeGreaterThanOrEqual(12);
    expect(beat?.secondsSince).toBeLessThan(60);
    const failed = s.failed.find((f) => f.worker === w);
    expect(failed?.reason).toBe("timeout");
    expect(failed?.errorClass).toBe("Error file_gate_502");
    expect(failed?.steps).toEqual([
      { verb: "failed", kind: "note", state: "failed", target: "round pass 1 PLAN" },
      { verb: "read", kind: "tool", state: "failed", target: null },
    ]);
    expect(s.failed.length).toBeLessThanOrEqual(5);
  });

  it("times a recent file's tasks step by step (J3)", async () => {
    const fw = unique("ornek-f");
    // An hour ahead, so this file is the newest even with other test files writing parser tasks.
    const root = (
      await asOwner<{ id: string }>(
        `insert into task (brain_id, worker, kind, trigger, state, created_at)
         values ($1, 'parser', 'intake', 'hand', 'done', now() + interval '1 hour' - interval '1 minute') returning id::text`,
        [brain],
      )
    )[0]?.id;
    const child = (
      await asOwner<{ id: string }>(
        `insert into task (brain_id, worker, kind, trigger, state, parent_id, created_at)
         values ($1, $2, 'intake', 'event', 'done', $3, now() + interval '1 hour' - interval '40 seconds') returning id::text`,
        [brain, fw, root],
      )
    )[0]?.id;
    await asOwner(
      `insert into run_step (task_id, n, brain_id, worker, kind, verb, target, state, at)
       values ($1, 1, $3, 'parser', 'tool', 'read', $4, 'ok', now() + interval '1 hour' - interval '50 seconds'),
              ($1, 2, $3, 'parser', 'action', 'queued', $4, 'ok', now() + interval '1 hour' - interval '45 seconds'),
              ($2, 1, $3, $5, 'note', 'ran', null, 'ok', now() + interval '1 hour' - interval '30 seconds'),
              ($2, 2, $3, $5, 'note', 'ran', null, 'ok', now() + interval '1 hour' - interval '10 seconds')`,
      [root, child, brain, secrets[1], fw],
    );
    // Thread L: two model calls of the child, 4.2 s and 3.1 s, 900 and 1,100 tokens written.
    await asOwner(
      `insert into run_step (task_id, n, brain_id, worker, kind, verb, target, state, at, model, ms, tokens_out)
       values ($1, 3, $2, $3, 'tool', 'asked', null, 'ok', now() + interval '1 hour' - interval '20 seconds', 'ornek-model', 4200, 900),
              ($1, 4, $2, $3, 'tool', 'asked', null, 'ok', now() + interval '1 hour' - interval '15 seconds', 'ornek-model', 3100, 1100)`,
      [child, brain, fw],
    );
    // Thread M: the child's first step that wrote facts, 35 s after the file's task was made.
    await asOwner(
      `insert into run_step (task_id, n, brain_id, worker, kind, verb, target, state, at, claims)
       values ($1, 5, $2, $3, 'action', 'wrote', null, 'ok', now() + interval '1 hour' - interval '25 seconds', 7),
              ($1, 6, $2, $3, 'action', 'wrote', null, 'ok', now() + interval '1 hour' - interval '22 seconds', 3)`,
      [child, brain, fw],
    );
    const s = await data.loopStatus();
    const file = s.files6h.find((f) => f.tasks.some((t) => t.worker === fw));
    expect(file?.tasks.map((t) => [t.worker, t.depth, t.state])).toEqual([
      ["parser", 0, "done"],
      [fw, 1, "done"],
    ]);
    const [p, c] = file?.tasks ?? [];
    expect(p?.waitSeconds).toBeGreaterThanOrEqual(9);
    expect(p?.workSeconds).toBe(5);
    expect(c?.workSeconds).toBe(20);
    expect(file?.firstFactsSeconds).toBe(35);
    expect(c?.sinceFileSeconds ?? 0).toBeGreaterThanOrEqual(49);
    expect([p?.modelCalls, p?.modelSeconds, p?.tokensOut]).toEqual([0, null, null]);
    expect([c?.modelCalls, c?.modelSeconds, c?.tokensOut]).toEqual([2, 7, 2000]);
  });

  it("reads the file reader's queue and the rounds' states", async () => {
    await asOwner(
      `insert into task (brain_id, worker, kind, trigger, state, created_at)
       values ($1, 'parser', 'intake', 'hand', 'queued', now() - interval '3 hours'),
              ($1, 'research-plan', 'research', 'hand', 'queued', now() - interval '2 hours')`,
      [brain],
    );
    const s = await data.loopStatus();
    expect(s.files.states.find((x) => x.state === "queued")?.count).toBeGreaterThanOrEqual(1);
    expect(s.files.oldestQueuedSeconds ?? 0).toBeGreaterThanOrEqual(10800);
    expect(s.rounds.states.find((x) => x.state === "queued")?.count).toBeGreaterThanOrEqual(1);
    expect(s.rounds.oldestOpenSeconds ?? 0).toBeGreaterThanOrEqual(7200);
  });

  it("prints none of the seeded names, and exits 0", async () => {
    const lines: string[] = [];
    const status = await loopStatusCommand({ ACCESS_DATABASE_URL: ACCESS_URL }, (l) =>
      lines.push(l),
    );
    expect(status).toBe(0);
    const text = lines.join("\n");
    for (const name of secrets) expect(text).not.toContain(name);
    expect(text).not.toContain(brain);
    expect(text).not.toMatch(/Örnek/);
    expect(text).toContain(`${w}: done 1, failed 1, queued 2, running 1`);
    expect(text).toContain(`${w}: `);
    console.log(text);
  });

  it("exits 2 when it cannot read", async () => {
    const lines: string[] = [];
    expect(await loopStatusCommand({}, (l) => lines.push(l))).toBe(2);
    const bad = "postgres://hq_access:x@127.0.0.1:1/none";
    expect(await loopStatusCommand({ ACCESS_DATABASE_URL: bad }, (l) => lines.push(l))).toBe(2);
    expect(lines.join("\n")).not.toContain("hq_access:x");
  });
});
