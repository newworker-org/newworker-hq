// Bekleyen (C7) and the clash groups, against a real database, through the real app with a signed-in founder.
// Made-up "Örnek" data only. The test at scale, with its timed budgets, is queue-scale.test.ts: it runs alone.

import { randomUUID } from "node:crypto";
import {
  apiError,
  clashDecideReply,
  clashGroupReply,
  clashItemsReply,
  decideBodyFor,
  decideReply,
  queueReply,
} from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { workAgain } from "../../src/data/tx.js";
import { devSettings } from "../support/platform.js";
import { brain, groupOf, noDrift, record, row } from "./queue-plant.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

const email = `${unique("founder")}@example.com`;
let h: ReturnType<typeof harness>;
let me = "";

beforeAll(async () => {
  h = harness(devSettings(email));
  me = (await addPerson(h.data, { email, name: "Örnek Kurucu" })).id;
});
afterAll(() => h.end());

const err = (json: unknown) => apiError.parse(json).error;

type ClaimPlant = {
  state?: string;
  trust?: string;
  by?: string | null;
  hand?: boolean;
  worker?: string;
};
async function claim(b: string, src: { rec: string; passage: string }, p: ClaimPlant = {}) {
  const hand = p.hand === true;
  return (
    await asOwner<{ id: string }>(
      `insert into claim (brain_id, kind, section_code, short, body, origin, record_id, passage_id, quote, state, trust,
                          created_by, worker, worker_version, sensitivity,
                          confirmed_by, confirmed_at, check_verdict, checked_by_worker, checked_by_version, checked_at)
       values ($1, 'fact', 'B', 'Örnek', 'Örnek cümle.', $2, $3, $4, 'Örnek', $5, $6, $7, $8, $9, 2,
               case when $6 = 'confirmed' then $10::uuid end, case when $6 = 'confirmed' then now() end,
               case when $6 = 'checked' then 'holds' end, case when $6 = 'checked' then 'ornek-checker' end,
               case when $6 = 'checked' then 1 end, case when $6 = 'checked' then now() end)
       returning id::text`,
      [
        b,
        hand ? "hand" : "worker",
        hand ? null : src.rec,
        hand ? null : src.passage,
        p.state ?? "proposed",
        p.trust ?? "draft",
        p.by ?? null,
        hand ? null : (p.worker ?? "ornek-reader"),
        hand ? null : 1,
        me,
      ],
      true,
    )
  )[0]?.id as string;
}

async function item(
  b: string,
  o: {
    kind: string;
    claim?: string | null;
    record?: string | null;
    task?: string | null;
    payload?: Record<string, unknown>;
    title?: string;
    at?: string;
    group?: string | null;
    brainless?: boolean;
  },
) {
  return (
    await asOwner<{ id: string }>(
      `insert into queue_item (brain_id, kind, title, payload, claim_id, record_id, task_id, group_id, created_at)
       values ($1, $2, $3, $4::jsonb, $5, $6, $7, $8, coalesce($9::timestamptz, now())) returning id::text`,
      [
        o.brainless ? null : b,
        o.kind,
        o.title ?? "Örnek başlık",
        JSON.stringify(o.payload ?? {}),
        o.claim ?? null,
        o.record ?? null,
        o.task ?? null,
        o.group ?? null,
        o.at ?? null,
      ],
      true,
    )
  )[0]?.id as string;
}

const claimOf = (id: string) =>
  row<{ state: string; trust: string; confirmed_by: string | null; retired_reason: string | null }>(
    "select state, trust, confirmed_by::text, retired_reason from claim where id = $1",
    [id],
  );
const itemOf = (id: string) =>
  row<{
    state: string;
    decision: string | null;
    reason: string | null;
    decided_by: string | null;
    group_id: string | null;
  }>(
    "select state, decision, reason, decided_by::text, group_id::text from queue_item where id = $1",
    [id],
  );

const decide = (id: string, body: Record<string, unknown>) =>
  h.call(`/api/queue/${id}/decide`, { method: "POST", body });
const ok = (r: { status: number; json: unknown }) => {
  expect(r.status, JSON.stringify(r.json)).toBe(200);
  return decideReply.parse(r.json).item;
};

const tally = async (b: string, key: string) =>
  (
    await row<{ n: number }>(
      "select coalesce(sum(n), 0)::int as n from tally_sum where brain_id = $1 and batch_id is null and key = $2",
      [b, key],
    )
  ).n;

describe("what a decision does", () => {
  it("approve and dismiss of a waiting fact; dismiss keeps a gold case", async () => {
    const b = await brain();
    const src = await record(b.id);
    const f1 = await claim(b.id, src);
    const i1 = await item(b.id, { kind: "approve", claim: f1, record: src.rec });
    const line = ok(await decide(i1, { decision: "approve" }));
    expect(line.state).toBe("done");
    expect(await claimOf(f1)).toMatchObject({
      state: "live",
      trust: "confirmed",
      confirmed_by: me,
    });
    expect(await itemOf(i1)).toMatchObject({
      state: "done",
      decision: "approve",
      reason: null,
      decided_by: me,
    });

    const f2 = await claim(b.id, src);
    const i2 = await item(b.id, { kind: "approve", claim: f2, record: src.rec });
    const other = await item(b.id, { kind: "score", claim: f2 });
    ok(
      await decide(i2, {
        decision: "dismiss",
        reason: "misread",
        fix: { body: "Örnek doğrusu", short: "Örnek" },
      }),
    );
    expect(await claimOf(f2)).toMatchObject({ state: "rejected", retired_reason: "misread" });
    expect(await itemOf(i2)).toMatchObject({
      state: "dismissed",
      decision: "dismiss",
      reason: "misread",
    });
    expect(await itemOf(other)).toMatchObject({
      state: "dismissed",
      decision: "superseded",
      decided_by: me,
    });
    const gold = await row<{
      worker: string;
      card_n: number;
      reason: string;
      fix: unknown;
      made_by: string;
    }>("select worker, card_n, reason, fix, made_by::text from gold_case where claim_id = $1", [
      f2,
    ]);
    expect(gold).toMatchObject({
      worker: "ornek-reader",
      card_n: 1,
      reason: "misread",
      made_by: me,
    });
    expect(gold.fix).toEqual({ body: "Örnek doğrusu", short: "Örnek" });

    // No fix: null. A hand fact: no gold case.
    const f3 = await claim(b.id, src);
    ok(
      await decide(await item(b.id, { kind: "approve", claim: f3 }), {
        decision: "dismiss",
        reason: "outdated",
      }),
    );
    expect(
      (await row<{ fix: unknown }>("select fix from gold_case where claim_id = $1", [f3])).fix,
    ).toBeNull();
    const hand = await claim(b.id, src, { hand: true });
    ok(
      await decide(await item(b.id, { kind: "approve", claim: hand }), {
        decision: "dismiss",
        reason: "not_needed",
      }),
    );
    expect(
      await row<{ n: number }>("select count(*)::int as n from gold_case where claim_id = $1", [
        hand,
      ]),
    ).toEqual({ n: 0 });
    // A Checker's not_sure fact is live already.
    const live = await claim(b.id, src, { state: "live" });
    ok(await decide(await item(b.id, { kind: "approve", claim: live }), { decision: "approve" }));
    expect(await claimOf(live)).toMatchObject({ state: "live", trust: "confirmed" });
    await noDrift(b.id);
  });

  it("clash: keep_old, take_new, both_true", async () => {
    const b = await brain();
    const src = await record(b.id);
    const mk = async () => {
      const old1 = await claim(b.id, src, { state: "live", trust: "checked" });
      const old2 = await claim(b.id, src, { state: "live", trust: "checked" });
      const writtenByMe = await claim(b.id, src, { state: "live", trust: "checked", by: me });
      const nw = await claim(b.id, src);
      const it = await item(b.id, {
        kind: "clash",
        claim: nw,
        payload: { other_claim_ids: [old1, old2, writtenByMe] },
      });
      return { old1, old2, writtenByMe, nw, it };
    };
    const a = await mk();
    ok(await decide(a.it, { decision: "keep_old" }));
    expect(await claimOf(a.nw)).toMatchObject({ state: "rejected", retired_reason: "keep_old" });
    expect(await claimOf(a.old1)).toMatchObject({
      state: "live",
      trust: "confirmed",
      confirmed_by: me,
    });
    expect(await claimOf(a.writtenByMe)).toMatchObject({ trust: "checked", confirmed_by: null });
    expect(await itemOf(a.it)).toMatchObject({ state: "done", decision: "keep_old" });

    const t = await mk();
    ok(await decide(t.it, { decision: "take_new" }));
    expect(await claimOf(t.nw)).toMatchObject({
      state: "live",
      trust: "confirmed",
      confirmed_by: me,
    });
    expect(await claimOf(t.old1)).toMatchObject({
      state: "superseded",
      retired_reason: "take_new",
    });
    expect(await claimOf(t.old2)).toMatchObject({ state: "superseded" });

    const w = await mk();
    ok(await decide(w.it, { decision: "both_true" }));
    expect(await claimOf(w.nw)).toMatchObject({ state: "live", trust: "confirmed" });
    expect(await claimOf(w.old2)).toMatchObject({
      state: "live",
      trust: "confirmed",
      confirmed_by: me,
    });
    const ties = await asOwner<{ to_id: string; tie: string }>(
      "select to_id::text, tie from claim_tie where from_id = $1 order by to_id",
      [w.nw],
      true,
    );
    expect(ties.map((x) => x.tie)).toEqual(["settled", "settled", "settled"]);
    expect(ties.map((x) => x.to_id).sort()).toEqual([w.old1, w.old2, w.writtenByMe].sort());
    await noDrift(b.id);
  });

  it("both_true with a day: the new fact is true from it, stated; a day after its end or on another decision is refused", async () => {
    const b = await brain();
    const src = await record(b.id);
    const dates = (id: string) =>
      row<{ true_from: string | null; date_basis: string | null; state: string }>(
        "select true_from::text, date_basis, state from claim where id = $1",
        [id],
      );
    const mk = async () => {
      const old = await claim(b.id, src, { state: "live", trust: "checked" });
      const nw = await claim(b.id, src);
      const it = await item(b.id, {
        kind: "clash",
        claim: nw,
        payload: { other_claim_ids: [old] },
      });
      return { old, nw, it };
    };
    const w = await mk();
    ok(await decide(w.it, { decision: "both_true", true_from: "2026-03-01" }));
    expect(await dates(w.nw)).toEqual({
      true_from: "2026-03-01",
      date_basis: "stated",
      state: "live",
    });
    expect((await dates(w.old)).true_from).toBeNull();

    const k = await mk();
    const r1 = await decide(k.it, { decision: "keep_old", true_from: "2026-03-01" });
    expect(r1.status).toBe(400);
    expect(err(r1.json)).toBe("bad_request");
    const r2 = await decide(k.it, { decision: "both_true", true_from: "1 Mart" });
    expect(r2.status).toBe(400);

    // A new fact that already ends before the day: the decision is rolled back whole.
    const e = await mk();
    await asOwner("update claim set true_to = '2025-12-31' where id = $1", [e.nw], true);
    const r3 = await decide(e.it, { decision: "both_true", true_from: "2026-03-01" });
    expect(r3.status).toBe(400);
    expect(await itemOf(e.it)).toMatchObject({ state: "open" });
    expect((await dates(e.nw)).true_from).toBeNull();
    await noDrift(b.id);
  });

  it("score: right and wrong; proposal; match; other kinds close only", async () => {
    const b = await brain();
    const src = await record(b.id);
    const f1 = await claim(b.id, src, { state: "live", trust: "checked" });
    const s1 = await item(b.id, {
      kind: "score",
      claim: f1,
      record: src.rec,
      payload: { claim_id: f1, area: "B" },
    });
    ok(await decide(s1, { decision: "right" }));
    expect(await claimOf(f1)).toMatchObject({
      state: "live",
      trust: "confirmed",
      confirmed_by: me,
    });
    const f2 = await claim(b.id, src, { state: "live", trust: "checked" });
    const s2 = await item(b.id, { kind: "score", claim: f2 });
    ok(await decide(s2, { decision: "wrong", reason: "wrong_thing" }));
    expect(await claimOf(f2)).toMatchObject({ state: "rejected", retired_reason: "wrong_thing" });
    expect(await itemOf(s2)).toMatchObject({
      state: "dismissed",
      decision: "wrong",
      reason: "wrong_thing",
    });
    expect(
      (
        await row<{ n: number }>("select count(*)::int as n from gold_case where claim_id = $1", [
          f2,
        ])
      ).n,
    ).toBe(1);
    expect(await tally(b.id, "spot:right")).toBe(1);
    expect(await tally(b.id, "spot:wrong")).toBe(0); // wrong is dismissed, as 0021 counts it
    expect(await tally(b.id, "facts:confirmed")).toBe(1);
    await noDrift(b.id);

    for (const [decision, state, itemState] of [
      ["approve", "approved", "done"],
      ["dismiss", "dismissed", "dismissed"],
    ] as const) {
      const key = unique("tip");
      await asOwner(
        "insert into brain_type (brain_id, key, label, plural, area, base) values ($1, $2, 'Örnek', 'Örnekler', 'B', 'org')",
        [b.id, key],
        true,
      );
      const p = await item(b.id, { kind: "proposal", payload: { brain_type_key: key } });
      expect(ok(await decide(p, { decision })).state).toBe(itemState);
      const bt = await row<{ state: string; approved_by: string | null }>(
        "select state, approved_by::text from brain_type where brain_id = $1 and key = $2",
        [b.id, key],
      );
      expect(bt.state).toBe(state);
      expect(bt.approved_by).toBe(decision === "approve" ? me : null);
    }

    const mkThing = async (name: string, ago: number) =>
      (
        await asOwner<{ id: string }>(
          `insert into thing (brain_id, kind, name, section_code, sensitivity, created_at)
           values ($1, 'company', $2, 'B', 2, now() - make_interval(days => $3::int)) returning id::text`,
          [b.id, name, ago],
          true,
        )
      )[0]?.id as string;
    for (const decision of ["approve", "dismiss"] as const) {
      const older = await mkThing(`Örnek eski ${unique()}`, 5);
      const newer = await mkThing(`Örnek yeni ${unique()}`, 1);
      const m = (
        await asOwner<{ id: string }>(
          `insert into thing_match (brain_id, a_id, b_id, basis, state) values ($1, $2, $3, 'suggested', 'suggested') returning id::text`,
          [b.id, newer, older],
          true,
        )
      )[0]?.id as string;
      const mi = await item(b.id, {
        kind: "match",
        payload: { match_id: m, a_id: newer, b_id: older },
      });
      ok(await decide(mi, { decision }));
      const tm = await row<{ state: string; decided_by: string }>(
        "select state, decided_by::text from thing_match where id = $1",
        [m],
      );
      expect(tm).toEqual({ state: decision === "approve" ? "merged" : "refused", decided_by: me });
      const merged = await row<{ merged_into: string | null }>(
        "select merged_into::text from thing where id = $1",
        [newer],
      );
      expect(merged.merged_into).toBe(decision === "approve" ? older : null);
    }

    for (const kind of ["promise", "sort", "correction", "answer", "spend"]) {
      const i = await item(b.id, { kind, payload: {} });
      expect(ok(await decide(i, { decision: "dismiss" })).state).toBe("dismissed");
    }
    const brainless = await item(b.id, { kind: "sort", brainless: true });
    expect(ok(await decide(brainless, { decision: "approve" })).state).toBe("done");
    await noDrift(b.id);
  });
});

describe("refusals", () => {
  it("answers each refusal in the contract", async () => {
    const b = await brain();
    const src = await record(b.id);
    const f = await claim(b.id, src);
    const i = await item(b.id, { kind: "approve", claim: f });
    const bad = async (id: string, body: Record<string, unknown>) => {
      const r = await decide(id, body);
      expect(r.status, JSON.stringify(r.json)).toBe(400);
      expect(err(r.json)).toBe("bad_request");
    };
    await bad(i, { decision: "keep_old" }); // not a decision of this kind
    await bad(i, { decision: "dismiss" }); // a reason is needed
    await bad(i, { decision: "approve", reason: "misread" }); // none belongs
    await bad(i, { decision: "approve", fix: { body: "Örnek" } });
    await bad(i, { decision: "bogus" });
    expect((await decide(randomUUID(), { decision: "approve" })).status).toBe(404);
    expect((await decide("not-an-id", { decision: "approve" })).status).toBe(404);
    const sc = await item(b.id, {
      kind: "score",
      claim: await claim(b.id, src, { state: "live" }),
    });
    await bad(sc, { decision: "right", fix: { body: "Örnek" } });
    await bad(sc, { decision: "wrong" });
    expect(await claimOf(f)).toMatchObject({ state: "proposed" });

    ok(await decide(i, { decision: "approve" }));
    const again = await decide(i, { decision: "approve" });
    expect(again.status).toBe(409);
    expect(err(again.json)).toBe("already_decided");

    // The writer is never the approver.
    const mine = await claim(b.id, src, { by: me });
    const mi = await item(b.id, { kind: "approve", claim: mine });
    const refused = await decide(mi, { decision: "approve" });
    expect(refused.status).toBe(403);
    expect(err(refused.json)).toBe("not_allowed");
    expect(await claimOf(mine)).toMatchObject({ state: "proposed", trust: "draft" });
    expect(await itemOf(mi)).toMatchObject({ state: "open" });

    // A change-set item whose set is not in this Brain is not found (B10A: the set engine answers it).
    const cs = await item(b.id, {
      kind: "approve",
      claim: await claim(b.id, src),
      payload: { change_set_id: randomUUID() },
    });
    const csr = await decide(cs, { decision: "approve" });
    expect(csr.status).toBe(404);
    expect(err(csr.json)).toBe("not_found");

    // An archived Brain writes nothing.
    const arch = await brain("archived");
    const asrc = await record(arch.id);
    const af = await claim(arch.id, asrc);
    const ai = await item(arch.id, { kind: "approve", claim: af });
    const ar = await decide(ai, { decision: "approve" });
    expect(ar.status).toBe(409);
    expect(err(ar.json)).toBe("brain_archived");
    expect(await claimOf(af)).toMatchObject({ state: "proposed" });
    expect(await itemOf(ai)).toMatchObject({ state: "open" });
  });

  it("two decides at once give one 200 and one 409", async () => {
    const b = await brain();
    const src = await record(b.id);
    for (const [one, two] of [
      [{ decision: "approve" }, { decision: "approve" }],
      [{ decision: "approve" }, { decision: "dismiss", reason: "misread" }],
    ]) {
      const f = await claim(b.id, src);
      const i = await item(b.id, { kind: "approve", claim: f });
      const both = await Promise.all([
        decide(i, one as Record<string, unknown>),
        decide(i, two as Record<string, unknown>),
      ]);
      expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
      const state = (await claimOf(f)).state;
      expect(["live", "rejected"]).toContain(state);
      expect((await itemOf(i)).state).toBe(state === "live" ? "done" : "dismissed");
    }
  });

  it("an item of Brain A never changes a fact of Brain B", async () => {
    const a = await brain();
    const c = await brain();
    const srcC = await record(c.id);
    const foreign = await claim(c.id, srcC);
    const srcA = await record(a.id);
    // An item of A that names a fact of C.
    const bad = await item(a.id, { kind: "approve", claim: null, payload: { claim_id: foreign } });
    const r = await decide(bad, { decision: "approve" });
    expect(r.status).toBe(200); // nothing to change: it is not a fact item
    expect(await claimOf(foreign)).toMatchObject({ state: "proposed", trust: "draft" });
    // A clash item of A listing a fact of C as its older fact.
    const nw = await claim(a.id, srcA);
    const old = await claim(c.id, srcC, { state: "live" });
    const ci = await item(a.id, { kind: "clash", claim: nw, payload: { other_claim_ids: [old] } });
    ok(await decide(ci, { decision: "take_new" }));
    expect(await claimOf(old)).toMatchObject({ state: "live" });
    // A group of A under C's slug.
    const g = (
      await asOwner<{ id: string }>(
        `insert into clash_group (brain_id, record_a, record_b)
         select $1, least(x, y), greatest(x, y) from (select $2::uuid as x, $3::uuid as y) z returning id::text`,
        [a.id, srcA.rec, (await record(a.id)).rec],
        true,
      )
    )[0]?.id as string;
    expect((await h.call(`/api/brains/${c.slug}/clash-groups/${g}`)).status).toBe(404);
    expect((await h.call(`/api/brains/${c.slug}/clash-groups/${g}/items`)).status).toBe(404);
    const d = await h.call(`/api/brains/${c.slug}/clash-groups/${g}/decide`, {
      method: "POST",
      body: { decision: "take_new" },
    });
    expect(d.status).toBe(404);
    expect((await h.call(`/api/brains/${a.slug}/clash-groups/${g}`)).status).toBe(200);
  });
});

describe("GET /api/queue", () => {
  it("newest first, filters, an unknown slug, points_at for each row type", async () => {
    const b = await brain();
    const b2 = await brain();
    const src = await record(b.id);
    const f = await claim(b.id, src);
    const taskId = (
      await asOwner<{ id: string }>(
        "insert into task (brain_id, worker, kind, trigger, state) values ($1, 'ornek', 'check', 'hand', 'done') returning id::text",
        [b.id],
        true,
      )
    )[0]?.id as string;
    const cs = randomUUID();
    const ids = {
      change_set: await item(b.id, {
        kind: "approve",
        claim: f,
        payload: { change_set_id: cs },
        at: "2030-01-01T00:00:01Z",
      }),
      claim: await item(b.id, {
        kind: "approve",
        claim: f,
        record: src.rec,
        at: "2030-01-01T00:00:02Z",
      }),
      brain_type: await item(b.id, {
        kind: "proposal",
        payload: { brain_type_key: "ornek-tip" },
        at: "2030-01-01T00:00:03Z",
      }),
      thing_match: await item(b.id, {
        kind: "match",
        payload: { match_id: cs },
        at: "2030-01-01T00:00:04Z",
      }),
      record: await item(b.id, {
        kind: "sort",
        record: src.rec,
        task: taskId,
        at: "2030-01-01T00:00:05Z",
      }),
      task: await item(b.id, { kind: "promise", task: taskId, at: "2030-01-01T00:00:06Z" }),
      none: await item(b.id, { kind: "spend", at: "2030-01-01T00:00:07Z" }),
      brainless: await item(b.id, { kind: "sort", brainless: true, at: "2030-01-01T00:00:08Z" }),
    };
    await item(b2.id, { kind: "promise", at: "2030-01-01T00:00:09Z" });
    const r = await h.call(`/api/queue?brain=${b.slug}`);
    expect(r.status).toBe(200);
    const reply = queueReply.parse(r.json);
    expect(reply.items.length).toBe(7);
    expect(reply.items.map((i) => i.id)).toEqual([
      ids.none,
      ids.task,
      ids.record,
      ids.thing_match,
      ids.brain_type,
      ids.claim,
      ids.change_set,
    ]);
    const at = (id: string) => reply.items.find((i) => i.id === id)?.points_at;
    expect(at(ids.change_set)).toEqual({ type: "change_set", id: cs });
    expect(at(ids.claim)).toEqual({ type: "claim", id: f });
    expect(at(ids.brain_type)).toEqual({ type: "brain_type", id: "ornek-tip" });
    expect(at(ids.thing_match)).toEqual({ type: "thing_match", id: cs });
    expect(at(ids.record)).toEqual({ type: "record", id: src.rec });
    expect(at(ids.task)).toEqual({ type: "task", id: taskId });
    expect(at(ids.none)).toBeNull();
    expect(reply.items[0]?.brain).toEqual({ slug: b.slug, name: "Örnek Şirket" });
    expect(reply.next).toBeNull();

    const kind = queueReply.parse((await h.call(`/api/queue?brain=${b.slug}&kind=promise`)).json);
    expect(kind.items.map((i) => i.id)).toEqual([ids.task]);
    const all = queueReply.parse((await h.call("/api/queue?limit=50")).json);
    expect(all.items.some((i) => i.id === ids.brainless && i.brain === null)).toBe(true);
    for (const bad of [
      "/api/queue?brain=yok-boyle-bir-beyin",
      "/api/queue?state=done",
      `/api/queue?before_id=${randomUUID()}`,
      "/api/queue?limit=51",
      "/api/queue?kind=nope",
      "/api/queue?brain=a&brain=b",
    ]) {
      expect((await h.call(bad)).status, bad).toBe(400);
    }
  });

  it("a row says what it is about: a fact's short line, and the two things of a match with their sources", async () => {
    const b = await brain();
    const src = await record(b.id, "Örnek Fatura 3");
    const f = await claim(b.id, src);
    await asOwner("update claim set short = 'Örnek kısa söz' where id = $1", [f], true);
    const fact = await item(b.id, { kind: "approve", claim: f, title: "Riskli alan: İnsanlar" });
    const things = [] as string[];
    for (const name of ["Örnek Bursa A.Ş.", "Örnek Bursa Anonim"]) {
      things.push(
        (
          await asOwner<{ id: string }>(
            "insert into thing (brain_id, kind, name, section_code) values ($1, 'org', $2, 'B') returning id::text",
            [b.id, name],
            true,
          )
        )[0]?.id as string,
      );
    }
    await asOwner("update claim set about_id = $2 where id = $1", [f, things[0]], true);
    const m = (
      await asOwner<{ id: string }>(
        "insert into thing_match (brain_id, a_id, b_id, basis, state, by_worker) values ($1, $2, $3, 'suggested', 'suggested', 'ornek-matcher') returning id::text",
        [b.id, things[0], things[1]],
        true,
      )
    )[0]?.id as string;
    const mi = await item(b.id, {
      kind: "match",
      payload: { match_id: m },
      title: "Bu iki şirket aynı şirket mi?",
    });
    const US = "\u001f";
    const read = queueReply.parse((await h.call(`/api/queue?brain=${b.slug}&limit=50`)).json);
    const titleOf = (id: string) => read.items.find((i) => i.id === id)?.title;
    expect(titleOf(fact)).toBe(`Örnek kısa söz${US}Riskli alan: İnsanlar`);
    expect(titleOf(mi)).toBe(
      [
        "Bu iki şirket aynı mı?",
        "Örnek Bursa A.Ş.",
        "Örnek Fatura 3",
        "Örnek Bursa Anonim",
        "",
        "şirket",
      ].join(US),
    );
  });

  it("a match of builds asks about companies; a match of two kinds, or of a kind with no noun, asks plainly", async () => {
    const b = await brain();
    const thing = async (kind: string, name: string) =>
      (
        await asOwner<{ id: string }>(
          "insert into thing (brain_id, kind, name, section_code) values ($1, $2, $3, 'B') returning id::text",
          [b.id, kind, name],
          true,
        )
      )[0]?.id as string;
    const matchOf = async (x: string, y: string) => {
      const m = (
        await asOwner<{ id: string }>(
          "insert into thing_match (brain_id, a_id, b_id, basis, state, by_worker) values ($1, $2, $3, 'suggested', 'suggested', 'ornek-matcher') returning id::text",
          [b.id, x, y],
          true,
        )
      )[0]?.id as string;
      return item(b.id, { kind: "match", payload: { match_id: m } });
    };
    const builds = await matchOf(
      await thing("build", "Örnek Yapı A"),
      await thing("build", "Örnek Yapı B"),
    );
    const mixed = await matchOf(
      await thing("role", "Örnek Kişi"),
      await thing("org", "Örnek Şirket"),
    );
    const read = queueReply.parse((await h.call(`/api/queue?brain=${b.slug}&limit=50`)).json);
    const split = (id: string) => read.items.find((i) => i.id === id)?.title.split("\u001f") ?? [];
    expect([split(builds)[0], split(builds)[5]]).toEqual(["Bu iki şirket aynı mı?", "şirket"]);
    expect([split(mixed)[0], split(mixed)[5]]).toEqual(["Bu ikisi aynı mı?", "şey"]);
  });

  it("a part never holds U+001F: a short line or a stored title with control characters keeps its parts", async () => {
    const b = await brain();
    const src = await record(b.id);
    const f = await claim(b.id, src);
    await asOwner("update claim set short = $2 where id = $1", [f, "Örnek\u001fkısa\nsöz"], true);
    const fact = await item(b.id, {
      kind: "approve",
      claim: f,
      title: "Riskli alan:\u001fİnsanlar",
    });
    const bare = await item(b.id, { kind: "approve", title: "Örnek\u001fbaşlık" });
    const read = queueReply.parse((await h.call(`/api/queue?brain=${b.slug}&limit=50`)).json);
    const titleOf = (id: string) => read.items.find((i) => i.id === id)?.title;
    expect(titleOf(fact)).toBe("Örnek kısa söz\u001fRiskli alan: İnsanlar");
    expect(titleOf(bare)).toBe("Örnek başlık");
  });

  it("120 items sharing one moment, paged by 50, give each once", async () => {
    const b = await brain();
    await asOwner(
      `insert into queue_item (brain_id, kind, title, created_at)
       select $1, 'promise', 'Örnek', '2031-05-05T10:00:00Z' from generate_series(1, 120)`,
      [b.id],
      true,
    );
    const seen: string[] = [];
    let q = `/api/queue?brain=${b.slug}&limit=50`;
    for (let page = 0; page < 5; page++) {
      const reply = queueReply.parse((await h.call(q)).json);
      seen.push(...reply.items.map((i) => i.id));
      if (reply.next === null) break;
      q = `/api/queue?brain=${b.slug}&limit=50&before=${encodeURIComponent(reply.next)}&before_id=${reply.next_id}`;
    }
    expect(seen.length).toBe(120);
    expect(new Set(seen).size).toBe(120);
    expect(seen).toEqual([...seen].sort().reverse());
  });
});

// ---------- clash groups ----------
describe("clash groups", () => {
  it("the Sorter's write gives one group for a pair of files, and a second run no second", async () => {
    const b = await brain();
    const a = await record(b.id, "Örnek A");
    const c = await record(b.id, "Örnek C");
    const task = (
      await asOwner<{ id: string }>(
        "insert into task (brain_id, worker, kind, trigger, state, attempts) values ($1, 'sorter', 'intake', 'hand', 'running', 1) returning id::text",
        [b.id],
        true,
      )
    )[0]?.id as string;
    const olds = [
      await claim(b.id, c, { state: "live", trust: "checked" }),
      await claim(b.id, c, { state: "live", trust: "checked" }),
    ];
    const inside = await claim(b.id, a, { state: "live", trust: "checked" });
    const news = [
      await claim(b.id, a, { state: "live" }),
      await claim(b.id, a, { state: "live" }),
      await claim(b.id, a, { state: "live" }),
    ];
    const write = (waiting: { claimId: string; otherIds: string[] }[]) =>
      h.data.sorting.write(
        b.id,
        { taskId: task, worker: "sorter", attempts: 1 },
        {
          recordId: a.rec,
          batchId: null,
          waiting: waiting.map((w) => ({
            ...w,
            kind: "clash" as const,
            title: "Çelişki",
            reasons: ["clash"],
            area: "B",
            clashesWith: w.otherIds,
            changeKind: "clash" as const,
          })),
          live: [],
        },
        () => [],
        { perBatch: 10 },
      );
    const w = await write([
      { claimId: news[0] as string, otherIds: [olds[0] as string] },
      { claimId: news[1] as string, otherIds: [olds[1] as string] },
      { claimId: inside, otherIds: [news[2] as string] }, // one file: no group
    ]);
    expect(w.items).toBe(3);
    const groups = await asOwner<{ id: string }>(
      "select id::text from clash_group where brain_id = $1",
      [b.id],
      true,
    );
    expect(groups.length).toBe(1);
    const items = await asOwner<{ claim_id: string; group_id: string | null }>(
      "select claim_id::text, group_id::text from queue_item where brain_id = $1 and kind = 'clash'",
      [b.id],
      true,
    );
    const by = Object.fromEntries(items.map((i) => [i.claim_id, i.group_id]));
    expect(by[news[0] as string]).toBe(groups[0]?.id);
    expect(by[news[1] as string]).toBe(groups[0]?.id);
    expect(by[inside]).toBeNull();
    // A second run of the same page writes nothing and makes no second group.
    await write([{ claimId: news[0] as string, otherIds: [olds[0] as string] }]);
    expect(
      (
        await asOwner<{ n: number }>(
          "select count(*)::int as n from clash_group where brain_id = $1",
          [b.id],
          true,
        )
      )[0]?.n,
    ).toBe(1);
  });

  it("reads the group, pages its items, decides it with items taken out", async () => {
    const b = await brain();
    const a = await record(b.id, "Örnek A");
    const c = await record(b.id, "Örnek C");
    const g = await groupOf(b.id, a.rec, c.rec);
    const n = 25;
    const facts: { nw: string; old: string; it: string }[] = [];
    for (let k = 0; k < n; k++) {
      const old = await claim(b.id, c, { state: "live", trust: "checked" });
      const nw = await claim(b.id, a);
      const it = await item(b.id, {
        kind: "clash",
        claim: nw,
        record: a.rec,
        group: g,
        payload: { other_claim_ids: [old] },
        at: `2032-01-01T00:00:${String(k).padStart(2, "0")}Z`,
      });
      facts.push({ nw, old, it });
    }
    const read = clashGroupReply.parse(
      (await h.call(`/api/brains/${b.slug}/clash-groups/${g}`)).json,
    );
    expect(read.group).toMatchObject({ id: g, state: "open", decision: null, open: n });
    expect(read.group.records.map((r) => r.title).sort()).toEqual(["Örnek A", "Örnek C"]);
    expect(read.items.map((i) => i.id)).toEqual(facts.slice(0, 10).map((f) => f.it));
    expect(read.items[0]?.group_id).toBe(g);

    const got: string[] = read.items.map((i) => i.id);
    let after = "";
    for (let p = 0; p < 4; p++) {
      const page = clashItemsReply.parse(
        (await h.call(`/api/brains/${b.slug}/clash-groups/${g}/items?limit=10${after}`)).json,
      );
      if (p === 0) expect(page.items.length).toBe(10);
      got.length = 0;
      got.push(...page.items.map((i) => i.id));
      if (page.next === null) break;
      after = `&after=${page.next}`;
    }
    expect(
      (await h.call(`/api/brains/${b.slug}/clash-groups/${g}/items?after=nonsense!`)).status,
    ).toBe(400);
    expect((await h.call(`/api/brains/${b.slug}/clash-groups/${g}/items?after=1.2`)).status).toBe(
      400,
    );
    // All items, once, by paging.
    const every: string[] = [];
    let cursor: string | null = null;
    do {
      const page = clashItemsReply.parse(
        (
          await h.call(
            `/api/brains/${b.slug}/clash-groups/${g}/items?limit=10${cursor ? `&after=${cursor}` : ""}`,
          )
        ).json,
      );
      every.push(...page.items.map((i) => i.id));
      cursor = page.next;
    } while (cursor);
    expect(every).toEqual(facts.map((f) => f.it));

    // Decide with two items taken out; an item that is not of the group is refused.
    const stranger = await item(b.id, { kind: "clash", claim: await claim(b.id, a) });
    const refused = await h.call(`/api/brains/${b.slug}/clash-groups/${g}/decide`, {
      method: "POST",
      body: { decision: "take_new", except: [stranger] },
    });
    expect(refused.status).toBe(400);
    const except = [facts[0]?.it as string, facts[1]?.it as string];
    const d = await h.call(`/api/brains/${b.slug}/clash-groups/${g}/decide`, {
      method: "POST",
      body: { decision: "take_new", note: "Örnek not", except },
    });
    expect(d.status, JSON.stringify(d.json)).toBe(200);
    const reply = clashDecideReply.parse(d.json);
    expect(reply.closed).toBe(n - 2);
    expect(reply.group).toMatchObject({ state: "decided", decision: "take_new", open: 2 });
    expect(await itemOf(facts[0]?.it as string)).toMatchObject({ state: "open" });
    expect(await itemOf(facts[5]?.it as string)).toMatchObject({
      state: "done",
      decision: "take_new",
      decided_by: me,
    });
    expect(await claimOf(facts[5]?.nw as string)).toMatchObject({
      state: "live",
      trust: "confirmed",
      confirmed_by: me,
    });
    expect(await claimOf(facts[5]?.old as string)).toMatchObject({
      state: "superseded",
      retired_reason: "take_new",
    });
    expect(await claimOf(facts[0]?.nw as string)).toMatchObject({ state: "proposed" });
    expect(await claimOf(facts[0]?.old as string)).toMatchObject({ state: "live" });
    expect(
      await row<{ note: string; decided_by: string }>(
        "select note, decided_by::text from clash_group where id = $1",
        [g],
      ),
    ).toEqual({ note: "Örnek not", decided_by: me });
    const again = await h.call(`/api/brains/${b.slug}/clash-groups/${g}/decide`, {
      method: "POST",
      body: { decision: "keep_old" },
    });
    expect(again.status).toBe(409);
    expect(err(again.json)).toBe("already_decided");
    // An excepted item is decided alone later; the group stays decided.
    ok(await decide(facts[0]?.it as string, { decision: "keep_old" }));
    expect(await claimOf(facts[0]?.nw as string)).toMatchObject({ state: "rejected" });
    await noDrift(b.id);
  }, 15_000);

  it("new and old follow the files' dates, for one item, a group and a pair written both ways round", async () => {
    const b = await brain();
    const older = await record(b.id, "Örnek eski");
    const newer = await record(b.id, "Örnek yeni");
    await asOwner("update record set doc_date = '2025-01-10' where id = $1", [older.rec], true);
    await asOwner("update record set doc_date = '2026-03-02' where id = $1", [newer.rec], true);
    // Written the wrong way round: the item's own fact comes from the older file.
    const pair = async () => ({
      x: await claim(b.id, older),
      y: await claim(b.id, newer, { state: "live", trust: "checked" }),
    });
    const group = async () => groupOf(b.id, older.rec, (await record(b.id)).rec);
    const decideGroup = async (g: string, decision: string) =>
      clashDecideReply.parse(
        (
          await h.call(`/api/brains/${b.slug}/clash-groups/${g}/decide`, {
            method: "POST",
            body: { decision },
          })
        ).json,
      );
    const live = async (id: string) => (await claimOf(id)).state === "live";

    // One item, "Yenisi geçsin": the newer file's fact is live, the older one's is not.
    const s1 = await pair();
    ok(
      await decide(
        await item(b.id, { kind: "clash", claim: s1.x, payload: { other_claim_ids: [s1.y] } }),
        { decision: "take_new" },
      ),
    );
    expect(await claimOf(s1.y)).toMatchObject({ state: "live", trust: "confirmed" });
    expect(await live(s1.x)).toBe(false);
    // One item, "Eskisi kalsın": the reverse.
    const s2 = await pair();
    ok(
      await decide(
        await item(b.id, { kind: "clash", claim: s2.x, payload: { other_claim_ids: [s2.y] } }),
        { decision: "keep_old" },
      ),
    );
    expect(await claimOf(s2.x)).toMatchObject({ state: "live", trust: "confirmed" });
    expect(await live(s2.y)).toBe(false);

    for (const decision of ["take_new", "keep_old"] as const) {
      // A group with the pair written the wrong way round.
      const g1 = await group();
      const p1 = await pair();
      await item(b.id, {
        kind: "clash",
        claim: p1.x,
        group: g1,
        payload: { other_claim_ids: [p1.y] },
      });
      expect((await decideGroup(g1, decision)).closed).toBe(1);
      expect(await live(p1.y)).toBe(decision === "take_new");
      expect(await live(p1.x)).toBe(decision === "keep_old");
      // A group with the pair written both ways round: one decision, one fact live.
      const g2 = await group();
      const p2 = await pair();
      await asOwner(
        "update claim set state = 'proposed', trust = 'draft' where id = $1",
        [p2.y],
        true,
      );
      await item(b.id, {
        kind: "clash",
        claim: p2.x,
        group: g2,
        payload: { other_claim_ids: [p2.y] },
      });
      await item(b.id, {
        kind: "clash",
        claim: p2.y,
        group: g2,
        payload: { other_claim_ids: [p2.x] },
      });
      expect((await decideGroup(g2, decision)).closed).toBe(2);
      expect(await live(p2.y)).toBe(decision === "take_new");
      expect(await live(p2.x)).toBe(decision === "keep_old");
    }
    await noDrift(b.id);
  }, 15_000);

  it("keep_old and both_true by group follow the table", async () => {
    const b = await brain();
    const a = await record(b.id, "Örnek A");
    const c = await record(b.id, "Örnek C");
    for (const decision of ["keep_old", "both_true"] as const) {
      const g = await groupOf(b.id, a.rec, (await record(b.id)).rec);
      const old = await claim(b.id, c, { state: "live", trust: "checked" });
      const nw = await claim(b.id, a);
      const it = await item(b.id, {
        kind: "clash",
        claim: nw,
        group: g,
        payload: { other_claim_ids: [old] },
      });
      const r = await h.call(`/api/brains/${b.slug}/clash-groups/${g}/decide`, {
        method: "POST",
        body: { decision },
      });
      expect(clashDecideReply.parse(r.json).closed).toBe(1);
      expect(await itemOf(it)).toMatchObject({ state: "done", decision });
      expect(await claimOf(old)).toMatchObject({ state: "live", trust: "confirmed" });
      expect((await claimOf(nw)).state).toBe(decision === "keep_old" ? "rejected" : "live");
      const ties = await row<{ n: number }>(
        "select count(*)::int as n from claim_tie where from_id = $1 and tie = 'settled'",
        [nw],
      );
      expect(ties.n).toBe(decision === "both_true" ? 1 : 0);
    }
  });

  it("both_true by group takes a day for every new fact; another decision with a day is refused", async () => {
    const b = await brain();
    const a = await record(b.id, "Örnek A");
    const c = await record(b.id, "Örnek C");
    const g = await groupOf(b.id, a.rec, (await record(b.id)).rec);
    const old = await claim(b.id, c, { state: "live", trust: "checked" });
    const nw = await claim(b.id, a);
    const it = await item(b.id, {
      kind: "clash",
      claim: nw,
      group: g,
      payload: { other_claim_ids: [old] },
    });
    const no = await h.call(`/api/brains/${b.slug}/clash-groups/${g}/decide`, {
      method: "POST",
      body: { decision: "take_new", true_from: "2026-03-01" },
    });
    expect(no.status).toBe(400);
    const r = await h.call(`/api/brains/${b.slug}/clash-groups/${g}/decide`, {
      method: "POST",
      body: { decision: "both_true", true_from: "2026-03-01" },
    });
    expect(clashDecideReply.parse(r.json).closed).toBe(1);
    expect(await itemOf(it)).toMatchObject({ state: "done", decision: "both_true" });
    const d = await row<{ true_from: string; date_basis: string }>(
      "select true_from::text, date_basis from claim where id = $1",
      [nw],
    );
    expect(d).toEqual({ true_from: "2026-03-01", date_basis: "stated" });
    const o = await row<{ true_from: string | null }>(
      "select true_from::text from claim where id = $1",
      [old],
    );
    expect(o.true_from).toBeNull();
  });
});

describe("clash groups at the same moment", () => {
  const gcall = (slug: string, g: string, body: Record<string, unknown>) =>
    h.call(`/api/brains/${slug}/clash-groups/${g}/decide`, { method: "POST", body });

  /** A group of `n` clash items, each with its own older and newer fact. */
  async function plant(n: number) {
    const b = await brain();
    const a = await record(b.id, "Örnek A");
    const c = await record(b.id, "Örnek C");
    const g = await groupOf(b.id, a.rec, c.rec);
    const rows: { old: string; nw: string; it: string }[] = [];
    for (let i = 0; i < n; i++) {
      const old = await claim(b.id, c, { state: "live", trust: "checked" });
      const nw = await claim(b.id, a);
      const it = await item(b.id, {
        kind: "clash",
        claim: nw,
        group: g,
        payload: { other_claim_ids: [old] },
      });
      rows.push({ old, nw, it });
    }
    return { b, g, rows };
  }

  /** What an item's decision says must be true of its two facts. */
  async function agrees(r: { old: string; nw: string; it: string }) {
    const i = await itemOf(r.it);
    const old = await claimOf(r.old);
    const nw = await claimOf(r.nw);
    expect(i.state, "item closed").toBe("done");
    if (i.decision === "keep_old") {
      expect(nw.state).toBe("rejected");
      expect(old).toMatchObject({ state: "live", trust: "confirmed" });
    } else if (i.decision === "take_new") {
      expect(nw).toMatchObject({ state: "live", trust: "confirmed" });
      expect(old.state).toBe("superseded");
    } else {
      expect(i.decision).toBe("both_true");
      expect(nw).toMatchObject({ state: "live", trust: "confirmed" });
      expect(old).toMatchObject({ state: "live", trust: "confirmed" });
    }
  }

  it("a group decision and a decision on one of its items at once leave the facts agreeing", async () => {
    const decisions = ["keep_old", "take_new", "both_true"] as const;
    for (let round = 0; round < 12; round++) {
      const { b, g, rows } = await plant(3);
      const [one, two] = [rows[0], rows[1]] as typeof rows;
      const groupSays = decisions[round % 3] as string;
      const itemSays = decisions[(round + 1) % 3] as string;
      const go = [
        () => gcall(b.slug, g, { decision: groupSays }),
        () => decide((one as { it: string }).it, { decision: itemSays }),
        () => decide((two as { it: string }).it, { decision: itemSays }),
      ];
      if (round % 2) go.reverse();
      const out = await Promise.all(go.map((f) => f()));
      const grp = out.find((r) => "group" in (r.json as object));
      expect(grp?.status, JSON.stringify(grp?.json)).toBe(200);
      for (const r of out) expect([200, 409]).toContain(r.status);
      for (const r of rows) await agrees(r);
      // The item that was decided alone and then found its group decided is not decided twice.
      const closedBy = await row<{ n: number }>(
        "select count(*)::int as n from queue_item where group_id = $1 and state = 'done'",
        [g],
      );
      expect(closedBy.n).toBe(3);
      expect(
        (await row<{ state: string }>("select state from clash_group where id = $1", [g])).state,
      ).toBe("decided");
      await noDrift(b.id);
    }
    // Twelve rounds, each with a Brain of its own, take about 5 s here: the default limit of 5 s cut the test short
    // one run in seven, with no assertion failing. The rounds and what they check stay as they are.
  }, 30_000);

  it("two decisions on one group at once give one 200 and one 409", async () => {
    const { b, g, rows } = await plant(4);
    const out = await Promise.all([
      gcall(b.slug, g, { decision: "take_new" }),
      gcall(b.slug, g, { decision: "keep_old" }),
    ]);
    expect(out.map((r) => r.status).sort()).toEqual([200, 409]);
    const won = out.find((r) => r.status === 200);
    const decision = clashDecideReply.parse(won?.json).group.decision;
    for (const r of rows) {
      expect((await itemOf(r.it)).decision).toBe(decision);
      await agrees(r);
    }
  });

  it("leaves an item whose fact the person wrote open, and refuses a group in an archived Brain or with no open item", async () => {
    const { b, g, rows } = await plant(2);
    const mine = await claim(b.id, await record(b.id), { by: me });
    const own = await item(b.id, {
      kind: "clash",
      claim: mine,
      group: g,
      payload: { other_claim_ids: [(rows[0] as { old: string }).old] },
    });
    const r = await gcall(b.slug, g, { decision: "take_new" });
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    expect(clashDecideReply.parse(r.json).closed).toBe(2);
    expect((await itemOf(own)).state).toBe("open");
    expect((await claimOf(mine)).state).toBe("proposed");
    // The group is decided; asking again is 409.
    expect((await gcall(b.slug, g, { decision: "take_new" })).status).toBe(409);

    // A group with nothing open and nothing to leave: 409.
    const empty = await plant(1);
    ok(await decide((empty.rows[0] as { it: string }).it, { decision: "keep_old" }));
    const none = await gcall(empty.b.slug, empty.g, { decision: "keep_old" });
    expect(none.status).toBe(409);
    expect(err(none.json)).toBe("already_decided");

    const arch = await plant(1);
    await asOwner("update brain set life = 'archived' where id = $1", [arch.b.id], true);
    const archived = await gcall(arch.b.slug, arch.g, { decision: "keep_old" });
    expect(archived.status).toBe(409);
    expect(err(archived.json)).toBe("brain_archived");
  });

  it("approving a match whose thing was merged meanwhile closes the item and answers 200", async () => {
    const b = await brain();
    const mk = async (name: string, ago: number) =>
      (
        await asOwner<{ id: string }>(
          `insert into thing (brain_id, kind, name, section_code, sensitivity, created_at)
           values ($1, 'company', $2, 'B', 2, now() - make_interval(days => $3::int)) returning id::text`,
          [b.id, name, ago],
          true,
        )
      )[0]?.id as string;
    const older = await mk(`Örnek eski ${unique()}`, 5);
    const newer = await mk(`Örnek yeni ${unique()}`, 1);
    const other = await mk(`Örnek üçüncü ${unique()}`, 9);
    const m = (
      await asOwner<{ id: string }>(
        `insert into thing_match (brain_id, a_id, b_id, basis, state) values ($1, $2, $3, 'suggested', 'suggested') returning id::text`,
        [b.id, newer, older],
        true,
      )
    )[0]?.id as string;
    const mi = await item(b.id, { kind: "match", payload: { match_id: m } });
    // The newer thing went into a third one first.
    await asOwner("update thing set merged_into = $2 where id = $1", [newer, other], true);
    ok(await decide(mi, { decision: "approve" }));
    expect((await itemOf(mi)).state).toBe("done");
    expect(
      (
        await row<{ merged_into: string }>("select merged_into::text from thing where id = $1", [
          newer,
        ])
      ).merged_into,
    ).toBe(other);
    // The older already leads to the newer: a loop would be made, so only the item closes.
    const x = await mk(`Örnek x ${unique()}`, 4);
    const y = await mk(`Örnek y ${unique()}`, 2);
    await asOwner("update thing set merged_into = $2 where id = $1", [x, y], true);
    const m2 = (
      await asOwner<{ id: string }>(
        `insert into thing_match (brain_id, a_id, b_id, basis, state) values ($1, $2, $3, 'suggested', 'suggested') returning id::text`,
        [b.id, y, x],
        true,
      )
    )[0]?.id as string;
    const mi2 = await item(b.id, { kind: "match", payload: { match_id: m2 } });
    ok(await decide(mi2, { decision: "approve" }));
    expect((await itemOf(mi2)).state).toBe("done");
  });

  it("two Sorter runs at once for one pair of files leave no item without its group", async () => {
    for (let round = 0; round < 6; round++) {
      const b = await brain();
      const a = await record(b.id, "Örnek A");
      const c = await record(b.id, "Örnek C");
      const task = (
        await asOwner<{ id: string }>(
          "insert into task (brain_id, worker, kind, trigger, state, attempts) values ($1, 'sorter', 'intake', 'hand', 'running', 1) returning id::text",
          [b.id],
          true,
        )
      )[0]?.id as string;
      const side = async (
        mine: { rec: string; passage: string },
        theirs: { rec: string; passage: string },
      ) => {
        const old = await claim(b.id, theirs, { state: "live", trust: "checked" });
        const nw = await claim(b.id, mine, { state: "live" });
        return () =>
          h.data.sorting.write(
            b.id,
            { taskId: task, worker: "sorter", attempts: 1 },
            {
              recordId: mine.rec,
              batchId: null,
              waiting: [
                {
                  claimId: nw,
                  otherIds: [old],
                  kind: "clash" as const,
                  title: "Çelişki",
                  reasons: ["clash"],
                  area: "B",
                  clashesWith: [old],
                  changeKind: "clash" as const,
                },
              ],
              live: [],
            },
            () => [],
            { perBatch: 10 },
          );
      };
      const runs = [await side(a, c), await side(c, a)];
      await Promise.all(runs.map((f) => f()));
      const items = await asOwner<{ group_id: string | null }>(
        "select group_id::text from queue_item where brain_id = $1 and kind = 'clash'",
        [b.id],
        true,
      );
      expect(items).toHaveLength(2);
      expect(items.every((i) => i.group_id !== null)).toBe(true);
      expect(new Set(items.map((i) => i.group_id)).size).toBe(1);
    }
  }, 10_000);
});

describe("counts and retries", () => {
  it("tally_counts equals tally_sum after each decide", async () => {
    const b = await brain();
    const src = await record(b.id);
    const f = await claim(b.id, src, { state: "live", trust: "checked" });
    await item(b.id, {
      kind: "score",
      claim: f,
      payload: { claim_id: f, area: "B", batch_id: randomUUID() },
    });
    await item(b.id, { kind: "promise" });
    expect(await tally(b.id, "queue:open")).toBe(2);
    const s = (
      await asOwner<{ id: string }>(
        "select id::text from queue_item where brain_id = $1 and kind = 'score'",
        [b.id],
        true,
      )
    )[0]?.id as string;
    ok(await decide(s, { decision: "right" }));
    await noDrift(b.id);
    expect(await tally(b.id, "queue:open")).toBe(1);
    expect(await tally(b.id, "spot:right")).toBe(1);
  });

  it("workAgain runs a piece of work again after a deadlock, once", async () => {
    const key = `ornek-${unique()}`;
    let runs = 0;
    const lock = (n: number) => `${key}:${n}`;
    const piece =
      (first: number, second: number) =>
      (tx: { query: (s: string, v?: unknown[]) => Promise<unknown> }) => {
        runs += 1;
        return (async () => {
          await tx.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [lock(first)]);
          await new Promise((r) => setTimeout(r, 300));
          await tx.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [lock(second)]);
          return "ok";
        })();
      };
    const [x, y] = await Promise.all([
      workAgain(h.pool, piece(1, 2)),
      workAgain(h.pool, piece(2, 1)),
    ]);
    expect([x, y]).toEqual(["ok", "ok"]);
    expect(runs).toBe(3); // one deadlock, one retry
    // Other errors pass on, and a code that never goes away stops after three tries.
    let tries = 0;
    await expect(
      workAgain(h.pool, async () => {
        tries += 1;
        throw Object.assign(new Error("x"), { code: "40001" });
      }),
    ).rejects.toThrow("x");
    expect(tries).toBe(3);
    let once = 0;
    await expect(
      workAgain(h.pool, async () => {
        once += 1;
        throw new Error("y");
      }),
    ).rejects.toThrow("y");
    expect(once).toBe(1);
  }, 30_000);
});

describe("older facts and the true total", () => {
  const read = async (q: string) => queueReply.parse((await h.call(`/api/queue${q}`)).json);
  const ids = () => [
    randomUUID(),
    randomUUID(),
    randomUUID(),
    randomUUID(),
    randomUUID(),
    randomUUID(),
    randomUUID(),
  ];

  it("a clash or approve line carries its older ids (the first 5); other lines and a missing key leave the field out", async () => {
    const b = await brain();
    const src = await record(b.id);
    const seven: string[] = [];
    for (let i = 0; i < 7; i++) seven.push(await claim(b.id, src));
    const two = seven.slice(0, 2);
    const a = await item(b.id, {
      kind: "clash",
      claim: await claim(b.id, src),
      payload: { other_claim_ids: two },
    });
    const c = await item(b.id, {
      kind: "clash",
      claim: await claim(b.id, src),
      payload: { other_claim_ids: seven },
    });
    const d = await item(b.id, {
      kind: "approve",
      claim: await claim(b.id, src),
      payload: { other_claim_ids: two },
    });
    const e = await item(b.id, { kind: "sort", payload: { other_claim_ids: two } });
    const f = await item(b.id, { kind: "clash", claim: await claim(b.id, src), payload: {} });
    const r = await read(`?brain=${b.slug}&limit=50`);
    const by = (id: string) => r.items.find((i) => i.id === id);
    expect(by(a)?.other_claim_ids).toEqual(two);
    expect(by(c)?.other_claim_ids).toEqual(seven.slice(0, 5));
    expect(by(d)?.other_claim_ids).toEqual(two);
    expect(by(e)).toBeDefined();
    expect("other_claim_ids" in (by(e) ?? {})).toBe(false);
    expect("other_claim_ids" in (by(f) ?? {})).toBe(false);
  });

  it("only ids of the line's own Brain stay; a bad id leaves the field out; a repeated id counts once", async () => {
    const b = await brain();
    const other = await brain();
    const src = await record(b.id);
    const otherSrc = await record(other.id);
    const mine = await claim(b.id, src);
    const mine2 = await claim(b.id, src);
    const foreign = await claim(other.id, otherSrc);
    const mixed = await item(b.id, {
      kind: "clash",
      claim: await claim(b.id, src),
      payload: { other_claim_ids: [foreign, mine, randomUUID(), mine, mine2] },
    });
    const bad = await item(b.id, {
      kind: "clash",
      claim: await claim(b.id, src),
      payload: { other_claim_ids: ["not-an-id", mine, mine2] },
    });
    const none = await item(b.id, {
      kind: "approve",
      claim: await claim(b.id, src),
      payload: { other_claim_ids: [foreign] },
    });
    const r = await read(`?brain=${b.slug}&limit=50`);
    const by = (id: string) => r.items.find((i) => i.id === id);
    expect(by(mixed)?.other_claim_ids).toEqual([mine, mine2]);
    expect("other_claim_ids" in (by(bad) ?? {})).toBe(false);
    expect(by(bad)).toBeDefined();
    expect("other_claim_ids" in (by(none) ?? {})).toBe(false);
    expect(by(none)).toBeDefined();
  });

  // Other test files write at the same time, so the answer is compared with a recount from the rows taken
  // either side of it; a write that lands between the two makes it try again.
  const same = async (kind: string | null) => {
    for (let tries = 0; tries < 8; tries++) {
      const recount = () =>
        row<{ n: number }>(
          "select count(*)::int as n from queue_item where state = 'open' and ($1::text is null or kind = $1::text)",
          [kind],
        );
      const was = (await recount()).n;
      const total = (await read(`?limit=1${kind === null ? "" : `&kind=${kind}`}`)).total;
      if (was === (await recount()).n && total === was) return true;
    }
    return false;
  };

  it("total follows the open items of a Brain, by kind, over pages, and falls after a decision", async () => {
    const b = await brain();
    const src = await record(b.id);
    const approves: string[] = [];
    for (let i = 0; i < 4; i++) {
      approves.push(
        await item(b.id, { kind: "approve", claim: await claim(b.id, src), record: src.rec }),
      );
    }
    await item(b.id, { kind: "clash", claim: await claim(b.id, src) });
    await item(b.id, { kind: "clash", claim: await claim(b.id, src) });
    const all = await read(`?brain=${b.slug}&limit=2`);
    expect(all.total).toBe(6);
    expect((await read(`?brain=${b.slug}&kind=clash`)).total).toBe(2);
    const second = await read(
      `?brain=${b.slug}&limit=2&before=${encodeURIComponent(all.next ?? "")}&before_id=${all.next_id}`,
    );
    expect(second.total).toBe(6);
    ok(await decide(approves[0] as string, { decision: "approve" }));
    expect((await read(`?brain=${b.slug}&limit=2`)).total).toBe(5);
    expect(await tally(b.id, "queue:open")).toBe(5);
    await noDrift(b.id);
  });

  it("total without a Brain adds every Brain and the items with none", async () => {
    const b1 = await brain();
    const b2 = await brain();
    await item(b1.id, { kind: "promise" });
    await item(b1.id, { kind: "clash" });
    await item(b2.id, { kind: "promise" });
    await item(b2.id, { kind: "promise" });
    await item(b1.id, { kind: "clash", brainless: true });
    await item(b1.id, { kind: "promise", brainless: true });
    expect(await same(null)).toBe(true);
    expect(await same("clash")).toBe(true);
  });

  it("5,000 open items in a Brain and 200 with none: the total is right and the unbrained count uses its index", async () => {
    const b = await brain();
    await asOwner(
      "insert into queue_item (brain_id, kind, title) select $1, 'promise', 'Örnek' from generate_series(1, 5000)",
      [b.id],
      true,
    );
    await asOwner(
      "insert into queue_item (brain_id, kind, title) select null, 'promise', 'Örnek' from generate_series(1, 200)",
      [],
      true,
    );
    await asOwner("analyze queue_item", [], true);
    expect((await read(`?brain=${b.slug}&limit=1`)).total).toBe(5000);
    // The total is exact for its own planted Brain (5,000), and the whole total (every Brain and the
    // items with none) equals a recount from the rows, taken either side; other files write at once.
    expect(await same(null)).toBe(true);
    expect((await read(`?brain=${b.slug}&limit=1`)).total).toBe(5000);
    const plan = JSON.stringify(
      await asOwner(
        "explain (format json) select count(*)::text as n from queue_item where state = 'open' and brain_id is null and ($1::text is null or kind = $1::text)",
        [null],
        true,
      ),
    );
    expect(plan).toContain("queue_open_unbrained");
    // The 200 items with no Brain are taken away again; the 5,000 of this test's own Brain stay open
    // (harmless: no other test reads this Brain, and the sealed counts of other files are not touched).
    await asOwner("delete from queue_item where brain_id is null and title = 'Örnek'", [], true);
  }, 120_000);
});

describe("a pair of facts is one decision on every path", () => {
  /** A Brain with an older and a newer file. */
  async function files() {
    const b = await brain();
    const older = await record(b.id, "Örnek eski");
    const newer = await record(b.id, "Örnek yeni");
    await asOwner("update record set doc_date = '2025-01-10' where id = $1", [older.rec], true);
    await asOwner("update record set doc_date = '2026-03-02' where id = $1", [newer.rec], true);
    return { b, older, newer };
  }
  /** The facts that are live, of those given. */
  const liveOf = async (ids: string[]) => {
    const out: string[] = [];
    for (const id of ids) if ((await claimOf(id)).state === "live") out.push(id);
    return out;
  };
  /** The open items on any of the given facts. */
  const openOn = async (ids: string[]) =>
    (
      await row<{ n: number }>(
        "select count(*)::int as n from queue_item where state = 'open' and claim_id = any($1::uuid[])",
        [ids],
      )
    ).n;
  /** A twin pair as two single items: A on the older file's fact (written the wrong way round), B the other way. */
  async function twins(f: Awaited<ReturnType<typeof files>>, group?: string) {
    const x = await claim(f.b.id, f.older, { state: "live", trust: "checked" });
    const y = await claim(f.b.id, f.newer);
    const a = await item(f.b.id, {
      kind: "clash",
      claim: x,
      group: group ?? null,
      payload: { other_claim_ids: [y] },
    });
    const bb = await item(f.b.id, { kind: "clash", claim: y, payload: { other_claim_ids: [x] } });
    return { x, y, a, bb };
  }

  it("a single decision closes the twin written the other way round, for each decision", async () => {
    const f = await files();
    for (const decision of ["take_new", "keep_old", "both_true"] as const) {
      const t = await twins(f);
      ok(await decide(t.a, { decision }));
      expect(await itemOf(t.bb)).toMatchObject({ state: "dismissed", decision: "superseded" });
      expect(await openOn([t.x, t.y])).toBe(0);
      const want = decision === "take_new" ? [t.y] : decision === "keep_old" ? [t.x] : [t.x, t.y];
      expect(await liveOf([t.x, t.y])).toEqual(want);
      // The twin can no longer undo it.
      expect((await decide(t.bb, { decision: "keep_old" })).status).toBe(409);
      expect(await liveOf([t.x, t.y])).toEqual(want);
    }
    await noDrift(f.b.id);
  });

  it("a retry of a decision finds it decided and changes nothing", async () => {
    const f = await files();
    const t = await twins(f);
    ok(await decide(t.a, { decision: "take_new" }));
    expect((await decide(t.a, { decision: "keep_old" })).status).toBe(409);
    expect(await liveOf([t.x, t.y])).toEqual([t.y]);
    expect(await openOn([t.x, t.y])).toBe(0);
  });

  it("two people deciding the two twins at once leave one fact live, the winner's", async () => {
    for (let round = 0; round < 6; round++) {
      const f = await files();
      const t = await twins(f);
      const go = [
        () => decide(t.a, { decision: "take_new" }),
        () => decide(t.bb, { decision: "keep_old" }),
      ];
      if (round % 2) go.reverse();
      const out = await Promise.all(go.map((g) => g()));
      expect(out.map((r) => r.status).sort()).toEqual([200, 409]);
      // Both items say take_new or keep_old of the same pair: x older, y newer, either way round.
      const won = (await itemOf(t.a)).decision === "take_new" ? t.a : t.bb;
      const live = await liveOf([t.x, t.y]);
      expect(live).toHaveLength(1);
      expect(live).toEqual(won === t.a ? [t.y] : [t.x]);
      expect(await openOn([t.x, t.y])).toBe(0);
      await noDrift(f.b.id);
    }
  }, 30_000);

  it("an item with several older facts: the newest file is new, alone and in a group alike", async () => {
    const f = await files();
    const mid = await record(f.b.id, "Örnek orta");
    await asOwner("update record set doc_date = '2025-08-01' where id = $1", [mid.rec], true);
    for (const path of ["single", "group"] as const) {
      for (const decision of ["take_new", "keep_old"] as const) {
        // The item's own fact comes from the middle file; one older fact is newer than it, one older.
        const own = await claim(f.b.id, mid);
        const nw = await claim(f.b.id, f.newer, { state: "live", trust: "checked" });
        const old = await claim(f.b.id, f.older, { state: "live", trust: "checked" });
        const gg =
          path === "group" ? await groupOf(f.b.id, mid.rec, (await record(f.b.id)).rec) : null;
        const it1 = await item(f.b.id, {
          kind: "clash",
          claim: own,
          group: gg,
          payload: { other_claim_ids: [old, nw] },
        });
        if (gg === null) ok(await decide(it1, { decision }));
        else {
          const r = await h.call(`/api/brains/${f.b.slug}/clash-groups/${gg}/decide`, {
            method: "POST",
            body: { decision },
          });
          expect(clashDecideReply.parse(r.json).closed).toBe(1);
        }
        const live = await liveOf([own, nw, old]);
        if (decision === "take_new") expect(live, path).toEqual([nw]);
        else expect(live, path).toEqual([own, old]);
        expect(await openOn([own, nw, old])).toBe(0);
      }
    }
    await noDrift(f.b.id);
  });

  it("a chain of three files in one group: take_new leaves the newest live, keep_old the oldest", async () => {
    const f = await files();
    const mid = await record(f.b.id, "Örnek orta");
    await asOwner("update record set doc_date = '2025-08-01' where id = $1", [mid.rec], true);
    for (const decision of ["take_new", "keep_old"] as const) {
      const g = await groupOf(f.b.id, mid.rec, (await record(f.b.id)).rec);
      const a = await claim(f.b.id, mid);
      const b0 = await claim(f.b.id, f.older, { state: "live", trust: "checked" });
      const d = await claim(f.b.id, f.newer);
      // Pairs (a, b0) and (d, a): a is new in one and old in the other.
      await item(f.b.id, { kind: "clash", claim: a, group: g, payload: { other_claim_ids: [b0] } });
      await item(f.b.id, { kind: "clash", claim: d, group: g, payload: { other_claim_ids: [a] } });
      const r = await h.call(`/api/brains/${f.b.slug}/clash-groups/${g}/decide`, {
        method: "POST",
        body: { decision },
      });
      expect(clashDecideReply.parse(r.json).closed).toBe(2);
      expect(await liveOf([a, b0, d])).toEqual(decision === "take_new" ? [d] : [b0]);
      expect(await openOn([a, b0, d])).toBe(0);
    }
    await noDrift(f.b.id);
  });

  it("keeping a waiting older fact the person wrote is refused alone and left open in a group", async () => {
    const f = await files();
    for (const decision of ["keep_old", "both_true"] as const) {
      // Written the wrong way round: the item's own fact is the person's, from the older file, and only waits.
      const x = await claim(f.b.id, f.older, { by: me });
      const y = await claim(f.b.id, f.newer, { state: "live", trust: "checked" });
      const single = await item(f.b.id, {
        kind: "clash",
        claim: x,
        payload: { other_claim_ids: [y] },
      });
      const r = await decide(single, { decision });
      expect(r.status, JSON.stringify(r.json)).toBe(403);
      expect(err(r.json)).toBe("not_allowed");
      expect((await itemOf(single)).state).toBe("open");
      expect(await liveOf([x, y])).toEqual([y]);
      await asOwner("delete from queue_item where id = $1", [single], true);

      const g = await groupOf(f.b.id, f.older.rec, (await record(f.b.id)).rec);
      const grouped = await item(f.b.id, {
        kind: "clash",
        claim: x,
        group: g,
        payload: { other_claim_ids: [y] },
      });
      const rg = await h.call(`/api/brains/${f.b.slug}/clash-groups/${g}/decide`, {
        method: "POST",
        body: { decision },
      });
      expect(clashDecideReply.parse(rg.json).closed).toBe(0);
      expect((await itemOf(grouped)).state).toBe("open");
      expect((await claimOf(x)).state).toBe("proposed");
      expect(await liveOf([x, y])).toEqual([y]);
    }
    await noDrift(f.b.id);
  });

  // Pinned choice (review 2, finding 4): a fact with no file (typed by a person, or from the web) has no date, and the
  // item's own way holds. Falling back to the fact's created_at needs that field on the claim read (claimSheet), which
  // the contract does not carry, so the screen could not show the same sides as the service decides.
  it("a missing or an equal date keeps the item's own way, alone and in a group", async () => {
    const f = await files();
    const same = await record(f.b.id, "Örnek aynı gün");
    await asOwner("update record set doc_date = '2025-01-10' where id = $1", [same.rec], true);
    for (const path of ["single", "group"] as const) {
      // Missing: the item is on the 2025 file's fact against a fact a person typed (no file).
      const own = await claim(f.b.id, f.older);
      const typed = await claim(f.b.id, f.older, { state: "live", trust: "checked", hand: true });
      // Equal: two files of the same day.
      const own2 = await claim(f.b.id, same);
      const other2 = await claim(f.b.id, f.older, { state: "live", trust: "checked" });
      const g = path === "group" ? await groupOf(f.b.id, f.older.rec, same.rec) : null;
      const i1 = await item(f.b.id, {
        kind: "clash",
        claim: own,
        group: g,
        payload: { other_claim_ids: [typed] },
      });
      const i2 = await item(f.b.id, {
        kind: "clash",
        claim: own2,
        group: g,
        payload: { other_claim_ids: [other2] },
      });
      if (g === null) {
        ok(await decide(i1, { decision: "take_new" }));
        ok(await decide(i2, { decision: "take_new" }));
      } else {
        const r = await h.call(`/api/brains/${f.b.slug}/clash-groups/${g}/decide`, {
          method: "POST",
          body: { decision: "take_new" },
        });
        expect(clashDecideReply.parse(r.json).closed).toBe(2);
      }
      expect(await liveOf([own, typed]), path).toEqual([own]);
      expect(await liveOf([own2, other2]), path).toEqual([own2]);
      expect(await openOn([own, typed, own2, other2])).toBe(0);
    }
    await noDrift(f.b.id);
  });

  it("a group decision closes a twin outside the group", async () => {
    const f = await files();
    for (const decision of ["take_new", "keep_old"] as const) {
      const g = await groupOf(f.b.id, f.older.rec, f.newer.rec);
      const t = await twins(f, g);
      const r = await h.call(`/api/brains/${f.b.slug}/clash-groups/${g}/decide`, {
        method: "POST",
        body: { decision },
      });
      expect(clashDecideReply.parse(r.json).closed).toBe(1);
      expect(await itemOf(t.bb)).toMatchObject({ state: "dismissed", decision: "superseded" });
      expect(await openOn([t.x, t.y])).toBe(0);
      expect(await liveOf([t.x, t.y])).toEqual(decision === "take_new" ? [t.y] : [t.x]);
    }
    await noDrift(f.b.id);
  });
});

it("the contract's own rule for the body is the one the service applies", () => {
  expect(decideBodyFor("approve", true).safeParse({ decision: "dismiss" }).success).toBe(false);
});
