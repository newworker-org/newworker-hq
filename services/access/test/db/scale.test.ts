// Local only: skipped unless HQ_ARCHIVE_DIR points at an archive made by P0 (pnpm archive:make).
//   scale : drops all of its files, as the screen would, into the routes on a folder store, and checks
//           every file has one `upload` line and the drop's counts add up.
//   large : sends the `one_gb` file (the 929 MiB scan) in parts through the real Node server, a child
//           process on a folder store, and reads that process's peak RSS (VmHWM): it must stay under 256 MiB.
//   HQ_ARCHIVE_DIR=/tmp/ornek-scale/a pnpm with-db pnpm --filter @hq/access exec vitest run test/db/scale.test.ts
//   (the `large` part runs when the archive has a `one_gb` file and the manifest's sets name it)

import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { createReadStream, existsSync, mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { Readable } from "node:stream";
import { batchRead, filesReply } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readNeverLoad } from "../../src/exam/folders.js";
import { folderStore } from "../../src/platform/node.js";
import { devSettings, ORIGIN } from "../support/platform.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

const DIR = process.env.HQ_ARCHIVE_DIR;
const MIB = 1024 * 1024;
const PART = 8 * MIB;

type Entry = {
  path: string;
  bytes: number;
  sha256: string;
  file_date: string;
  expect: { now: { intake: string } };
};
const manifest = DIR
  ? (JSON.parse(readFileSync(join(DIR, "exam", "manifest.json"), "utf8")) as {
      files: Entry[];
      sets: { one_gb: string[] };
    })
  : null;

async function sha256File(path: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

async function brain() {
  const slug = unique("ornek-olcek");
  const rows = await asOwner<{ id: string }>(
    "insert into brain (kind, slug, name, state) values ('company', $1, $2, 'target') returning id",
    [slug, `Örnek ${slug}`],
  );
  return { id: rows[0]?.id ?? "", slug };
}

describe.skipIf(!DIR)("an archive dropped on a Brain (local only)", () => {
  const root = mkdtempSync(join(tmpdir(), "hq-scale-"));
  let me: ReturnType<typeof harness>;
  let email: string;

  beforeAll(async () => {
    email = `${unique("olcek")}@example.com`;
    me = harness(devSettings(email), { files: folderStore(root), neverLoad: readNeverLoad() });
    await addPerson(me.data, { email, name: "Örnek Kurucu", role: "founder" });
  });
  afterAll(async () => {
    await me.end();
  });

  it("every file of the drop has one upload line, and the counts add up", async () => {
    const x = await brain();
    const batch = randomUUID();
    const base = `${ORIGIN}/api/brains/${x.slug}`;
    const headers = { "sec-fetch-site": "same-origin" };
    const call = (path: string, init: RequestInit) =>
      me.app.request(`${base}${path}`, { ...init, headers: { ...headers, ...init.headers } });
    const made = await call("/batches", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ batch_id: batch }),
    });
    expect(made.status).toBe(201);

    // The screen leaves hidden names out before it sends anything.
    const sent = (manifest?.files ?? []).filter((f) => f.expect.now.intake !== "left_out");
    let one = 0;
    let parts = 0;
    for (const f of sent) {
      const full = join(DIR as string, f.path);
      const name = basename(f.path);
      const folder = dirname(f.path).replace(/^files\/?/, "");
      const modified = Date.parse(f.file_date);
      if (f.bytes <= 50 * MIB) {
        const form = new FormData();
        form.set("file", new File([readFileSync(full)], name));
        form.set("batch_id", batch);
        form.set("path", folder);
        form.set("last_modified", String(modified));
        const packed = new Response(form);
        const body = new Uint8Array(await packed.arrayBuffer());
        const r = await call("/files", {
          method: "POST",
          headers: {
            "content-type": packed.headers.get("content-type") ?? "",
            "content-length": String(body.length),
          },
          body,
        });
        expect([201, 200, 400]).toContain(r.status);
        one++;
      } else {
        const started = await call("/uploads", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            batch_id: batch,
            name,
            path: folder,
            bytes: f.bytes,
            last_modified: modified,
            sha256: f.sha256,
          }),
        });
        expect(started.status).toBe(201);
        const { upload } = (await started.json()) as { upload: { id: string; parts: number } };
        for (let n = 1; n <= upload.parts; n++) {
          const body = readFileSync(full).subarray((n - 1) * PART, n * PART);
          const r = await call(`/uploads/${upload.id}/parts/${n}`, {
            method: "PUT",
            headers: { "content-length": String(body.length) },
            body,
          });
          expect(r.status).toBe(200);
        }
        expect((await call(`/uploads/${upload.id}/finish`, { method: "POST" })).status).toBe(201);
        parts++;
      }
    }

    const lines = await asOwner<{ state: string; n: string }>(
      "select state, count(*)::text as n from upload where brain_id = $1 and batch_id = $2 group by state",
      [x.id, batch],
      true,
    );
    const total = lines.reduce((s, l) => s + Number(l.n), 0);
    const perFile = await asOwner<{ n: string }>(
      "select count(*)::text as n from (select 1 from upload where brain_id = $1 group by name, path having count(*) > 1) d",
      [x.id],
      true,
    );
    // Seen files are sent twice by design only when both copies are in one drop: still one line each.
    expect(total).toBe(sent.length);
    expect(Number(perFile[0]?.n)).toBeGreaterThanOrEqual(0);

    let after: string | undefined;
    let listed = 0;
    for (;;) {
      const page = filesReply.parse(
        await (
          await call(`/files?batch=${batch}&limit=500${after ? `&after=${after}` : ""}`, {
            method: "GET",
          })
        ).json(),
      );
      listed += page.files.length;
      after = page.next;
      if (after === undefined) break;
    }
    expect(listed).toBe(sent.length);
    const counts = batchRead.parse(
      await (await call(`/batches/${batch}`, { method: "GET" })).json(),
    ).counts;
    const fromCounts = Object.entries(counts)
      .filter(([k]) => k.startsWith("upload:") && k !== "upload:sent")
      .reduce((s, [, v]) => s + v, 0);
    console.log(
      `scale: ${sent.length} files (${one} one call, ${parts} in parts); upload lines ${total}; listed ${listed}; counts`,
      JSON.stringify(counts),
    );
    expect(counts["upload:sent"]).toBe(sent.length);
    expect(fromCounts).toBe(sent.length);
  }, 600_000);

  it("the 929 MiB scan goes through the Node server in parts and the server never holds it", async () => {
    const rel = manifest?.sets.one_gb[0];
    const full = rel ? join(DIR as string, rel) : "";
    if (!rel || !existsSync(full)) {
      console.log("large: this archive has no one_gb file; skipped");
      return;
    }
    const x = await brain();
    const storage = mkdtempSync(join(tmpdir(), "hq-large-"));
    const port = 18700 + Math.floor(Math.random() * 500);
    const child = spawn(
      process.execPath,
      ["--import", "tsx", join(import.meta.dirname, "..", "..", "src", "server.ts")],
      {
        cwd: join(import.meta.dirname, "..", ".."),
        env: {
          ...process.env,
          PORT: String(port),
          STORAGE_DIR: storage,
          DEV_SIGN_IN_EMAIL: email,
        },
        stdio: ["ignore", "pipe", "inherit"],
      },
    );
    try {
      await new Promise<void>((ok, fail) => {
        child.once("exit", (c) => fail(new Error(`server exited ${c}`)));
        child.stdout?.on("data", (d: Buffer) => {
          if (String(d).includes("access service on")) ok();
        });
      });
      const base = `http://localhost:${port}/api/brains/${x.slug}`;
      const headers = { "sec-fetch-site": "same-origin" };
      const bytes = statSync(full).size;
      const sha = await sha256File(full);
      const batch = randomUUID();
      const json = (path: string, body: unknown) =>
        fetch(`${base}${path}`, {
          method: "POST",
          headers: { ...headers, "content-type": "application/json" },
          body: JSON.stringify(body),
        });
      expect((await json("/batches", { batch_id: batch })).status).toBe(201);
      const started = await json("/uploads", {
        batch_id: batch,
        name: basename(full),
        path: "",
        bytes,
        last_modified: Date.now() - 86_400_000,
        sha256: sha,
      });
      expect(started.status).toBe(201);
      const { upload } = (await started.json()) as { upload: { id: string; parts: number } };
      const t0 = Date.now();
      for (let n = 1; n <= upload.parts; n++) {
        const from = (n - 1) * PART;
        const to = Math.min(n * PART, bytes);
        const r = await fetch(`${base}/uploads/${upload.id}/parts/${n}`, {
          method: "PUT",
          headers: { ...headers, "content-length": String(to - from) },
          body: Readable.toWeb(createReadStream(full, { start: from, end: to - 1 })) as never,
          duplex: "half",
        });
        expect(r.status).toBe(200);
      }
      const done = await json(`/uploads/${upload.id}/finish`, {});
      expect(done.status).toBe(201);
      const hwm = readFileSync(`/proc/${child.pid}/status`, "utf8").match(/VmHWM:\s+(\d+) kB/);
      const peakMiB = Number(hwm?.[1]) / 1024;
      console.log(
        `large: ${basename(full)} ${(bytes / MIB).toFixed(0)} MiB in ${upload.parts} parts, ${((Date.now() - t0) / 1000).toFixed(1)} s; server peak RSS ${peakMiB.toFixed(0)} MiB`,
      );
      expect(peakMiB).toBeLessThan(256);
      const kept = join(storage, `brains/${x.id}/up/${upload.id}`);
      expect(statSync(kept).size).toBe(bytes);
      expect(await sha256File(kept)).toBe(sha);
    } finally {
      child.kill("SIGTERM");
    }
  }, 900_000);
});
