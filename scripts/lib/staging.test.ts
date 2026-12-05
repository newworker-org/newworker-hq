// The staging deploy's own code (scripts/lib/staging.ts, scripts/staging-check.sh, the staging
// parts of scripts/lib/deploy.ts), without Neon or Cloudflare: their APIs are fakes made in the
// test. No database and no network.

import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { REPO_ROOT } from "./config.js";
import {
  checkAccessInFront,
  DeployError,
  deployConfig,
  ensureHyperdrive,
  type Fetch,
  PLACEHOLDER_ID,
  PRODUCTION,
  STAGING,
  targetOf,
} from "./deploy.js";
import { refuseProductionHost, resetStaging, workflowFaults } from "./staging.js";

const PROD_HOST = "ep-ornek-prod-123456.eu-central-1.aws.neon.tech";
const STAGING_URL =
  "postgres://neondb_owner:ornek-pass@ep-ornek-stage-654321.eu-central-1.aws.neon.tech/neondb?sslmode=require";
const WORKFLOW = readFileSync(
  join(REPO_ROOT, ".github", "workflows", "deploy-staging.yml"),
  "utf8",
);

describe("the staging deploy's first step names each missing secret", () => {
  const ALL = {
    STAGING_CLOUDFLARE_API_TOKEN: "x",
    STAGING_CLOUDFLARE_ACCOUNT_ID: "x",
    STAGING_DATABASE_URL: "x",
    STAGING_ANTHROPIC_API_KEY: "x",
    STAGING_HQ_ACCESS_DB_PASSWORD: "x",
    STAGING_HQ_GUEST_DB_PASSWORD: "x",
    STAGING_HQ_RECORD_DB_PASSWORD: "x",
    STAGING_R2_ACCESS_KEY_ID: "x",
    STAGING_R2_SECRET_ACCESS_KEY: "x",
    STAGING_CF_ACCESS_TEAM_DOMAIN: "x",
    STAGING_CF_ACCESS_AUD: "x",
    PRODUCTION_DB_HOST: "x",
  };
  const NEON = {
    STAGING_NEON_API_KEY: "x",
    STAGING_NEON_PROJECT_ID: "x",
    STAGING_NEON_BRANCH_ID: "x",
  };
  const check = (env: Record<string, string>) =>
    spawnSync("bash", [join(REPO_ROOT, "scripts", "staging-check.sh")], {
      env: { PATH: process.env.PATH ?? "", ...env },
      encoding: "utf8",
    });

  it("all there: it passes", () => {
    const run = check(ALL);
    expect(run.status).toBe(0);
    expect(run.stdout).toBe("All 9 staging secrets and 3 variables are set.\n");
  });

  it("names each missing secret and variable, and no value", () => {
    const { STAGING_DATABASE_URL: _a, PRODUCTION_DB_HOST: _b, ...rest } = ALL;
    const run = check({ ...rest, STAGING_HQ_GUEST_DB_PASSWORD: "" });
    expect(run.status).toBe(1);
    expect(run.stdout).toContain("Missing secret: STAGING_DATABASE_URL\n");
    expect(run.stdout).toContain("Missing secret: STAGING_HQ_GUEST_DB_PASSWORD\n");
    expect(run.stdout).toContain("Missing variable: PRODUCTION_DB_HOST");
    expect(run.stdout).not.toContain("Missing secret: STAGING_ANTHROPIC_API_KEY");
  });

  it("never asks for a production secret: the production names alone do not satisfy it", () => {
    const run = check({ DATABASE_URL: "x", CLOUDFLARE_API_TOKEN: "x", ANTHROPIC_API_KEY: "x" });
    expect(run.status).toBe(1);
    expect(run.stdout).toContain("Missing secret: STAGING_DATABASE_URL");
  });

  it("the Neon names are needed only when the run resets the branch", () => {
    expect(check({ ...ALL, RESET_FROM_PRODUCTION: "false" }).status).toBe(0);
    const run = check({ ...ALL, RESET_FROM_PRODUCTION: "true" });
    expect(run.status).toBe(1);
    expect(run.stdout).toContain("Missing secret: STAGING_NEON_API_KEY");
    expect(run.stdout).toContain("Missing secret: STAGING_NEON_BRANCH_ID");
    const ok = check({ ...ALL, ...NEON, RESET_FROM_PRODUCTION: "true" });
    expect(ok.status).toBe(0);
    expect(ok.stdout).toBe("All 12 staging secrets and 3 variables are set.\n");
  });
});

describe("refuseProductionHost", () => {
  it("lets a different database through, and answers its host", () => {
    expect(refuseProductionHost(STAGING_URL, PROD_HOST)).toBe(
      "ep-ornek-stage-654321.eu-central-1.aws.neon.tech",
    );
  });

  it("refuses the production host, whatever the case, the pooler or the form it was typed in", () => {
    const prod = `postgres://u:p@${PROD_HOST}/neondb`;
    expect(() => refuseProductionHost(prod, PROD_HOST)).toThrow(/production database/);
    expect(() => refuseProductionHost(prod, PROD_HOST.toUpperCase())).toThrow(
      /production database/,
    );
    expect(() => refuseProductionHost(prod, `postgres://x@${PROD_HOST}:5432/neondb`)).toThrow(
      /production database/,
    );
    const pooled = `postgres://u:p@${PROD_HOST.replace("-123456", "-123456-pooler")}/neondb`;
    expect(() => refuseProductionHost(pooled, PROD_HOST)).toThrow(/production database/);
  });

  it("stops when PRODUCTION_DB_HOST is empty or the staging address is not an address", () => {
    expect(() => refuseProductionHost(STAGING_URL, "  ")).toThrow(/PRODUCTION_DB_HOST is empty/);
    expect(() => refuseProductionHost("", PROD_HOST)).toThrow(DeployError);
  });

  it("never puts the password in its message", () => {
    try {
      refuseProductionHost(`postgres://u:ornek-secret@${PROD_HOST}/neondb`, PROD_HOST);
      expect.unreachable();
    } catch (e) {
      expect(String(e)).not.toContain("ornek-secret");
    }
  });
});

/** A GitHub expression, built apart so that no template-looking string stands in the code. */
const expr = (inside: string) => ["$", "{{ ", inside, " }}"].join("");

describe("the staging workflow names nothing of production", () => {
  it("the file in the repository is clean", () => {
    expect(workflowFaults(WORKFLOW)).toEqual([]);
  });

  it("runs the check on itself, the host guard and the reset, from any branch", () => {
    expect(WORKFLOW).toContain(
      "scripts/staging.ts lint-workflow .github/workflows/deploy-staging.yml",
    );
    expect(WORKFLOW).toContain("scripts/staging.ts guard-host");
    expect(WORKFLOW).toContain("scripts/staging.ts neon-reset");
    expect(WORKFLOW).toContain("inputs.reset_from_production");
    expect(WORKFLOW).not.toMatch(/github\.ref\s*[=!]=/);
    expect(WORKFLOW).toMatch(/^\s*environment: staging$/m);
  });

  it("every action is pinned to a commit", () => {
    const uses = [...WORKFLOW.matchAll(/^\s*- uses: (\S+)/gm)].map((m) => m[1] ?? "");
    expect(uses.length).toBeGreaterThan(0);
    for (const u of uses) expect(u).toMatch(/@[0-9a-f]{40}$/);
  });

  it("every wrangler deploy goes to the staging environment", () => {
    const deploys = WORKFLOW.split("\n").filter(
      (l) => /wrangler deploy/.test(l) && !l.trim().startsWith("#"),
    );
    expect(deploys.length).toBe(2);
    for (const l of deploys) expect(l).toContain("--env staging");
  });

  it("finds the production environment, a production secret and a loose variable", () => {
    const bad = (extra: string) => workflowFaults(`${WORKFLOW}\n${extra}\n`);
    expect(bad("      environment: production").join("\n")).toMatch(/not exactly staging/);
    expect(bad(`      environment: ${expr("vars.DEPLOY_ENVIRONMENT")}`).join("\n")).toMatch(
      /not exactly staging/,
    );
    expect(bad(`      X: ${expr("secrets.DATABASE_URL")}`).join("\n")).toMatch(/DATABASE_URL/);
    expect(bad(`      X: ${expr("secrets.CLOUDFLARE_API_TOKEN")}`).join("\n")).toMatch(
      /CLOUDFLARE_API_TOKEN/,
    );
    expect(bad(`      X: ${expr("vars.CF_ACCESS_AUD")}`).join("\n")).toMatch(/CF_ACCESS_AUD/);
    expect(bad("      run: echo production").length).toBeGreaterThan(0);
    expect(bad(`      X: ${expr("secrets.STAGING_DATABASE_URL")}`)).toEqual([]);
    expect(bad("      # production is only said in a comment")).toEqual([]);
  });

  it("finds a workflow with no staging environment at all", () => {
    expect(workflowFaults("jobs:\n  a:\n    runs-on: x\n")).toContain(
      "no job uses the environment staging",
    );
  });
});

function fakeNeon(branch: Record<string, unknown>, states: string[] = ["resetting", "ready"]) {
  const calls: { method: string; path: string; body?: unknown }[] = [];
  const fetcher: Fetch = async (url, init) => {
    const path = url.replace("https://console.neon.tech/api/v2", "");
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, path, body });
    expect((init?.headers as Record<string, string> | undefined)?.authorization).toBe(
      "Bearer ornek-key",
    );
    if (method === "POST") return Response.json({ branch, operations: [] });
    const state =
      calls.filter((c) => c.method === "GET").length > 1 ? states.shift() : branch.current_state;
    return Response.json({ branch: { ...branch, current_state: state ?? "ready" } });
  };
  return { fetcher, calls };
}
const reset = (fetcher: Fetch) =>
  resetStaging({
    fetcher,
    apiKey: "ornek-key",
    projectId: "ornek-project-123",
    branchId: "br-ornek-456",
    say: () => {},
    waitMs: 0,
  });

describe("resetStaging", () => {
  const BRANCH = {
    id: "br-ornek-456",
    name: "staging",
    parent_id: "br-ornek-main",
    current_state: "ready",
  };

  it("restores to the parent's head, then waits until the branch is ready", async () => {
    const { fetcher, calls } = fakeNeon(BRANCH);
    await reset(fetcher);
    const post = calls.find((c) => c.method === "POST");
    expect(post?.path).toBe("/projects/ornek-project-123/branches/br-ornek-456/restore");
    expect(post?.body).toEqual({ source_branch_id: "br-ornek-main" });
    expect(calls.filter((c) => c.method === "GET").length).toBeGreaterThanOrEqual(3);
  });

  it("sends nothing when the branch is the default, primary or protected one", async () => {
    for (const flag of ["default", "primary", "protected"]) {
      const { fetcher, calls } = fakeNeon({ ...BRANCH, [flag]: true });
      await expect(reset(fetcher)).rejects.toThrow(/would be production/);
      expect(calls.some((c) => c.method === "POST")).toBe(false);
    }
  });

  it("sends nothing when the branch is not named staging or has no parent", async () => {
    const a = fakeNeon({ ...BRANCH, name: "main" });
    await expect(reset(a.fetcher)).rejects.toThrow(/not "staging"/);
    expect(a.calls.some((c) => c.method === "POST")).toBe(false);
    const b = fakeNeon({ ...BRANCH, parent_id: undefined });
    await expect(reset(b.fetcher)).rejects.toThrow(/no parent/);
    expect(b.calls.some((c) => c.method === "POST")).toBe(false);
  });

  it("stops with Neon's own message when Neon refuses, and when the ids are not plain", async () => {
    const refuse: Fetch = async () =>
      Response.json({ code: "UNAUTHORIZED", message: "bad key" }, { status: 401 });
    await expect(reset(refuse)).rejects.toThrow(/401.*UNAUTHORIZED bad key/);
    await expect(
      resetStaging({
        fetcher: refuse,
        apiKey: "k",
        projectId: "../x",
        branchId: "br-1",
        say: () => {},
      }),
    ).rejects.toThrow(/not a plain Neon id/);
  });

  it("stops when the branch never gets ready", async () => {
    const { fetcher } = fakeNeon(BRANCH, Array(10).fill("resetting"));
    await expect(
      resetStaging({
        fetcher,
        apiKey: "ornek-key",
        projectId: "p1",
        branchId: "br-1",
        say: () => {},
        tries: 3,
        waitMs: 0,
      }),
    ).rejects.toThrow(/still "resetting"/);
  });
});

describe("the staging target", () => {
  it("DEPLOY_TARGET picks the target, and anything else stops", () => {
    expect(targetOf({})).toBe(PRODUCTION);
    expect(targetOf({ DEPLOY_TARGET: "" })).toBe(PRODUCTION);
    expect(targetOf({ DEPLOY_TARGET: "staging" })).toBe(STAGING);
    expect(() => targetOf({ DEPLOY_TARGET: "prod" })).toThrow(/staging or production/);
  });

  const TEMPLATE = readFileSync(join(REPO_ROOT, "services", "access", "wrangler.jsonc"), "utf8");
  const VALUES = {
    hyperdriveId: "f".repeat(32),
    teamDomain: "t.example.com",
    audience: "a".repeat(64),
  };

  it("the settings file: staging fills in its own section and leaves production's alone", () => {
    const text = deployConfig(TEMPLATE, VALUES, STAGING);
    const at = text.indexOf('"env": {');
    expect(text.slice(0, at)).toContain(PLACEHOLDER_ID);
    expect(text.slice(at)).not.toContain(PLACEHOLDER_ID);
    expect(text.slice(at)).toContain(VALUES.hyperdriveId);
    expect(text.slice(at)).toContain("hq-files-staging");
  });

  it("the settings file: production fills in its own part and leaves staging's alone", () => {
    const text = deployConfig(TEMPLATE, VALUES);
    const at = text.indexOf('"env": {');
    expect(text.slice(0, at)).toContain(VALUES.hyperdriveId);
    expect(text.slice(at)).toContain(PLACEHOLDER_ID);
  });

  it("the staging section shares nothing with production", () => {
    const at = TEMPLATE.indexOf('"env": {');
    const staging = TEMPLATE.slice(at);
    expect(staging).toContain('"hq-access-staging"');
    expect(staging).toContain("hq-staging.newworker.site");
    expect(staging).not.toMatch(/"hq-files"/);
    expect(staging).not.toMatch(/"pattern": "hq\.newworker\.site"/);
    const record = readFileSync(join(REPO_ROOT, "infra", "record", "wrangler.jsonc"), "utf8");
    const rs = record.slice(record.indexOf('"env": {'));
    expect(rs).toContain('"hq-record-staging"');
    expect(rs).toContain('"R2_BUCKET": "hq-files-staging"');
    expect(rs).not.toMatch(/"hq-files"|"name": "hq-record"/);
  });

  it("the Hyperdrive config is hq-staging, and the Access check asks the staging address", async () => {
    const seen: string[] = [];
    let stored: Record<string, unknown> | null = null;
    const fake: Fetch = async (url, init) => {
      seen.push(`${init?.method ?? "GET"} ${url}`);
      if (init?.method === "POST")
        stored = { id: "1".repeat(32), ...JSON.parse(String(init.body)) };
      const result = stored
        ? url.endsWith("/configs") && init?.method !== "POST"
          ? [stored]
          : stored
        : [];
      return Response.json({ success: true, result });
    };
    await ensureHyperdrive({
      fetcher: fake,
      token: "t",
      accountId: "0123456789abcdef0123456789abcdef",
      origin: { host: "h.example.com", port: 5432, database: "neondb" },
      accessPassword: "p",
      say: () => {},
      target: STAGING,
    });
    expect(seen.some((s) => s.startsWith("POST"))).toBe(true);
    expect((stored as { name?: string } | null)?.name).toBe("hq-staging");

    const asked: string[] = [];
    await checkAccessInFront({
      fetcher: async (url) => {
        asked.push(url);
        return new Response(null, {
          status: 302,
          headers: { location: "https://t.cloudflareaccess.com/cdn-cgi/access/login/x" },
        });
      },
      teamDomain: "t.cloudflareaccess.com",
      say: () => {},
      target: STAGING,
    });
    expect(asked).toEqual(["https://hq-staging.newworker.site/"]);
  });
});
