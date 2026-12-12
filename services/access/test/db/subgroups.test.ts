// Alt gruplar in Ayarlar, Alanlar (build plan 6, task S6.1). On a fixture Brain of Örnek names, against a real
// database, as hq_access: a merge and its undo leave every fact where it was; raising the line to 3 hides subgroups at
// once and moves nothing stored; each act writes exactly one Geçmiş line.

import { rulesReply } from "@hq/contracts";
import { Hono, type MiddlewareHandler } from "hono";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SignedIn } from "../../src/auth/sign-in.js";
import { createData } from "../../src/data/index.js";
import { memberPool } from "../../src/data/tx.js";
import { nodePool } from "../../src/platform/node.js";
import { apiRoutes } from "../../src/routes/api.js";
import { readHouseRules } from "../../src/rules/house-file.js";
import { THINGS_DEFAULT } from "../../src/work/things-config-text.js";
import { devSettings } from "../support/platform.js";
import { ACCESS_URL, addPerson, asOwner, harness, unique } from "./support.js";

/** Only these tests get the longer wait: a whole Brain is made and read several times in each. */
const SLOW = { timeout: 30_000 };

const email = `${unique("founder")}@example.com`;
const guestEmail = `${unique("guest")}@example.com`;
let h: ReturnType<typeof harness>;
let guest: ReturnType<typeof harness>;
let person = "";

const owner = <R extends Record<string, unknown> = Record<string, unknown>>(
  sql: string,
  values: unknown[] = [],
) => asOwner<R>(sql, values, true);

beforeAll(async () => {
  // The house's line comes from config/things.yaml as the service loads it: 2.
  h = harness(devSettings(email), { things: THINGS_DEFAULT, houseRules: readHouseRules() });
  person = (await addPerson(h.data, { email, name: "Örnek Kurucu", role: "founder" })).id;
  guest = harness(devSettings(guestEmail), { things: THINGS_DEFAULT });
  await addPerson(guest.data, { email: guestEmail, name: "Örnek Misafir", role: "guest" });
});
afterAll(async () => {
  await Promise.all([h.end(), guest.end()]);
});

/**
 * A Brain with five things in area B: Örnek Kervan A.Ş. (3 facts and the link it makes: 4 signs), Örnek Kervan Ltd. (2 facts, newer), Örnek Liman
 * (1 fact and 1 link from Kervan: 2 signs), Örnek Çay (1 fact: a candidate), Örnek Boş (nothing: a candidate).
 */
async function fixture(section = "B", state: "customer" | null = null) {
  const slug = unique("ornek-altgrup");
  const brain =
    (
      await owner<{ id: string }>(
        state === null
          ? "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Alt Grup') returning id::text"
          : `insert into brain (kind, slug, name, state, phase) values ('company', $1, 'Örnek Alt Grup', 'customer', 'P3')
             returning id::text`,
        [slug],
      )
    )[0]?.id ?? "";
  const thing = async (name: string, at: string, kind = "org", code = section) =>
    (
      await owner<{ id: string }>(
        `insert into thing (brain_id, name, kind, section_code, created_at) values ($1, $2, $4, $5, $3)
         returning id::text`,
        [brain, name, at, kind, code],
      )
    )[0]?.id ?? "";
  const facts = (about: string, n: number, code = section) =>
    owner(
      `insert into claim (brain_id, kind, about_id, section_code, short, body, origin, state)
       select $1, 'fact', $2::uuid, $4, 'Örnek kısa', 'Örnek cümle.', 'hand', 'live' from generate_series(1, $3::int)`,
      [brain, about, n, code],
    );
  const as = await thing("Örnek Kervan A.Ş.", "2026-03-01");
  const ltd = await thing("Örnek Kervan Ltd.", "2026-03-02");
  const liman = await thing("Örnek Liman", "2026-03-03");
  const cay = await thing("Örnek Çay", "2026-03-04");
  const bos = await thing("Örnek Boş", "2026-03-05");
  await facts(as, 3);
  await facts(ltd, 2);
  await facts(liman, 1);
  await facts(cay, 1);
  await owner(
    `insert into claim (brain_id, kind, about_id, to_id, relation, section_code, short, body, origin, state)
     values ($1, 'relation', $2, $3, 'part_of', $4, 'Örnek kısa', 'Örnek cümle.', 'hand', 'live')`,
    [brain, as, liman, section],
  );
  return { slug, brain, as, ltd, liman, cay, bos, thing, facts };
}

/** Every stored row of the Brain's things and facts, as they are, in one fixed order. */
async function rows(brain: string) {
  const things = await owner(
    `select id::text, name, aliases, kind, section_code, merged_into::text, made_by::text, sensitivity
       from thing where brain_id = $1 order by id`,
    [brain],
  );
  const claims = await owner(
    `select id::text, about_id::text, to_id::text, state, trust, section_code, sensitivity, short
       from claim where brain_id = $1 order by id`,
    [brain],
  );
  return { things, claims };
}
const lines = (brain: string) =>
  owner<{
    kind: string;
    act: string;
    source: string;
    person_id: string;
    detail: unknown;
    source_id: string | null;
  }>(
    `select kind, act, source, person_id::text, detail, source_id::text from history_line where brain_id = $1
      order by at, id`,
    [brain],
  );
const counts = async (slug: string) => {
  const r = await h.call(`/api/brains/${slug}/subgroups`);
  expect(r.status).toBe(200);
  return r.json as {
    line: { value: number; house: number; own: boolean };
    sections: { code: string; subgroups: number; candidates: number }[];
  };
};
const section = async (slug: string) => {
  const r = await h.call(`/api/brains/${slug}/subgroups/B`);
  expect(r.status).toBe(200);
  return r.json as {
    line: number;
    subgroups: {
      id: string;
      name: string;
      signs: number;
      facts: number;
      links: number;
      form: string | null;
    }[];
    candidates: { total: number; items: { id: string; name: string; signs: number }[] };
  };
};
const mapThings = async (slug: string) => {
  const r = await h.call(`/api/brains/${slug}/map`);
  expect(r.status).toBe(200);
  return (r.json as { things: { name: string }[] }).things.map((t) => t.name).sort();
};

describe("Alt gruplar (S6.1)", SLOW, () => {
  it("reads subgroups with their signs and candidates under the line", async () => {
    const f = await fixture();
    expect(await counts(f.slug)).toEqual({
      line: { value: 2, house: 2, own: false },
      sections: [{ code: "B", subgroups: 3, candidates: 2 }],
    });
    const s = await section(f.slug);
    expect(s.subgroups.map((x) => [x.name, x.signs, x.facts, x.links, x.form])).toEqual([
      ["Örnek Kervan A.Ş.", 4, 3, 1, "A.Ş."],
      ["Örnek Kervan Ltd.", 2, 2, 0, "Ltd."],
      ["Örnek Liman", 2, 1, 1, null],
    ]);
    expect(s.candidates.total).toBe(2);
    expect(s.candidates.items.map((x) => [x.name, x.signs])).toEqual([
      ["Örnek Çay", 1],
      ["Örnek Boş", 0],
    ]);
    expect(await lines(f.brain)).toEqual([]);
  });

  it("a merge and its undo leave every fact where it was, one Geçmiş line each", async () => {
    const f = await fixture();
    const before = await rows(f.brain);

    // Two legal forms: never merged by the engine, but a person may.
    const m = await h.call(`/api/brains/${f.slug}/subgroups/merge`, {
      method: "POST",
      body: { a: f.ltd, b: f.as },
    });
    expect(m.status).toBe(200);
    const merged = m.json as { match_id: string; kept: string; merged: string };
    expect(merged).toMatchObject({ kept: f.as, merged: f.ltd });

    const during = await rows(f.brain);
    // Not one fact moved: the merge set merged_into on the newer thing, and nothing else.
    expect(during.claims).toEqual(before.claims);
    expect(during.things).toEqual(
      before.things.map((t) => (t.id === f.ltd ? { ...t, merged_into: f.as } : t)),
    );
    // The kept subgroup now counts the facts of both.
    const s = await section(f.slug);
    expect(s.subgroups.map((x) => [x.name, x.signs])).toEqual([
      ["Örnek Kervan A.Ş.", 6],
      ["Örnek Liman", 2],
    ]);
    expect((await lines(f.brain)).map((l) => [l.kind, l.act, l.source, l.person_id])).toEqual([
      ["setting", "subgroup_merge", "brain_section", person],
    ]);

    const u = await h.call(`/api/brains/${f.slug}/subgroups/merges/${merged.match_id}/undo`, {
      method: "POST",
    });
    expect(u.status).toBe(200);
    expect(await rows(f.brain)).toEqual(before);
    expect((await lines(f.brain)).map((l) => [l.kind, l.act])).toEqual([
      ["setting", "subgroup_merge"],
      ["setting", "subgroup_unmerge"],
    ]);
    // Each line names its section and the match row (the merge line's Geri al in Geçmiş).
    for (const l of await lines(f.brain)) {
      expect(l.detail).toMatchObject({ section_code: "B", match_id: merged.match_id });
      expect(l.source_id).toBe(merged.match_id);
    }
    // Once only, and the pair is refused for good.
    const again = await h.call(`/api/brains/${f.slug}/subgroups/merges/${merged.match_id}/undo`, {
      method: "POST",
    });
    expect([again.status, again.json]).toEqual([409, { error: "not_undoable" }]);
    const refused = await h.call(`/api/brains/${f.slug}/subgroups/merge`, {
      method: "POST",
      body: { a: f.as, b: f.ltd },
    });
    expect([refused.status, refused.json]).toEqual([409, { error: "refused_pair" }]);
    expect((await lines(f.brain)).length).toBe(2);
  });

  it("raising the line to 3 hides subgroups at once and moves nothing stored; one click takes it back", async () => {
    const f = await fixture();
    const before = await rows(f.brain);
    expect(await mapThings(f.slug)).toEqual([
      "Örnek Kervan A.Ş.",
      "Örnek Kervan Ltd.",
      "Örnek Liman",
    ]);

    const up = await h.call(`/api/brains/${f.slug}/subgroups/line`, {
      method: "PUT",
      body: { value: 3 },
    });
    expect(up.status).toBe(200);
    expect(up.json).toEqual({
      line: { value: 3, house: 2, own: true },
      sections: [{ code: "B", subgroups: 1, candidates: 4 }],
    });
    expect((await section(f.slug)).subgroups.map((x) => x.name)).toEqual(["Örnek Kervan A.Ş."]);
    // The Map reads the same line.
    expect(await mapThings(f.slug)).toEqual(["Örnek Kervan A.Ş."]);
    // Row-level: no thing and no fact changed.
    expect(await rows(f.brain)).toEqual(before);
    expect((await lines(f.brain)).map((l) => [l.kind, l.act, l.source, l.detail])).toEqual([
      ["setting", "rule_set", "brain_rule", { key: "things.subgroup_at", from: null, to: "3" }],
    ]);

    // One click back: the house's line, the row gone, one more line.
    const back = await h.call(`/api/brains/${f.slug}/subgroups/line`, { method: "DELETE" });
    expect(back.json).toMatchObject({ line: { value: 2, house: 2, own: false } });
    expect(await mapThings(f.slug)).toHaveLength(3);
    expect(await rows(f.brain)).toEqual(before);
    expect((await lines(f.brain)).map((l) => l.act)).toEqual(["rule_set", "rule_reset"]);
    const left = await owner("select 1 from brain_rule where brain_id = $1", [f.brain]);
    expect(left).toEqual([]);

    // The house's value sent as the Brain's own is no difference: nothing stored, no line.
    await h.call(`/api/brains/${f.slug}/subgroups/line`, { method: "PUT", body: { value: 2 } });
    expect((await lines(f.brain)).length).toBe(2);
    // The line it has already, sent again, writes no line either.
    await h.call(`/api/brains/${f.slug}/subgroups/line`, { method: "PUT", body: { value: 4 } });
    await h.call(`/api/brains/${f.slug}/subgroups/line`, { method: "PUT", body: { value: 4 } });
    expect((await lines(f.brain)).map((l) => l.act)).toEqual([
      "rule_set",
      "rule_reset",
      "rule_set",
    ]);
    const bad = await h.call(`/api/brains/${f.slug}/subgroups/line`, {
      method: "PUT",
      body: { value: 0 },
    });
    expect(bad.status).toBe(400);
  });

  it("rename keeps the old name as an alias; Alt grup yap makes a candidate a subgroup at any line", async () => {
    const f = await fixture();
    const before = await rows(f.brain);
    const r = await h.call(`/api/brains/${f.slug}/subgroups/things/${f.liman}/name`, {
      method: "POST",
      body: { name: "Örnek Liman İşletmesi" },
    });
    expect(r.status).toBe(200);
    const named = (
      await owner<{ name: string; aliases: string[] }>(
        "select name, aliases from thing where id = $1",
        [f.liman],
      )
    )[0];
    expect(named).toEqual({ name: "Örnek Liman İşletmesi", aliases: ["Örnek Liman"] });

    const make = await h.call(`/api/brains/${f.slug}/subgroups/things/${f.cay}/make`, {
      method: "POST",
    });
    expect(make.status).toBe(200);
    await h.call(`/api/brains/${f.slug}/subgroups/line`, { method: "PUT", body: { value: 3 } });
    expect((await section(f.slug)).subgroups.map((x) => x.name)).toEqual([
      "Örnek Kervan A.Ş.",
      "Örnek Çay",
    ]);
    // Its facts did not move, and its own row is as it was.
    const after = await rows(f.brain);
    expect(after.claims).toEqual(before.claims);
    expect(after.things.find((t) => t.id === f.cay)).toEqual(
      before.things.find((t) => t.id === f.cay),
    );
    // A second press changes nothing.
    const twice = await h.call(`/api/brains/${f.slug}/subgroups/things/${f.cay}/make`, {
      method: "POST",
    });
    expect(twice.status).toBe(409);
    expect((await lines(f.brain)).map((l) => [l.kind, l.act])).toEqual([
      ["setting", "subgroup_rename"],
      ["setting", "subgroup_make"],
      ["setting", "rule_set"],
    ]);
  });

  it("refuses: a guest, Onlar, a stranger's id, an archived Brain", async () => {
    const f = await fixture();
    expect((await guest.call(`/api/brains/${f.slug}/subgroups`)).status).toBe(403);
    expect(
      (
        await guest.call(`/api/brains/${f.slug}/subgroups/things/${f.cay}/make`, {
          method: "POST",
        })
      ).status,
    ).toBe(403);
    expect(
      (await h.call(`/api/brains/${f.slug}/subgroups`, { headers: { "x-hq-view": "owner" } }))
        .status,
    ).toBe(403);
    expect(
      (
        await h.call(
          `/api/brains/${f.slug}/subgroups/things/00000000-0000-4000-8000-000000000000/make`,
          { method: "POST" },
        )
      ).status,
    ).toBe(404);
    expect((await h.call(`/api/brains/${f.slug}/subgroups/line`)).status).toBe(404);
    await owner("update brain set life = 'archived' where id = $1", [f.brain]);
    const shut = await h.call(`/api/brains/${f.slug}/subgroups/merge`, {
      method: "POST",
      body: { a: f.as, b: f.ltd },
    });
    expect([shut.status, shut.json]).toEqual([409, { error: "brain_archived" }]);
    expect(await lines(f.brain)).toEqual([]);
  });

  it("merges only two things of one section and one kind, at least one a subgroup; the line names the kept one's section", async () => {
    const f = await fixture();
    const other = await f.thing("Örnek Kervan Pazar", "2026-03-06", "org", "D");
    await f.facts(other, 3, "D");
    const person2 = await f.thing("Örnek Kervan Kişi", "2026-03-07", "role");
    await f.facts(person2, 3);
    const merge = (a: string, b: string) =>
      h.call(`/api/brains/${f.slug}/subgroups/merge`, { method: "POST", body: { a, b } });
    const refused = async (a: string, b: string) => {
      const r = await merge(a, b);
      return [r.status, r.json];
    };
    expect(await refused(f.as, other)).toEqual([409, { error: "other_section" }]);
    expect(await refused(f.as, person2)).toEqual([409, { error: "other_kind" }]);
    // Two candidates: never.
    expect(await refused(f.cay, f.bos)).toEqual([409, { error: "no_subgroup" }]);
    expect(await refused(f.as, f.as)).toEqual([409, { error: "no_change" }]);
    expect(await lines(f.brain)).toEqual([]);
    // A subgroup and a candidate: yes. The older (Kervan A.Ş.) stays.
    const ok = await merge(f.cay, f.as);
    expect(ok.status).toBe(200);
    expect(ok.json).toMatchObject({ kept: f.as, merged: f.cay });
    expect((await lines(f.brain))[0]?.detail).toMatchObject({
      section_code: "B",
      kept: f.as,
      merged: f.cay,
    });
  });

  it("Kurallar shows the Brain's own line, and its one click back", async () => {
    const f = await fixture();
    const lineOf = async () => {
      const r = await h.call(`/api/brains/${f.slug}/rules`);
      expect(r.status).toBe(200);
      return rulesReply
        .parse(r.json)
        .blocks.flatMap((b) => b.lines)
        .find((l) => l.key === "things.subgroup_at");
    };
    expect(await lineOf()).toMatchObject({
      text: "Bir konu en az 2 bilgi ya da bağla alt grup olur ve Haritada topunu alır.",
      own: null,
    });
    await h.call(`/api/brains/${f.slug}/subgroups/line`, { method: "PUT", body: { value: 3 } });
    expect(await lineOf()).toMatchObject({
      text: "Bir konu en az 3 bilgi ya da bağla alt grup olur ve Haritada topunu alır.",
      own: {
        by: "Örnek Kurucu",
        house: "Bir konu en az 2 bilgi ya da bağla alt grup olur ve Haritada topunu alır.",
      },
    });
    // Kurallar's Geri al: the same row goes, and the subgroups read the house's line again.
    const back = await h.call(`/api/brains/${f.slug}/rules/things.subgroup_at`, {
      method: "DELETE",
    });
    expect(back.status).toBe(200);
    expect(await lineOf()).toMatchObject({ own: null });
    // The customer's read of Kurallar has no subgroup line: subgroups are ours only.
    const theirs = await h.call(`/api/brains/${f.slug}/rules?gorunum=onlar`);
    expect(theirs.status).toBe(200);
    expect(
      rulesReply
        .parse(theirs.json)
        .blocks.flatMap((b) => b.lines)
        .some((l) => l.key === "things.subgroup_at"),
    ).toBe(false);
    expect((await counts(f.slug)).line).toEqual({ value: 2, house: 2, own: false });
    // Kurallar sets it too, within its bounds.
    const set = await h.call(`/api/brains/${f.slug}/rules/things.subgroup_at`, {
      method: "PUT",
      body: { value: 5 },
    });
    expect(set.status).toBe(200);
    expect((await counts(f.slug)).line).toMatchObject({ value: 5, own: true });
    expect((await lines(f.brain)).map((l) => l.act)).toEqual([
      "rule_set",
      "rule_reset",
      "rule_set",
    ]);
  });

  it("a customer's session: 403 on every route, and no line of these acts in their Geçmiş (an H section)", async () => {
    const f = await fixture("H", "customer");
    // Every act, on things of the ours-only area H.
    await h.call(`/api/brains/${f.slug}/subgroups/things/${f.liman}/name`, {
      method: "POST",
      body: { name: "Örnek Liman Gizli" },
    });
    const m = await h.call(`/api/brains/${f.slug}/subgroups/merge`, {
      method: "POST",
      body: { a: f.as, b: f.ltd },
    });
    const matchId = (m.json as { match_id: string }).match_id;
    await h.call(`/api/brains/${f.slug}/subgroups/merges/${matchId}/undo`, { method: "POST" });
    await h.call(`/api/brains/${f.slug}/subgroups/things/${f.cay}/make`, { method: "POST" });
    await h.call(`/api/brains/${f.slug}/subgroups/line`, { method: "PUT", body: { value: 3 } });
    expect((await lines(f.brain)).length).toBe(5);

    // The customer's own app, as customer-face.test.ts builds it.
    const pool = nodePool(ACCESS_URL, () => {});
    try {
      const ours = createData(pool);
      const { person: them } = await ours.addPerson({
        email: `${unique("ornek-musteri")}@example.com`,
        name: "Örnek Müşteri",
        role: "customer",
      });
      const now = new Date();
      await ours.addMember({
        brainId: f.brain,
        personId: them.id,
        role: "owner",
        addedBy: person,
        now,
      });
      const session = await ours.startSession({
        personId: them.id,
        tokenSha256: unique("token"),
        now,
        expiresAt: new Date(now.getTime() + 60 * 60 * 1000),
        ip: null,
        agent: null,
      });
      const door: MiddlewareHandler<SignedIn> = async (c, next) => {
        c.set("person", them);
        c.set("session", session);
        return next();
      };
      const app = new Hono();
      app.route("/api", apiRoutes(h.platform, createData(memberPool(pool, session)), door));
      const ask = async (path: string, method = "GET", body?: unknown) => {
        const r = await app.request(`http://localhost:8787/api${path}`, {
          method,
          headers: {
            accept: "application/json",
            "sec-fetch-site": "same-origin",
            ...(body === undefined ? {} : { "content-type": "application/json" }),
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
        return { status: r.status, text: await r.text() };
      };
      const b = `/brains/${f.slug}/subgroups`;
      for (const [path, method, body] of [
        [b, "GET"],
        [`${b}/H`, "GET"],
        [`${b}/line`, "PUT", { value: 4 }],
        [`${b}/line`, "DELETE"],
        [`${b}/merge`, "POST", { a: f.as, b: f.ltd }],
        [`${b}/merges/${matchId}/undo`, "POST"],
        [`${b}/things/${f.liman}/name`, "POST", { name: "Örnek" }],
        [`${b}/things/${f.bos}/make`, "POST"],
      ] as [string, string, unknown?][]) {
        expect([method, path, (await ask(path, method, body)).status]).toEqual([method, path, 403]);
      }
      expect((await lines(f.brain)).length).toBe(5);
      const seen = await ask(`/brains/${f.slug}/history`);
      expect(seen.status).toBe(200);
      for (const word of ["subgroup_", "rule_set", "Örnek Kervan", "Örnek Liman", "Örnek Çay"])
        expect(seen.text).not.toContain(word);
    } finally {
      await pool.end();
    }
  });
});
