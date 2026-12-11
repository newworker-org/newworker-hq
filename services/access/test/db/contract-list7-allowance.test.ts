// Contract list 7, line 14 (migration 0060): when a step's cost takes a Brain's month spend past 80% or 100% of its
// allowance, one Bekleyen item of kind `allowance` per level, once a month, also when two steps land at once. Against
// the real database signed in as hq_access. Örnek data only.

import { queueReply } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { NewStep } from "../../src/data/money.js";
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

/** A Brain with a package of 10 dollars a month and one task to write steps on. */
async function brainWithPackage(monthUsd: number | null) {
  const slug = unique("ornek-pay");
  const rows = await owner<{ id: string }>(
    "insert into brain (kind, slug, name, state) values ('company', $1, 'Örnek Pay A.Ş.', 'target') returning id::text",
    [slug],
  );
  const id = rows[0]?.id ?? "";
  if (monthUsd !== null) {
    await owner(
      `insert into package (brain_id, month_usd, storage_bytes, starts_on) values ($1, $2, 1000000000, '2026-11-01')`,
      [id, monthUsd],
    );
  }
  const task = await owner<{ id: string }>(
    "insert into task (worker, trigger, state, brain_id) values ('ornek-isci', 'hand', 'running', $1) returning id::text",
    [id],
  );
  return { id, slug, task: task[0]?.id ?? "" };
}

const step = (taskId: string, costUsd: string, at = "2026-11-20T10:00:00Z"): NewStep => ({
  taskId,
  monthZone: "UTC",
  worker: "ornek-isci",
  workerVersion: null,
  kind: "model",
  verb: "read",
  target: null,
  state: "ok",
  model: null,
  tokensIn: null,
  tokensOut: null,
  tokensCacheRead: null,
  tokensCacheWrite: null,
  tokensCacheWrite1h: null,
  costUsd,
  ms: null,
  error: null,
  message: null,
  at: new Date(at),
});

const items = (brainId: string) =>
  owner<{ level: string; month: string; title: string; state: string }>(
    `select payload->>'level' as level, payload->>'month' as month, title, state from queue_item
      where brain_id = $1 and kind = 'allowance' order by (payload->>'level')::int`,
    [brainId],
  );

describe("line 14: the 80% and 100% Bekleyen items", () => {
  it("writes nothing under 80%, one item at 80%, one more at 100%, and never a second of a level", async () => {
    const b = await brainWithPackage(10);
    await h.data.writeStep(step(b.task, "7.9"));
    expect(await items(b.id)).toEqual([]);
    await h.data.writeStep(step(b.task, "0.1"));
    expect(await items(b.id)).toMatchObject([{ level: "80", month: "2026-11-01", state: "open" }]);
    await h.data.writeStep(step(b.task, "0.5"));
    expect(await items(b.id)).toHaveLength(1);
    await h.data.writeStep(step(b.task, "1.5"));
    expect((await items(b.id)).map((i) => i.level)).toEqual(["80", "100"]);
    await h.data.writeStep(step(b.task, "3"));
    expect(await items(b.id)).toHaveLength(2);
  });

  it("counts a lift in the allowance", async () => {
    const b = await brainWithPackage(10);
    await owner(
      `insert into package_lift (brain_id, month, amount_usd, reason, created_by)
       values ($1, '2026-11-01', 10, 'Örnek ek', (select id from person where email = $2))`,
      [b.id, email],
    );
    await h.data.writeStep(step(b.task, "9"));
    expect(await items(b.id)).toEqual([]);
    await h.data.writeStep(step(b.task, "7"));
    expect((await items(b.id)).map((i) => i.level)).toEqual(["80"]);
  });

  it("reaches 80% exactly, in decimals: 4.52 of 5 plus a 0.65 lift", async () => {
    const b = await brainWithPackage(5);
    await owner(
      `insert into package_lift (brain_id, month, amount_usd, reason, created_by)
       values ($1, '2026-11-01', 0.65, 'Örnek ek', (select id from person where email = $2))`,
      [b.id, email],
    );
    await h.data.writeStep(step(b.task, "4.52"));
    expect((await items(b.id)).map((i) => i.level)).toEqual(["80"]);
  });

  it("weighs a step in the month of its own time, not the clock's", async () => {
    const b = await brainWithPackage(10);
    // Written late, but it happened in the last second of November: November's item.
    await h.data.writeStep(step(b.task, "8", "2026-11-30T23:59:59Z"));
    expect(await items(b.id)).toMatchObject([{ level: "80", month: "2026-11-01" }]);
  });

  it("never undoes the step when the notice fails", async () => {
    const b = await brainWithPackage(10);
    const written = await h.data.writeStep({ ...step(b.task, "9"), monthZone: "Örnek/Yok" });
    expect(written.n).toBeGreaterThan(0);
    const steps = await owner<{ n: number }>(
      "select count(*)::int as n from run_step where task_id = $1",
      [b.task],
    );
    expect(steps[0]?.n).toBe(1);
    expect(await items(b.id)).toEqual([]);
  });

  it("writes one item per level when two steps land at once", async () => {
    const b = await brainWithPackage(10);
    await Promise.all([h.data.writeStep(step(b.task, "9")), h.data.writeStep(step(b.task, "9"))]);
    expect((await items(b.id)).map((i) => i.level)).toEqual(["80", "100"]);
  });

  it("writes none for a Brain with no package, and none for a step with no month or no cost", async () => {
    const none = await brainWithPackage(null);
    await h.data.writeStep(step(none.task, "50"));
    expect(await items(none.id)).toEqual([]);
    const b = await brainWithPackage(10);
    const { monthZone: _z, ...noMonth } = step(b.task, "50");
    await h.data.writeStep(noMonth);
    expect(await items(b.id)).toEqual([]);
  });

  it("shows on Bekleyen with its level and month, no dollars, and a person marks it seen", async () => {
    const b = await brainWithPackage(10);
    await h.data.writeStep(step(b.task, "8"));
    const r = await h.call(`/api/queue?brain=${b.slug}`);
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    const line = queueReply.parse(r.json).items.find((i) => i.kind === "allowance");
    expect(line?.allowance).toEqual({ level: 80, month: "2026-11-01" });
    expect(JSON.stringify(line)).not.toContain("$");
    const seen = await h.call(`/api/queue/${line?.id}/decide`, {
      method: "POST",
      body: { decision: "dismiss" },
    });
    expect(seen.status, JSON.stringify(seen.json)).toBe(200);
    expect((await items(b.id))[0]?.state).toBe("dismissed");
  });
});
