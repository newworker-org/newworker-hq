// Contract list 7, lines 3, 4 and 5, signed in to the database as hq_access: today's spend in GET /api/month, a clash
// line's two sides, and a cap card's dollars (money roles only). The test clock stands on 27 Nov 2026, 09:00 UTC,
// so today in Istanbul began at 26 Nov 2026, 21:00 UTC. Örnek data only.

import { monthReply, queueReply } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { capForRole } from "../../src/routes/queue.js";
import { devSettings } from "../support/platform.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

const owner = <R extends Record<string, unknown> = Record<string, unknown>>(
  sql: string,
  values: unknown[] = [],
) => asOwner<R>(sql, values, true);

const email = `${unique("founder")}@example.com`;
let h: ReturnType<typeof harness>;

async function brain() {
  const slug = unique("ornek-bugun");
  const rows = await owner<{ id: string }>(
    "insert into brain (kind, slug, name, state) values ('company', $1, 'Örnek Bugün A.Ş.', 'target') returning id::text",
    [slug],
  );
  return { id: rows[0]?.id ?? "", slug };
}

beforeAll(async () => {
  h = harness(devSettings(email));
  await addPerson(h.data, { email, name: "Örnek Kurucu", role: "founder" });
});
afterAll(() => h.end());

describe("line 3: today's spend", () => {
  it("counts the steps since 00:00 Istanbul, not those of yesterday evening", async () => {
    const before = monthReply.parse((await h.call("/api/month")).json).today_usd ?? 0;
    const b = await brain();
    const task = await owner<{ id: string }>(
      "insert into task (worker, trigger, state, brain_id) values ('ornek-isci', 'hand', 'done', $1) returning id::text",
      [b.id],
    );
    await owner(
      `insert into run_step (task_id, n, brain_id, worker, kind, verb, cost_usd, at)
       values ($1, 1, $2, 'ornek-isci', 'model', 'read', 2, '2026-11-26T22:00:00Z'),
              ($1, 2, $2, 'ornek-isci', 'model', 'read', 5, '2026-11-26T20:00:00Z')`,
      [task[0]?.id, b.id],
    );
    const r = await h.call("/api/month");
    expect(r.status).toBe(200);
    const reply = monthReply.parse(r.json);
    expect(Math.round(((reply.today_usd ?? 0) - before) * 1e6) / 1e6).toBe(2);
  });
});

describe("line 4: a clash's two sides", () => {
  it("gives the new fact and the older one, each with its text, source and time", async () => {
    const b = await brain();
    const records = await owner<{ id: string }>(
      `insert into record (brain_id, kind, origin, title, sensitivity)
       values ($1, 'file', 'upload', 'Örnek eski rapor.pdf', 3), ($1, 'file', 'upload', 'Örnek yeni rapor.pdf', 3)
       returning id::text`,
      [b.id],
    );
    const fact = async (body: string, record: string | undefined, at: string) =>
      (
        await owner<{ id: string }>(
          `insert into claim (brain_id, kind, section_code, short, body, origin, record_id, created_at)
           values ($1, 'fact', 'B', 'Örnek kısa', $2, 'hand', $3, $4::timestamptz) returning id::text`,
          [b.id, body, record, at],
        )
      )[0]?.id ?? "";
    const older = await fact("Örnek'in 40 çalışanı var.", records[0]?.id, "2026-10-01T09:00:00Z");
    const newer = await fact("Örnek'in 55 çalışanı var.", records[1]?.id, "2026-11-20T09:00:00Z");
    await owner(
      `insert into queue_item (brain_id, kind, title, claim_id, payload)
       values ($1, 'clash', 'Örnek çelişki', $2, jsonb_build_object('other_claim_ids', jsonb_build_array($3::text)))`,
      [b.id, newer, older],
    );
    const r = await h.call(`/api/queue?brain=${b.slug}`);
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    const line = queueReply.parse(r.json).items.find((i) => i.kind === "clash");
    expect(line?.other_claim_ids).toEqual([older]);
    expect(line?.sides?.map((s) => [s.body, s.source])).toEqual([
      ["Örnek'in 55 çalışanı var.", "Örnek yeni rapor.pdf"],
      ["Örnek'in 40 çalışanı var.", "Örnek eski rapor.pdf"],
    ]);
    expect(Date.parse(line?.sides?.[1].at ?? "")).toBe(Date.parse("2026-10-01T09:00:00Z"));
  });
});

describe("line 5: a cap card in dollars", () => {
  it("gives the cap and the spend the card holds, and null when it holds none", async () => {
    const b = await brain();
    await owner(
      `insert into queue_item (brain_id, kind, title, payload)
       values ($1, 'spend', 'Örnek sınır', '{"cap": "run", "cap_usd": "2", "spent_usd": "1.5"}'),
              ($1, 'spend', 'Örnek ay', '{"cap": "month"}')`,
      [b.id],
    );
    const r = await h.call(`/api/queue?brain=${b.slug}`);
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    const caps = queueReply
      .parse(r.json)
      .items.filter((i) => i.kind === "spend")
      .map((i) => i.cap);
    expect(caps).toContainEqual(
      expect.objectContaining({ cap: "run", cap_usd: 2, spent_usd: 1.5 }),
    );
    expect(caps).toContainEqual(
      expect.objectContaining({ cap: "month", cap_usd: null, spent_usd: null }),
    );
  });

  it("gives a customer no dollars on a cap card", () => {
    const line = { cap: { cap: "run", raisable: true, waiting: 0, cap_usd: 2, spent_usd: 1.5 } };
    const got = capForRole(line, false);
    expect(got.cap).toEqual({
      cap: "run",
      raisable: true,
      waiting: 0,
      cap_usd: null,
      spent_usd: null,
    });
    expect(capForRole(line, true)).toBe(line);
  });
});
