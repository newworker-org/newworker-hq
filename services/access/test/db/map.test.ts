// The Map's read and the company card (migration 0015), against a real database, as hq_access.

import { apiError, type CompanyCard, cardReply, mapReply, newBrainReply } from "@hq/contracts";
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

const errorOf = (json: unknown) => apiError.parse(json).error;

async function made(state?: string) {
  const reply = await h.call("/api/brains", {
    method: "POST",
    body: { name: `Örnek Harita ${unique("x")}`, kind: "company", ...(state ? { state } : {}) },
  });
  expect(reply.status, JSON.stringify(reply.json)).toBe(201);
  return newBrainReply.parse(reply.json).brain;
}

/** A thing, written as the owner past the seal. */
async function thing(brainId: string, name: string, section = "B", mergedInto?: string) {
  const rows = await asOwner<{ id: string }>(
    `insert into thing (brain_id, name, section_code, merged_into) values ($1, $2, $3, $4)
     returning id::text`,
    [brainId, name, section, mergedInto ?? null],
    true,
  );
  return rows[0]?.id ?? "";
}

/** A hand claim, written as the owner past the seal. */
async function claim(
  brainId: string,
  c: {
    about?: string;
    to?: string;
    kind?: string;
    section?: string;
    question?: string;
    state?: string;
    at?: string;
  },
) {
  const relation = c.to ? "part_of" : null;
  await asOwner(
    `insert into claim (brain_id, kind, about_id, to_id, relation, section_code, question_code,
                        short, body, origin, state, created_at)
     values ($1, $2, $3, $4, $5, $6, $7, 'Örnek kısa', 'Örnek cümle.', 'hand', $8,
             coalesce($9::timestamptz, now()))`,
    [
      brainId,
      c.kind ?? (c.to ? "relation" : "fact"),
      c.about ?? null,
      c.to ?? null,
      relation,
      c.section ?? "B",
      c.question ?? null,
      c.state ?? "live",
      c.at ?? null,
    ],
    true,
  );
}

describe("GET /api/brains/:slug/map", () => {
  it("latest_at is the newest live claim on the thing", async () => {
    const brain = await made();
    const t = await thing(brain.id, "Örnek Tarih", "B");
    await claim(brain.id, { about: t, at: "2026-11-01T10:00:00Z" });
    await claim(brain.id, { about: t, at: "2026-11-05T10:00:00Z" });
    await claim(brain.id, { about: t, state: "superseded", at: "2026-11-30T10:00:00Z" });
    const map = mapReply.parse((await h.call(`/api/brains/${brain.slug}/map`)).json);
    expect(map.things).toEqual([
      {
        id: t,
        name: "Örnek Tarih",
        section_code: "B",
        kind: "other",
        claims: 2,
        checked: 0,
        latest_at: "2026-11-05T10:00:00.000Z",
      },
    ]);
  });

  it("counts live claims per thing, leaves merged things out, ties one row per pair", async () => {
    const brain = await made("prospect");
    const other = await made();
    const a = await thing(brain.id, "Örnek Proje", "P");
    const b = await thing(brain.id, "Örnek Kişi", "I");
    const c = await thing(brain.id, "Örnek Sistem", "B");
    const gone = await thing(brain.id, "Örnek Eski Proje", "P", a);
    await claim(brain.id, { about: a, section: "P" });
    await claim(brain.id, { about: a, section: "P" });
    await claim(brain.id, { about: a, section: "P", state: "superseded" });
    await claim(brain.id, { about: gone, section: "P" });
    await claim(brain.id, { about: b, section: "I" });
    await claim(brain.id, { section: "B" }); // about the company itself
    // Ties: a-b twice from both sides, b-c once, a closed one, one to a merged thing, a self-loop.
    await claim(brain.id, { about: a, to: b });
    await claim(brain.id, { about: b, to: a });
    await claim(brain.id, { about: c, to: b });
    await claim(brain.id, { about: a, to: c, state: "closed" });
    await claim(brain.id, { about: gone, to: b });
    await claim(brain.id, { about: c, to: c });
    // Another Brain's rows never show.
    const x = await thing(other.id, "Örnek Komşu", "B");
    await claim(other.id, { about: x });

    const reply = await h.call(`/api/brains/${brain.slug}/map`);
    expect(reply.status, JSON.stringify(reply.json)).toBe(200);
    const map = mapReply.parse(reply.json);
    expect(map.brain).toEqual({ slug: brain.slug, name: brain.name, kind: "company", phase: "P1" });

    const byId = Object.fromEntries(map.things.map((t) => [t.id, t]));
    expect(Object.keys(byId).sort()).toEqual([a, b, c].sort());
    // A relation claim is "about" its first end, so it counts there too.
    expect(byId[a]).toMatchObject({
      name: "Örnek Proje",
      section_code: "P",
      kind: "other",
      claims: 3, // two facts and a -> b
    });
    expect(byId[b]?.claims).toBe(2); // one fact and b -> a
    expect(byId[c]?.claims).toBe(2); // c -> b and c -> c
    expect(map.things[0]?.id).toBe(a);
    expect(byId[a]?.latest_at).not.toBeNull();

    const tie = (p: string, q: string, n: number) =>
      p < q ? { a: p, b: q, n } : { a: q, b: p, n };
    const key = (t: { a: string; b: string }) => `${t.a} ${t.b}`;
    const want = [tie(a, b, 2), tie(b, c, 1)].sort((p, q) => (key(p) < key(q) ? -1 : 1));
    expect(map.ties).toEqual(want);
    expect(map.total.ties).toBe(3);

    const sections = await asOwner<{ code: string }>(
      "select code from section where brain_kind = 'company' order by pos",
    );
    expect(map.sections.map((s) => s.code)).toEqual(sections.map((s) => s.code));
    const live = map.sections.reduce((n, s) => n + s.claims, 0);
    expect(map.total.claims).toBe(live);
    // Every live claim of the Brain: 2 on a, 1 on gone, 1 on b, 1 about the company, and five
    // live relations (a-b, b-a, c-b, gone-b, c-c). A section counts all of them, merged or not.
    expect(live).toBe(2 + 1 + 1 + 1 + 5);
  });

  it("holes are the questions of its kind without a live claim, counted per section", async () => {
    const brain = await made();
    const questions = await asOwner<{
      code: string;
      section_code: string;
      label: string;
      body: string;
    }>(
      "select code, section_code, label, body from question where brain_kind = 'company' order by code",
    );
    expect(questions.length).toBeGreaterThan(1);
    const [answered, onlyClosed] = questions;
    if (!answered || !onlyClosed) throw new Error("the seed has too few questions");
    await claim(brain.id, { section: answered.section_code, question: answered.code });
    await claim(brain.id, {
      section: onlyClosed.section_code,
      question: onlyClosed.code,
      state: "closed",
    });

    const raw = (await h.call(`/api/brains/${brain.slug}/map`)).json;
    const map = mapReply.parse(raw);
    const codes = map.holes.map((x) => x.question_code);
    expect(codes).not.toContain(answered.code);
    expect(codes).toContain(onlyClosed.code);
    expect(map.holes).toHaveLength(questions.length - 1);
    expect(map.total.holes).toBe(questions.length - 1);
    expect(map.holes.find((x) => x.question_code === onlyClosed.code)).toEqual({
      section_code: onlyClosed.section_code,
      question_code: onlyClosed.code,
      label: onlyClosed.label,
    });
    for (const s of map.sections) {
      expect(s.holes, s.code).toBe(map.holes.filter((x) => x.section_code === s.code).length);
    }
    // Never a question's body.
    // Checked on the raw reply: the zod parse would strip a stray key.
    expect(JSON.stringify(raw)).not.toContain('"body"');
    expect(JSON.stringify(raw)).not.toContain(onlyClosed.body);
  });

  it("our own Brain: phase null, its own kind's sections", async () => {
    const map = mapReply.parse((await h.call("/api/brains/newworker/map")).json);
    expect(map.brain).toMatchObject({ kind: "own", phase: null });
    const sections = await asOwner<{ code: string }>(
      "select code from section where brain_kind = 'own' order by pos",
    );
    expect(map.sections.map((s) => s.code)).toEqual(sections.map((s) => s.code));
  });

  it.each(["ornek-yok-boyle-bir-beyin", "Ornek", "ornek--iki", "%C3%B6rnek"])(
    "404 not_found: %s",
    async (slug) => {
      for (const path of ["map", "card"]) {
        const reply = await h.call(`/api/brains/${slug}/${path}`);
        expect(reply.status, path).toBe(404);
        expect(errorOf(reply.json)).toBe("not_found");
      }
    },
  );
});

describe("GET /api/brains/:slug/card", () => {
  const good: CompanyCard = {
    title: "Örnek Gıda Sanayi A.Ş.",
    tags: ["gıda", "üretim"],
    groups: [
      { key: "who", fields: [{ label: "Kuruluş", value: "1998", state: "found" }] },
      { key: "shape", fields: [{ label: "Çalışan", value: null, state: null }] },
    ],
    voice: { label: "Kendi sözleri", value: "Örnek bir söz.", state: "confirmed" },
    for_us: [{ label: "Sonraki adım", value: "Örnek toplantı" }],
  };

  it("a new Brain starts with the phase its state gives, and no card", async () => {
    for (const [state, phase] of [
      [undefined, "P0"],
      ["prospect", "P1"],
      ["customer", "P3"],
    ] as const) {
      const brain = await made(state);
      expect(brain.phase, String(state)).toBe(phase);
      const reply = await h.call(`/api/brains/${brain.slug}/card`);
      expect(reply.status).toBe(200);
      expect(cardReply.parse(reply.json)).toEqual({ phase, card: null });
    }
  });

  it("the stored card, as it is", async () => {
    const brain = await made("customer");
    await asOwner("update brain set card = $2 where id = $1", [brain.id, JSON.stringify(good)]);
    const reply = await h.call(`/api/brains/${brain.slug}/card`);
    expect(cardReply.parse(reply.json)).toEqual({ phase: "P3", card: good });
  });

  it("a stored card of the wrong shape answers card null and is logged, never a 500", async () => {
    const brain = await made();
    const bad = { ...good, groups: [{ key: "nope", fields: [] }] };
    await asOwner("update brain set card = $2 where id = $1", [brain.id, JSON.stringify(bad)]);
    const before = h.logs.length;
    const reply = await h.call(`/api/brains/${brain.slug}/card`);
    expect(reply.status).toBe(200);
    expect(cardReply.parse(reply.json)).toEqual({ phase: "P0", card: null });
    expect(h.logs.slice(before).join("\n")).toMatch(/wrong shape/);
  });

  it("our own Brain has phase null, and refuses one", async () => {
    const reply = await h.call("/api/brains/newworker/card");
    expect(cardReply.parse(reply.json).phase).toBeNull();
    await expect(asOwner("update brain set phase = 'P1' where kind = 'own'")).rejects.toThrow(
      /brain_own_has_no_phase/,
    );
  });
});

describe("GET /api/brains/:slug/map: only subgroups get a ball (page 8 part 3, T8-4)", () => {
  let lowered = "";
  let g: ReturnType<typeof harness>;
  beforeAll(async () => {
    // config/things.yaml as shipped (two signs), and one Brain with its own line of one.
    g = harness(devSettings(email), {
      things: { subgroupAt: (slug) => (slug === lowered ? 1 : 2) },
    });
  });
  afterAll(() => g.end());

  async function keyed(brainId: string, about: string) {
    await asOwner(
      `insert into claim (brain_id, kind, about_id, section_code, short, body, origin, state, key_kind, key_value)
       values ($1, 'fact', $2, 'B', 'Örnek kısa', 'Örnek cümle.', 'hand', 'live', 'tax_no', '1234567890')`,
      [brainId, about],
      true,
    );
  }

  it("two signs, or a hard key, make a ball; links to a candidate count in the rest; lines only between balls", async () => {
    const brain = await made();
    const s = await thing(brain.id, "Örnek Sistem", "B");
    const c = await thing(brain.id, "Örnek Aday", "B");
    const d = await thing(brain.id, "Örnek Depo", "B");
    const e = await thing(brain.id, "Örnek Uç", "B");
    const k = await thing(brain.id, "Örnek Vergi", "B");
    await claim(brain.id, { about: s });
    await claim(brain.id, { about: s }); // s: two facts
    await claim(brain.id, { about: c }); // c: one fact, a candidate
    await claim(brain.id, { about: d });
    await claim(brain.id, { about: d, to: s }); // d: a fact and a link; s: a third sign
    await claim(brain.id, { about: s, to: e }); // e: one link, a candidate
    await claim(brain.id, { about: c, state: "superseded" }); // not live: no sign
    await keyed(brain.id, k); // k: one fact with a tax number

    const map = mapReply.parse((await g.call(`/api/brains/${brain.slug}/map`)).json);
    expect(map.things.map((t) => t.id).sort()).toEqual([s, d, k].sort());
    expect(map.ties).toEqual([d < s ? { a: d, b: s, n: 1 } : { a: s, b: d, n: 1 }]);
    expect(map.rest_ties).toEqual([{ a: s, section_code: "B", n: 1 }]);
    const b = map.sections.find((x) => x.code === "B");
    expect(b?.things).toBe(5);
    expect(b?.rest).toEqual({ things: 2, claims: 1 }); // c's fact; e has none of its own
    expect(map.total.ties).toBe(2);

    // The same Brain read without the file (a platform that gives none): every thing, as before T8-4.
    const all = mapReply.parse((await h.call(`/api/brains/${brain.slug}/map`)).json);
    expect(all.things.map((t) => t.id).sort()).toEqual([s, c, d, e, k].sort());
  });

  it("the line is a per-Brain setting: a Brain with its own line of one shows every thing with a sign", async () => {
    const brain = await made();
    lowered = brain.slug;
    const c = await thing(brain.id, "Örnek Tek", "B");
    const none = await thing(brain.id, "Örnek Boş", "B");
    await claim(brain.id, { about: c });
    const map = mapReply.parse((await g.call(`/api/brains/${brain.slug}/map`)).json);
    expect(map.things.map((t) => t.id)).toEqual([c]);
    expect(map.sections.find((x) => x.code === "B")?.rest).toEqual({ things: 1, claims: 0 });
    expect(none).not.toBe(c);
  });
});
