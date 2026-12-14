// The Node entry refuses to start with settings that are not safe. These refusals happen before
// the database is asked, so this test needs none. Starting for real is in test/db/server.test.ts.

import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ACCESS_DIR = join(import.meta.dirname, "..");
const TSX = join(ACCESS_DIR, "node_modules", ".bin", "tsx");

/** Every setting the service reads, empty, so a developer's .env cannot change the outcome. */
const BLANK = {
  HQ_ENV: "",
  CF_ACCESS_TEAM_DOMAIN: "",
  CF_ACCESS_AUD: "",
  DEV_SIGN_IN_EMAIL: "",
  ACCESS_DATABASE_URL: "postgres://hq_access:hq_access@127.0.0.1:1/none",
  PORT: "0",
};

function start(env: Record<string, string>) {
  return spawnSync(TSX, ["src/server.ts"], {
    cwd: ACCESS_DIR,
    env: { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "", ...BLANK, ...env },
    encoding: "utf8",
    timeout: 20_000,
  });
}

describe("the service refuses to start", () => {
  it.each([
    [
      "with DEV_SIGN_IN_EMAIL in production",
      {
        HQ_ENV: "production",
        DEV_SIGN_IN_EMAIL: "ornek@example.com",
        CF_ACCESS_TEAM_DOMAIN: "ornek.cloudflareaccess.com",
        CF_ACCESS_AUD: "ornek-aud",
      },
      /DEV_SIGN_IN_EMAIL is set and HQ_ENV is production/,
    ],
    [
      "with DEV_SIGN_IN_EMAIL and Cloudflare Access together",
      {
        DEV_SIGN_IN_EMAIL: "ornek@example.com",
        CF_ACCESS_TEAM_DOMAIN: "ornek.cloudflareaccess.com",
        CF_ACCESS_AUD: "ornek-aud",
      },
      /together with CF_ACCESS_TEAM_DOMAIN/,
    ],
    ["in production without Cloudflare Access", { HQ_ENV: "production" }, /not configured/],
    [
      "with Cloudflare Access and HQ_ENV not production",
      { CF_ACCESS_TEAM_DOMAIN: "ornek.cloudflareaccess.com", CF_ACCESS_AUD: "ornek-aud" },
      /HQ_ENV is "development"/,
    ],
    ["without its database login", { ACCESS_DATABASE_URL: "" }, /ACCESS_DATABASE_URL is not set/],
  ])(
    "%s",
    (_, env, words) => {
      const run = start(env);
      expect(run.status).toBe(1);
      expect(run.stderr).toMatch(/The access service will not start\./);
      expect(run.stderr).toMatch(words);
      expect(run.stdout).not.toMatch(/access service on http/);
      // Each case starts a whole tsx process (the first also compiles the service cold): 5.7 s on a busy CI runner was
      // seen, past vitest's 5 s. The spawn has 20 s of its own; the test gets a little more.
    },
    30_000,
  );
});
