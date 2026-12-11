// Numbers and names that live twice: once in the database's row rules and triggers, once in
// values.ts for the code. The drift test sees tables, columns and checks, not rules. This test
// reads the rules themselves. Needs a migrated database in DATABASE_URL, like the drift test.

import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  CLAIM_TRUST_SHAREABLE,
  RECORD_SERVICE_EVENTS,
  RECORD_SERVICE_WORKERS,
  SHARE_LINK_MAX_SENSITIVITY,
  THING_KINDS_PERSON,
} from "../../src/index.js";

const url = process.env.DATABASE_URL;
if (!url) {
  throw new Error("This test needs DATABASE_URL. Run it through: pnpm check");
}

type Rule = {
  tablename: string;
  policyname: string;
  roles: string;
  qual: string | null;
  with_check: string | null;
};

const client = new pg.Client({ connectionString: url });
let rules: Rule[] = [];

beforeAll(async () => {
  await client.connect();
  rules = (
    await client.query<Rule>(
      `select tablename, policyname, roles::text as roles, qual, with_check
         from pg_policies where schemaname = 'public'`,
    )
  ).rows;
});

afterAll(async () => {
  await client.end();
});

const quoted = (text: string) => [...text.matchAll(/'(\w+)'::text/g)].map((m) => m[1]).sort();

describe("what the row rules say, against values.ts", () => {
  it("a share link stops at SHARE_LINK_MAX_SENSITIVITY, in every table it reads", () => {
    const share = rules.filter((r) => r.roles === "{hq_share}" && r.qual?.includes("sensitivity"));
    expect(share.map((r) => r.tablename).sort()).toEqual(["claim", "passage", "record", "thing"]);
    for (const rule of share) {
      const caps = [...(rule.qual ?? "").matchAll(/sensitivity <= (\d+)/g)].map((m) =>
        Number(m[1]),
      );
      expect(caps, rule.policyname).toEqual([SHARE_LINK_MAX_SENSITIVITY]);
    }
  });

  it("a share link reads only claims whose trust is in CLAIM_TRUST_SHAREABLE", () => {
    const rule = rules.find((r) => r.policyname === "claim_share");
    const part = /trust = ANY \(ARRAY\[([^\]]*)\]\)/.exec(rule?.qual ?? "")?.[1] ?? "";
    expect(quoted(part)).toEqual([...CLAIM_TRUST_SHAREABLE].sort());
  });

  it("the six tables of 0006 have the four rules of the seal, and none for the record service or a share link", async () => {
    const owner = String((await client.query("select current_user as u")).rows[0]?.u);
    const engine = [
      "answer",
      "answer_fact",
      "exam_mark",
      "exam_question",
      "exam_run",
      "thing_match",
    ];
    for (const table of engine) {
      const names = rules
        .filter((r) => r.tablename === table)
        .map((r) => `${r.policyname} ${r.roles}`);
      expect(names.sort(), table).toEqual([
        `${table}_app {hq_app}`,
        `${table}_maint {hq_maint}`,
        `${table}_maint_erase {hq_maint}`,
        `${table}_member_wall {hq_app}`, // 0052: a customer's session reads and writes only its own Brain
        `${table}_owner {${owner}}`,
      ]);
    }
  });

  it("record_seen (0012) is sealed like a knowledge table, the access service only reads it, and no role may write it", async () => {
    const owner = String((await client.query("select current_user as u")).rows[0]?.u);
    const names = rules
      .filter((r) => r.tablename === "record_seen")
      .map((r) => `${r.policyname} ${r.roles}`);
    expect(names.sort()).toEqual([
      "record_seen_app {hq_app}",
      "record_seen_maint {hq_maint}",
      "record_seen_maint_erase {hq_maint}",
      "record_seen_member_wall {hq_app}", // 0052
      `record_seen_owner {${owner}}`,
    ]);
    const kinds = (
      await client.query<{ policyname: string; cmd: string }>(
        "select policyname, cmd from pg_policies where tablename = 'record_seen' order by policyname",
      )
    ).rows.map((r) => `${r.policyname} ${r.cmd}`);
    expect(kinds).toEqual([
      "record_seen_app SELECT",
      "record_seen_maint SELECT",
      "record_seen_maint_erase DELETE",
      "record_seen_member_wall ALL",
      "record_seen_owner ALL",
    ]);
    const grants = (
      await client.query<{ grantee: string; privilege_type: string }>(
        `select grantee, privilege_type from information_schema.role_table_grants
          where table_name = 'record_seen' and grantee <> $1 order by 1, 2`,
        [owner],
      )
    ).rows.map((r) => `${r.grantee} ${r.privilege_type}`);
    expect(grants).toEqual(["hq_app SELECT", "hq_maint DELETE", "hq_maint SELECT"]);
    const forced = await client.query(
      "select relrowsecurity, relforcerowsecurity from pg_class where relname = 'record_seen'",
    );
    expect(forced.rows[0]).toEqual({ relrowsecurity: true, relforcerowsecurity: true });
  });

  it("the four tables of 0013 and the two of 0043 have the four rules of the seal; the access service only reads and adds", async () => {
    const owner = String((await client.query("select current_user as u")).rows[0]?.u);
    for (const table of [
      "ask_back_choice",
      "conversation",
      "mark",
      "mark_undo",
      "claim_act",
      "claim_act_undo",
    ]) {
      const names = rules
        .filter((r) => r.tablename === table)
        .map((r) => `${r.policyname} ${r.roles}`);
      expect(names.sort(), table).toEqual([
        `${table}_app {hq_app}`,
        `${table}_maint {hq_maint}`,
        `${table}_maint_erase {hq_maint}`,
        `${table}_member_wall {hq_app}`, // 0052: a customer's session reads and writes only its own Brain
        `${table}_owner {${owner}}`,
      ]);
      const grants = (
        await client.query<{ grantee: string; privilege_type: string }>(
          `select grantee, privilege_type from information_schema.role_table_grants
            where table_name = $1 and grantee <> $2 order by 1, 2`,
          [table, owner],
        )
      ).rows.map((r) => `${r.grantee} ${r.privilege_type}`);
      expect(grants, table).toEqual([
        "hq_app INSERT",
        "hq_app SELECT",
        "hq_maint DELETE",
        "hq_maint SELECT",
      ]);
      const forced = await client.query(
        "select relrowsecurity, relforcerowsecurity from pg_class where relname = $1",
        [table],
      );
      expect(forced.rows[0], table).toEqual({ relrowsecurity: true, relforcerowsecurity: true });
    }
  });

  it("the record service's rules name RECORD_SERVICE_WORKERS and no other worker", () => {
    const ingest = rules.filter(
      (r) =>
        r.roles === "{hq_ingest}" &&
        ["task", "run_step", "worker_beat", "worker_card", "worker_switch"].includes(r.tablename),
    );
    expect(ingest.map((r) => r.policyname).sort()).toEqual([
      "run_step_ingest",
      "run_step_ingest_read",
      "task_ingest",
      "task_ingest_follow_up",
      "task_ingest_lease",
      "task_ingest_part",
      "worker_beat_ingest",
      "worker_card_ingest",
      "worker_switch_ingest",
    ]);
    const wanted = [...RECORD_SERVICE_WORKERS].sort();
    // A rule limits the workers with "worker = ANY (ARRAY['parser'::text, ...])", or
    // "t.worker = ..." for the task a step belongs to. Every such list must be the two workers.
    const workerLists = (text: string) =>
      [...text.matchAll(/worker = ANY \(ARRAY\[([^\]]*)\]\)/g)].map((m) => quoted(m[1] ?? ""));
    for (const rule of ingest.filter(
      (r) => r.policyname !== "task_ingest_follow_up" && r.policyname !== "task_ingest_part",
    )) {
      for (const text of [rule.qual, rule.with_check]) {
        if (!text) continue;
        expect(workerLists(text).length, rule.policyname).toBeGreaterThan(0);
        for (const list of workerLists(text)) expect(list, rule.policyname).toEqual(wanted);
      }
    }
  });

  it("a follow-up task from the record service is a waiting intake task with no money, started on RECORD_SERVICE_EVENTS", async () => {
    const rule = rules.find((r) => r.policyname === "task_ingest_follow_up");
    const check = rule?.with_check ?? "";
    for (const part of [
      "(brain_id = ( SELECT current_brain() AS current_brain))",
      "follow_up_allowed(parent_id, worker)",
      "(worker <> ALL (ARRAY['parser'::text, 'fetcher'::text]))",
      "(kind = 'intake'::text)",
      "(dedupe IS NULL)",
      "(budget_usd = (0)::numeric)",
      "(spent_usd = (0)::numeric)",
      "(held_usd = (0)::numeric)",
      "(state = 'waiting'::text)",
    ]) {
      expect(check).toContain(part);
    }
    const body = await client.query<{ prosrc: string }>(
      "select prosrc from pg_proc where proname = 'follow_up_allowed' and pronamespace = 'public'::regnamespace",
    );
    const source = body.rows[0]?.prosrc ?? "";
    // Never for the record service's own workers: it could queue and take their tasks itself.
    const own = /of_worker not in \(([^)]*)\)/.exec(source)?.[1] ?? "";
    expect([...own.matchAll(/'([\w.]+)'/g)].map((m) => m[1]).sort()).toEqual(
      [...RECORD_SERVICE_WORKERS].sort(),
    );
    const parents = /p\.worker in \(([^)]*)\)/.exec(source)?.[1] ?? "";
    expect([...parents.matchAll(/'([\w.]+)'/g)].map((m) => m[1]).sort()).toEqual(
      [...RECORD_SERVICE_WORKERS].sort(),
    );
    const events = /\?\| array\[([^\]]*)\]/.exec(source)?.[1] ?? "";
    expect([...events.matchAll(/'([\w.]+)'/g)].map((m) => m[1]).sort()).toEqual(
      [...RECORD_SERVICE_EVENTS].sort(),
    );
  });

  it("a page-range task from the record service is a queued parser task for one part of one file, with no money (0022)", () => {
    const check = rules.find((r) => r.policyname === "task_ingest_part")?.with_check ?? "";
    for (const part of [
      "(brain_id = ( SELECT current_brain() AS current_brain))",
      "(worker = 'parser'::text)",
      "(kind = 'intake'::text)",
      "(trigger = 'ask'::text)",
      "(state = 'queued'::text)",
      "(((input - 'record_id'::text) - 'part'::text) = '{}'::jsonb)",
      "(parent_id IS NOT NULL)",
      "(dedupe IS NULL)",
      "(budget_usd = (0)::numeric)",
      "(spent_usd = (0)::numeric)",
      "(held_usd = (0)::numeric)",
      "(asked_by IS NULL)",
      "(NOT dry_run)",
      "(attempts = 0)",
      "(lease_until IS NULL)",
      "(handover IS NULL)",
      "record_part rp",
    ]) {
      expect(check, part).toContain(part);
    }
    // Only the parser reads a range: no other worker is named.
    expect(check).not.toContain("fetcher");
  });

  it("the kinds of thing that are a person are THING_KINDS_PERSON", async () => {
    const body = await client.query<{ prosrc: string }>(
      "select prosrc from pg_proc where proname = 'thing_level' and pronamespace = 'public'::regnamespace",
    );
    const kinds = [...(body.rows[0]?.prosrc ?? "").matchAll(/new\.kind = '(\w+)'/g)].map(
      (m) => m[1],
    );
    expect(kinds).toEqual([...THING_KINDS_PERSON]);
  });
});
