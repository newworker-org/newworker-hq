// Contract line F3.6: `clashes` and `today: { jobs, usd }` on the Brain card, per Brain, in GET /api/brains and
// GET /api/brains/:slug. The test clock stands on 27 Nov 2026, 09:00 UTC, so today in Istanbul began at 26 Nov 2026,
// 21:00 UTC. Örnek data only.

import { brainReply, brainsReply, queueReply } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { devSettings } from "../support/platform.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

const owner = <R extends Record<string, unknown> = Record<string, unknown>>(
  sql: string,
  values: unknown[] = [],
) => asOwner<R>(sql, values, true);

const founder = `${unique("founder")}@example.com`;
const other = `${unique("sekreter")}@example.com`;
let h: ReturnType<typeof harness>;
let h2: ReturnType<typeof harness>;

beforeAll(async () => {
  h = harness(devSettings(founder));
  await addPerson(h.data, { email: founder, name: "Örnek Kurucu", role: "founder" });
  h2 = harness(devSettings(other));
  await addPerson(h2.data, { email: other, name: "Örnek Misafir", role: "guest" });
});
afterAll(async () => {
  await h.end();
  await h2.end();
});

async function brain() {
  const slug = unique("ornek-bugun");
  const rows = await owner<{ id: string }>(
    "insert into brain (kind, slug, name, state) values ('company', $1, 'Örnek Bugün A.Ş.', 'target') returning id::text",
    [slug],
  );
  return { id: rows[0]?.id ?? "", slug };
}
async function job(brainId: string, at: string, parent: string | null = null) {
  const rows = await owner<{ id: string }>(
    `insert into task (worker, trigger, state, brain_id, parent_id, created_at)
     values ('ornek-isci', 'hand', 'done', $1, $2, $3::timestamptz) returning id::text`,
    [brainId, parent, at],
  );
  return rows[0]?.id ?? "";
}
const listed = async (hh: typeof h, slug: string) => {
  const r = await hh.call("/api/brains");
  expect(r.status).toBe(200);
  const found = brainsReply.parse(r.json).brains.find((b) => b.slug === slug);
  if (!found) throw new Error("the Brain is not in the list");
  return found;
};

describe("contract line F3.6: today and clashes on the card", () => {
  it("counts jobs and step cost since 00:00 Istanbul, not yesterday evening; first tasks only", async () => {
    const b = await brain();
    const first = await job(b.id, "2026-11-26T22:00:00Z");
    await job(b.id, "2026-11-27T05:00:00Z");
    await job(b.id, "2026-11-26T20:00:00Z"); // 23:00 yesterday in Istanbul
    await job(b.id, "2026-11-27T06:00:00Z", first); // a later step of a job, not a job
    await owner(
      `insert into run_step (task_id, n, brain_id, worker, kind, verb, cost_usd, at)
       values ($1, 1, $2, 'ornek-isci', 'model', 'read', 2.5, '2026-11-26T22:00:00Z'),
              ($1, 2, $2, 'ornek-isci', 'model', 'read', 7, '2026-11-26T20:00:00Z')`,
      [first, b.id],
    );
    const card = await listed(h, b.slug);
    expect(card.today).toEqual({ jobs: 2, usd: 2.5 });
    const page = brainReply.parse((await h.call(`/api/brains/${b.slug}`)).json).brain;
    expect(page.today).toEqual({ jobs: 2, usd: 2.5 });
  });

  it("our Onlar view (a customer's face) drops both; a guest cannot read the list", async () => {
    const b = await brain();
    await job(b.id, "2026-11-27T05:00:00Z");
    expect((await h2.call("/api/brains")).status).toBe(403);
    const r = await h.call(`/api/brains/${b.slug}`, { headers: { "x-hq-view": "owner" } });
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    const card = brainReply.parse(r.json).brain;
    expect(card.today).toBeUndefined();
    expect(card.clashes).toBeUndefined();
  });

  it("clashes is the open clash count, the same as the queue totals", async () => {
    const b = await brain();
    expect((await listed(h, b.slug)).clashes).toBe(0);
    for (let i = 0; i < 2; i++) {
      await owner(
        "insert into queue_item (brain_id, kind, title, payload) values ($1, 'clash', 'Örnek çelişki', '{}'::jsonb)",
        [b.id],
      );
    }
    await owner(
      "insert into queue_item (brain_id, kind, title, payload) values ($1, 'approve', 'Örnek onay', '{}'::jsonb)",
      [b.id],
    );
    expect((await listed(h, b.slug)).clashes).toBe(2);
    const q = await h.call(`/api/queue?brain=${b.slug}&state=open&kind=clash`);
    expect(q.status, JSON.stringify(q.json)).toBe(200);
    const reply = queueReply.parse(q.json);
    expect(reply.total ?? reply.items.length).toBe(2);
    const page = brainReply.parse((await h.call(`/api/brains/${b.slug}`)).json).brain;
    expect(page.clashes).toBe(2);
  });
});
