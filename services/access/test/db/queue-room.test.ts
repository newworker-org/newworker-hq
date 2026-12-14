// Task F11.5 (W6 need 6; api.md C7, "New Bekleyen items"): the draft Brain's approval. approve freezes the room edition
// and ticks p0-dis-beyin; a fact that is no longer room-safe makes it 409 room_report_stale and the item stays open;
// dismiss leaves the edition unfrozen. Then a share link can carry the frozen edition. Made-up "Örnek" data only.

import { decideReply, queueReply } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { devSettings } from "../support/platform.js";
import { brain, record, row } from "./queue-plant.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

const email = `${unique("founder")}@example.com`;
let h: ReturnType<typeof harness>;

beforeAll(async () => {
  h = harness(devSettings(email));
  await addPerson(h.data, { email, name: "Örnek Kurucu" });
});
afterAll(() => h.end());

const one = async (sql: string, values: unknown[]) =>
  (await asOwner<{ id: string }>(sql, values, true))[0]?.id as string;

/** A P0 Brain with three room facts, an unfrozen room edition citing them, and its approval item. */
async function draft() {
  const b = await brain();
  await asOwner("update brain set phase = 'P0' where id = $1", [b.id], true);
  const src = await record(b.id);
  const facts: string[] = [];
  for (const [i, code] of ["B", "D", "N"].entries()) {
    facts.push(
      await one(
        `insert into claim (brain_id, kind, section_code, short, body, origin, record_id, state, sensitivity,
                            sensitivity_stated, trust, check_verdict, checked_by_worker, checked_at, seen_by)
         values ($1, 'fact', $2, $3, $4, 'hand', $5, 'live', 2, 2, 'checked', 'holds', 'ornek-checker', now(), 'room')
         returning id::text`,
        [b.id, code, `Örnek kısa ${i}`, `Örnek oda bilgisi ${i}.`, src.rec],
      ),
    );
  }
  const body = {
    lead: { text: "Örnek ana cümle.", claims: [facts[0]] },
    notable: [{ text: "Örnek ikinci cümle.", claims: [facts[1], facts[2]] }],
    people: [],
    changed: [],
    gaps: [],
    next: [],
  };
  // The report and its links in one piece of work: the check that a body names only its links runs at commit.
  const report = await one(
    `with r as (
       insert into report (brain_id, scope, scope_key, edition, room, body, sensitivity, frozen, written_by)
       values ($1, 'brain', '', 1, true, $2::jsonb, 1, false, 'reporter') returning id),
     l as (insert into report_claim (report_id, brain_id, claim_id, used)
           select r.id, $1, x, true from r, unnest($3::uuid[]) x)
     select id::text from r`,
    [b.id, JSON.stringify(body), facts],
  );
  const item = await one(
    `insert into queue_item (brain_id, kind, title, payload, worker)
     values ($1, 'approve', 'Taslak Beyin bağlantıdan önce onayınızı bekliyor', jsonb_build_object('report_id', $2::text),
             'research-close') returning id::text`,
    [b.id, report],
  );
  return { ...b, facts, report, item };
}
const decide = (id: string, body: object) =>
  h.call(`/api/queue/${id}/decide`, { method: "POST", body });
const reportOf = (id: string) =>
  row<{ frozen: boolean; kind: string }>("select frozen, kind from report where id = $1", [id]);
const itemOf = (id: string) =>
  row<{ state: string; decision: string | null }>(
    "select state, decision from queue_item where id = $1",
    [id],
  );
const ticks = (b: string) =>
  asOwner<{ item: string; source: unknown; person_id: string | null }>(
    "select item, source, person_id::text from phase_event where brain_id = $1 and kind = 'tick' order by at",
    [b],
    true,
  );

describe("the draft Brain's approval (W6 need 6)", () => {
  it("is a draft_brain line that points at its report", async () => {
    const d = await draft();
    const r = await h.call(`/api/queue?brain=${d.slug}&limit=50`);
    expect(r.status, r.text).toBe(200);
    const line = queueReply.parse(r.json).items.find((i) => i.id === d.item);
    expect(line).toMatchObject({
      kind: "approve",
      approval: "draft_brain",
      points_at: { type: "report", id: d.report },
    });
  });

  it("approve freezes the room edition, ticks p0-dis-beyin, and a link can then carry it", async () => {
    const d = await draft();
    const before = await h.call(`/api/brains/${d.slug}/links`, {
      method: "POST",
      body: { report_id: d.report, made_for: "Örnek Alıcı" },
    });
    expect(before.status).toBe(400);

    const r = await decide(d.item, { decision: "approve" });
    expect(r.status, r.text).toBe(200);
    expect(decideReply.parse(r.json).item.state).toBe("done");
    expect(await reportOf(d.report)).toEqual({ frozen: true, kind: "guest" });
    expect(await ticks(d.id)).toEqual([
      { item: "p0-dis-beyin", source: { code: "report", id: d.report }, person_id: null },
    ]);

    const link = await h.call(`/api/brains/${d.slug}/links`, {
      method: "POST",
      body: { report_id: d.report, made_for: "Örnek Alıcı" },
    });
    expect(link.status, link.text).toBe(201);

    // Twice: the item is decided.
    const again = await decide(d.item, { decision: "approve" });
    expect(again.status).toBe(409);
    expect(again.json).toMatchObject({ error: "already_decided" });
    expect(await ticks(d.id)).toHaveLength(1);
  });

  it("a fact that is no longer room-safe: 409 room_report_stale, the item stays open, nothing frozen or ticked", async () => {
    const d = await draft();
    await asOwner("update claim set seen_by = 'us' where id = $1", [d.facts[1]], true);
    const r = await decide(d.item, { decision: "approve" });
    expect(r.status, r.text).toBe(409);
    expect(r.json).toEqual({ error: "room_report_stale" });
    expect(await itemOf(d.item)).toEqual({ state: "open", decision: null });
    expect((await reportOf(d.report)).frozen).toBe(false);
    expect(await ticks(d.id)).toEqual([]);
  });

  it("dismiss takes no reason and leaves the edition unfrozen, so no link can carry it", async () => {
    const d = await draft();
    expect((await decide(d.item, { decision: "dismiss", reason: "eski" })).status).toBe(400);
    const r = await decide(d.item, { decision: "dismiss" });
    expect(r.status, r.text).toBe(200);
    expect(await itemOf(d.item)).toEqual({ state: "dismissed", decision: "dismiss" });
    expect((await reportOf(d.report)).frozen).toBe(false);
    expect(await ticks(d.id)).toEqual([]);
  });
});
