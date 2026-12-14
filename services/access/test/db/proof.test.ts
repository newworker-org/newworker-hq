// pnpm proof against a real database, signed in as hq_access. The read: right minutes and counts for one file with a
// few tasks, and no name in the lines. The run, up to the point of the model calls: file store as a folder, no key:
// the Brain is made, emptied through the Boşalt door, the three records and their parser tasks exist. It joins the
// own-database files because it opens a run, and a run is the whole database's.

import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { PROOF_SLUG, proofCommand } from "../../src/cli/proof.js";
import { createData } from "../../src/data/index.js";
import { folderStore, nodePool } from "../../src/platform/node.js";
import { ACCESS_URL, asOwner, closeOwner, unique } from "./support.js";

const pool = nodePool(ACCESS_URL, () => {});
const data = createData(pool);
afterAll(async () => {
  await pool.end();
  await closeOwner();
});

describe("proof read", () => {
  it("gives minutes and counts for one file, and prints no name", async () => {
    const name = "Örnek Gizli Şirket";
    const brain = (
      await asOwner<{ id: string }>(
        "insert into brain (kind, slug, name) values ('company', $1, $2) returning id::text",
        [unique("ornek-proof"), name],
      )
    )[0]?.id as string;
    const record = (
      await asOwner<{ id: string }>(
        `insert into record (brain_id, kind, origin, title, sensitivity, state, pages, fetched_at)
         values ($1::uuid, 'file', 'upload', 'Örnek gizli dosya.pdf', 3, 'read', 3, now() - interval '60 minutes')
         returning id::text`,
        [brain],
        true,
      )
    )[0]?.id as string;
    const passage = (
      await asOwner<{ id: string }>(
        "insert into passage (brain_id, record_id, body) values ($1::uuid, $2::uuid, 'Örnek cümle.') returning id::text",
        [brain, record],
        true,
      )
    )[0]?.id as string;
    await asOwner(
      "insert into passage (brain_id, record_id, body) values ($1::uuid, $2::uuid, 'Örnek ikinci.')",
      [brain, record],
      true,
    );
    const root = (
      await asOwner<{ id: string }>(
        `insert into task (brain_id, worker, kind, trigger, input, state)
         values ($1::uuid, 'parser', 'intake', 'event', jsonb_build_object('record_id', $2::text), 'done') returning id::text`,
        [brain, record],
      )
    )[0]?.id as string;
    const child = async (worker: string, state: string) =>
      (
        await asOwner<{ id: string }>(
          `insert into task (brain_id, worker, kind, trigger, parent_id, state)
           values ($1::uuid, $2, 'intake', 'event', $3::uuid, $4) returning id::text`,
          [brain, worker, root, state],
        )
      )[0]?.id as string;
    const reader = await child("reader", "done");
    const sorter = await child("sorter", "running");
    const step = (task: string, worker: string, ago: string, cost: string) =>
      asOwner(
        `insert into run_step (task_id, n, brain_id, worker, kind, verb, cost_usd, at)
         values ($1::uuid, 1, $2::uuid, $3, 'note', 'wrote', $5::numeric, now() - $4::interval)`,
        [task, brain, worker, ago, cost],
      );
    await step(root, "parser", "55 minutes", "0");
    await step(reader, "reader", "40 minutes", "0.25");
    await step(sorter, "sorter", "30 minutes", "0.05");
    const claim = async (state: string, body: string) =>
      (
        await asOwner<{ id: string }>(
          `insert into claim (brain_id, kind, section_code, short, body, origin, record_id, passage_id, state, quote)
           values ($1::uuid, 'fact', 'B', 'Örnek', $2, 'worker', $3::uuid, $4::uuid, $5, 'Örnek alıntı') returning id::text`,
          [brain, body, record, passage, state],
          true,
        )
      )[0]?.id as string;
    await claim("live", "Örnek bir");
    const held = await claim("proposed", "Örnek iki");
    await asOwner(
      `insert into queue_item (brain_id, kind, title, payload, claim_id, record_id)
       values ($1::uuid, 'approve', 'Düşük güven', jsonb_build_object('reasons', jsonb_build_array('low_confidence')), $2::uuid, $3::uuid)`,
      [brain, held, record],
      true,
    );

    // A research round: two pages of the web read, one that failed, and one file. Pages are 3.
    const round = (
      await asOwner<{ id: string }>(
        `insert into task (brain_id, worker, kind, trigger, state)
         values ($1::uuid, 'research-plan', 'research', 'ask', 'done') returning id::text`,
        [brain],
      )
    )[0]?.id as string;
    const under = (worker: string, state: string) =>
      asOwner(
        `insert into task (brain_id, worker, kind, trigger, parent_id, state)
         values ($1::uuid, $2, 'intake', 'ask', $3::uuid, $4)`,
        [brain, worker, round, state],
      );
    await under("fetcher", "done");
    await under("fetcher", "done");
    await under("fetcher", "failed");
    await under("parser", "done");
    expect((await data.proofRounds(5))[0]?.pages).toBe(3);

    const [file] = await data.proofFiles(brain, { days: 2 });
    expect(file?.pages).toBe(3);
    expect(file?.passages).toBe(2);
    expect(file?.facts).toEqual({ total: 2, live: 1, proposed: 1, rejected: 0 });
    expect(file?.cards).toEqual({ approve: 1 });
    expect(file?.reasons).toEqual({ low_confidence: 1 });
    expect(file?.usd).toBeCloseTo(0.3, 6);
    expect(file?.stages.reader.open).toBe(0);
    expect(file?.stages.sorter.open).toBe(1);
    // minutes after kept: the parser's first step 5, the reader's last 20
    const mins = (a: number | null | undefined) => Math.round(((a ?? 0) - (file?.kept ?? 0)) / 60);
    expect(mins(file?.stages.parser.first)).toBe(5);
    expect(mins(file?.stages.reader.last)).toBe(20);

    const lines: string[] = [];
    const out = join(mkdtempSync(join(tmpdir(), "proof-out-")), "proof.json");
    const status = await proofCommand(
      { ACCESS_DATABASE_URL: ACCESS_URL },
      ["read", "--days", "1", "--out", out],
      (l) => lines.push(l),
    );
    expect(status).toBe(0);
    const text = lines.join("\n");
    expect(text).toContain("pages 3, passages 2");
    expect(text).toContain("low_confidence 1");
    // The output file is kept by the workflow as a public artifact: numbers and codes only, like the lines.
    const kept = readFileSync(out, "utf8");
    expect(JSON.parse(kept).files).toHaveLength(1);
    for (const secret of ["Örnek", "Gizli", name, brain, record, "ornek-proof"]) {
      expect(text).not.toContain(secret);
      expect(kept).not.toContain(secret);
    }
  });
});

describe("proof run, up to the model calls", () => {
  it("makes the Brain, empties it through Boşalt, and keeps the three files", async () => {
    const files = folderStore(mkdtempSync(join(tmpdir(), "hq-proof-files-")));
    const copies = folderStore(mkdtempSync(join(tmpdir(), "hq-proof-copies-")));
    const lines: string[] = [];
    const go = () =>
      proofCommand(
        { ACCESS_DATABASE_URL: ACCESS_URL },
        ["run", "--cap", "1", "--wait", "0"],
        (l) => lines.push(l),
        {
          files,
          copies,
        },
      );
    expect(await go()).toBe(0);
    const brain = (await data.brainBySlug(PROOF_SLUG))?.id as string;
    expect(brain).toBeTruthy();
    const count = async () =>
      (
        await asOwner<{ records: number; tasks: number; uploads: number }>(
          `select (select count(*)::int from record where brain_id = $1::uuid) as records,
                  (select count(*)::int from task t where t.brain_id = $1::uuid and t.worker = 'parser' and t.input ->> 'record_id' in (select id::text from record where brain_id = $1::uuid)) as tasks,
                  (select count(*)::int from upload where brain_id = $1::uuid and state = 'kept') as uploads`,
          [brain],
          true,
        )
      )[0];
    expect(await count()).toEqual({ records: 3, tasks: 3, uploads: 3 });
    expect(await data.openRun()).toBeNull();

    // A second run finds the Brain full and empties it through the door first.
    // The proof person is a founder (line E6): only a founder signs the danger act flush (migration 0041).
    const second = await go();
    expect(second, lines.join("\n")).toBe(0);
    expect(lines.join("\n")).toContain("emptied through Boşalt");
    const acts = await asOwner<{ action: string }>(
      "select action from danger_act where brain_id = $1::uuid and action = 'flush'",
      [brain],
      true,
    );
    expect(acts).toHaveLength(1);
    expect(await count()).toEqual({ records: 3, tasks: 3, uploads: 3 });
    // The first three files were removed from the store by the door.
    const text = lines.join("\n");
    expect(text).toContain("Files kept: 3");
    expect(text).not.toContain("Örnek Lojistik");
  });

  it("refuses to run without a cap, and above the house's line", async () => {
    const lines: string[] = [];
    expect(
      await proofCommand({ ACCESS_DATABASE_URL: ACCESS_URL }, ["run"], (l) => lines.push(l)),
    ).toBe(2);
    expect(
      await proofCommand(
        { ACCESS_DATABASE_URL: ACCESS_URL },
        ["run", "--cap", "500"],
        (l) => lines.push(l),
        {
          files: folderStore(mkdtempSync(join(tmpdir(), "hq-proof-x-"))),
        },
      ),
    ).toBe(2);
    expect(lines.join("\n")).toContain("higher than");
  });
});
