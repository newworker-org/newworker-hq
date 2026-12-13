// Contract line F5.1: GET /api/upload-rates, signed in to the database as hq_access. The rates sum every Brain's
// files of the last 30 days, so this file runs in a database of its own (vitest.config.ts, OWN_DATABASE): the files
// planted here are all the files there are. Names start with "Örnek".

import { apiError, uploadRatesReply } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { VIEW_HEADER } from "../../src/auth/face.js";
import { devSettings } from "../support/platform.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

const PDF = "application/pdf";
const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const email = `${unique("founder")}@example.com`;
let h: ReturnType<typeof harness>;
const brains: { id: string; batch: string }[] = [];

async function brain(name: string) {
  const b = await asOwner<{ id: string }>(
    "insert into brain (kind, slug, name) values ('company', $1, $2) returning id::text",
    [unique("ornek-olcu"), name],
  );
  const id = b[0]?.id as string;
  const d = await asOwner<{ id: string }>(
    "insert into batch (id, brain_id) values (gen_random_uuid(), $1) returning id::text",
    [id],
    true,
  );
  brains.push({ id, batch: d[0]?.id as string });
}

beforeAll(async () => {
  h = harness(devSettings(email));
  await addPerson(h.data, { email, name: "Örnek Kurucu", role: "founder" });
  await brain("Örnek Ölçü A.Ş.");
  await brain("Örnek İkinci A.Ş.");
});
afterAll(() => h.end());

type File = {
  pages: number;
  brain?: number;
  mime?: string;
  state?: string;
  ageDays?: number;
  checkerState?: string;
  dryRun?: boolean;
};

/**
 * One uploaded file and its whole work, as the loop makes it: the parser task (the root), the Reader under it and the
 * Checker under the Reader. Each step costs 0.10 $ and works 20 s: 0.30 $ and 60 s a file. The wait between the
 * steps (a day) is in the queue, not in the work.
 */
async function file(f: File) {
  const b = brains[f.brain ?? 0] as { id: string; batch: string };
  const age = `${f.ageDays ?? 1} days`;
  const rec = await asOwner<{ id: string }>(
    `insert into record (brain_id, kind, origin, title, sensitivity, batch_id, state, pages, mime)
     values ($1, 'file', 'upload', 'Örnek dosya', 3, $2, $3, $4, $5) returning id::text`,
    [b.id, b.batch, f.state ?? "read", f.pages, f.mime ?? PDF],
    true,
  );
  const recordId = rec[0]?.id as string;
  const task = async (worker: string, parent: string | null, state: string) =>
    (
      await asOwner<{ id: string }>(
        `insert into task (brain_id, worker, kind, trigger, input, parent_id, dedupe, state, dry_run, created_at)
         values ($1, $2, 'intake', 'event', jsonb_build_object('record_id', $3::text), $4,
                 case when $4::uuid is null then 'parse:' || $3 end, $5, $6, now() - $7::interval)
         returning id::text`,
        [b.id, worker, recordId, parent, state, f.dryRun ?? false, age],
      )
    )[0]?.id as string;
  const root = await task("parser", null, "done");
  const reader = await task("reader", root, "done");
  const checker = await task("checker", reader, f.checkerState ?? "done");
  for (const [id, worker, verb] of [
    [root, "parser", "read"],
    [reader, "reader", "read"],
    [checker, "checker", "checked"],
  ]) {
    await asOwner(
      `insert into run_step (task_id, n, brain_id, worker, kind, verb, cost_usd, ms, at)
       values ($1, 1, $2, $3, 'tool', $4, 0.1, 20000, now() - $5::interval + interval '1 day')`,
      [id, b.id, worker, verb, age],
    );
  }
}

const read = async () => {
  const r = await h.call("/api/upload-rates");
  expect(r.status, JSON.stringify(r.json)).toBe(200);
  return uploadRatesReply.parse(r.json);
};

describe("GET /api/upload-rates (F5.1)", () => {
  it("gives no rate while the files measured hold fewer than 200 pages", async () => {
    await file({ pages: 100 });
    const r = await read();
    expect([r.files, r.pages]).toEqual([1, 100]);
    expect(r.seconds_per_page.value).toBeNull();
    expect(r.usd_per_page.value).toBeNull();
  });

  it("measures the steps' cost and working time a page over every Brain's ended work, and leaves the rest out", async () => {
    await file({ pages: 100 });
    await file({ pages: 100, brain: 1 });
    // Left out: work still running or waiting, a dry run, older than 30 days, a file not read, and a
    // Word file (one page to the reader, whatever its length).
    await file({ pages: 1000, checkerState: "running" });
    await file({ pages: 1000, checkerState: "waiting" });
    await file({ pages: 1000, dryRun: true });
    await file({ pages: 1000, ageDays: 31 });
    await file({ pages: 1000, state: "failed" });
    await file({ pages: 1, mime: DOCX });
    const r = await read();
    expect([r.files, r.pages]).toEqual([3, 300]);
    // Each file: 0.30 $ and 60 s of work over 100 pages; the day each waited is not counted.
    expect(r.usd_per_page.value).toBe(0.003);
    expect(r.seconds_per_page.value).toBe(0.6);
    expect(r.usd_per_page.measured_on).toBe(new Date().toISOString().slice(0, 10));
    expect(r.usd_per_page.source).toBe(
      "3 PDF and deck files, 300 pages, uploaded in the last 30 days",
    );
  });

  it("refuses a customer's view with 403 not_allowed", async () => {
    for (const role of ["owner", "member"]) {
      const r = await h.call("/api/upload-rates", { headers: { [VIEW_HEADER]: role } });
      expect(r.status, role).toBe(403);
      expect(apiError.parse(r.json).error).toBe("not_allowed");
    }
  });
});
