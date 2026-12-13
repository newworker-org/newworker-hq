// The phase calls, against a real database, signed in as hq_access (B1c).

import { apiError, moveReply, PHASE_GATES, phaseReply, tickReply } from "@hq/contracts";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { devSettings } from "../support/platform.js";
import { addPerson, asOwner, harness, OWNER_URL, unique } from "./support.js";

const email = `${unique("founder")}@example.com`;
let h: ReturnType<typeof harness>;
let personId: string;
const planted: string[] = [];

beforeAll(async () => {
  h = harness(devSettings(email));
  personId = (await addPerson(h.data, { email, name: "Örnek Kurucu" })).id;
});
afterAll(async () => {
  for (const id of planted) {
    await asOwner("delete from phase_event where brain_id = $1", [id], true);
  }
  await h.end();
});

const errorOf = (json: unknown) => apiError.parse(json).error;

/** A company Brain at the given phase (set as the owner, past the app's calls). */
async function brainAt(phase: string | null = "P0", state = "target") {
  const name = `Örnek Phase ${unique("x")}`;
  const made = await h.call("/api/brains", { method: "POST", body: { name, kind: "company" } });
  expect(made.status).toBe(201);
  const brain = (made.json as { brain: { id: string; slug: string } }).brain;
  // 0037: archived is a life, not a state: such a Brain is made as a target, then archived.
  await asOwner(
    "update brain set phase = $2, state = (case when $3::text = 'archived' then 'target' else $3::text end), life = case when $3::text = 'archived' then 'archived' else life end where id = $1",
    [brain.id, phase, state],
  );
  planted.push(brain.id);
  return brain;
}
const eventCount = async (brainId: string) =>
  Number(
    (
      await asOwner<{ n: string }>(
        "select count(*)::text as n from phase_event where brain_id = $1",
        [brainId],
        true,
      )
    )[0]?.n,
  );
const tick = (slug: string, body: unknown) =>
  h.call(`/api/brains/${slug}/phase/ticks`, { method: "POST", body });
const move = (slug: string, body: unknown) =>
  h.call(`/api/brains/${slug}/phase/move`, { method: "POST", body });
const read = async (slug: string) => {
  const r = await h.call(`/api/brains/${slug}/phase`);
  expect(r.status).toBe(200);
  return phaseReply.parse(r.json);
};

describe("GET phase", () => {
  it("a P0 Brain with no events: its three items, no ticks, no moves", async () => {
    const b = await brainAt();
    const got = await read(b.slug);
    expect(got.phase).toBe("P0");
    expect(got.items.map((i) => i.id)).toEqual(PHASE_GATES.P0.map((i) => i.id));
    expect(got.items.every((i) => i.tick === null)).toBe(true);
    expect(got.moves).toEqual([]);
  });

  it("a hand tick names the person, an untick clears it, a system tick has no person and its source", async () => {
    const b = await brainAt();
    const t = await tick(b.slug, { item: "p0-gorusme", on: true, note: "Örnek not" });
    expect(t.status).toBe(200);
    expect(tickReply.parse(t.json).item.tick?.by).toEqual({ id: personId, name: "Örnek Kurucu" });
    let got = await read(b.slug);
    expect(got.items.find((i) => i.id === "p0-gorusme")?.tick?.by?.id).toBe(personId);
    await tick(b.slug, { item: "p0-gorusme", on: false });
    got = await read(b.slug);
    expect(got.items.find((i) => i.id === "p0-gorusme")?.tick).toBeNull();
    expect(await h.data.systemTick(b.id, "p0-not", { code: "record", id: "r-1" })).toBe(true);
    expect(await h.data.systemTick(b.id, "p0-not", { code: "record", id: "r-2" })).toBe(false);
    got = await read(b.slug);
    expect(got.items.find((i) => i.id === "p0-not")?.tick).toMatchObject({
      by: null,
      source: { code: "record", id: "r-1" },
    });
    await expect(h.data.systemTick(b.id, "p0-gorusme", { code: "x", id: "y" })).rejects.toThrow();
  });

  it("P5 has no gate", async () => {
    const b = await brainAt("P5");
    expect((await read(b.slug)).items).toEqual([]);
  });

  it("404: our own Brain, an unknown slug, a Brain with no phase; the same for the writes", async () => {
    const own = await h.data.ownBrain();
    const none = await brainAt(null);
    const slugs = [...(own ? [own.slug] : []), `ornek-yok-${unique("x")}`, none.slug];
    for (const slug of slugs) {
      expect((await h.call(`/api/brains/${slug}/phase`)).status, slug).toBe(404);
      expect((await tick(slug, { item: "p0-gorusme", on: true })).status, slug).toBe(404);
      expect((await move(slug, { to: "P1" })).status, slug).toBe(404);
    }
  });
});

describe("POST phase/ticks", () => {
  it("400: an auto item, an unknown item, on not a boolean, a long note, not JSON", async () => {
    const b = await brainAt();
    for (const body of [
      { item: "p0-not", on: true },
      { item: "p9-yok", on: true },
      { item: "p0-gorusme", on: "yes" },
      { item: "p0-gorusme", on: true, note: "ö".repeat(501) },
    ]) {
      const r = await tick(b.slug, body);
      expect(r.status).toBe(400);
      expect(errorOf(r.json)).toBe("bad_request");
    }
    const raw = await h.call(`/api/brains/${b.slug}/phase/ticks`, {
      method: "POST",
      rawBody: "not json",
    });
    expect(raw.status).toBe(400);
    expect(await eventCount(b.id)).toBe(0);
  });

  it("409 on an archived Brain", async () => {
    const b = await brainAt("P0", "archived");
    const r = await tick(b.slug, { item: "p0-gorusme", on: true });
    expect(r.status).toBe(409);
    expect(errorOf(r.json)).toBe("brain_archived");
  });

  it("409 on an archived Brain that has no phase, as a real one does", async () => {
    const b = await brainAt(null, "archived");
    const t = await tick(b.slug, { item: "p0-gorusme", on: true });
    expect(t.status).toBe(409);
    const m = await move(b.slug, { to: "P1" });
    expect(m.status).toBe(409);
    expect(errorOf(m.json)).toBe("brain_archived");
  });

  it("two ticks at once on one item are one row", async () => {
    const b = await brainAt();
    const [x, y] = await Promise.all([
      tick(b.slug, { item: "p0-gorusme", on: true }),
      tick(b.slug, { item: "p0-gorusme", on: true }),
    ]);
    expect([x.status, y.status]).toEqual([200, 200]);
    expect(await eventCount(b.id)).toBe(1);
  });

  it("two system ticks at once are one row; none on an archived Brain", async () => {
    const b = await brainAt();
    const src = { code: "drop", id: "x" };
    const got = await Promise.all([
      h.data.systemTick(b.id, "p3-yukleme", src),
      h.data.systemTick(b.id, "p3-yukleme", src),
    ]);
    expect(got.filter(Boolean)).toHaveLength(1);
    expect(await eventCount(b.id)).toBe(1);
    const a = await brainAt("P0", "archived");
    expect(await h.data.systemTick(a.id, "p3-yukleme", src)).toBe(false);
    expect(await eventCount(a.id)).toBe(0);
  });

  it("the same tick twice is one row; an untick of a clear item writes none; an item of a later gate may be ticked", async () => {
    const b = await brainAt();
    await tick(b.slug, { item: "p0-gorusme", on: true });
    const again = await tick(b.slug, { item: "p0-gorusme", on: true });
    expect(again.status).toBe(200);
    expect(await eventCount(b.id)).toBe(1);
    await tick(b.slug, { item: "p1-siparis", on: false });
    expect(await eventCount(b.id)).toBe(1);
    expect((await tick(b.slug, { item: "p1-siparis", on: true })).status).toBe(200);
    expect(await eventCount(b.id)).toBe(2);
  });

  it("the app's role never updates or deletes a row of phase_event", async () => {
    const b = await brainAt();
    await tick(b.slug, { item: "p0-gorusme", on: true });
    const before = await eventCount(b.id);
    const client = new pg.Client({ connectionString: OWNER_URL });
    await client.connect();
    try {
      for (const sql of ["update phase_event set note = 'x'", "delete from phase_event"]) {
        await client.query("begin");
        await client.query("set local role hq_app");
        await client.query("select set_config('hq.brain', $1, true)", [b.id]);
        await expect(client.query(sql)).rejects.toThrow(/permission denied/);
        await client.query("rollback");
      }
    } finally {
      await client.end();
    }
    expect(await eventCount(b.id)).toBe(before);
  });
});

describe("POST phase/move", () => {
  const rowsOf = (brainId: string) =>
    asOwner<{
      from_phase: string;
      to_phase: string;
      missing: string[];
      person_id: string | null;
      note: string | null;
    }>(
      "select from_phase, to_phase, missing, person_id, note from phase_event where brain_id = $1 and kind = 'move' order by at, id",
      [brainId],
      true,
    );

  it("P0 to P1 lists the unticked items of P0, in the reply and in the row", async () => {
    const b = await brainAt();
    await tick(b.slug, { item: "p0-gorusme", on: true });
    const r = await move(b.slug, { to: "P1", note: "Örnek geçiş" });
    expect(r.status).toBe(200);
    expect(moveReply.parse(r.json)).toEqual({ phase: "P1", missing: ["p0-dis-beyin", "p0-not"] });
    expect(await rowsOf(b.id)).toEqual([
      {
        from_phase: "P0",
        to_phase: "P1",
        missing: ["p0-dis-beyin", "p0-not"],
        person_id: personId,
        note: "Örnek geçiş",
      },
    ]);
    const got = await read(b.slug);
    expect(got.phase).toBe("P1");
    expect(got.moves[0]).toMatchObject({ from: "P0", to: "P1", by: { id: personId } });
    const card = await h.call(`/api/brains/${b.slug}/card`);
    expect((card.json as { phase: string }).phase).toBe("P1");
  });

  it("P0 to P3 lists the unticked items of P0, P1 and P2; P3 back to P1 lists none", async () => {
    const b = await brainAt();
    const r = await move(b.slug, { to: "P3" });
    expect(moveReply.parse(r.json).missing).toEqual([
      "p0-dis-beyin",
      "p0-gorusme",
      "p0-not",
      "p1-siparis",
      "p1-veri",
      "p1-hesap",
      "p2-paket",
    ]);
    const back = await move(b.slug, { to: "P1" });
    expect(moveReply.parse(back.json)).toEqual({ phase: "P1", missing: [] });
  });

  it("400 for the same phase and for a name that is no phase; 409 archived", async () => {
    const b = await brainAt("P2");
    expect((await move(b.slug, { to: "P2" })).status).toBe(400);
    expect((await move(b.slug, { to: "P9" })).status).toBe(400);
    expect((await move(b.slug, {})).status).toBe(400);
    expect((await move(b.slug, { to: "P3", note: "ö".repeat(501) })).status).toBe(400);
    expect(await eventCount(b.id)).toBe(0);
    const a = await brainAt("P2", "archived");
    const r = await move(a.slug, { to: "P3" });
    expect(r.status).toBe(409);
    expect(errorOf(r.json)).toBe("brain_archived");
  });

  it("the phase and the move row change together: a refused row leaves the phase", async () => {
    const b = await brainAt();
    await expect(
      h.data.movePhase(b.slug, personId, { to: "P1", note: "x".repeat(501) }),
    ).rejects.toThrow();
    expect((await read(b.slug)).phase).toBe("P0");
    expect(await eventCount(b.id)).toBe(0);
  });

  it("two moves at once: both answer, two rows, the second starts where the first ended", async () => {
    const b = await brainAt();
    const [x, y] = await Promise.all([move(b.slug, { to: "P2" }), move(b.slug, { to: "P4" })]);
    expect([x.status, y.status]).toEqual([200, 200]);
    const rows = await rowsOf(b.id);
    expect(rows).toHaveLength(2);
    expect(rows[0]?.from_phase).toBe("P0");
    expect(rows[1]?.from_phase).toBe(rows[0]?.to_phase);
    expect((await read(b.slug)).phase).toBe(rows[1]?.to_phase);
  });
});

describe("the seal", () => {
  it("a request on Brain A never reads Brain B's events", async () => {
    const a = await brainAt();
    const b = await brainAt();
    await tick(b.slug, { item: "p0-gorusme", on: true });
    await move(b.slug, { to: "P1" });
    const got = await read(a.slug);
    expect(got.items.find((i) => i.id === "p0-gorusme")?.tick).toBeNull();
    expect(got.moves).toEqual([]);
  });
});

describe("at scale", () => {
  it("GET phase reads the gate's items and 20 moves by their indexes among 51 busy Brains", async () => {
    const ids: string[] = [];
    for (let i = 0; i < 51; i++) ids.push((await brainAt("P3")).id);
    await asOwner(
      `insert into phase_event (brain_id, kind, item, person_id, at)
         select b, case when n % 2 = 0 then 'tick' else 'untick' end,
                (array['p3-yukleme','p3-anladik','p3-sorular','p0-gorusme','p1-veri'])[1 + n % 5], $2,
                now() - (n || ' seconds')::interval
           from unnest($1::uuid[]) as b, generate_series(1, 10000) as n`,
      [ids, personId],
      true,
    );
    await asOwner(
      `insert into phase_event (brain_id, kind, from_phase, to_phase, person_id, at)
         select b, 'move', case when n % 2 = 0 then 'P1' else 'P2' end, case when n % 2 = 0 then 'P2' else 'P1' end, $2,
                now() - (n || ' minutes')::interval
           from unnest($1::uuid[]) as b, generate_series(1, 2000) as n`,
      [ids, personId],
      true,
    );
    await asOwner("analyze phase_event", [], true);
    const target = ids[0] as string;
    const slug = (
      await asOwner<{ slug: string }>("select slug from brain where id = $1", [target])
    )[0]?.slug as string;
    await read(slug); // warm
    const t0 = performance.now();
    const got = await read(slug);
    const ms = performance.now() - t0;
    console.log(`GET phase at scale: ${ms.toFixed(1)} ms`);
    expect(got.items).toHaveLength(3);
    expect(got.moves).toHaveLength(20);
    expect((got.moves[0]?.at ?? "") >= (got.moves[1]?.at ?? "")).toBe(true);

    const client = new pg.Client({ connectionString: OWNER_URL });
    await client.connect();
    try {
      const plan = async (sql: string, values: unknown[]) => {
        await client.query("begin");
        await client.query("set local role hq_app");
        await client.query("select set_config('hq.brain', $1, true)", [target]);
        const r = await client.query(`explain (analyze, buffers) ${sql}`, values);
        await client.query("rollback");
        return r.rows.map((x) => x["QUERY PLAN"] as string).join("\n");
      };
      const items = await plan(
        `select e.item from unnest($2::text[]) as w(item)
           cross join lateral (select item, kind, at, id, person_id, source from phase_event
                                where brain_id = $1 and kind <> 'move' and item = w.item
                                order by at desc, id desc limit 1) e`,
        [target, PHASE_GATES.P3.map((i) => i.id)],
      );
      const moves = await plan(
        `select * from phase_event where brain_id = $1 and kind = 'move' order by at desc, id desc limit 20`,
        [target],
      );
      console.log(items);
      console.log(moves);
      expect(items).toMatch(/phase_event_item/);
      expect(moves).toMatch(/phase_event_moves/);
    } finally {
      await client.end();
    }
  }, 300_000);
});

describe("history and entered (contract line F3.3)", () => {
  const page = async (slug: string, q = "") => {
    const r = await h.call(`/api/brains/${slug}/phase${q}`);
    expect(r.status).toBe(200);
    return phaseReply.parse(r.json);
  };

  it("a tick by a person, a system tick and a move: by, source, kinds, entered", async () => {
    const b = await brainAt("P0");
    await tick(b.slug, { item: "p0-gorusme", on: true });
    await h.data.systemTick(b.id, "p0-not", { code: "record", id: "r-9" });
    await move(b.slug, { to: "P1" });
    await move(b.slug, { to: "P0" });
    await move(b.slug, { to: "P1" });
    const got = await page(b.slug);
    const hist = got.history ?? [];
    expect(hist.map((x) => x.kind)).toEqual(["move", "move", "move", "tick", "tick"]);
    expect(hist[0]).toMatchObject({
      item: null,
      from: "P0",
      to: "P1",
      by: { id: personId, name: "Örnek Kurucu" },
    });
    const sys = hist.find((x) => x.item === "p0-not");
    expect(sys?.by).toBeNull();
    expect(sys?.source).toEqual({ code: "record", id: "r-9" });
    expect(hist.find((x) => x.item === "p0-gorusme")?.by?.id).toBe(personId);
    expect(got.entered?.P1).toBe(hist[0]?.at);
    expect(got.entered?.P0).toBe(hist[1]?.at);
    expect(got.entered?.P2).toBeNull();
    expect(got.next).toBeNull();
    expect(got.next_id).toBeNull();
  });

  it("a Brain with no move: its current phase was entered when it was made", async () => {
    const b = await brainAt("P2");
    const got = await page(b.slug);
    const made = (
      await asOwner<{ at: string }>(
        `select to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at from brain where id = $1`,
        [b.id],
      )
    )[0]?.at;
    expect(got.entered?.P2).toBe(made);
    expect(got.history).toEqual([]);
  });

  it("300 rows with ties in time: pages of 50 and 7 cover every row once, newest first", async () => {
    const b = await brainAt("P1");
    await asOwner(
      `insert into phase_event (brain_id, kind, item, person_id, at)
         select $1, case when n % 2 = 0 then 'tick' else 'untick' end, 'p1-veri', $2,
                '2026-06-01T00:00:00Z'::timestamptz - ((n / 3) || ' seconds')::interval
           from generate_series(1, 300) as n`,
      [b.id, personId],
      true,
    );
    const seen: string[] = [];
    let q = "";
    for (let i = 0; i < 10; i++) {
      const got = await page(b.slug, q);
      const hist = got.history ?? [];
      expect(hist.length).toBeLessThanOrEqual(50);
      seen.push(...hist.map((x) => x.id));
      if (got.next == null) break;
      expect(hist).toHaveLength(50);
      q = `?before=${encodeURIComponent(got.next)}&before_id=${got.next_id ?? ""}`;
    }
    expect(seen).toHaveLength(300);
    expect(new Set(seen).size).toBe(300);
    const expected = (
      await asOwner<{ id: string }>(
        "select id::text from phase_event where brain_id = $1 order by at desc, id desc",
        [b.id],
        true,
      )
    ).map((r) => r.id);
    expect(seen).toEqual(expected);
    const small = await page(b.slug, "?limit=7");
    expect(small.history).toHaveLength(7);
    expect(small.next_id).toBe(small.history?.[6]?.id);
  });

  it("a bad cursor or limit is bad_request", async () => {
    const b = await brainAt("P0");
    for (const q of [
      "?before=x",
      `?before_id=${"0".repeat(8)}-0000-0000-0000-000000000000`,
      "?limit=0",
      "?limit=51",
    ]) {
      const r = await h.call(`/api/brains/${b.slug}/phase${q}`);
      expect(r.status).toBe(400);
    }
  });
});
