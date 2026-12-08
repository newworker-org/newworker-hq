// T6 lane A: POST /api/brains/:slug/archive (api.md C12), against the real database. Only the
// Brains this file makes are touched. Örnek data only.

import { apiError, archiveReply } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { devSettings } from "../support/platform.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

const email = `${unique("founder")}@example.com`;
let h: ReturnType<typeof harness>;

beforeAll(async () => {
  h = harness(devSettings(email));
  await addPerson(h.data, { email, name: "Örnek Kurucu" });
});
afterAll(() => h.end());

const archive = (slug: string, headers: Record<string, string> = {}) =>
  h.call(`/api/brains/${slug}/archive`, { method: "POST", headers });

async function brainWithTasks(name: string) {
  const slug = unique("ornek-zeytin");
  const id = (
    await asOwner<{ id: string }>(
      "insert into brain (kind, slug, name, state, phase) values ('company', $1, $2, 'prospect', 'P1') returning id::text",
      [slug, name],
      true,
    )
  )[0]?.id as string;
  const plant = (state: string, n: number) =>
    asOwner(
      `insert into task (brain_id, worker, kind, trigger, state, lease_until)
       select $1, 'reader', 'research', 'hand', $2,
              case when $2 = 'running' then now() + interval '5 minutes' end
         from generate_series(1, $3)`,
      [id, state, n],
    );
  await plant("queued", 3);
  await plant("waiting", 2);
  await plant("running", 1);
  await plant("done", 4);
  return { id, slug };
}
const tasksOf = (brainId: string) =>
  asOwner<{ state: string; handover: string | null; lease: boolean; n: number }>(
    `select state, handover, lease_until is not null as lease, count(*)::int as n
       from task where brain_id = $1 group by 1, 2, 3 order by 1, 2`,
    [brainId],
  );
const auditOf = (brainId: string) =>
  asOwner<{ detail: Record<string, unknown> }>(
    "select detail from audit where action = 'brain.archive' and object = $1 order by id",
    [`brain:${brainId}`],
  );

describe("archive a Brain", () => {
  it("sets it archived, keeps its phase, stops its queued and waiting tasks and leaves the rest", async () => {
    const b = await brainWithTasks("Örnek Zeytin A.Ş.");
    const other = await brainWithTasks("Örnek Fındık A.Ş.");
    const otherBefore = await tasksOf(other.id);

    const r = await archive(b.slug);
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    const card = archiveReply.parse(r.json).brain;
    expect(card.state).toBe("archived");
    expect(card.phase).toBe("P1");
    expect(card.name).toBe("Örnek Zeytin A.Ş.");

    expect(await tasksOf(b.id)).toEqual([
      { state: "done", handover: null, lease: false, n: 4 },
      { state: "running", handover: null, lease: true, n: 1 },
      { state: "stopped", handover: "brain archived", lease: false, n: 5 },
    ]);
    expect(await auditOf(b.id)).toEqual([{ detail: { stopped: 5 } }]);
    // Another Brain's tasks are never touched.
    expect(await tasksOf(other.id)).toEqual(otherBefore);

    const again = await archive(b.slug);
    expect(again.status).toBe(200);
    expect(archiveReply.parse(again.json).brain).toEqual(card);
    expect(await auditOf(b.id)).toHaveLength(1);
  });

  it("after the archive a write answers 409 brain_archived", async () => {
    const b = await brainWithTasks("Örnek Zeytin A.Ş.");
    expect((await archive(b.slug)).status).toBe(200);
    const r = await h.call(`/api/brains/${b.slug}/research`, {
      method: "POST",
      body: { depth: "light" },
    });
    expect(r.status).toBe(409);
    expect(apiError.parse(r.json).error).toBe("brain_archived");
  });

  it("our own Brain is 403 not_allowed and nothing changes", async () => {
    const own = (
      await asOwner<{ slug: string; state: string; id: string }>(
        "select slug, state, id::text from brain where kind = 'own'",
      )
    )[0];
    expect(own).toBeDefined();
    if (!own) return;
    const r = await archive(own.slug);
    expect(r.status).toBe(403);
    expect(apiError.parse(r.json).error).toBe("not_allowed");
    const after = await asOwner<{ state: string }>("select state from brain where id = $1", [
      own.id,
    ]);
    expect(after[0]?.state).toBe(own.state);
    expect(await auditOf(own.id)).toEqual([]);
  });

  it("an unknown slug, and a slug that is not a slug, are 404", async () => {
    const r = await archive("ornek-yok-boyle-bir-beyin");
    expect(r.status).toBe(404);
    expect(apiError.parse(r.json).error).toBe("not_found");
    expect((await archive("ORNEK_Yok")).status).toBe(404);
  });

  it("a write from another site is 403 cross_site and nothing changes", async () => {
    const b = await brainWithTasks("Örnek Zeytin A.Ş.");
    const r = await archive(b.slug, { "sec-fetch-site": "cross-site" });
    expect(r.status).toBe(403);
    expect(apiError.parse(r.json).error).toBe("cross_site");
    const row = await asOwner<{ state: string }>("select state from brain where id = $1", [b.id]);
    expect(row[0]?.state).toBe("prospect");
  });

  it("not signed in is 401", async () => {
    const none = harness({ env: "development", access: null, devSignInEmail: null } as never);
    try {
      const r = await none.call("/api/brains/ornek-zeytin/archive", { method: "POST" });
      expect(r.status).toBe(401);
    } finally {
      await none.end();
    }
  });
});
