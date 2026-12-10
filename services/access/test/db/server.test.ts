// The Node entry, started for real: it starts with the service's own login and answers, and it
// refuses to start with the owner's login.

import { spawn, spawnSync } from "node:child_process";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { devSettings } from "../support/platform.js";
import { ACCESS_URL, addPerson, harness, OWNER_URL, unique } from "./support.js";

const ACCESS_DIR = join(import.meta.dirname, "..", "..");
const TSX = join(ACCESS_DIR, "node_modules", ".bin", "tsx");
const BLANK = { HQ_ENV: "", CF_ACCESS_TEAM_DOMAIN: "", CF_ACCESS_AUD: "", DEV_SIGN_IN_EMAIL: "" };
const env = (more: Record<string, string>) => ({
  PATH: process.env.PATH ?? "",
  HOME: process.env.HOME ?? "",
  ...BLANK,
  PORT: "0",
  ...more,
});

describe("the Node entry", () => {
  it("starts with hq_access, says so, and answers as the person of DEV_SIGN_IN_EMAIL", async () => {
    const email = `${unique()}@example.com`;
    const setup = harness(devSettings(email));
    await addPerson(setup.data, { email, name: "Örnek Geliştirici" });
    await setup.end();

    const server = spawn(TSX, ["src/server.ts"], {
      cwd: ACCESS_DIR,
      env: env({ ACCESS_DATABASE_URL: ACCESS_URL, DEV_SIGN_IN_EMAIL: email }),
    });
    try {
      let out = "";
      const port = await new Promise<number>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`no start: ${out}`)), 20_000);
        const read = (chunk: Buffer) => {
          out += chunk.toString();
          const m = /access service on http:\/\/localhost:(\d+) \(development\)/.exec(out);
          if (m) {
            clearTimeout(timer);
            resolve(Number(m[1]));
          }
        };
        server.stdout.on("data", read);
        server.stderr.on("data", read);
        server.on("exit", () => reject(new Error(`stopped: ${out}`)));
      });
      expect(out).toContain("database login: hq_access");
      expect(out).toContain(`every request is signed in as ${email}`);
      const health = await fetch(`http://localhost:${port}/api/health`);
      expect(await health.json()).toEqual({ ok: true, alarms: [] });
      const me = await fetch(`http://localhost:${port}/api/me`);
      expect(me.status).toBe(200);
      expect(((await me.json()) as { person: { email: string } }).person.email).toBe(email);
    } finally {
      server.kill("SIGTERM");
    }
  }, 10_000);

  it("refuses to start with the owner's login", () => {
    const run = spawnSync(TSX, ["src/server.ts"], {
      cwd: ACCESS_DIR,
      env: env({ ACCESS_DATABASE_URL: OWNER_URL }),
      encoding: "utf8",
      timeout: 20_000,
    });
    expect(run.status).toBe(1);
    expect(run.stderr).toMatch(/The access service will not start\..*can skip the Brain seal/s);
    expect(run.stdout).not.toMatch(/access service on http/);
  });
});
