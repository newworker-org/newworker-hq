// Board W1 (esad's tap of 14 Dec 2026, 2:26 PM): the wipe to day 0, scripts/lib/wipe.ts, against a real database of its
// own (OWN_DATABASE: it deletes every Brain). Two Brains, one a copy of the other; a task waiting on a card that names
// it (a loop of keys); a frozen report's link; a share link and its opens; a house card with no Brain; a Brain's own
// link word beside the shared ones. After the wipe nothing of any Brain is left, and the person, the worker cards and
// the settings are as they were. Örnek data only.

import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { seed } from "../../../../scripts/lib/seed.js";
import { keptCounts, wipe, wipeCounts, wipePlan } from "../../../../scripts/lib/wipe.js";
import { OWNER_URL } from "./support.js";

const A = "00000000-0000-0000-0000-0000000000a1";
const COPY = "00000000-0000-0000-0000-0000000000a2";
const TASK = "00000000-0000-0000-0000-0000000000b1";
const CARD = "00000000-0000-0000-0000-0000000000c1";
const FACT = "00000000-0000-0000-0000-0000000000d1";
const REPORT = "00000000-0000-0000-0000-0000000000e1";
const LINK = "00000000-0000-0000-0000-0000000000f1";

// No values from outside: fixed ids and Örnek words only.
const FIXTURE = `
insert into person (email, name) values ('ornek-wipe@example.com', 'Örnek Kişi');
insert into brain (id, kind, slug, name, state) values ('${A}', 'company', 'ornek-wipe-a', 'Örnek A', 'target');
insert into brain (id, kind, slug, name, state, copy_of, copy_ends_on)
  values ('${COPY}', 'company', 'ornek-wipe-kopya', 'Örnek A kopya', 'target', '${A}', current_date + 7);
insert into task (id, brain_id, worker, kind, trigger, root_id) values ('${TASK}', '${A}', 'parser', 'intake', 'event', '${TASK}');
insert into run_step (task_id, n, brain_id, worker, kind, verb, cost_usd)
  values ('${TASK}', 1, '${A}', 'parser', 'model', 'read', 0.25);
insert into queue_item (id, brain_id, kind, title, task_id) values ('${CARD}', '${A}', 'approve', 'Örnek kart', '${TASK}');
update task set state = 'person', wait_reason = 'approve', wait_since = now(), wait_until = now() + interval '1 day',
                wait_item = '${CARD}' where id = '${TASK}';
insert into queue_item (kind, title) values ('spend', 'Örnek ev kartı');
insert into claim (id, brain_id, kind, section_code, short, body, origin, state)
  values ('${FACT}', '${A}', 'fact', 'B', 'Örnek kısa', 'Örnek cümle.', 'hand', 'live');
insert into report (id, brain_id, scope, scope_key, edition, body, sensitivity, written_by)
  values ('${REPORT}', '${A}', 'brain', '', 1, '{}', 1, 'writer');
insert into report_claim (report_id, brain_id, claim_id, used) values ('${REPORT}', '${A}', '${FACT}', true);
update report set frozen = true where id = '${REPORT}';
insert into share_link (id, brain_id, token_sha256, sections, expires_at)
  values ('${LINK}', '${A}', repeat('a', 64), '{B}', now() + interval '7 days');
insert into share_open (link_id, section_code, seconds) values ('${LINK}', 'B', 5);
insert into relation_kind (brain_id, key, label, words) values ('${A}', 'ornek_bag', 'örnek bağ', '{ornek}');
`;

const client = new pg.Client({ connectionString: OWNER_URL });
afterAll(async () => {
  await client.end();
});

async function count(sql: string): Promise<number> {
  await client.query("begin");
  try {
    await client.query("select set_config('hq.all_brains', 'on', true)");
    const r = await client.query<{ n: string }>(sql);
    return Number(r.rows[0]?.n ?? 0);
  } finally {
    await client.query("rollback");
  }
}

describe("the wipe to day 0", () => {
  it("plans every table with a Brain, the rows that point at them, the counts last and the Brains at the end", async () => {
    await client.connect();
    const plan = await wipePlan(client);
    const names = plan.map((e) => e.table);
    for (const t of [
      "claim",
      "record",
      "task",
      "run_step",
      "queue_item",
      "report",
      "share_link",
      "member",
      "history_line",
    ])
      expect(names).toContain(t);
    expect(plan.find((e) => e.table === "share_open")).toMatchObject({
      how: "points",
      columns: ["link_id"],
    });
    expect(plan.find((e) => e.table === "model_batch")).toMatchObject({
      how: "points",
      columns: ["task_id"],
    });
    expect(plan.find((e) => e.table === "relation_kind")).toMatchObject({ how: "brained" });
    for (const kept of [
      "person",
      "session",
      "worker_card",
      "section",
      "question",
      "model_route",
      "budget",
      "spend_kept",
    ])
      expect(names).not.toContain(kept);
    expect(names.slice(-3)).toEqual(["tally_delta", "tally", "brain"]);
    // A card names its task, so the card goes first.
    expect(names.indexOf("queue_item")).toBeLessThan(names.indexOf("task"));
  });

  it("deletes every Brain and what hangs on it, and keeps people, cards and settings", async () => {
    await client.query("begin");
    await client.query("select set_config('hq.all_brains', 'on', true)");
    await client.query(FIXTURE);
    await client.query("commit");

    const keptBefore = await (async () => {
      await client.query("begin");
      await client.query("select set_config('hq.all_brains', 'on', true)");
      const k = await keptCounts(client);
      await client.query("rollback");
      return k;
    })();
    const spentBefore = await count("select coalesce(sum(cost_usd), 0)::text as n from spend_kept");

    const said: string[] = [];
    const gone = await wipe(client, (l) => said.push(l));
    expect(gone.get("brain")).toBeGreaterThanOrEqual(3); // ours (seeded), A and its copy
    expect(gone.get("share_open")).toBe(1);
    expect(gone.get("relation_kind")).toBe(1);
    expect(said.join("\n")).not.toMatch(/Örnek|ornek/);

    await client.query("begin");
    await client.query("select set_config('hq.all_brains', 'on', true)");
    const left = await wipeCounts(client, await wipePlan(client));
    const keptAfter = await keptCounts(client);
    await client.query("rollback");
    expect([...left].filter(([, n]) => n > 0)).toEqual([]);
    // The house card went too: day 0.
    expect(await count("select count(*)::text as n from queue_item")).toBe(0);
    // Nothing that stays moved, but the money of the deleted steps, which stays in its month.
    for (const [t, n] of keptBefore) if (t !== "spend_kept") expect(keptAfter.get(t)).toBe(n);
    expect(await count("select coalesce(sum(cost_usd), 0)::text as n from spend_kept")).toBe(
      spentBefore + 0.25,
    );

    // The seed makes our own Brain again, empty.
    await seed(OWNER_URL);
    expect(await count("select count(*)::text as n from brain where kind = 'own'")).toBe(1);
    expect(await count("select count(*)::text as n from brain where kind <> 'own'")).toBe(0);
  });

  it("is safe to run again on an empty app", async () => {
    await wipe(client, () => undefined);
    expect(await count("select count(*)::text as n from brain")).toBe(0);
    await seed(OWNER_URL);
  });
});
