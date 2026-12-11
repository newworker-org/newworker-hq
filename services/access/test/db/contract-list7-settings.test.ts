// Contract list 7, lines 12, 13, 15 and 16, signed in to the database as hq_access: Beyinler's next step on a P2
// Brain, a Brain's month spend and its share, when and who last changed a section, and the delete date with who asked.
// The test clock stands on 27 Nov 2026 (UTC), so "this month" is November 2026. Örnek data only.

import { brainReply, brainSectionsReply, brainsReply, packageReply } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { packageForRole } from "../../src/routes/package.js";
import { devSettings } from "../support/platform.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

const owner = <R extends Record<string, unknown> = Record<string, unknown>>(
  sql: string,
  values: unknown[] = [],
) => asOwner<R>(sql, values, true);

const email = `${unique("founder")}@example.com`;
let h: ReturnType<typeof harness>;
let founderId: string;

async function brain(phase: string | null = null) {
  const slug = unique("ornek-ayar");
  const rows = await owner<{ id: string }>(
    `insert into brain (kind, slug, name, state, phase) values ('company', $1, 'Örnek Ayar A.Ş.', 'prospect', $2)
     returning id::text`,
    [slug, phase],
  );
  return { id: rows[0]?.id ?? "", slug };
}

beforeAll(async () => {
  h = harness(devSettings(email));
  const person = await addPerson(h.data, { email, name: "Örnek Kurucu", role: "founder" });
  founderId = person.id;
});
afterAll(() => h.end());

describe("line 12: Sıradaki adım on Beyinler", () => {
  it("a P2 Brain with its request open gives next_step with who owes it and since when", async () => {
    const b = await brain("P2");
    const r = await h.call("/api/brains");
    expect(r.status).toBe(200);
    const line = brainsReply.parse(r.json).brains.find((x) => x.slug === b.slug);
    expect(line?.next_step).toMatchObject({ item: "p2-paket", owner: "team" });
    expect(Date.parse(line?.next_step?.since ?? "")).toBeGreaterThan(Date.now() - 60_000);
  });
});

describe("line 13: a Brain's month spend as a share", () => {
  it("gives spent_usd and share of the package plus lifts, this month only, to a money role", async () => {
    const b = await brain();
    expect(
      (
        await h.call(`/api/brains/${b.slug}/package`, {
          method: "PUT",
          body: { month_usd: 10, storage_bytes: 1_000_000_000, starts_on: "2026-11-01" },
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await h.call(`/api/brains/${b.slug}/package/lifts`, {
          method: "POST",
          body: { amount_usd: 5, reason: "Örnek ek" },
        })
      ).status,
    ).toBe(201);
    const task = await owner<{ id: string }>(
      "insert into task (worker, trigger, state, brain_id) values ('ornek-isci', 'hand', 'done', $1) returning id::text",
      [b.id],
    );
    // 3 dollars this month and 7 last month: only this month counts.
    await owner(
      `insert into run_step (task_id, n, brain_id, worker, kind, verb, cost_usd, at)
       values ($1, 1, $2, 'ornek-isci', 'model', 'read', 3, '2026-11-10T10:00:00Z'),
              ($1, 2, $2, 'ornek-isci', 'model', 'read', 7, '2026-10-10T10:00:00Z')`,
      [task[0]?.id, b.id],
    );
    const r = await h.call(`/api/brains/${b.slug}/package`);
    expect(r.status).toBe(200);
    const reply = packageReply.parse(r.json);
    expect(reply.spent_usd).toBe(3);
    expect(reply.share).toBe(0.2);
    // Through the real route as a customer sees it (Onlar): no dollars, no share.
    const theirs = await h.call(`/api/brains/${b.slug}/package`, {
      headers: { "x-hq-view": "owner" },
    });
    expect(theirs.status).toBe(200);
    expect(theirs.json).toMatchObject({ spent_usd: null, share: null });
  });

  it("gives a spend and a share of null to a Brain with no package", async () => {
    const b = await brain();
    const reply = packageReply.parse((await h.call(`/api/brains/${b.slug}/package`)).json);
    expect(reply.spent_usd).toBeNull();
    expect(reply.share).toBeNull();
  });

  it("gives a customer no dollars and no share", () => {
    const reply = packageForRole(
      {
        package: null,
        storage_bytes: 1,
        month: "2026-11-01",
        lifts: [],
        spent_usd: 3,
        share: 0.2,
      },
      "customer",
    );
    expect(reply.spent_usd).toBeNull();
    expect(reply.share).toBeNull();
    expect(JSON.stringify(reply)).not.toContain("0.2");
  });
});

describe("line 15: Değişti, when and who", () => {
  it("gives a changed section its newest edit's time and person, and an unchanged one null", async () => {
    const b = await brain();
    const before = brainSectionsReply.parse((await h.call(`/api/brains/${b.slug}/sections`)).json);
    const [first, second] = before.sections;
    expect(first?.changed).toBeNull();
    const edit = await h.call(`/api/brains/${b.slug}/sections/${first?.code}`, {
      method: "PATCH",
      body: { name: "Örnek alan" },
    });
    expect(edit.status).toBe(200);
    const after = brainSectionsReply.parse((await h.call(`/api/brains/${b.slug}/sections`)).json);
    const changed = after.sections.find((s) => s.code === first?.code)?.changed;
    expect(changed?.by).toEqual({ id: founderId, name: "Örnek Kurucu" });
    expect(Date.parse(changed?.at ?? "")).toBeGreaterThan(Date.now() - 60_000);
    expect(after.sections.find((s) => s.code === second?.code)?.changed).toBeNull();
    // A reset is a change too, and answers with it.
    const reset = await h.call(`/api/brains/${b.slug}/sections/${first?.code}/reset`, {
      method: "POST",
    });
    expect(reset.status).toBe(200);
    expect((reset.json as { section: { changed: unknown } }).section.changed).toMatchObject({
      by: { id: founderId },
    });
  });
});

describe("line 16: the delete date and who asked", () => {
  it("is null on a Brain not marked for deletion", async () => {
    const b = await brain();
    const card = brainReply.parse((await h.call(`/api/brains/${b.slug}`)).json).brain;
    expect(card.delete_after).toBeNull();
    expect(card.delete_asked).toBeNull();
  });

  it("gives a Brain marked for deletion its erase day and the founder who asked", async () => {
    const b = await brain();
    await owner(
      "insert into danger_request (brain_id, action, asked_by, created_at) values ($1, 'erase', $2, '2026-11-20T08:00:00Z')",
      [b.id, founderId],
    );
    // A Brain is archived before it is marked for deletion (0037).
    await owner("update brain set life = 'archived' where id = $1", [b.id]);
    await owner(
      "update brain set life = 'to_be_deleted', delete_after = current_date + 14 where id = $1",
      [b.id],
    );
    const day = (
      await owner<{ d: string }>("select to_char(current_date + 14, 'YYYY-MM-DD') as d")
    )[0]?.d;
    const card = brainReply.parse((await h.call(`/api/brains/${b.slug}`)).json).brain;
    expect(card.delete_after).toBe(day);
    expect(card.delete_asked?.by).toEqual({ id: founderId, name: "Örnek Kurucu" });
    expect(Date.parse(card.delete_asked?.at ?? "")).toBe(Date.parse("2026-11-20T08:00:00Z"));
    const line = brainsReply
      .parse((await h.call("/api/brains")).json)
      .brains.find((x) => x.slug === b.slug);
    expect(line?.delete_after).toBe(day);
    expect(line?.delete_asked?.by.id).toBe(founderId);
    // As a customer sees it (Onlar, the same bytes): the day stays, who of us asked is left out.
    for (const view of ["owner", "member"]) {
      const r = await h.call(`/api/brains/${b.slug}`, { headers: { "x-hq-view": view } });
      expect(r.status).toBe(200);
      const theirs = (r.json as { brain: Record<string, unknown> }).brain;
      expect(theirs.delete_after).toBe(day);
      expect("delete_asked" in theirs).toBe(false);
      expect(JSON.stringify(r.json)).not.toContain("Örnek Kurucu");
    }
  });
});
