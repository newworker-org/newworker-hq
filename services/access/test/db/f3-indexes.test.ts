// The three indexes of 0079 (F3.8) are the ones the reads take. One transaction as the owner, rolled back at the end:
// a Brain of its own with 20,000 files in two drops, 50 share links with 400 opens each and 5,000 jobs with 20,000
// queue items, then analyze, then the plan of each read as the app reads it (role hq_app, the Brain named). Made-up
// "Örnek" data. The statements are the shapes of the reads they stand for. The rows and their pg_statistic roll back;
// reltuples and relpages of the five tables stay as analyze left them, which only moves later plans' estimates a
// little.

import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { OWNER_URL, unique } from "./support.js";

let client: pg.Client;
let brainId = "";
let batchId = "";

beforeAll(async () => {
  client = new pg.Client({ connectionString: OWNER_URL });
  await client.connect();
  await client.query("begin");
  await client.query("set local hq.all_brains = 'on'");
  brainId = (
    await client.query<{ id: string }>(
      "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Dizin A.Ş.') returning id::text",
      [unique("ornek-dizin")],
    )
  ).rows[0]?.id as string;
  const batches = await client.query<{ id: string }>(
    "insert into batch (id, brain_id) select gen_random_uuid(), $1 from generate_series(1, 2) returning id::text",
    [brainId],
  );
  batchId = batches.rows[0]?.id as string;
  const other = batches.rows[1]?.id as string;
  // One file in fifty skipped, one in a hundred of those a duplicate (the rest of the skipped have no reason).
  await client.query(
    `insert into record (brain_id, kind, origin, title, sensitivity, batch_id, state, meta)
     select $1, 'file', 'upload', 'Örnek dosya ' || g, 3, case when g % 2 = 0 then $2::uuid else $3::uuid end,
            case when g % 50 = 0 then 'skipped' else 'read' end,
            case when g % 100 = 0 then '{"reason": "duplicate"}'::jsonb else '{}'::jsonb end
       from generate_series(1, 20000) g`,
    [brainId, batchId, other],
  );
  await client.query(
    `insert into share_link (brain_id, token_sha256, sections, expires_at)
     select $1::uuid, md5($1::text || g), '{I}', now() + interval '5 days' from generate_series(1, 50) g`,
    [brainId],
  );
  await client.query(
    `insert into share_open (link_id, at)
     select l.id, now() - g * interval '1 minute' from share_link l, generate_series(1, 400) g where l.brain_id = $1`,
    [brainId],
  );
  await client.query(
    "insert into task (brain_id, worker, trigger) select $1, 'lead', 'hand' from generate_series(1, 5000)",
    [brainId],
  );
  // Four items a job, one of them its gate; nine in ten decided.
  await client.query(
    `insert into queue_item (brain_id, kind, title, task_id, state, payload)
     select $1, (array['approve', 'promise', 'spend', 'answer'])[k], 'Örnek', t.id,
            case when (k + hashtext(t.id::text)) % 10 = 0 then 'open' else 'done' end,
            case when k = 1 then '{"team_gate": true}'::jsonb else '{}'::jsonb end
       from task t, generate_series(1, 4) k where t.brain_id = $1`,
    [brainId],
  );
  await client.query("analyze record, share_link, share_open, task, queue_item");
  await client.query("set local role hq_app");
  await client.query("select set_config('hq.brain', $1, true)", [brainId]);
}, 30_000);

afterAll(async () => {
  await client.query("rollback");
  await client.end();
});

const plan = async (sql: string, values: unknown[]) =>
  (await client.query<{ "QUERY PLAN": string }>(`explain ${sql}`, values)).rows
    .map((r) => r["QUERY PLAN"])
    .join("\n");

describe("0079: the reads of F3 take their indexes", () => {
  it("a link's opens and its newest open (shareFacts, listLinks) read share_open_link", async () => {
    const shown = await plan(
      `select l.id, (select count(*) from share_open o where o.link_id = l.id),
              (select max(o.at) from share_open o where o.link_id = l.id)
         from share_link l where l.brain_id = $1
        order by l.created_at desc, l.id desc limit 1`,
      [brainId],
    );
    expect(shown).toContain("share_open_link");
    expect(shown).not.toMatch(/Seq Scan on share_open/);
    const lateral = await plan(
      `select l.id, coalesce(o.opens, 0), o.last_opened_at from share_link l
         left join lateral (select count(*) as opens, max(at) as last_opened_at
                              from share_open where link_id = l.id) o on true
        where l.brain_id = $1 order by l.created_at desc, l.id desc`,
      [brainId],
    );
    expect(lateral).toContain("share_open_link");
    expect(lateral).not.toMatch(/Seq Scan on share_open/);
  });

  it("0081 (F5.6): a link's page opens read share_open_page, and the Brain's last openings read share_open_link", async () => {
    const opens = await plan(
      `select l.id, coalesce(o.opens, 0), o.last_opened_at from share_link l
         left join lateral (select count(*) as opens, max(at) as last_opened_at
                              from share_open where link_id = l.id and part is null) o on true
        where l.brain_id = $1 order by l.created_at desc, l.id desc`,
      [brainId],
    );
    expect(opens).toContain("share_open_page");
    expect(opens).not.toMatch(/Seq Scan on share_open/);
    const last = await plan(
      `select o.at, l.id, l.made_for, o.part, o.seconds
         from share_link l join share_open o on o.link_id = l.id
        where l.brain_id = $1
        order by o.at desc, o.part nulls first limit 5`,
      [brainId],
    );
    expect(last).toMatch(/share_open_(link|page)/);
    expect(last).not.toMatch(/Seq Scan on share_open/);
  });

  it("a drop's duplicate count (GET batches/:id, dropCounts) reads record_batch_duplicate", async () => {
    const shown = await plan(
      `select count(*) from record
        where brain_id = $1 and batch_id = $2 and state = 'skipped'
          and meta ->> 'reason' = 'duplicate'`,
      [brainId, batchId],
    );
    expect(shown).toContain("record_batch_duplicate");
    expect(shown).not.toMatch(/Seq Scan on record/);
  });

  it("a Brain's gates of every state (team outputs) read queue_approve_brain", async () => {
    const shown = await plan(
      `select distinct on (qt.root_id) qt.root_id, q.state, q.decision
         from queue_item q join task qt on qt.id = q.task_id
        where q.brain_id = $1 and qt.brain_id = $1 and q.kind = 'approve'
          and (q.payload ? 'team_gate' or q.payload ? 'step_ask')
        order by qt.root_id, q.created_at desc, q.id desc`,
      [brainId],
    );
    expect(shown).toContain("queue_approve_brain");
    expect(shown).not.toMatch(/Seq Scan on queue_item/);
  });
});
