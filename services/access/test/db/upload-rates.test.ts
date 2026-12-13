// Contract line F5.1: GET /api/upload-rates, signed in to the database as hq_access. The rates sum every Brain's
// files of the last 30 days, so this file runs in a database of its own (vitest.config.ts, OWN_DATABASE): the files
// planted here are all the files there are. Names start with "Örnek".

import { apiError, uploadRatesReply } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { VIEW_HEADER } from "../../src/auth/face.js";
import { devSettings } from "../support/platform.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

const email = `${unique("founder")}@example.com`;
let h: ReturnType<typeof harness>;
let brainId = "";
let batchId = "";

beforeAll(async () => {
  h = harness(devSettings(email));
  await addPerson(h.data, { email, name: "Örnek Kurucu", role: "founder" });
  const b = await asOwner<{ id: string }>(
    "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Ölçü A.Ş.') returning id::text",
    [unique("ornek-olcu")],
  );
  brainId = b[0]?.id as string;
  const d = await asOwner<{ id: string }>(
    "insert into batch (id, brain_id) values (gen_random_uuid(), $1) returning id::text",
    [brainId],
    true,
  );
  batchId = d[0]?.id as string;
});
afterAll(() => h.end());

type File = {
  pages: number;
  state?: string;
  ageDays?: number;
  /** The Reader's and the Checker's spend. */
  spent?: [number, number];
  /** Seconds from the parser task's making to the last step. */
  seconds?: number;
  readerState?: string;
  dryRun?: boolean;
};

/** One uploaded file and its whole work: the parser task (the root), a Reader and a Checker under it, their steps. */
async function file(f: File) {
  const age = `${f.ageDays ?? 1} days`;
  const rec = await asOwner<{ id: string }>(
    `insert into record (brain_id, kind, origin, title, sensitivity, batch_id, state, pages)
     values ($1, 'file', 'upload', 'Örnek dosya', 3, $2, $3, $4) returning id::text`,
    [brainId, batchId, f.state ?? "read", f.pages],
    true,
  );
  const recordId = rec[0]?.id as string;
  const root = await asOwner<{ id: string }>(
    `insert into task (brain_id, worker, kind, trigger, input, dedupe, state, created_at)
     values ($1, 'parser', 'intake', 'event', jsonb_build_object('record_id', $2::text), 'parse:' || $2, 'done',
             now() - $3::interval) returning id::text`,
    [brainId, recordId, age],
  );
  const rootId = root[0]?.id as string;
  const [reader, checker] = f.spent ?? [0.2, 0.1];
  const kids = await asOwner<{ id: string; worker: string }>(
    `insert into task (brain_id, worker, kind, trigger, input, parent_id, state, spent_usd, dry_run, created_at)
     values ($1, 'reader', 'intake', 'event', '{}', $2, $3, $4, $6, now() - $7::interval),
            ($1, 'checker', 'intake', 'event', '{}', $2, 'done', $5, $6, now() - $7::interval)
     returning id::text, worker`,
    [brainId, rootId, f.readerState ?? "done", reader, checker, f.dryRun ?? false, age],
  );
  const last = kids.find((k) => k.worker === "checker")?.id as string;
  await asOwner(
    `insert into run_step (task_id, n, brain_id, worker, kind, verb, at)
     values ($1, 1, $2, 'parser', 'tool', 'parse', now() - $3::interval + interval '1 second'),
            ($4, 1, $2, 'checker', 'tool', 'check', now() - $3::interval + $5::int * interval '1 second')`,
    [rootId, brainId, age, last, f.seconds ?? 60],
  );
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

  it("measures money and time a page over the files whose work has ended, and leaves the rest out", async () => {
    await file({ pages: 100 });
    await file({ pages: 100 });
    // Left out: work still running, a dry run, older than 30 days, a file not read.
    await file({ pages: 1000, readerState: "running" });
    await file({ pages: 1000, dryRun: true });
    await file({ pages: 1000, ageDays: 31 });
    await file({ pages: 1000, state: "failed" });
    const r = await read();
    expect([r.files, r.pages]).toEqual([3, 300]);
    // Each file: 0.30 $ and 60 s over 100 pages.
    expect(r.usd_per_page.value).toBe(0.003);
    expect(r.seconds_per_page.value).toBe(0.6);
    expect(r.usd_per_page.measured_on).toBe(new Date().toISOString().slice(0, 10));
    expect(r.usd_per_page.source).toBe("3 files, 300 pages, read in the last 30 days");
  });

  it("refuses a customer's view with 403 not_allowed", async () => {
    for (const role of ["owner", "member"]) {
      const r = await h.call("/api/upload-rates", { headers: { [VIEW_HEADER]: role } });
      expect(r.status, role).toBe(403);
      expect(apiError.parse(r.json).error).toBe("not_allowed");
    }
  });
});
