// F3.1 (migration 0077): a Brain's stored colour, against the real database. Örnek data only.
// The pick (the least used among Brains that are not archived, ties the lowest number) is tested in one owner
// transaction that holds the same lock the database's pick takes, so Brains other test files make wait, and it is
// rolled back.

import { brainReply, brainsReply, DATA_COLORS, newBrainReply } from "@hq/contracts";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { devSettings } from "../support/platform.js";
import { addPerson, asOwner, harness, OWNER_URL, unique } from "./support.js";

const email = `${unique("founder")}@example.com`;
let h: ReturnType<typeof harness>;

beforeAll(async () => {
  h = harness(devSettings(email));
  await addPerson(h.data, { email, name: "Örnek Kurucu" });
});
afterAll(async () => {
  await h.end();
});

describe("a Brain's colour (F3.1)", () => {
  it("is given when the Brain is made, and every card says it; our own Brain has none", async () => {
    const made = await h.call("/api/brains", {
      method: "POST",
      body: { name: `Örnek Renk ${unique("x")}`, kind: "company" },
    });
    expect(made.status).toBe(201);
    const brain = newBrainReply.parse(made.json).brain;
    expect(DATA_COLORS).toContain(brain.color);

    const one = await h.call(`/api/brains/${brain.slug}`);
    expect(one.status).toBe(200);
    expect(brainReply.parse(one.json).brain.color).toBe(brain.color);

    const all = brainsReply.parse((await h.call("/api/brains")).json).brains;
    expect(all.find((b) => b.id === brain.id)?.color).toBe(brain.color);
    for (const b of all) {
      if (b.kind === "own") expect(b.color).toBeNull();
      else expect(DATA_COLORS).toContain(b.color);
    }
  });

  it("is the colour the fewest Brains that are not archived have, ties the lowest, by any path that makes one", async () => {
    const c = new pg.Client({ connectionString: OWNER_URL });
    await c.connect();
    try {
      await c.query("begin");
      await c.query("select pg_advisory_xact_lock(hashtextextended('public.brain.color', 0))");
      const least = async () =>
        (
          await c.query<{ color: string }>(
            `select c.color from unnest($1::text[]) as c (color)
               left join brain b on b.color = c.color and b.life in ('active', 'paused')
              group by c.color order by count(b.id), c.color limit 1`,
            [DATA_COLORS],
          )
        ).rows[0]?.color;
      const make = async (life?: "archived") => {
        const row = (
          await c.query<{ id: string; color: string }>(
            "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Renk') returning id::text, color",
            [unique("ornek-renk")],
          )
        ).rows[0];
        if (life) await c.query("update brain set life = $2 where id = $1", [row?.id, life]);
        return row?.color;
      };
      for (let i = 0; i < 8; i++) {
        const want = await least();
        expect(await make()).toBe(want);
      }
      // An archived Brain does not count: its colour stays the least used.
      const want = await least();
      expect(await make("archived")).toBe(want);
      expect(await least()).toBe(want);
      // A colour named at the insert is kept, and the database takes only the six.
      const named = (
        await c.query<{ color: string }>(
          "insert into brain (kind, slug, name, color) values ('sector', $1, 'Örnek Sektör', 'data-6') returning color",
          [unique("ornek-renk")],
        )
      ).rows[0]?.color;
      expect(named).toBe("data-6");
    } finally {
      await c.query("rollback");
      await c.end();
    }
  });

  it("makes a second Brain made at the same time wait for the first, and count it", async () => {
    const a = new pg.Client({ connectionString: OWNER_URL });
    const b = new pg.Client({ connectionString: OWNER_URL });
    await a.connect();
    await b.connect();
    try {
      const insert =
        "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Renk') returning id::text, color";
      await a.query("begin");
      const first = (await a.query<{ id: string; color: string }>(insert, [unique("ornek-renk")]))
        .rows[0];
      expect(DATA_COLORS).toContain(first?.color);

      const bPid = (await b.query<{ pid: number }>("select pg_backend_pid() as pid")).rows[0]?.pid;
      await b.query("begin");
      const second = b.query<{ id: string; color: string }>(insert, [unique("ornek-renk")]);

      // B's pick is held on the lock A took, until A ends.
      let waiting = false;
      for (let i = 0; i < 100 && !waiting; i++) {
        const r = await a.query(
          "select 1 from pg_locks where pid = $1 and locktype = 'advisory' and not granted",
          [bPid],
        );
        waiting = r.rowCount === 1;
        if (!waiting) await new Promise((r) => setTimeout(r, 20));
      }
      expect(waiting).toBe(true);

      await a.query("commit");
      const made = (await second).rows[0];
      // B still holds the lock, so nothing else is made while it counts: its colour is the least used
      // among every other Brain that is not archived, A's included.
      const least = (
        await b.query<{ color: string }>(
          `select c.color from unnest($1::text[]) as c (color)
             left join brain x on x.color = c.color and x.life in ('active', 'paused') and x.id <> $2::uuid
            group by c.color order by count(x.id), c.color limit 1`,
          [DATA_COLORS, made?.id],
        )
      ).rows[0]?.color;
      const seesA = await b.query("select 1 from brain where id = $1::uuid", [first?.id]);
      expect(seesA.rowCount).toBe(1);
      expect(made?.color).toBe(least);
      await b.query("rollback");
      if (first) await a.query("delete from brain where id = $1::uuid", [first.id]);
    } finally {
      await b.query("rollback").catch(() => {});
      await a.query("rollback").catch(() => {});
      await a.end();
      await b.end();
    }
  });

  it("refuses a seventh colour, a colour on our own Brain, and a change by the access service", async () => {
    await expect(
      asOwner(
        "insert into brain (kind, slug, name, color) values ('company', $1, 'Örnek Renk', 'data-7')",
        [unique("ornek-renk")],
      ),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      asOwner("update brain set color = 'data-1' where kind = 'own'"),
    ).rejects.toMatchObject({
      code: "23514",
    });
    const access = new pg.Client({ connectionString: process.env.ACCESS_DATABASE_URL });
    await access.connect();
    try {
      await access.query("begin");
      await access.query("set local role hq_app");
      await expect(
        access.query("update brain set color = 'data-1' where kind <> 'own'"),
      ).rejects.toMatchObject({
        code: "42501",
      });
    } finally {
      await access.query("rollback");
      await access.end();
    }
  });
});
