// Geçmiş's read (plan 4, task G.2; history_line, 0057): a Brain's log and the HQ's, paged by 50, filtered, a job
// folded into one entry, and the CSV (the cost for a role that does not see money: test/history-entry.test.ts) of the view. Against a real database,
// as hq_access. Örnek data only.

import { HISTORY_PAGE, historyReply, historyStepsReply } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { VIEW_HEADER } from "../../src/auth/face.js";
import { devSettings } from "../support/platform.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

const email = `${unique("founder")}@example.com`;
let h: ReturnType<typeof harness>;

const owner = <R extends Record<string, unknown> = Record<string, unknown>>(
  sql: string,
  values: unknown[] = [],
) => asOwner<R>(sql, values, true);

async function newBrain() {
  const slug = unique("ornek-log");
  const rows = await owner<{ id: string }>(
    "insert into brain (kind, slug, name, state) values ('company', $1, 'Örnek Log', 'customer') returning id::text",
    [slug],
  );
  return { id: rows[0]?.id as string, slug };
}

/** n setting lines, one a minute back from now, the newest first in time; and one job of three steps. */
async function plant(brainId: string, n: number) {
  await owner(
    `insert into history_line (brain_id, at, kind, act, target, source, cost_usd)
     select $1, now() - make_interval(mins => g), 'setting', 'section', 'Örnek ' || g, 'brain_section', 0
       from generate_series(1, $2::int) g`,
    [brainId, n],
  );
  const job = await owner<{ id: string }>(
    "insert into task (brain_id, worker, kind, trigger) values ($1, 'reader', 'research', 'hand') returning id::text",
    [brainId],
  );
  const jobId = job[0]?.id as string;
  await owner(
    `insert into run_step (task_id, n, brain_id, worker, kind, verb, target, state, cost_usd, claims, at)
     values ($1, 1, $2, 'reader', 'model', 'read', 'Örnek sayfa 1', 'ok', 0.5, 2, now()),
            ($1, 2, $2, 'reader', 'model', 'read', 'Örnek sayfa 2', 'failed', 0.25, 3, now()),
            ($1, 3, $2, 'reader', 'tool', 'wrote', 'Örnek özet', 'ok', 0, 0, now())`,
    [jobId, brainId],
  );
  return jobId;
}

beforeAll(async () => {
  h = harness(devSettings(email));
  await addPerson(h.data, { email, name: "Örnek Kurucu", role: "founder" });
});
afterAll(() => h.end());

describe("a Brain's Geçmiş", () => {
  it("gives 1,284 lines 50 at a time, newest first, with the count, a job folded into one entry", async () => {
    const b = await newBrain();
    const jobId = await plant(b.id, 1_284);
    const t0 = performance.now();
    const first = await h.call(`/api/brains/${b.slug}/history`);
    const ms = performance.now() - t0;
    expect(first.status).toBe(200);
    const one = historyReply.parse(first.json);
    expect(ms).toBeLessThan(1_000);
    expect(one.total).toBe(1_285); // 1,284 lines and one job
    expect(one.entries).toHaveLength(HISTORY_PAGE);
    const job = one.entries[0];
    expect(job).toMatchObject({ id: jobId, job: true, steps: 3, result: "failed", cost_usd: 0.75 });
    expect(job?.detail.claims).toBe(5); // the head sums its steps' facts, as it sums their cost
    expect(one.entries[1]?.target).toBe("Örnek 1");
    const last = historyReply.parse((await h.call(`/api/brains/${b.slug}/history?page=26`)).json);
    expect(last.entries.map((e) => e.target)).toEqual(
      Array.from({ length: 35 }, (_, i) => `Örnek ${1250 + i}`),
    );
    const back = historyReply.parse((await h.call(`/api/brains/${b.slug}/history?page=2`)).json);
    expect(back.entries[0]?.target).toBe("Örnek 50");
    const steps = historyStepsReply.parse(
      (await h.call(`/api/brains/${b.slug}/history/jobs/${jobId}`)).json,
    );
    expect(steps.steps.map((s) => `${s.act}:${s.result}:${s.cost_usd}`)).toEqual([
      "read:ok:0.5",
      "read:failed:0.25",
      "wrote:ok:null",
    ]);
  });

  it("filters by kind, by who, by words and by day, and refuses a filter it does not know", async () => {
    const b = await newBrain();
    await plant(b.id, 3);
    const read = async (q: string) =>
      historyReply.parse((await h.call(`/api/brains/${b.slug}/history?${q}`)).json);
    expect((await read("kinds=step")).entries.map((e) => e.job)).toEqual([true]);
    expect((await read("kinds=setting,switch")).total).toBe(3);
    expect((await read("who=reader")).total).toBe(1);
    expect((await read("q=%C3%96RNEK%202")).entries.map((e) => e.target)).toEqual(["Örnek 2"]);
    expect((await read("from=2000-01-01&to=2000-01-02")).total).toBe(0);
    // Words find a person's name too, and an agent's key.
    await owner(
      `insert into history_line (brain_id, kind, act, person_id, source)
       select $1, 'switch', 'pause', p.id, 'brain' from person p where p.name = 'Örnek Kurucu'`,
      [b.id],
    );
    expect((await read("q=Kurucu")).entries.map((e) => e.act)).toEqual(["pause"]);
    expect((await read("q=reader")).total).toBe(1);
    // A job that is not there, or not this Brain's, is not found.
    const other = await newBrain();
    const job = (await read("kinds=step")).entries[0]?.id as string;
    expect((await h.call(`/api/brains/${other.slug}/history/jobs/${job}`)).status).toBe(404);
    expect((await h.call(`/api/history/jobs/${job}`)).status).toBe(404);
    expect((await read("")).workers).toEqual(["reader"]);
    expect((await h.call(`/api/brains/${b.slug}/history?kinds=nope`)).status).toBe(400);
    expect((await h.call(`/api/brains/${b.slug}/history?page=1&page=2`)).status).toBe(400);
    expect((await h.call(`/api/brains/ornek-yok-${unique()}/history`)).status).toBe(404);
  });

  it("gives the filtered view as a CSV, a formula made plain text", async () => {
    const b = await newBrain();
    await plant(b.id, 2);
    await owner(
      "insert into history_line (brain_id, kind, act, target, source) values ($1, 'setting', 'section', '=1+1', 'brain_section')",
      [b.id],
    );
    const csv = await h.call(`/api/brains/${b.slug}/history?format=csv&kinds=setting`);
    expect(csv.status).toBe(200);
    const text = csv.text;
    const rows = text.trim().split("\r\n");
    expect(rows[0]).toBe('"zaman","beyin","tür","ne","kim","neyi","sonuç","adım","usd"');
    expect(rows).toHaveLength(4);
    expect(text).toContain(`"'=1+1"`);
  });
});

describe("a customer's Geçmiş (Onlar, auth/face.ts)", () => {
  it("shows only the work on their Brain, with no money and no CSV; the HQ's list is closed", async () => {
    const b = await newBrain();
    const jobId = await plant(b.id, 2); // two setting lines and a job of three steps
    await owner(
      `insert into history_line (brain_id, kind, act, target, source, cost_usd, detail)
       values ($1, 'lift', 'package_lift', 'Örnek neden', 'package_lift', 0, '{"amount_usd": 10}'),
              ($1, 'switch', 'pause', null, 'brain', 0, '{}')`,
      [b.id],
    );
    const as = { headers: { [VIEW_HEADER]: "member" } };
    const got = historyReply.parse((await h.call(`/api/brains/${b.slug}/history`, as)).json);
    expect(got.entries.map((e) => e.kind)).toEqual(["step"]);
    expect(got.total).toBe(1);
    expect(got.entries[0]?.cost_usd).toBeNull();
    expect(got.entries[0]?.detail.model).toBeUndefined();
    const asked = historyReply.parse(
      (await h.call(`/api/brains/${b.slug}/history?kinds=lift,setting`, as)).json,
    );
    expect(asked.total).toBe(0);
    const steps = historyStepsReply.parse(
      (await h.call(`/api/brains/${b.slug}/history/jobs/${jobId}`, as)).json,
    );
    expect(steps.steps.map((s) => s.cost_usd)).toEqual([null, null, null]);
    expect((await h.call(`/api/brains/${b.slug}/history?format=csv`, as)).status).toBe(403);
    expect((await h.call("/api/history", as)).status).toBe(403);
  });
});

describe("the HQ's Geçmiş", () => {
  it("reads every Brain and the house's lines, merged newest first, with the Brain named on each", async () => {
    const a = await newBrain();
    const b = await newBrain();
    const tag = unique("ornek-hq");
    await owner(
      `insert into history_line (brain_id, at, kind, act, target, source) values
         ($1, now() - interval '3 minutes', 'setting', 'section', $3, 'brain_section'),
         ($2, now() - interval '2 minutes', 'setting', 'section', $3, 'brain_section'),
         (null, now() - interval '1 minute', 'night', 'copy', $3, 'brain')`,
      [a.id, b.id, tag],
    );
    const got = historyReply.parse((await h.call(`/api/history?q=${tag}`)).json);
    expect(got.total).toBe(3);
    expect(got.entries.map((e) => e.brain?.slug ?? "house")).toEqual(["house", b.slug, a.slug]);
  });
});
