// A Brain's package and its lifts (api.md, "A Brain's package"; migration 0038; tasks S3-10 and S3-11), against a
// real database signed in as hq_access. The test clock stands on 27 Nov 2026, so "this month" is 2026-11-01.

import { randomUUID } from "node:crypto";
import {
  liftReply,
  packageReply,
  STORAGE_ALLOWANCE_BYTES,
  storageReply,
  uploadStartReply,
} from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { devSettings, noFiles } from "../support/platform.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

const GB = 1_000_000_000;
let founder: ReturnType<typeof harness>;
let guest: ReturnType<typeof harness>;
let engineer: ReturnType<typeof harness>;

async function brain() {
  const slug = unique("ornek-paket");
  const rows = await asOwner<{ id: string }>(
    "insert into brain (kind, slug, name, state) values ('company', $1, $2, 'target') returning id",
    [slug, `Örnek ${slug}`],
  );
  return { id: rows[0]?.id ?? "", slug };
}

const packageBody = (over: Record<string, unknown> = {}) => ({
  month_usd: 10,
  ask_reserve_usd: 1,
  storage_bytes: GB,
  ...over,
});

const auditLines = (brainId: string, action: string) =>
  asOwner<{ n: number }>("select count(*)::int as n from audit where object = $1 and action = $2", [
    `brain:${brainId}`,
    action,
  ]).then((r) => r[0]?.n ?? 0);

beforeAll(async () => {
  const boss = `${unique("paket")}@example.com`;
  // Parts uploads only start here: the store answers with an upload id and keeps nothing.
  founder = harness(devSettings(boss), {
    files: { ...noFiles, startParts: async () => ({ uploadId: "ornek-r2" }) },
  });
  await addPerson(founder.data, { email: boss, name: "Örnek Kurucu", role: "founder" });
  const visitor = `${unique("paket-misafir")}@example.com`;
  guest = harness(devSettings(visitor));
  await addPerson(guest.data, { email: visitor, name: "Örnek Misafir", role: "guest" });
  const builder = `${unique("paket-muhendis")}@example.com`;
  engineer = harness(devSettings(builder));
  await addPerson(engineer.data, { email: builder, name: "Örnek Mühendis", role: "engineer" });
});
afterAll(async () => {
  await Promise.all([founder.end(), guest.end(), engineer.end()]);
});

describe("GET /api/brains/:slug/package", () => {
  it("a Brain with no package answers none, the default storage and this month", async () => {
    const b = await brain();
    const got = await founder.call(`/api/brains/${b.slug}/package`);
    expect(got.status).toBe(200);
    expect(packageReply.parse(got.json)).toEqual({
      package: null,
      storage_bytes: STORAGE_ALLOWANCE_BYTES,
      month: "2026-11-01",
      lifts: [],
      spent_usd: null,
      share: null,
    });
  });

  it("an unknown Brain is 404", async () => {
    expect((await founder.call("/api/brains/yok-ornek-paket/package")).status).toBe(404);
  });
});

describe("PUT /api/brains/:slug/package", () => {
  it("writes the open package; a second one closes the first in the same step, one audit line each", async () => {
    const b = await brain();
    const first = await founder.call(`/api/brains/${b.slug}/package`, {
      method: "PUT",
      body: packageBody({ starts_on: "2026-11-01", paper: "Örnek sözleşme.pdf" }),
    });
    expect(first.status).toBe(200);
    const one = packageReply.parse(first.json);
    expect(one.package).toMatchObject({
      month_usd: 10,
      storage_bytes: GB,
      starts_on: "2026-11-01",
    });
    expect(one.storage_bytes).toBe(GB);

    const second = await founder.call(`/api/brains/${b.slug}/package`, {
      method: "PUT",
      body: packageBody({ month_usd: 20, storage_bytes: 2 * GB }),
    });
    expect(second.status).toBe(200);
    const two = packageReply.parse(second.json);
    expect(two.package).toMatchObject({ month_usd: 20, starts_on: "2026-11-27", ends_on: null });
    expect(two.storage_bytes).toBe(2 * GB);

    const rows = await asOwner<{ id: string; ends_on: string | null }>(
      "select id::text, ends_on::text from package where brain_id = $1 order by starts_on",
      [b.id],
      true,
    );
    expect(rows).toEqual([
      { id: one.package?.id, ends_on: "2026-11-27" },
      { id: two.package?.id, ends_on: null },
    ]);
    expect(await auditLines(b.id, "package.set")).toBe(2);
  });

  it("refuses a start on or before the open package's start, and an Ask reserve over the month", async () => {
    const b = await brain();
    const put = (body: unknown) =>
      founder.call(`/api/brains/${b.slug}/package`, { method: "PUT", body });
    expect((await put(packageBody())).status).toBe(200);
    expect((await put(packageBody())).status).toBe(400);
    expect((await put(packageBody({ ask_reserve_usd: 11 }))).status).toBe(400);
    expect(await auditLines(b.id, "package.set")).toBe(1);
  });

  it("refuses a package that starts after today (UTC): it would take effect at once", async () => {
    const b = await brain();
    const put = (body: unknown) =>
      founder.call(`/api/brains/${b.slug}/package`, { method: "PUT", body });
    const later = await put(packageBody({ starts_on: "2026-11-28" }));
    expect(later.status).toBe(400);
    expect(later.json).toMatchObject({ error: "bad_request" });
    expect((await put(packageBody({ starts_on: "2026-11-27" }))).status).toBe(200);
    expect(await auditLines(b.id, "package.set")).toBe(1);
  });

  it("a guest may not write a package or lift it; an engineer reads it but may not write either", async () => {
    const b = await brain();
    expect((await engineer.call(`/api/brains/${b.slug}/package`)).status).toBe(200);
    for (const who of [engineer, guest]) {
      const refused = await who.call(`/api/brains/${b.slug}/package`, {
        method: "PUT",
        body: packageBody(),
      });
      expect(refused.status).toBe(403);
    }
    expect(
      (
        await engineer.call(`/api/brains/${b.slug}/package/lifts`, {
          method: "POST",
          body: { amount_usd: 5, reason: "Örnek" },
        })
      ).status,
    ).toBe(403);
    const put = await guest.call(`/api/brains/${b.slug}/package`, {
      method: "PUT",
      body: packageBody(),
    });
    expect(put.status).toBe(403);
    const lift = await guest.call(`/api/brains/${b.slug}/package/lifts`, {
      method: "POST",
      body: { amount_usd: 5, reason: "Örnek" },
    });
    expect(lift.status).toBe(403);
    const rows = await asOwner<{ n: number }>(
      "select (select count(*) from package where brain_id = $1) + (select count(*) from package_lift where brain_id = $1) as n",
      [b.id],
      true,
    );
    expect(Number(rows[0]?.n)).toBe(0);
  });
});

describe("POST /api/brains/:slug/package/lifts", () => {
  it("adds a lift for this month with one audit line; GET lists this month's lifts only", async () => {
    const b = await brain();
    await asOwner(
      `insert into package_lift (brain_id, month, amount_usd, reason, created_by)
       select $1, '2026-10-01', 7, 'Örnek eski ay', id from person limit 1`,
      [b.id],
      true,
    );
    const added = await founder.call(`/api/brains/${b.slug}/package/lifts`, {
      method: "POST",
      body: { amount_usd: 5, reason: "  Örnek ek araştırma  " },
    });
    expect(added.status).toBe(201);
    const { lift } = liftReply.parse(added.json);
    expect(lift).toMatchObject({
      month: "2026-11-01",
      amount_usd: 5,
      reason: "Örnek ek araştırma",
    });
    expect(await auditLines(b.id, "package.lift")).toBe(1);

    const got = packageReply.parse((await founder.call(`/api/brains/${b.slug}/package`)).json);
    expect(got.lifts.map((l) => l.id)).toEqual([lift.id]);
  });

  it("refuses a lift of zero or below, or with no reason", async () => {
    const b = await brain();
    const post = (body: unknown) =>
      founder.call(`/api/brains/${b.slug}/package/lifts`, { method: "POST", body });
    expect((await post({ amount_usd: -5, reason: "Örnek" })).status).toBe(400);
    expect((await post({ amount_usd: 0, reason: "Örnek" })).status).toBe(400);
    expect((await post({ amount_usd: 5, reason: "   " })).status).toBe(400);
  });
});

describe("storage follows the package", () => {
  it("a 1 GB package refuses an upload past it, and the storage call shows its allowance", async () => {
    const b = await brain();
    expect(
      (
        await founder.call(`/api/brains/${b.slug}/package`, {
          method: "PUT",
          body: packageBody({ storage_bytes: GB }),
        })
      ).status,
    ).toBe(200);
    const storage = storageReply.parse((await founder.call(`/api/brains/${b.slug}/storage`)).json);
    expect(storage).toEqual({ used_bytes: 0, allowance_bytes: GB, level: "ok" });

    const start = (bytes: number) =>
      founder.call(`/api/brains/${b.slug}/uploads`, {
        method: "POST",
        body: {
          batch_id: randomUUID(),
          name: "buyuk.bin",
          path: "",
          bytes,
          last_modified: Date.UTC(2026, 10, 3, 9, 0, 0),
          sha256: randomUUID().replaceAll("-", "").padEnd(64, "0"),
        },
      });
    const past = await start(GB + 1);
    expect(past.status).toBe(409);
    expect(past.json).toEqual({ error: "storage_full" });
    // Under the default 50 GB the same file would have been taken: the package decides.
    expect(GB + 1).toBeLessThan(STORAGE_ALLOWANCE_BYTES);
    const within = await start(GB);
    expect(within.status).toBe(201);
    uploadStartReply.parse(within.json);
  });
});
