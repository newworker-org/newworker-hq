// The re-sort pass (line E14), against a real database: the plan, the release of one file as one change set, what it
// never touches, the one Geçmiş line, the undo, and the room rule. Planted as the owner; made-up "Örnek" data only.

import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MARK_ROOM_SQL } from "../../src/data/close.js";
import { releaseFile, releasePlan } from "../../src/data/release.js";
import { work, workAgain } from "../../src/data/tx.js";
import { devSettings } from "../support/platform.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

const email = `${unique("founder")}@example.com`;
let h: ReturnType<typeof harness>;
let me = "";
const config = { lowConfidence: { verdicts: new Set(["not_sure"]) } };

beforeAll(async () => {
  h = harness(devSettings(email));
  me = (await addPerson(h.data, { email, name: "Örnek Kurucu" })).id;
});
afterAll(() => h.end());

const row = async <T>(sql: string, values: unknown[]) =>
  (await asOwner<T & Record<string, unknown>>(sql, values, true))[0] as T;
const rows = <T>(sql: string, values: unknown[]) =>
  asOwner<T & Record<string, unknown>>(sql, values, true);

async function brain() {
  const slug = unique("ornek-rel");
  const r = await asOwner<{ id: string }>(
    "insert into brain (kind, slug, name, state) values ('company', $1, 'Örnek Şirket', 'target') returning id::text",
    [slug],
  );
  return { id: r[0]?.id as string, slug };
}

async function record(b: string, origin = "typed") {
  const rec = (
    await asOwner<{ id: string }>(
      `insert into record (brain_id, kind, origin, title, sensitivity) values ($1, 'note', $2, 'Örnek belge', 2) returning id::text`,
      [b, origin],
      true,
    )
  )[0]?.id as string;
  const passage = (
    await asOwner<{ id: string }>(
      "insert into passage (brain_id, record_id, page, start_char, body, sensitivity) values ($1, $2, 1, 0, 'Örnek gövde', 2) returning id::text",
      [b, rec],
      true,
    )
  )[0]?.id as string;
  return { rec, passage };
}

async function claim(
  b: string,
  src: { rec: string; passage: string },
  state: string,
  o: { verdict?: string; confirmed?: boolean } = {},
) {
  const id = (
    await asOwner<{ id: string }>(
      `insert into claim (brain_id, kind, section_code, short, body, origin, record_id, passage_id, quote, state, trust,
                          worker, worker_version, sensitivity, check_verdict, checked_by_worker, checked_by_version, checked_at)
       values ($1, 'fact', 'B', 'Örnek', 'Örnek cümle.', 'worker', $2, $3, 'Örnek', $4, case when $5 = 'holds' then 'checked' else 'draft' end,
               'ornek-reader', 1, 2, $5, 'ornek-checker', 1, now())
       returning id::text`,
      [b, src.rec, src.passage, state, o.verdict ?? "holds"],
      true,
    )
  )[0]?.id as string;
  if (o.confirmed)
    await asOwner(
      "update claim set trust = 'confirmed', confirmed_by = $2, confirmed_at = now() where id = $1",
      [id, me],
      true,
    );
  return id;
}

async function item(
  b: string,
  claimId: string,
  recordId: string,
  kind: string,
  reasons: string[] | null,
  state = "open",
) {
  const payload = reasons === null ? {} : { claim_id: claimId, record_id: recordId, reasons };
  return (
    await asOwner<{ id: string }>(
      `insert into queue_item (brain_id, kind, title, payload, claim_id, record_id, state, decision, decided_by, decided_at)
       values ($1, $2, 'Örnek başlık', $3::jsonb, $4, $5, $6, case when $6 = 'open' then null else 'approve' end,
               case when $6 = 'open' then null else $7::uuid end, case when $6 = 'open' then null else now() end)
       returning id::text`,
      [b, kind, JSON.stringify(payload), claimId, recordId, state, me],
      true,
    )
  )[0]?.id as string;
}

const claimState = (id: string) =>
  row<{ state: string; trust: string }>("select state, trust from claim where id = $1", [id]);
const itemState = (id: string) =>
  row<{
    state: string;
    decision: string | null;
    decided_by: string | null;
    payload: Record<string, unknown>;
  }>("select state, decision, decided_by::text, payload from queue_item where id = $1", [id]);

async function world() {
  const b = await brain();
  const a = await record(b.id);
  const gone = await record(b.id);
  const f = {
    money: await claim(b.id, a, "proposed"),
    people: await claim(b.id, a, "proposed"),
    dateFile: await claim(b.id, a, "proposed"),
    clash: await claim(b.id, a, "proposed"),
    notSure: await claim(b.id, a, "proposed", { verdict: "not_sure" }),
    notCompared: await claim(b.id, a, "proposed"),
    confirmed: await claim(b.id, a, "proposed", { confirmed: true }),
    decided: await claim(b.id, a, "proposed"),
    twoItems: await claim(b.id, a, "proposed"),
    live: await claim(b.id, a, "live"),
    removed: await claim(b.id, gone, "proposed"),
  };
  const i = {
    money: await item(b.id, f.money, a.rec, "approve", ["area_money"]),
    people: await item(b.id, f.people, a.rec, "approve", ["area_people", "low_confidence"]),
    dateFile: await item(b.id, f.dateFile, a.rec, "approve", ["low_confidence"]),
    clash: await item(b.id, f.clash, a.rec, "clash", ["clash"]),
    notSure: await item(b.id, f.notSure, a.rec, "approve", ["low_confidence"]),
    notCompared: await item(b.id, f.notCompared, a.rec, "approve", [
      "low_confidence",
      "not_compared",
    ]),
    confirmed: await item(b.id, f.confirmed, a.rec, "approve", ["area_money"]),
    decided: await item(b.id, f.decided, a.rec, "approve", ["area_money"], "done"),
    two1: await item(b.id, f.twoItems, a.rec, "approve", ["area_money"]),
    two2: await item(b.id, f.twoItems, a.rec, "approve", ["touches_confirmed"]),
    score: await item(b.id, f.live, a.rec, "score", null),
    removed: await item(b.id, f.removed, gone.rec, "approve", ["area_money"]),
  };
  // A removed file: a remove set, then the file's mark.
  const rm = (
    await asOwner<{ id: string }>(
      `insert into change_set (brain_id, kind, state, record_id, applied_at, lines) values ($1, 'remove_file', 'applied', $2, now(), 0) returning id::text`,
      [b.id, gone.rec],
      true,
    )
  )[0]?.id as string;
  await asOwner(
    "update record set removed_at = now(), removed_by = $2 where id = $1",
    [gone.rec, rm],
    true,
  );
  return { b, a, gone, f, i };
}

const plan = (w: Awaited<ReturnType<typeof world>>) =>
  work(h.pool, (tx) => releasePlan(tx, w.b.id, config));
const release = (w: Awaited<ReturnType<typeof world>>, ids: string[]) =>
  workAgain(h.pool, (tx) => releaseFile(tx, w.b.id, w.a.rec, ids, config));

describe("the re-sort pass", () => {
  it("the dry run counts and writes nothing", async () => {
    const w = await world();
    const p = await plan(w);
    expect(p.releaseCount).toBe(3);
    expect(p.releaseBy).toEqual({
      area_money: 1,
      area_people: 1,
      low_confidence: 1,
    });
    expect(p.holdCount).toBe(4); // clash, not_sure, not_compared, two items (confirmed is out of the query)
    expect(p.files).toHaveLength(1);
    expect(p.files[0]?.release.sort()).toEqual([w.f.money, w.f.people, w.f.dateFile].sort());
    expect(p.openScore).toBe(1);
    expect((await claimState(w.f.money)).state).toBe("proposed");
    expect(
      await rows("select 1 from change_set where brain_id = $1 and kind = 'release_rule'", [
        w.b.id,
      ]),
    ).toHaveLength(0);
  });

  it("releases a file as one set, touches nothing else, and a second run does nothing", async () => {
    const w = await world();
    const p = await plan(w);
    const ids = p.files[0]?.release ?? [];
    const r = await release(w, ids);
    expect(r.released).toBe(3);
    for (const id of ids)
      expect(await claimState(id)).toMatchObject({
        state: "live",
        trust: "checked",
      });
    for (const k of ["money", "people", "dateFile"] as const) {
      expect(await itemState(w.i[k])).toMatchObject({
        state: "dismissed",
        decision: "released_by_rule",
        decided_by: null,
      });
      expect((await itemState(w.i[k])).payload.closed_by_set).toBe(r.setId);
    }
    // never touched
    for (const k of [
      "clash",
      "notSure",
      "notCompared",
      "decided",
      "removed",
      "confirmed",
      "two1",
      "two2",
    ] as const)
      expect((await itemState(w.i[k])).decision).not.toBe("released_by_rule");
    expect((await claimState(w.f.clash)).state).toBe("proposed");
    expect((await claimState(w.f.twoItems)).state).toBe("proposed");
    expect((await claimState(w.f.removed)).state).toBe("proposed");
    expect((await claimState(w.f.confirmed)).state).toBe("proposed");
    expect((await itemState(w.i.score)).state).toBe("open");
    // the set and its lines
    const set = await row<{
      kind: string;
      state: string;
      lines: number;
      made_by: string | null;
      undo_until: string | null;
    }>("select kind, state, lines, made_by::text, undo_until::text from change_set where id = $1", [
      r.setId,
    ]);
    expect(set).toMatchObject({
      kind: "release_rule",
      state: "applied",
      lines: 3,
      made_by: null,
    });
    expect(set.undo_until).not.toBeNull();
    expect(
      await rows<{ action: string; before_state: string; state: string }>(
        "select action, before_state, state from change_set_line where set_id = $1",
        [r.setId],
      ),
    ).toHaveLength(3);
    // one Geçmiş line
    const hist = await rows<{ kind: string; act: string }>(
      "select kind, act from history_line where brain_id = $1 and source = 'change_set'",
      [w.b.id],
    );
    expect(hist.filter((x) => x.act === "release_rule")).toHaveLength(1);
    // twice: nothing more
    const again = await plan(w);
    expect(again.releaseCount).toBe(0);
    const second = await release(w, ids);
    expect(second.released).toBe(0);
    expect(
      await rows("select 1 from change_set where brain_id = $1 and kind = 'release_rule'", [
        w.b.id,
      ]),
    ).toHaveLength(1);
  });

  it("undo puts the facts back and opens the cards again; a fact acted on since is left", async () => {
    const w = await world();
    const ids = (await plan(w)).files[0]?.release ?? [];
    const r = await release(w, ids);
    // a person closes one fact after the release
    await asOwner("update claim set state = 'closed' where id = $1", [w.f.people], true);
    const started = await h.call(`/api/brains/${w.b.slug}/changes/${r.setId}/undo`, {
      method: "POST",
    });
    expect(started.status).toBe(202);
    for (;;) {
      const page = await h.data.changes.page(w.b.id, r.setId as string, "undo");
      if (page.done) break;
    }
    expect((await claimState(w.f.money)).state).toBe("proposed");
    expect((await claimState(w.f.dateFile)).state).toBe("proposed");
    expect((await claimState(w.f.people)).state).toBe("closed");
    expect(await itemState(w.i.money)).toMatchObject({
      state: "open",
      decision: null,
      decided_by: null,
    });
    expect((await itemState(w.i.money)).payload.closed_by_set).toBeUndefined();
    expect((await itemState(w.i.people)).state).toBe("dismissed");
    const set = await row<{ state: string }>("select state from change_set where id = $1", [
      r.setId,
    ]);
    expect(set.state).toBe("undone");
    // and the pass can run again on what came back
    expect((await plan(w)).releaseCount).toBe(2);
  });

  const undoAll = async (w: Awaited<ReturnType<typeof world>>, setId: string) => {
    const started = await h.call(`/api/brains/${w.b.slug}/changes/${setId}/undo`, {
      method: "POST",
    });
    expect(started.status).toBe(202);
    for (;;) {
      const page = await h.data.changes.page(w.b.id, setId, "undo");
      if (page.done) break;
    }
  };

  it("undo refuses to pull back a fact with a claim_act after the set", async () => {
    const w = await world();
    const r = await release(w, [w.f.money, w.f.dateFile]);
    await asOwner(
      `insert into claim_act (brain_id, claim_id, act, before_trust, by_person) values ($1, $2, 'confirm', 'checked', $3)`,
      [w.b.id, w.f.money, me],
      true,
    );
    await undoAll(w, r.setId as string);
    expect((await claimState(w.f.money)).state).toBe("live");
    expect((await itemState(w.i.money)).state).toBe("dismissed");
    expect((await claimState(w.f.dateFile)).state).toBe("proposed");
    expect((await itemState(w.i.dateFile)).state).toBe("open");
  });

  it("undo leaves a fact when another open item already holds it", async () => {
    const w = await world();
    const r = await release(w, [w.f.money]);
    await item(w.b.id, w.f.money, w.a.rec, "approve", ["clash"]);
    await undoAll(w, r.setId as string);
    expect((await itemState(w.i.money)).state).toBe("dismissed");
    const open = await rows(
      "select 1 from queue_item where claim_id = $1 and state = 'open' and kind <> 'score'",
      [w.f.money],
    );
    expect(open).toHaveLength(1);
  });

  it("a fact with two Sorter cards gets both back on undo", async () => {
    const w = await world();
    const f = await claim(w.b.id, w.a, "proposed");
    const c1 = await item(w.b.id, f, w.a.rec, "approve", ["area_money"]);
    const c2 = await item(w.b.id, f, w.a.rec, "approve", ["area_people"]);
    const r = await release(w, [f]);
    expect(r.released).toBe(1);
    expect((await itemState(c1)).state).toBe("dismissed");
    expect((await itemState(c2)).state).toBe("dismissed");
    await undoAll(w, r.setId as string);
    expect(await itemState(c1)).toMatchObject({
      state: "open",
      decision: null,
    });
    expect(await itemState(c2)).toMatchObject({
      state: "open",
      decision: null,
    });
    expect((await claimState(f)).state).toBe("proposed");
  });

  it("the dry path writes no set, no card state and no fact state", async () => {
    const w = await world();
    const snap = async () => ({
      sets: await rows("select 1 from change_set where brain_id = $1", [w.b.id]),
      items: await rows<{ id: string; state: string; decision: string | null }>(
        "select id::text, state, decision from queue_item where brain_id = $1 order by id",
        [w.b.id],
      ),
      claims: await rows<{ id: string; state: string }>(
        "select id::text, state from claim where brain_id = $1 order by id",
        [w.b.id],
      ),
    });
    const before = await snap();
    const p = await plan(w);
    expect(p.releaseCount).toBe(3);
    expect(await snap()).toEqual(before);
  });

  it("an unknown reason holds the fact", async () => {
    const b = await brain();
    const src = await record(b.id);
    const f = await claim(b.id, src, "proposed");
    await item(b.id, f, src.rec, "approve", ["area_money", "brand_new_reason"]);
    const w = { b, a: src } as unknown as Awaited<ReturnType<typeof world>>;
    expect((await plan(w)).releaseCount).toBe(0);
    expect((await release(w, [f])).released).toBe(0);
    expect((await claimState(f)).state).toBe("proposed");
  });

  it("a fact that changed since the plan is skipped and the rest of the file is released", async () => {
    const w = await world();
    const ids = (await plan(w)).files[0]?.release ?? [];
    await asOwner("update claim set state = 'closed' where id = $1", [w.f.money], true);
    const r = await release(w, ids);
    expect(r.released).toBe(2);
    expect(r.skipped).toBe(1);
    expect((await claimState(w.f.money)).state).toBe("closed");
    expect((await claimState(w.f.people)).state).toBe("live");
    expect((await claimState(w.f.dateFile)).state).toBe("live");
    const lines = await rows("select 1 from change_set_line where set_id = $1", [r.setId]);
    expect(lines).toHaveLength(2);
    // nothing left: no set
    const none = await release(w, [w.f.money]);
    expect(none.setId).toBeNull();
  });

  it("the room rule never marks a released fact in a guarded area unless a person confirmed it", async () => {
    const b = await brain();
    const src = await record(b.id, "crawl");
    const fact = await claim(b.id, src, "proposed");
    await item(b.id, fact, src.rec, "approve", ["area_money"]);
    const w = { b, a: src } as unknown as Awaited<ReturnType<typeof world>>;
    const r = await release(w, [fact]);
    expect(r.released).toBe(1);
    const mark = async (guarded: string[]) =>
      (await asOwner<{ id: string }>(MARK_ROOM_SQL, [b.id, guarded, ["person"]], true)).length;
    expect(await mark(["company:B"])).toBe(0);
    expect(
      (await row<{ seen_by: string }>("select seen_by from claim where id = $1", [fact])).seen_by,
    ).toBe("us");
    // the control: the same fact in an area that is not guarded is marked
    expect(await mark(["company:Z"])).toBe(1);
    void randomUUID;
  });
});
