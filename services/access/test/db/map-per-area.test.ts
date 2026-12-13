// GET map?per_area=: the cap on things of each area, the rest summed, ties that reach the rest.

import { apiError, mapReply, newBrainReply } from "@hq/contracts";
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

async function made() {
  const reply = await h.call("/api/brains", {
    method: "POST",
    body: { name: `Örnek Ölçek ${unique("x")}`, kind: "company" },
  });
  expect(reply.status, JSON.stringify(reply.json)).toBe(201);
  return newBrainReply.parse(reply.json).brain;
}

/**
 * `n` things in a section, in one statement, named "Örnek <prefix> 00001"..., each with
 * `claimsOf(i)` live claims (a SQL expression of the series number i), also in one statement.
 */
async function plant(brainId: string, section: string, prefix: string, n: number, claimsOf = "0") {
  await asOwner(
    `insert into thing (brain_id, name, section_code)
     select $1, 'Örnek ' || $3::text || ' ' || lpad(i::text, 6, '0'), $2 from generate_series(1, $4::int) i`,
    [brainId, section, prefix, n],
    true,
  );
  await asOwner(
    `insert into claim (brain_id, kind, about_id, section_code, short, body, origin, state)
     select t.brain_id, 'fact', t.id, t.section_code, 'Örnek kısa', 'Örnek cümle.', 'hand', 'live'
       from thing t
       cross join lateral generate_series(1, (select ${claimsOf} from (select
              substr(t.name, length(t.name) - 5)::int as i) q)) g
      where t.brain_id = $1 and t.section_code = $2 and t.name like 'Örnek ' || $3::text || ' %'`,
    [brainId, section, prefix],
    true,
  );
}

async function idOf(brainId: string, name: string) {
  const rows = await asOwner<{ id: string }>(
    "select id::text from thing where brain_id = $1 and name = $2",
    [brainId, name],
    true,
  );
  return rows[0]?.id ?? "";
}

async function tie(brainId: string, from: string, to: string, times = 1) {
  await asOwner(
    `insert into claim (brain_id, kind, about_id, to_id, relation, section_code, short, body, origin, state)
     select $1, 'relation', $2::uuid, $3::uuid, 'part_of', 'B', 'Örnek kısa', 'Örnek cümle.', 'hand', 'live'
       from generate_series(1, $4::int)`,
    [brainId, from, to, times],
    true,
  );
}

const nm = (p: string, i: number) => `Örnek ${p} ${String(i).padStart(6, "0")}`;
const get = async (slug: string, q = "") => {
  const r = await h.call(`/api/brains/${slug}/map${q}`);
  return { status: r.status, json: r.json };
};

describe("GET map?per_area=", () => {
  it("lists the most-claimed things of each area and sums the rest", async () => {
    const brain = await made();
    // Area B: 250 things, thing i has (i mod 7) + 1 claims; area P: 10 things with 1 claim each.
    await plant(brain.id, "B", "b", 250, "(i % 7) + 1");
    await plant(brain.id, "P", "p", 10, "1");
    await asOwner("analyze thing", [], true);
    await asOwner("analyze claim", [], true);
    const r = await get(brain.slug, "?per_area=100");
    expect(r.status).toBe(200);
    const map = mapReply.parse(r.json);
    const inB = map.things.filter((t) => t.section_code === "B");
    const inP = map.things.filter((t) => t.section_code === "P");
    expect(inB).toHaveLength(100);
    expect(inP).toHaveLength(10);
    const claimsOf = (i: number) => (i % 7) + 1;
    const all = Array.from({ length: 250 }, (_, k) => k + 1).sort(
      (x, y) => claimsOf(y) - claimsOf(x) || (nm("b", x) < nm("b", y) ? -1 : 1),
    );
    expect(inB.map((t) => t.name)).toEqual(all.slice(0, 100).map((i) => nm("b", i)));
    const sb = map.sections.find((s) => s.code === "B");
    const sp = map.sections.find((s) => s.code === "P");
    expect(sb?.things).toBe(250);
    expect(sp?.things).toBe(10);
    expect(sb?.rest).toEqual({
      things: 150,
      claims: all.slice(100).reduce((n, i) => n + claimsOf(i), 0),
    });
    expect(sp?.rest).toEqual({ things: 0, claims: 0 });
    // No per_area is 100.
    const d = mapReply.parse((await get(brain.slug)).json);
    expect(d.things).toHaveLength(110);
  });

  it("sums ties that reach the rest, and total.ties counts them all", async () => {
    const brain = await made();
    // B: a (3 claims), b (2), c (1), d (1), e (1); P: f (3), g (1), h (1). per_area 2 lists B: a, b; P: f, g.
    // The names fix the order within equal claims.
    const mk = async (name: string, section: string, claims: number) => {
      await asOwner(
        "insert into thing (brain_id, name, section_code) values ($1, $2, $3)",
        [brain.id, name, section],
        true,
      );
      const id = await idOf(brain.id, name);
      await asOwner(
        `insert into claim (brain_id, kind, about_id, section_code, short, body, origin, state)
         select $1, 'fact', $2::uuid, $3, 'Örnek kısa', 'Örnek cümle.', 'hand', 'live' from generate_series(1, $4::int)`,
        [brain.id, id, section, claims],
        true,
      );
      return id;
    };
    const a = await mk("Örnek a", "B", 30);
    const b = await mk("Örnek b", "B", 20);
    const c = await mk("Örnek c", "B", 1);
    const d = await mk("Örnek d", "B", 1);
    const e = await mk("Örnek e", "B", 1);
    const f = await mk("Örnek f", "P", 30);
    const g = await mk("Örnek g", "P", 20);
    const hh = await mk("Örnek h", "P", 1);
    const i = await mk("Örnek i", "P", 1);
    await tie(brain.id, a, b, 2); // listed-listed
    await tie(brain.id, c, a); // left-out B -> listed a
    await tie(brain.id, a, d, 2); // left-out B -> listed a, same group: n 3
    await tie(brain.id, f, hh); // listed f -> left-out P
    await tie(brain.id, c, hh); // left-out B, left-out P
    await tie(brain.id, e, hh, 2); // same pair of sections: n 3
    await tie(brain.id, d, e); // both left out, same section B
    await tie(brain.id, hh, i); // both left out, same section P
    await tie(brain.id, g, b); // listed-listed across areas
    await asOwner("analyze thing", [], true);
    await asOwner("analyze claim", [], true);
    const map = mapReply.parse((await get(brain.slug, "?per_area=2")).json);
    const listed = new Set(map.things.map((t) => t.id));
    expect([...listed].sort()).toEqual([a, b, f, g].sort());
    const pair = (x: string, y: string, n: number) => ({
      a: x < y ? x : y,
      b: x < y ? y : x,
      n,
    });
    expect(map.ties).toEqual(
      [pair(a, b, 2), pair(g, b, 1)].sort((p, q) => (p.a + p.b < q.a + q.b ? -1 : 1)),
    );
    const want = [
      { a: a, section_code: "B", n: 3 },
      { a: f, section_code: "P", n: 1 },
      { a: "rest:B", section_code: "P", n: 3 },
      { a: "rest:B", section_code: "B", n: 1 },
      { a: "rest:P", section_code: "P", n: 1 },
    ];
    const key = (t: { a: string; section_code: string }) => `${t.a}|${t.section_code}`;
    expect([...(map.rest_ties ?? [])].sort((p, q) => (key(p) < key(q) ? -1 : 1))).toEqual(
      want.sort((p, q) => (key(p) < key(q) ? -1 : 1)),
    );
    const sum = (m: typeof map) =>
      m.ties.reduce((n, t) => n + t.n, 0) + (m.rest_ties ?? []).reduce((n, t) => n + t.n, 0);
    expect(map.total.ties).toBe(sum(map));
    expect(map.total.ties).toBe(2 + 1 + 3 + 1 + 3 + 1 + 1);
    // Everything listed gives the same total with no rest.
    const full = mapReply.parse((await get(brain.slug, "?per_area=200")).json);
    expect(full.rest_ties).toEqual([]);
    expect(full.total).toEqual(map.total);
    expect(full.ties.reduce((n, t) => n + t.n, 0)).toBe(map.total.ties);
  });

  it("answers as before when the Brain has fewer things than per_area", async () => {
    const brain = await made();
    await plant(brain.id, "B", "k", 5, "2");
    const map = mapReply.parse((await get(brain.slug)).json);
    expect(map.things).toHaveLength(5);
    expect(map.rest_ties).toEqual([]);
    for (const s of map.sections) expect(s.rest).toEqual({ things: 0, claims: 0 });
    expect(map.sections.find((s) => s.code === "B")?.things).toBe(5);
    expect(map.total.claims).toBe(10);
  });

  it("lists the things and ties of a small Brain in the order and with the numbers it always had", async () => {
    const brain = await made();
    // Thing i has (i % 3) + 1 claims of its own: 2, 3, 1, 2, 3. A tie is a claim about its first end.
    await plant(brain.id, "B", "k", 5, "(i % 3) + 1");
    const [k1, k2, k3, k4, k5] = await Promise.all(
      [1, 2, 3, 4, 5].map((i) => idOf(brain.id, nm("k", i))),
    );
    await tie(brain.id, k1 as string, k2 as string, 2);
    await tie(brain.id, k3 as string, k5 as string, 1);
    await tie(brain.id, k4 as string, k1 as string, 1);
    const map = mapReply.parse((await get(brain.slug)).json);
    // Claims desc, then name: k1 4 (2 + 2 ties), k2 3, k4 3 (2 + 1), k5 3, k3 2 (1 + 1).
    expect(map.things.map((t) => [t.name, t.claims])).toEqual([
      [nm("k", 1), 4],
      [nm("k", 2), 3],
      [nm("k", 4), 3],
      [nm("k", 5), 3],
      [nm("k", 3), 2],
    ]);
    const pair = (x: string, y: string, n: number) =>
      x < y ? { a: x, b: y, n } : { a: y, b: x, n };
    const want = [
      pair(k1 as string, k2 as string, 2),
      pair(k3 as string, k5 as string, 1),
      pair(k4 as string, k1 as string, 1),
    ];
    want.sort((p, q) => (p.a < q.a ? -1 : p.a > q.a ? 1 : p.b < q.b ? -1 : 1));
    expect(map.ties).toEqual(want);
    expect(map.rest_ties).toEqual([]);
    expect(map.total.ties).toBe(4);
    expect(map.total.ties).toBe(map.ties.reduce((n, t) => n + t.n, 0));
  });

  it.each(["0", "201", "1.5", "x"])("per_area=%s is bad_request", async (v) => {
    const brain = await made();
    const r = await get(brain.slug, `?per_area=${v}`);
    expect(r.status).toBe(400);
    expect(apiError.parse(r.json).error).toBe("bad_request");
  });

  it("answers 20,000 things and 40,000 ties in a small reply", async () => {
    const brain = await made();
    await plant(brain.id, "B", "m", 10_000, "(i % 3)");
    await plant(brain.id, "P", "n", 10_000, "(i % 3)");
    await asOwner(
      `insert into claim (brain_id, kind, about_id, to_id, relation, section_code, short, body, origin, state)
       select x.brain_id, 'relation', x.id, y.id, 'part_of', 'B', 'Örnek kısa', 'Örnek cümle.', 'hand', 'live'
         from (select t.*, row_number() over (order by t.name) rn from thing t
                where t.brain_id = $1 and t.section_code = 'B') x
         -- Four ends for each x: rn itself and the next three, round the end. An equal join on the
         -- computed end, not four ORs: those made a nested loop of 10,000 by 10,000 rows (10 s alone,
         -- past the 120 s limit beside the other files on CI).
         cross join (values (0), (1), (2), (3)) k(k)
         join (select t.*, row_number() over (order by t.name) rn from thing t
                where t.brain_id = $1 and t.section_code = 'P') y
           on y.rn = case k.k when 0 then x.rn else ((x.rn + k.k - 1) % 10000) + 1 end`,
      [brain.id],
      true,
    );
    await asOwner("analyze thing", [], true);
    await asOwner("analyze claim", [], true);
    const r = await h.call(`/api/brains/${brain.slug}/map?per_area=100`);
    expect(r.status).toBe(200);
    const map = mapReply.parse(r.json);
    for (const code of ["B", "P"]) {
      expect(map.things.filter((t) => t.section_code === code).length).toBeLessThanOrEqual(100);
      expect(map.sections.find((s) => s.code === code)?.things).toBe(10_000);
    }
    const bytes = JSON.stringify(r.json).length;
    console.log(`20,000 things, 40,000 ties: reply ${bytes} bytes`);
    expect(bytes).toBeLessThan(200_000);
    expect(map.total.ties).toBe(40_000);
  }, 120_000);
});
