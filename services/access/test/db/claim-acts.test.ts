// Contract line C3 (10 Dec 2026): a person's acts on a fact (Onayla, Yanlış, Eski, Başka konuya taşı), each kept,
// each one Geri al can take back. Against a real database, as hq_access. Örnek data only.

import { apiError, claimActReply, claimActsReply, claimSheet, newBrainReply } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { devSettings, TestClock } from "../support/platform.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

const email = `${unique("founder")}@example.com`;
let h: ReturnType<typeof harness>;

beforeAll(async () => {
  // Today's clock: the database holds a confirm of one's own fact to a session that has not ended by its own clock (0047).
  h = harness(devSettings(email), { clock: new TestClock(Date.now()) });
  await addPerson(h.data, { email, name: "Örnek Kurucu" });
});
afterAll(() => h.end());

const one = async <R extends Record<string, unknown>>(sql: string, values: unknown[]) =>
  (await asOwner<R>(sql, values, true))[0] as R;

async function made() {
  const reply = await h.call("/api/brains", {
    method: "POST",
    body: { name: `Örnek Eylem ${unique("x")}`, kind: "company" },
  });
  expect(reply.status).toBe(201);
  return newBrainReply.parse(reply.json).brain;
}

async function thing(brainId: string, name: string) {
  return (
    await one<{ id: string }>(
      "insert into thing (brain_id, name, section_code, kind) values ($1, $2, 'B', 'other') returning id::text",
      [brainId, name],
    )
  ).id;
}

/** A live fact; `mine` makes the founder its writer, `agent` an agent that wrote it in the founder's name. */
async function fact(
  brainId: string,
  about: string,
  o: { mine?: boolean; agent?: boolean; from?: string } = {},
) {
  return (
    await one<{ id: string }>(
      `insert into claim (brain_id, kind, about_id, section_code, short, body, origin, state, trust, created_by, true_from,
                          worker)
       values ($1, 'fact', $2, 'B', 'Örnek kısa', 'Örnek cümle.', 'hand', 'live', 'draft',
               case when $3 then (select id from person where email = $4) end, $5::date,
               case when $6 then 'reader' end)
       returning id::text`,
      [
        brainId,
        about,
        (o.mine ?? false) || (o.agent ?? false),
        email,
        o.from ?? null,
        o.agent ?? false,
      ],
    )
  ).id;
}

const row = (id: string) =>
  one<{
    state: string;
    trust: string;
    confirmed_by: string | null;
    true_to: string | null;
    date_basis: string | null;
    retired_reason: string | null;
    about_id: string;
  }>(
    `select state, trust, confirmed_by::text, to_char(true_to, 'YYYY-MM-DD') as true_to, date_basis, retired_reason,
            about_id::text from claim where id = $1`,
    [id],
  );

describe("acts on a fact", () => {
  it("Onayla confirms, is kept with an audit line, and Geri al puts the trust back", async () => {
    const b = await made();
    const t = await thing(b.id, "Örnek Konu");
    const f = await fact(b.id, t);
    const r = await h.call(`/api/brains/${b.slug}/claims/${f}/acts`, {
      method: "POST",
      body: { act: "confirm" },
    });
    expect(r.status, JSON.stringify(r.json)).toBe(201);
    const { act } = claimActReply.parse(r.json);
    expect(act).toMatchObject({ act: "confirm", reason: null, undone: null, undoable: true });
    expect(act.by?.name).toBe("Örnek Kurucu");
    expect(await row(f)).toMatchObject({ trust: "confirmed" });
    expect((await row(f)).confirmed_by).not.toBeNull();
    const audit = await one<{ n: string }>(
      "select count(*)::text as n from audit where action = 'claim.confirm' and object = $1",
      [`claim:${f}`],
    );
    expect(audit.n).toBe("1");

    const again = await h.call(`/api/brains/${b.slug}/claims/${f}/acts`, {
      method: "POST",
      body: { act: "confirm" },
    });
    expect(again.status).toBe(409);
    expect(again.json).toEqual({ error: "no_change" });

    const u = await h.call(`/api/brains/${b.slug}/claims/${f}/acts/${act.id}/undo`, {
      method: "POST",
    });
    expect(u.status, JSON.stringify(u.json)).toBe(200);
    expect(claimActReply.parse(u.json).act).toMatchObject({ undoable: false });
    expect(claimActReply.parse(u.json).act.undone?.by?.name).toBe("Örnek Kurucu");
    expect(await row(f)).toMatchObject({ trust: "draft", confirmed_by: null });
    const twice = await h.call(`/api/brains/${b.slug}/claims/${f}/acts/${act.id}/undo`, {
      method: "POST",
    });
    expect(twice.json).toEqual({ error: "not_undoable" });
  });

  it("lets a person confirm a fact they wrote, by their own press; their name stays and Geri al works", async () => {
    const b = await made();
    const f = await fact(b.id, await thing(b.id, "Örnek Konu"), { mine: true });
    const r = await h.call(`/api/brains/${b.slug}/claims/${f}/acts`, {
      method: "POST",
      body: { act: "confirm" },
    });
    expect(r.status, JSON.stringify(r.json)).toBe(201);
    const { act } = claimActReply.parse(r.json);
    expect(act.by?.name).toBe("Örnek Kurucu");
    const me = await one<{ id: string }>("select id::text from person where email = $1", [email]);
    expect(await row(f)).toMatchObject({ trust: "confirmed", confirmed_by: me.id });
    const session = await one<{ session_id: string | null }>(
      "select session_id::text from claim_act where id = $1",
      [act.id],
    );
    expect(session.session_id).not.toBeNull();

    // A copy waiting to replace it (a file moved to another area) carries the confirmation: Geri al waits for it.
    const copy = await one<{ id: string }>(
      `insert into claim (brain_id, kind, about_id, section_code, short, body, origin, state, trust, created_by,
                          confirmed_by, confirmed_at, replaces)
       select brain_id, kind, about_id, section_code, short, body, origin, 'proposed', trust, created_by,
              confirmed_by, confirmed_at, id from claim where id = $1
       returning id::text`,
      [f],
    );
    const held = await h.call(`/api/brains/${b.slug}/claims/${f}/acts/${act.id}/undo`, {
      method: "POST",
    });
    expect(held.status).toBe(409);
    expect(held.json).toEqual({ error: "not_undoable" });
    await asOwner("delete from claim where id = $1", [copy.id], true);

    const u = await h.call(`/api/brains/${b.slug}/claims/${f}/acts/${act.id}/undo`, {
      method: "POST",
    });
    expect(u.status, JSON.stringify(u.json)).toBeLessThan(300);
    expect(await row(f)).toMatchObject({ trust: "draft", confirmed_by: null });
  });

  it("never lets an agent's fact be confirmed by its writer, nor a confirm of one's own fact outside a session", async () => {
    const b = await made();
    const t = await thing(b.id, "Örnek Konu");
    const agents = await fact(b.id, t, { agent: true });
    const r = await h.call(`/api/brains/${b.slug}/claims/${agents}/acts`, {
      method: "POST",
      body: { act: "confirm" },
    });
    expect(r.status).toBe(409);
    expect(r.json).toEqual({ error: "own_fact" });
    expect(await row(agents)).toMatchObject({ trust: "draft" });

    // A path that is not a person's press (no session): refused before the database, and by it.
    const mine = await fact(b.id, t, { mine: true });
    const me = await one<{ id: string }>("select id::text from person where email = $1", [email]);
    expect(await h.data.sheets.act(b.slug, mine, me.id, null, { act: "confirm" })).toBe("own_fact");
    await expect(
      asOwner(
        `insert into claim_act (brain_id, claim_id, act, before_trust, by_person) values ($1, $2, 'confirm', 'draft', $3)`,
        [b.id, mine, me.id],
        true,
      ),
    ).rejects.toMatchObject({ code: "23514" });
    expect(await row(mine)).toMatchObject({ trust: "draft" });
  });

  it("the fact sheet says mine, so Onayla is not offered on one's own fact", async () => {
    const b = await made();
    const t = await thing(b.id, "Örnek Konu");
    const own = await fact(b.id, t, { mine: true });
    const other = await fact(b.id, t);
    const sheet = async (id: string) =>
      claimSheet.parse((await h.call(`/api/brains/${b.slug}/claims/${id}`)).json).claim.mine;
    expect(await sheet(own)).toBe(true);
    expect(await sheet(other)).toBe(false);
  });

  it("every refusal of an act is a code the screen knows", () => {
    for (const code of ["own_fact", "in_queue", "not_live", "no_change", "not_undoable"]) {
      expect(apiError.parse({ error: code }).error).toBe(code);
    }
  });

  it("Yanlış rejects with its reason, or closes the period when no longer true; each undone", async () => {
    const b = await made();
    const t = await thing(b.id, "Örnek Konu");
    const f = await fact(b.id, t);
    const r = await h.call(`/api/brains/${b.slug}/claims/${f}/acts`, {
      method: "POST",
      body: { act: "wrong", reason: "source_wrong" },
    });
    expect(r.status, JSON.stringify(r.json)).toBe(201);
    expect(await row(f)).toMatchObject({ state: "rejected", retired_reason: "wrong_source" });
    const id1 = claimActReply.parse(r.json).act.id;
    const notLive = await h.call(`/api/brains/${b.slug}/claims/${f}/acts`, {
      method: "POST",
      body: { act: "confirm" },
    });
    expect(notLive.json).toEqual({ error: "not_live" });
    expect(
      (await h.call(`/api/brains/${b.slug}/claims/${f}/acts/${id1}/undo`, { method: "POST" }))
        .status,
    ).toBe(200);
    expect(await row(f)).toMatchObject({ state: "live", retired_reason: null });

    const g = await fact(b.id, t, { from: "2024-01-01" });
    const before = await h.call(`/api/brains/${b.slug}/claims/${g}/acts`, {
      method: "POST",
      body: { act: "wrong", reason: "no_longer_true", true_to: "2023-01-01" },
    });
    expect(before.status).toBe(400);
    const w = await h.call(`/api/brains/${b.slug}/claims/${g}/acts`, {
      method: "POST",
      body: { act: "wrong", reason: "no_longer_true", true_to: "2025-06-30" },
    });
    expect(w.status, JSON.stringify(w.json)).toBe(201);
    expect(await row(g)).toMatchObject({
      state: "live",
      true_to: "2025-06-30",
      date_basis: "stated",
    });
    const shape = await h.call(`/api/brains/${b.slug}/claims/${g}/acts`, {
      method: "POST",
      body: { act: "wrong", reason: "misread", true_to: "2025-06-30" },
    });
    expect(shape.status).toBe(400);
  });

  it("Eski closes the period and Başka konuya taşı moves it; Geri al takes back only the newest that still holds", async () => {
    const b = await made();
    const t = await thing(b.id, "Örnek Konu");
    const other = await thing(b.id, "Örnek Başka");
    const f = await fact(b.id, t);
    const tomorrow = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    const future = await h.call(`/api/brains/${b.slug}/claims/${f}/acts`, {
      method: "POST",
      body: { act: "close", true_to: tomorrow },
    });
    expect(future.status).toBe(400);
    const c = claimActReply.parse(
      (
        await h.call(`/api/brains/${b.slug}/claims/${f}/acts`, {
          method: "POST",
          body: { act: "close", true_to: "2025-01-31" },
        })
      ).json,
    ).act;
    expect(await row(f)).toMatchObject({ true_to: "2025-01-31", date_basis: "stated" });
    const m = await h.call(`/api/brains/${b.slug}/claims/${f}/acts`, {
      method: "POST",
      body: { act: "move", thing_id: other },
    });
    expect(m.status, JSON.stringify(m.json)).toBe(201);
    const moved = claimActReply.parse(m.json).act;
    expect(moved).toMatchObject({
      from_thing: { id: t, name: "Örnek Konu" },
      to_thing: { id: other, name: "Örnek Başka" },
    });
    expect((await row(f)).about_id).toBe(other);
    const same = await h.call(`/api/brains/${b.slug}/claims/${f}/acts`, {
      method: "POST",
      body: { act: "move", thing_id: other },
    });
    expect(same.json).toEqual({ error: "no_change" });

    // The close is no longer the newest: it cannot be taken back before the move is.
    const early = await h.call(`/api/brains/${b.slug}/claims/${f}/acts/${c.id}/undo`, {
      method: "POST",
    });
    expect(early.json).toEqual({ error: "not_undoable" });
    const list = claimActsReply.parse(
      (await h.call(`/api/brains/${b.slug}/claims/${f}/acts`)).json,
    );
    expect(list.acts.map((a) => [a.act, a.undoable])).toEqual([
      ["move", true],
      ["close", false],
    ]);
    expect(
      (await h.call(`/api/brains/${b.slug}/claims/${f}/acts/${moved.id}/undo`, { method: "POST" }))
        .status,
    ).toBe(200);
    expect((await row(f)).about_id).toBe(t);
    expect(
      (await h.call(`/api/brains/${b.slug}/claims/${f}/acts/${c.id}/undo`, { method: "POST" }))
        .status,
    ).toBe(200);
    expect(await row(f)).toMatchObject({ true_to: null, date_basis: null });

    // A fact changed by something else since the act is not taken back.
    const d = claimActReply.parse(
      (
        await h.call(`/api/brains/${b.slug}/claims/${f}/acts`, {
          method: "POST",
          body: { act: "close", true_to: "2025-02-28" },
        })
      ).json,
    ).act;
    await asOwner("update claim set true_to = '2025-03-31' where id = $1", [f], true);
    const changed = await h.call(`/api/brains/${b.slug}/claims/${f}/acts/${d.id}/undo`, {
      method: "POST",
    });
    expect(changed.json).toEqual({ error: "not_undoable" });
  });

  it("leaves Onayla and Yanlış to Bekleyen when an open item names the fact, and finds nothing in another Brain", async () => {
    const b = await made();
    const t = await thing(b.id, "Örnek Konu");
    const f = await fact(b.id, t);
    await asOwner(
      "insert into queue_item (brain_id, kind, title, claim_id) values ($1, 'approve', 'Örnek onay', $2)",
      [b.id, f],
      true,
    );
    const r = await h.call(`/api/brains/${b.slug}/claims/${f}/acts`, {
      method: "POST",
      body: { act: "confirm" },
    });
    expect(r.json).toEqual({ error: "in_queue" });
    // A confirmation made before the item came is not taken back while the item is open.
    const g = await fact(b.id, t);
    const c = claimActReply.parse(
      (
        await h.call(`/api/brains/${b.slug}/claims/${g}/acts`, {
          method: "POST",
          body: { act: "confirm" },
        })
      ).json,
    ).act;
    await asOwner(
      "insert into queue_item (brain_id, kind, title, claim_id) values ($1, 'approve', 'Örnek onay', $2)",
      [b.id, g],
      true,
    );
    const back = await h.call(`/api/brains/${b.slug}/claims/${g}/acts/${c.id}/undo`, {
      method: "POST",
    });
    expect(back.json).toEqual({ error: "not_undoable" });
    const close = await h.call(`/api/brains/${b.slug}/claims/${f}/acts`, {
      method: "POST",
      body: { act: "close", true_to: "2025-01-01" },
    });
    expect(close.status).toBe(201);

    const other = await made();
    const there = await thing(other.id, "Örnek Orada");
    const cross = await h.call(`/api/brains/${b.slug}/claims/${f}/acts`, {
      method: "POST",
      body: { act: "move", thing_id: there },
    });
    expect(cross.status).toBe(404);
    expect((await h.call(`/api/brains/${other.slug}/claims/${f}/acts`)).status).toBe(404);
  });
});
