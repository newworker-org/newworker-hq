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
  ensureGuestHyperdrive,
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
    STAGING_HQ_SERPER_KEY: "x",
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

  it("a missing STAGING_HQ_SERPER_KEY is a note, not a stop", () => {
    const { STAGING_HQ_SERPER_KEY: _drop, ...without } = ALL;
    const run = check(without);
    expect(run.status).toBe(0);
    expect(run.stdout).toContain("Note: STAGING_HQ_SERPER_KEY is not in GitHub.");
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

  it("compares the Neon endpoint id: a trailing dot, the cell form and the pooler are the same database", () => {
    const withHost = (host: string) => `postgres://u:p@${host}/neondb`;
    expect(() => refuseProductionHost(withHost(`${PROD_HOST}.`), PROD_HOST)).toThrow(
      /production database/,
    );
    expect(() => refuseProductionHost(withHost(PROD_HOST), `${PROD_HOST}.`)).toThrow(
      /production database/,
    );
    // The cell form: the endpoint id, then ".c-2.", then the region.
    const cell = PROD_HOST.replace(".eu-central-1.", ".c-2.eu-central-1.");
    expect(cell).toContain(".c-2.");
    expect(() => refuseProductionHost(withHost(cell), PROD_HOST)).toThrow(/production database/);
    expect(() =>
      refuseProductionHost(withHost(cell.replace("-123456.", "-123456-pooler.")), PROD_HOST),
    ).toThrow(/production database/);
    expect(() => refuseProductionHost(withHost(PROD_HOST), cell)).toThrow(/production database/);
  });

  it("refuses any address with an options= parameter, whatever its spelling", () => {
    const stage = "ep-ornek-stage-654321.eu-central-1.aws.neon.tech";
    const prodId = PROD_HOST.split(".")[0];
    for (const query of [
      `options=endpoint%3D${prodId}`,
      `sslmode=require&options=endpoint%3D${prodId}`,
      `OPTIONS=endpoint%3D${prodId}`,
      "options=",
      "%6Fptions=endpoint%3Dep-x",
    ]) {
      expect(() =>
        refuseProductionHost(`postgres://u:p@${stage}/neondb?${query}`, PROD_HOST),
      ).toThrow(/options=/);
    }
    expect(refuseProductionHost(`postgres://u:p@${stage}/neondb?sslmode=require`, PROD_HOST)).toBe(
      stage,
    );
  });

  it("stops when PRODUCTION_DB_HOST is empty or the staging address is not an address", () => {
    expect(() => refuseProductionHost(STAGING_URL, "  ")).toThrow(/PRODUCTION_DB_HOST is empty/);
    expect(() => refuseProductionHost("", PROD_HOST)).toThrow(DeployError);
  });

  it("never puts the password in its message", () => {
    const refuse = () =>
      refuseProductionHost(`postgres://u:ornek-secret@${PROD_HOST}/neondb`, PROD_HOST);
    expect(refuse).toThrow(/production database/);
    expect(refuse).not.toThrow(/ornek-secret/);
  });
});

/** A GitHub expression, built apart so that no template-looking string stands in the code. */
const expr = (inside: string) => ["$", "{{ ", inside, " }}"].join("");

describe("the staging workflow names nothing of production", () => {
  it("the file in the repository is clean", () => {
    expect(workflowFaults(WORKFLOW)).toEqual([]);
  });

  it("runs the check on itself, the host guard and the reset, on the branch staging only", () => {
    expect(WORKFLOW).toContain(
      "scripts/staging.ts lint-workflow .github/workflows/deploy-staging.yml",
    );
    expect(WORKFLOW).toContain("scripts/staging.ts guard-host");
    expect(WORKFLOW).toContain("scripts/staging.ts neon-reset");
    expect(WORKFLOW).toContain("inputs.reset_from_production");
    // Only the branch staging: the deploy job runs on it alone, any other branch gets a plain
    // refusal from a job with no environment and no secret.
    expect(WORKFLOW).toMatch(/^\s*branches: \[staging\]$/m);
    expect(WORKFLOW).toMatch(/^\s*if: github\.ref == 'refs\/heads\/staging'$/m);
    expect(WORKFLOW).toMatch(/^\s*if: github\.ref != 'refs\/heads\/staging'$/m);
    const notStaging = WORKFLOW.slice(
      WORKFLOW.indexOf("  not-staging:"),
      WORKFLOW.indexOf("  deploy-staging:"),
    );
    expect(notStaging).toContain("exit 1");
    expect(notStaging).not.toMatch(/secrets\.|environment:/);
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
    // The Worker, the file reader and the worker loop.
    expect(deploys.length).toBe(3);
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

function fakeNeon(
  branch: Record<string, unknown>,
  states: string[] = ["resetting", "ready"],
  options: { parent?: Record<string, unknown>; operations?: string[][] } = {},
) {
  const calls: { method: string; path: string; body?: unknown }[] = [];
  const parent = options.parent ?? { id: "br-ornek-main", name: "main", default: true };
  // The statuses each operation shows, one list a poll, the last one kept.
  const operations = options.operations ?? [["running", "finished"]];
  const polls: Record<string, number> = {};
  let branchGets = 0;
  const fetcher: Fetch = async (url, init) => {
    const path = url.replace("https://console.neon.tech/api/v2", "");
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, path, body });
    expect((init?.headers as Record<string, string> | undefined)?.authorization).toBe(
      "Bearer ornek-key",
    );
    if (method === "POST") {
      return Response.json({
        branch,
        operations: operations.map((_, i) => ({ id: `op-ornek-${i}`, status: "running" })),
      });
    }
    const op = /\/operations\/op-ornek-(\d+)$/.exec(path);
    if (op) {
      const i = Number(op[1]);
      const seen = polls[i] ?? 0;
      polls[i] = seen + 1;
      const list = operations[i] ?? ["finished"];
      return Response.json({
        operation: { id: `op-ornek-${i}`, status: list[Math.min(seen, list.length - 1)] },
      });
    }
    if (path.endsWith(`/branches/${String(parent.id)}`)) return Response.json({ branch: parent });
    branchGets++;
    // The first read is the branch as it is; later reads follow the states.
    const state = branchGets > 1 ? states.shift() : branch.current_state;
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

  it("polls the operations the call started until they are finished, before it looks at the branch", async () => {
    const { fetcher, calls } = fakeNeon(BRANCH, ["ready"], {
      operations: [
        ["running", "running", "finished"],
        ["running", "finished"],
      ],
    });
    await reset(fetcher);
    const paths = calls.map((c) => c.path);
    const ops = paths.filter((p) => p.includes("/operations/"));
    expect(ops.filter((p) => p.endsWith("op-ornek-0")).length).toBe(3);
    expect(ops.filter((p) => p.endsWith("op-ornek-1")).length).toBe(2);
    const lastOp = paths.map((p) => p.includes("/operations/")).lastIndexOf(true);
    const firstReady = paths.findIndex((p, i) => i > 1 && p.endsWith("/branches/br-ornek-456"));
    expect(firstReady).toBeGreaterThan(lastOp);
  });

  it("stops when an operation fails or never finishes, even if the branch says ready", async () => {
    const failed = fakeNeon(BRANCH, ["ready"], { operations: [["running", "failed"]] });
    await expect(reset(failed.fetcher)).rejects.toThrow(/ended as "failed"/);
    const stuck = fakeNeon(BRANCH, ["ready"], { operations: [["running"]] });
    await expect(
      resetStaging({
        fetcher: stuck.fetcher,
        apiKey: "ornek-key",
        projectId: "p1",
        branchId: "br-ornek-456",
        say: () => {},
        tries: 3,
        waitMs: 0,
      }),
    ).rejects.toThrow(/operation of the reset is still "running"/);
  });

  it("sends nothing when the parent is not the default branch", async () => {
    const { fetcher, calls } = fakeNeon(BRANCH, ["ready"], {
      parent: { id: "br-ornek-main", name: "dev", default: false },
    });
    await expect(reset(fetcher)).rejects.toThrow(/not the project's default branch/);
    expect(calls.some((c) => c.method === "POST")).toBe(false);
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

describe("the guest's Hyperdrive config on staging", () => {
  it("is hq-guest-staging, as hq_guest with caching off, and touches no production config", async () => {
    const seen: string[] = [];
    const production = [
      { id: "2".repeat(32), name: "hq-access" },
      { id: "3".repeat(32), name: "hq-guest" },
    ];
    let stored: Record<string, unknown> | null = null;
    let sent: Record<string, unknown> | null = null;
    const fake: Fetch = async (url, init) => {
      seen.push(`${init?.method ?? "GET"} ${url}`);
      if (init?.method === "POST") {
        sent = JSON.parse(String(init.body));
        stored = { id: "1".repeat(32), ...sent };
      }
      const listing = url.endsWith("/configs") && init?.method !== "POST";
      const result = listing ? (stored ? [...production, stored] : production) : (stored ?? []);
      return Response.json({ success: true, result });
    };
    await ensureGuestHyperdrive({
      fetcher: fake,
      token: "t",
      accountId: "0123456789abcdef0123456789abcdef",
      origin: { host: "h.example.com", port: 5432, database: "neondb" },
      guestPassword: "p",
      say: () => {},
      target: STAGING,
    });
    const body = sent as unknown as { name: string; origin: { user: string }; caching: unknown };
    expect(body.name).toBe("hq-guest-staging");
    expect(body.origin.user).toBe("hq_guest");
    expect(body.caching).toEqual({ disabled: true });
    for (const c of production) expect(seen.filter((s) => s.includes(c.id))).toEqual([]);
  });

  it("the staging workflow hands the cloudflare step the staging guest password only", () => {
    const workflow = readFileSync(
      join(REPO_ROOT, ".github", "workflows", "deploy-staging.yml"),
      "utf8",
    );
    const step = workflow.slice(workflow.indexOf("- name: Hyperdrive and the Worker's settings"));
    const env = step.slice(0, step.indexOf("- name:", 10));
    expect(env).toContain("HQ_GUEST_DB_PASSWORD: ${{ secrets.STAGING_HQ_GUEST_DB_PASSWORD }}");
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
    guestHyperdriveId: "e".repeat(32),
    teamDomain: "t.example.com",
    audience: "a".repeat(64),
  };

  it("the settings file: staging fills in its own section and leaves production's alone", () => {
    const text = deployConfig(TEMPLATE, VALUES, STAGING);
    const at = text.indexOf('"env": {');
    expect(text.slice(0, at)).toContain(PLACEHOLDER_ID);
    expect(text.slice(at)).not.toContain(PLACEHOLDER_ID);
    expect(text.slice(at)).toContain(VALUES.hyperdriveId);
    expect(text.slice(at)).toContain(VALUES.guestHyperdriveId);
    expect(text.slice(0, at)).not.toContain(VALUES.guestHyperdriveId);
    expect(text.slice(at)).toContain("hq-files-staging");
  });

  it("the settings file: production fills in its own part and leaves staging's alone", () => {
    const text = deployConfig(TEMPLATE, VALUES);
    const at = text.indexOf('"env": {');
    expect(text.slice(0, at)).toContain(VALUES.hyperdriveId);
    expect(text.slice(0, at)).toContain(VALUES.guestHyperdriveId);
    expect(text.slice(at)).not.toContain(VALUES.guestHyperdriveId);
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
    // Production's own config, already there under its own name: staging must not touch it.
    const productionConfig = { id: "2".repeat(32), name: "hq-access" };
    let stored: Record<string, unknown> | null = null;
    const fake: Fetch = async (url, init) => {
      seen.push(`${init?.method ?? "GET"} ${url}`);
      if (init?.method === "POST")
        stored = { id: "1".repeat(32), ...JSON.parse(String(init.body)) };
      const listing = url.endsWith("/configs") && init?.method !== "POST";
      const result = listing
        ? stored
          ? [productionConfig, stored]
          : [productionConfig]
        : (stored ?? []);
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
    // Nothing was sent to the config named like production's.
    expect(seen.filter((s) => s.includes(productionConfig.id))).toEqual([]);
    expect(seen.filter((s) => !s.startsWith("GET") && !s.startsWith("POST"))).toEqual([]);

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
