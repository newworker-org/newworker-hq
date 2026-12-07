// Task B5: groups are types, on a real database. The type list, the trigger's work, the proposal of a new
// group, and the seal between two Brains. No model: the Reader's side is in reader.ts. "Örnek" data only.

import { appendFileSync, cpSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { seed } from "../../../../scripts/lib/seed.js";
import { createData, type Data } from "../../src/data/index.js";
import { work } from "../../src/data/tx.js";
import { hintKeyOf, proposeGroups } from "../../src/data/types.js";
import { nodePool } from "../../src/platform/node.js";
import { matcherHandler } from "../../src/work/matcher.js";
import { tick } from "../../src/work/run.js";
import { PLAIN_SEARCH } from "../../src/work/search-setting.js";
import { FakeModel } from "../support/model.js";
import { TestClock } from "../support/platform.js";
import { ACCESS_URL, asOwner, unique } from "./support.js";

describe("types and groups (B5)", () => {
  let pool: ReturnType<typeof nodePool>;
  let data: Data;
  const clock = new TestClock();

  beforeAll(async () => {
    pool = nodePool(ACCESS_URL, () => {});
    data = createData(pool);
    const have = await asOwner(
      "select 1 from worker_card where worker = 'matcher' and status = 'current'",
    );
    if (have.length === 0) {
      const card = {
        worker: "matcher",
        budget: { usd: 0, tool_calls: 0, seconds: 30 },
        writes: [],
        starts_on: ["claims.checked"],
        keep_messages: false,
      };
      try {
        await asOwner(
          "insert into worker_card (worker, n, card, status) values ('matcher', 1, $1::jsonb, 'current')",
          [JSON.stringify(card)],
        );
      } catch {
        // another test file wrote it at the same moment
      }
    }
  });
  afterAll(() => pool.end());

  const newBrain = async (pack: string | null = null) =>
    (
      await asOwner<{ id: string }>(
        "insert into brain (kind, slug, name, pack) values ('company', $1, 'Örnek Şirket', $2) returning id::text",
        [unique("ornek-types"), pack],
      )
    )[0]?.id ?? "";

  const newThing = async (brain: string, name: string, kind = "project", section = "D") =>
    (
      await asOwner<{ id: string }>(
        "insert into thing (brain_id, kind, name, section_code) values ($1, $2, $3, $4) returning id::text",
        [brain, kind, name, section],
        true,
      )
    )[0]?.id ?? "";

  /** What the Reader writes for a thing with no type: its row in group_hint. */
  async function hint(
    brain: string,
    taskId: string,
    thing: string,
    label = "Fon",
    plural = "Fonlar",
  ) {
    await asOwner(
      `insert into group_hint (brain_id, thing_id, label, label_key, plural, task_id)
       values ($1, $2, $3, $4, $5, $6)
       on conflict (brain_id, thing_id) do update set label = excluded.label, label_key = excluded.label_key`,
      [brain, thing, label, hintKeyOf(label), plural, taskId],
      true,
    );
  }

  async function matcherRun(brain: string, dryRun = false, groupProposals = true) {
    const task = (
      await asOwner<{ id: string }>(
        `insert into task (brain_id, worker, kind, trigger, budget_usd, dry_run, state)
         values ($1, 'matcher', 'match', 'hand', 0, $2, 'queued') returning id::text`,
        [brain, dryRun],
      )
    )[0]?.id as string;
    const done = await tick(
      {
        data,
        provider: new FakeModel(),
        clock,
        log: () => {},
        handlers: { matcher: matcherHandler(data, new Set()) },
        search: { ...PLAIN_SEARCH, groupProposals },
        settleMs: 100,
      },
      task,
    );
    expect(done).toMatchObject({ kind: "ran", state: "done" });
    return task;
  }

  const proposals = (brain: string) =>
    asOwner<{ key: string; state: string; examples: string[]; area: string; base: string }>(
      "select key, state, examples::text[] as examples, area, base from brain_type where brain_id = $1",
      [brain],
      true,
    );
  const items = (brain: string) =>
    asOwner<{ title: string; payload: { brain_type_key: string } }>(
      "select title, payload from queue_item where brain_id = $1 and kind = 'proposal' and state = 'open'",
      [brain],
    );

  describe("the type list", () => {
    it("is the Brain's own approved types, then its pack, then core, each key once", async () => {
      const brain = await newBrain("ulasim");
      const person = (await asOwner<{ id: string }>("select id::text from person limit 1"))[0]?.id;
      await asOwner(
        `insert into brain_type (brain_id, key, label, plural, area, base, state, approved_by)
         values ($1, 'fon', 'Fon', 'Fonlar', 'Y', 'money', 'approved', $2),
                ($1, 'bekleyen_tip', 'Bekleyen', 'Bekleyenler', 'D', 'topic', 'proposed', null)`,
        [brain, person ?? null],
        true,
      ).catch(async () => {
        // no person in this database: make the one the approved row needs
        const p = await asOwner<{ id: string }>(
          "insert into person (email, name, role) values ($1, 'Örnek Kişi', 'founder') returning id::text",
          [`${unique("ornek")}@example.com`],
        );
        await asOwner(
          `insert into brain_type (brain_id, key, label, plural, area, base, state, approved_by)
           values ($1, 'fon', 'Fon', 'Fonlar', 'Y', 'money', 'approved', $2),
                  ($1, 'bekleyen_tip', 'Bekleyen', 'Bekleyenler', 'D', 'topic', 'proposed', null)`,
          [brain, p[0]?.id],
          true,
        );
      });
      const keys = (await data.allowedTypes(brain)).map((t) => `${t.source}:${t.key}`);
      expect(keys[0]).toBe("own:fon");
      expect(keys).toContain("pack:hat");
      expect(keys).toContain("core:proje");
      expect(keys.some((k) => k.endsWith("bekleyen_tip"))).toBe(false);
      const only = keys.map((k) => k.split(":")[1]);
      expect(new Set(only).size).toBe(only.length);
    });

    it("has no pack types for a Brain with no pack", async () => {
      const brain = await newBrain();
      const keys = (await data.allowedTypes(brain)).map((t) => t.source);
      expect(keys.every((s) => s === "core")).toBe(true);
      expect(keys.length).toBeGreaterThan(0);
    });
  });

  describe("the trigger", () => {
    it("sets area and kind from the type, and a person type is a role at level 3", async () => {
      const brain = await newBrain();
      const rows = await asOwner<{ kind: string; section_code: string; sensitivity: number }>(
        `insert into thing (brain_id, kind, name, section_code, type_key)
         values ($1, 'company', 'Örnek Ayşe', 'B', 'kisi') returning kind, section_code, sensitivity`,
        [brain],
        true,
      );
      expect(rows[0]).toEqual({ kind: "role", section_code: "P", sensitivity: 3 });
    });
  });

  describe("the proposal of a group", () => {
    it("is written once for three things, with their examples, and never again", async () => {
      const brain = await newBrain();
      const first = await matcherRun(brain);
      const ids = [
        await newThing(brain, "Örnek Fon A"),
        await newThing(brain, "Örnek Fon B"),
        await newThing(brain, "Örnek Fon C"),
        await newThing(brain, "Örnek Fon D"),
      ];
      for (const id of ids) await hint(brain, first, id);
      const second = await matcherRun(brain);
      expect(await proposals(brain)).toMatchObject([
        { state: "proposed", area: "D", base: "project" },
      ]);
      const [row] = await proposals(brain);
      expect(row?.key).toMatch(/^g_[0-9a-f]{10}$/);
      expect(row?.examples.length).toBe(3);
      expect(row?.examples.every((e) => ids.includes(e))).toBe(true);
      const open = await items(brain);
      expect(open).toHaveLength(1);
      // No word of the Brain stands in the queue: a fixed title, and ids only
      expect(open[0]?.title).toBe("Yeni grup önerisi");
      expect(Object.keys(open[0]?.payload ?? {}).sort()).toEqual(["brain_type_key"]);
      expect(open[0]?.payload.brain_type_key).toBe(row?.key);
      expect(JSON.stringify(open[0])).not.toContain("Fon");
      // a second run, with the same hints, writes nothing new
      await matcherRun(brain);
      expect(await proposals(brain)).toHaveLength(1);
      expect(await items(brain)).toHaveLength(1);
      expect(second).not.toBe(first);
    }, 15_000);

    it("keeps a word of the Brain out of every queue item and run step, whatever the label", async () => {
      const brain = await newBrain();
      const t = await matcherRun(brain);
      for (const n of ["A", "B", "C"])
        await hint(
          brain,
          t,
          await newThing(brain, `Örnek Varlık ${n}`),
          "Örnekkelime",
          "Örnekkelimeler",
        );
      const second = await matcherRun(brain);
      expect(await proposals(brain)).toHaveLength(1);
      const words = await asOwner<{ n: string }>(
        `select (select count(*) from queue_item where payload::text ilike '%rnekkelime%' or title ilike '%rnekkelime%')
              + (select count(*) from run_step where task_id in ($1, $2)
                  and (coalesce(message::text, '') || coalesce(error, '') || coalesce(target, '')) ilike '%rnekkelime%') as n`,
        [t, second],
      );
      expect(Number(words[0]?.n)).toBe(0);
    });

    it("is written once when two Matchers propose at once (review L1, finding 1)", async () => {
      const brain = await newBrain();
      const task = await matcherRun(brain);
      for (const name of ["Örnek Fon A", "Örnek Fon B", "Örnek Fon C"]) {
        await hint(brain, task, await newThing(brain, name));
      }
      const by = { taskId: task, worker: "matcher" };
      let made!: () => void;
      const firstMade = new Promise<void>((r) => {
        made = r;
      });
      let open!: () => void;
      const letGo = new Promise<void>((r) => {
        open = r;
      });
      // The first proposes and keeps its transaction open while the second starts.
      const first = work(pool, async (tx) => {
        const got = await proposeGroups(tx, brain, by);
        made();
        await letGo;
        return got;
      });
      await firstMade;
      const second = work(pool, (tx) => proposeGroups(tx, brain, by));
      await new Promise((r) => setTimeout(r, 300));
      open();
      const [a, b] = await Promise.all([first, second]);
      expect(a).toHaveLength(1);
      expect(b).toHaveLength(0);
      expect(await proposals(brain)).toHaveLength(1);
      expect(await items(brain)).toHaveLength(1);
    }, 15_000);

    it("needs three things, and not a thing that has a type or was merged away", async () => {
      const brain = await newBrain();
      const t = await matcherRun(brain);
      const a = await newThing(brain, "Örnek Hat A");
      const b = await newThing(brain, "Örnek Hat B");
      const c = await newThing(brain, "Örnek Hat C");
      for (const id of [a, b, c]) await hint(brain, t, id, "Makine", "Makineler");
      await asOwner("update thing set type_key = 'sistem' where id = $1", [c], true);
      await matcherRun(brain);
      expect(await proposals(brain)).toEqual([]);
    });

    it("is not made for a group name that core already holds, and not in a dry run", async () => {
      const brain = await newBrain();
      const t = await matcherRun(brain);
      for (const n of ["A", "B", "C"])
        await hint(brain, t, await newThing(brain, `Örnek ${n}`), "Proje", "Projeler");
      await matcherRun(brain);
      expect(await proposals(brain)).toEqual([]);
      const other = await newBrain();
      const t2 = await matcherRun(other);
      for (const n of ["A", "B", "C"])
        await hint(other, t2, await newThing(other, `Örnek ${n}`), "Fon", "Fonlar");
      await matcherRun(other, true);
      expect(await proposals(other)).toEqual([]);
    });

    it("is not made again for a group a person turned down", async () => {
      const brain = await newBrain();
      const t = await matcherRun(brain);
      for (const n of ["A", "B", "C"])
        await hint(brain, t, await newThing(brain, `Örnek ${n}`), "Fon", "Fonlar");
      await asOwner(
        "insert into brain_type (brain_id, key, label, plural, area, base, state) values ($1, 'fon', 'Fon', 'Fonlar', 'Y', 'money', 'retired')",
        [brain],
        true,
      );
      await matcherRun(brain);
      expect(await items(brain)).toEqual([]);
    });

    it("proposes nothing while the switch is off", async () => {
      const brain = await newBrain();
      const t = await matcherRun(brain);
      for (const n of ["A", "B", "C"])
        await hint(brain, t, await newThing(brain, `Örnek ${n}`), "Fon", "Fonlar");
      await matcherRun(brain, false, false);
      expect(await proposals(brain)).toEqual([]);
      expect(await items(brain)).toEqual([]);
    });

    it("is not made for a key that any pack holds, whichever pack the Brain has", async () => {
      const brain = await newBrain("ulasim"); // "makine" is a key of the pack "uretim"
      const t = await matcherRun(brain);
      for (const n of ["A", "B", "C"])
        await hint(brain, t, await newThing(brain, `Örnek ${n}`), "Makine", "Makineler");
      await matcherRun(brain);
      expect(await proposals(brain)).toEqual([]);
    });

    it("is not made for a Brain that is not a company's", async () => {
      // The things are written while the Brain is a company's, then it is turned into a sector's by the owner.
      const sector = await newBrain();
      const t = await matcherRun(sector);
      for (const n of ["A", "B", "C"])
        await hint(sector, t, await newThing(sector, `Örnek ${n}`), "Fon", "Fonlar");
      await asOwner("update brain set kind = 'sector' where id = $1", [sector]);
      await matcherRun(sector);
      expect(await proposals(sector)).toEqual([]);
      await asOwner("update brain set kind = 'company' where id = $1", [sector]);
      await matcherRun(sector);
      expect(await proposals(sector)).toHaveLength(1); // the same hints do make one in a company's Brain
    });

    it("round trips a two-word label: the hint holds dashes, the proposal is one, a held key blocks it", async () => {
      const brain = await newBrain();
      const t = await matcherRun(brain);
      const ids = [
        await newThing(brain, "Örnek A"),
        await newThing(brain, "Örnek B"),
        await newThing(brain, "Örnek C"),
      ];
      // two spellings of one key fall in one group
      await hint(brain, t, ids[0] as string, "Örnek Fon Türü", "Örnek Fon Türleri");
      await hint(brain, t, ids[1] as string, "ÖRNEK  FON TÜRÜ", "Örnek Fon Türleri");
      await hint(brain, t, ids[2] as string, "Örnek Fon Türü", "Örnek Fon Türleri");
      const keys = await asOwner<{ label_key: string }>(
        "select distinct label_key from group_hint where brain_id = $1",
        [brain],
        true,
      );
      expect(keys).toEqual([{ label_key: "ornek-fon-turu" }]);
      // a thing_type key with underscores blocks it
      await asOwner(
        "insert into thing_type (pack, key, label, plural, area, base) values ('core', 'ornek_fon_turu', 'Örnek', 'Örnekler', 'Y', 'money')",
        [],
        true,
      );
      await matcherRun(brain);
      expect(await proposals(brain)).toEqual([]);
      await asOwner("delete from thing_type where key = 'ornek_fon_turu'", [], true);
      // a held two-word label of this Brain blocks it too
      await asOwner(
        "insert into brain_type (brain_id, key, label, plural, area, base, state) values ($1, 'g_0000000001', 'Örnek Fon Türü', 'x', 'Y', 'money', 'retired')",
        [brain],
        true,
      );
      await matcherRun(brain);
      expect(await proposals(brain)).toHaveLength(1);
      expect((await proposals(brain))[0]?.state).toBe("retired");
      await asOwner("delete from brain_type where brain_id = $1", [brain], true);
      await matcherRun(brain);
      const made = await proposals(brain);
      expect(made).toHaveLength(1);
      expect(made[0]?.state).toBe("proposed");
    });

    it("does not let 50 held groups starve a new one", async () => {
      const brain = await newBrain();
      const t = await matcherRun(brain);
      // 52 groups of three, all held (turned down): they rank newest
      await asOwner(
        `insert into brain_type (brain_id, key, label, plural, area, base, state)
         select $1, 'g_' || lpad(g::text, 10, '0'), 'Örnek Tür ' || g, 'Örnek Tür ' || g, 'Y', 'money', 'retired'
           from generate_series(0, 51) g`,
        [brain],
        true,
      );
      await asOwner(
        `with th as (
           insert into thing (brain_id, kind, name, section_code)
           select $1, 'project', 'Örnek ' || g || ' ' || n, 'D'
             from generate_series(0, 51) g, generate_series(0, 2) n
           returning id, name)
         insert into group_hint (brain_id, thing_id, label, label_key, plural, task_id)
         select $1, th.id, 'Örnek Tür ' || split_part(th.name, ' ', 2),
                'ornek-tur-' || split_part(th.name, ' ', 2), 'x', $2 from th`,
        [brain, t],
        true,
      );
      // one new group, older than all of them
      for (let n = 0; n < 3; n++) {
        const id = await newThing(brain, `Örnek Yeni ${n}`);
        await hint(brain, t, id, "Örnek Yeni Grup", "Örnek Yeni Gruplar");
        await asOwner(
          "update group_hint set created_at = now() - interval '1 day' where thing_id = $1",
          [id],
          true,
        );
      }
      await matcherRun(brain);
      const made = (await proposals(brain)).filter((p) => p.state === "proposed");
      expect(made).toHaveLength(1);
    }, 30_000);

    it("keeps one Brain's hints and types out of another's", async () => {
      const a = await newBrain();
      const b = await newBrain();
      const ta = await matcherRun(a);
      for (const n of ["A", "B", "C"])
        await hint(a, ta, await newThing(a, `Örnek ${n}`), "Fon", "Fonlar");
      await matcherRun(b);
      await matcherRun(a);
      expect(await proposals(b)).toEqual([]);
      expect(await proposals(a)).toHaveLength(1);
      // Brain B reads none of Brain A's types: the seal, with B named
      const seen = await pool.connect();
      try {
        await seen.query("begin");
        await seen.query("set local role hq_app");
        await seen.query("select set_config('hq.brain', $1, true)", [b]);
        const rows = await seen.query("select key from brain_type");
        expect(rows.rows).toEqual([]);
        await seen.query("rollback");
      } finally {
        seen.release();
      }
      // and B's allowed list holds no key of A's
      expect((await data.allowedTypes(b)).some((t) => t.source === "own")).toBe(false);
    });
  });

  describe("a merge", () => {
    it("copies no type: undo must be exact, so the thing that stays keeps its own", async () => {
      const brain = await newBrain();
      const stays = await newThing(brain, "Örnek Teklif Ltd.", "company", "B");
      const goes = await newThing(brain, "Örnek Teklif Limited", "company", "B");
      await asOwner("update thing set type_key = 'kurum' where id = $1", [goes], true);
      const task = (
        await asOwner<{ id: string }>(
          `insert into task (brain_id, worker, kind, trigger, budget_usd, state)
           values ($1, 'matcher', 'match', 'hand', 0, 'queued') returning id::text`,
          [brain],
        )
      )[0]?.id as string;
      // the Matcher's own write, with a merge decided by hand
      await tick(
        {
          data,
          provider: new FakeModel(),
          clock,
          log: () => {},
          handlers: {
            matcher: async (t) => {
              await data.matchBrain(
                brain,
                { taskId: t.id, worker: t.worker, attempts: t.attempts },
                new Set(),
                () => [
                  {
                    kind: "merge",
                    survivor: stays,
                    merged: goes,
                    evidence: [],
                    why: "Örnek",
                    upgrades: null,
                  },
                ],
                () => [],
              );
              return { handover: "merged" };
            },
          },
          settleMs: 100,
        },
        task,
      );
      const row = await asOwner<{ type_key: string; kind: string }>(
        "select type_key, kind from thing where id = $1",
        [stays],
        true,
      );
      expect(row[0]).toEqual({ type_key: null, kind: "company" });
    });
  });

  describe("the seed", () => {
    it("refuses a core key that a Brain's own type already uses, and changes nothing", async () => {
      const brain = await newBrain();
      await asOwner(
        "insert into brain_type (brain_id, key, label, plural, area, base) values ($1, 'ornek_cakisma', 'Çakışma', 'Çakışmalar', 'D', 'topic')",
        [brain],
        true,
      );
      const dir = mkdtempSync(join(tmpdir(), "ornek-config-"));
      cpSync(join(import.meta.dirname, "..", "..", "..", "..", "config"), dir, { recursive: true });
      appendFileSync(
        join(dir, "types", "core.yaml"),
        "  - key: ornek_cakisma\n    label: Çakışma\n    plural: Çakışmalar\n    area: D\n    base: topic\n",
      );
      await expect(seed(process.env.DATABASE_URL ?? "", { configDir: dir })).rejects.toThrow(
        /own type/i,
      );
      const left = await asOwner("select 1 from thing_type where key = 'ornek_cakisma'");
      expect(left).toEqual([]);
    });
  });
});
