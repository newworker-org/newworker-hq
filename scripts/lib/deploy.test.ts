// The deploy's own code (scripts/lib/deploy.ts, scripts/deploy-check.sh), without Cloudflare:
// Cloudflare's API is a fake made in the test. No database and no network.

import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { REPO_ROOT } from "./config.js";
import {
  accessDatabaseUrl,
  checkAccessInFront,
  checkWorkerSettings,
  DeployError,
  deployConfig,
  directOrigin,
  ensureGuestHyperdrive,
  ensureHyperdrive,
  type Fetch,
  GUEST_HYPERDRIVE_NAME,
  HYPERDRIVE_NAME,
  PLACEHOLDER_ID,
  PRODUCTION,
  recordDatabaseUrl,
  recordSecrets,
  STAGING,
  workerSecrets,
  workSecrets,
} from "./deploy.js";

const NEON =
  "postgres://neondb_owner:ornek-pass@ep-ornek-123456.eu-central-1.aws.neon.tech/neondb?sslmode=require";
const ACCOUNT = "0123456789abcdef0123456789abcdef";
const ID = "fedcba9876543210fedcba9876543210";
const PASSWORD = "ornek-access-password";
const GUEST_PASSWORD = "ornek-guest-password";
const GUEST_ID = "abcdef0123456789abcdef0123456789";

const IN_ENV =
  "This run reads from the environment production (the repository variable DEPLOY_ENVIRONMENT is production).";
const NO_ENV_UNSET =
  "This run uses no environment, so it reads only the repository's own secrets and variables: the repository variable DEPLOY_ENVIRONMENT is not set.";

describe("the deploy's first step names each missing secret", () => {
  const ALL = {
    CLOUDFLARE_API_TOKEN: "x",
    CLOUDFLARE_ACCOUNT_ID: "x",
    DATABASE_URL: "x",
    ANTHROPIC_API_KEY: "x",
    HQ_ACCESS_DB_PASSWORD: "x",
    HQ_GUEST_DB_PASSWORD: "x",
    HQ_RECORD_DB_PASSWORD: "x",
    R2_ACCESS_KEY_ID: "x",
    R2_SECRET_ACCESS_KEY: "x",
    CF_ACCESS_TEAM_DOMAIN: "x",
    CF_ACCESS_AUD: "x",
    HQ_SERPER_KEY: "x",
  };
  const check = (env: Record<string, string>) =>
    spawnSync("bash", [join(REPO_ROOT, "scripts", "deploy-check.sh")], {
      env: { PATH: process.env.PATH ?? "", ...env },
      encoding: "utf8",
    });

  it("all there: it passes", () => {
    const run = check(ALL);
    expect(run.status).toBe(0);
    expect(run.stdout).toBe(`${NO_ENV_UNSET}\nAll 9 secrets and 2 variables are set.\n`);
  });

  it("a missing HQ_SERPER_KEY is a note, not a stop", () => {
    const { HQ_SERPER_KEY: _drop, ...without } = ALL;
    const run = check(without);
    expect(run.status).toBe(0);
    expect(run.stdout).toContain(
      "Note: HQ_SERPER_KEY is not in GitHub. The deploy keeps the one set in Cloudflare on hq-work, if any.\n",
    );
    expect(run.stdout).toContain("All 9 secrets and 2 variables are set.");
    expect(check(ALL).stdout).not.toContain("Note:");
  });

  it("the first line says which place it reads from, and why", () => {
    const first = (env: Record<string, string>) => check({ ...ALL, ...env }).stdout.split("\n")[0];
    expect(first({ DEPLOY_ENVIRONMENT: "production" })).toBe(IN_ENV);
    expect(first({ DEPLOY_ENVIRONMENT: "Production" })).toBe(IN_ENV); // GitHub compares without case
    expect(first({})).toBe(NO_ENV_UNSET);
    expect(first({ DEPLOY_ENVIRONMENT: "" })).toBe(NO_ENV_UNSET);
    expect(first({ DEPLOY_ENVIRONMENT: "staging" })).toBe(
      'This run uses no environment, so it reads only the repository\'s own secrets and variables: the repository variable DEPLOY_ENVIRONMENT is "staging", not production.',
    );
  });

  it("two secrets missing, no environment: it says how to get to the environment, or to repository secrets", () => {
    const run = check({ ...ALL, R2_ACCESS_KEY_ID: "", R2_SECRET_ACCESS_KEY: "" });
    expect(run.status).toBe(1);
    expect(run.stdout.split("\n")[0]).toBe(NO_ENV_UNSET);
    expect(run.stdout.match(/^Missing .*$/gm)).toEqual([
      "Missing secret: R2_ACCESS_KEY_ID",
      "Missing secret: R2_SECRET_ACCESS_KEY",
    ]);
    expect(run.stdout).toContain("Set the repository variable DEPLOY_ENVIRONMENT to production");
    expect(run.stdout).toContain("Repository variables. Not inside the");
    expect(run.stdout).toContain("add each missing name as a repository secret");
    expect(run.stdout).not.toContain("Environments, production");
  });

  it("two secrets missing, environment in use: it says to add them under Environments, production", () => {
    const run = check({
      ...ALL,
      DEPLOY_ENVIRONMENT: "production",
      R2_ACCESS_KEY_ID: "",
      R2_SECRET_ACCESS_KEY: "",
    });
    expect(run.status).toBe(1);
    expect(run.stdout.split("\n")[0]).toBe(IN_ENV);
    expect(run.stdout).toContain("Settings, Environments, production.");
    expect(run.stdout).not.toContain("Set the repository variable DEPLOY_ENVIRONMENT");
    expect(run.stdout).not.toContain("add each missing name as a repository secret");
  });

  it("never prints a value, a length or a part of one, in either place", () => {
    for (const DEPLOY_ENVIRONMENT of ["production", "", "staging"]) {
      const run = check({
        ...ALL,
        DEPLOY_ENVIRONMENT,
        HQ_GUEST_DB_PASSWORD: "",
        ANTHROPIC_API_KEY: "sk-ant-ornek-secret",
        DATABASE_URL: "postgres://ornek:ornek-pass@host/db",
      });
      expect(run.stdout + run.stderr).not.toMatch(/sk-ant|ornek-pass|ornek-secret/);
    }
  });

  it("none there: it stops and names all eleven", () => {
    const run = check({});
    expect(run.status).toBe(1);
    for (const name of Object.keys(ALL)) expect(run.stdout).toContain(name);
    expect(run.stdout).toContain("Missing secret: CLOUDFLARE_API_TOKEN\n");
    expect(run.stdout).toContain(
      "Missing variable: CF_ACCESS_AUD (a variable or a secret, either works)\n",
    );
  });

  it("an empty value counts as missing, and no value is printed", () => {
    const run = check({
      ...ALL,
      HQ_GUEST_DB_PASSWORD: "",
      ANTHROPIC_API_KEY: "sk-ant-ornek-secret",
    });
    expect(run.status).toBe(1);
    expect(run.stdout.match(/^Missing .*$/gm)).toEqual(["Missing secret: HQ_GUEST_DB_PASSWORD"]);
    expect(run.stdout).not.toContain("sk-ant-ornek-secret");
  });

  it("the workflow hands the script every name it asks for, and runs it first", () => {
    const workflow = readFileSync(join(REPO_ROOT, ".github", "workflows", "deploy.yml"), "utf8");
    for (const name of Object.keys(ALL)) {
      // The two Access values are not secret, so they are variables, but one saved as a secret
      // works too: people put them there (2026-11-27).
      const from = name.startsWith("CF_ACCESS_")
        ? `vars.${name} || secrets.${name}`
        : `secrets.${name}`;
      expect(workflow).toContain(`${name}: \${{ ${from} }}`);
    }
    // No step reads them only one way.
    expect(workflow).not.toMatch(/\$\{\{ (?:vars|secrets)\.CF_ACCESS_\w+ \}\}/);
    // The place is not a secret: it comes from the variable the environment line reads.
    expect(workflow).toContain(`DEPLOY_ENVIRONMENT: \${{ vars.DEPLOY_ENVIRONMENT }}`);
    expect(workflow).not.toContain("secrets.DEPLOY_ENVIRONMENT");
    const job = workflow.slice(workflow.indexOf("\n  deploy:\n"));
    const steps = [...job.matchAll(/^\s+- (?:name|uses): (.+)$/gm)].map((m) => m[1]);
    expect(steps[0]).toMatch(/^actions\/checkout@[0-9a-f]{40} # v7/);
    expect(steps[1]).toBe("Stop if a secret is missing");
    // By hand, or by itself after a green check of main (task S2.4, ruling W19); never on a push or a pull request.
    expect(workflow).toMatch(
      /^on:\n(?: {2}#.*\n)* {2}workflow_run:\n {4}workflows: \[ci\]\n {4}types: \[completed\]\n {4}branches: \[main\]\n {2}workflow_dispatch:/m,
    );
    expect(workflow).not.toMatch(/^\s+(push|pull_request|schedule):/m);
  });

  it("the deploy job runs only from main, in production or no environment, and every action is pinned", () => {
    const workflow = readFileSync(join(REPO_ROOT, ".github", "workflows", "deploy.yml"), "utf8");
    const deploy = workflow.slice(
      workflow.indexOf("\n  deploy:\n"),
      workflow.indexOf("\n    steps:\n", workflow.indexOf("\n  deploy:\n")),
    );
    expect(deploy).toContain("!cancelled() && github.ref == 'refs/heads/main' && (");
    expect(deploy).toContain("(github.event_name == 'workflow_dispatch' && !inputs.roll_back) ||");
    expect(deploy).toContain(
      "(github.event_name == 'workflow_run' && needs.fresh.outputs.go == 'true'))",
    );
    expect(deploy).toContain(
      "    environment: ${{ vars.DEPLOY_ENVIRONMENT == 'production' && 'production' || '' }}\n",
    );
    expect(workflow).toContain("  not-main:\n    if: github.ref != 'refs/heads/main'\n");
    const uses = [...workflow.matchAll(/uses: (\S+)/g)].map((m) => m[1] ?? "");
    expect(uses.length).toBeGreaterThanOrEqual(3);
    for (const action of uses) expect(action).toMatch(/^[\w-]+\/[\w-]+@[0-9a-f]{40}$/);
    expect(workflow).toContain("persist-credentials: false");
  });
});

describe("the things count step (T8-5)", () => {
  it("runs only when ticked, numbers only for our own Brain, with no value from the run in its command", () => {
    const workflow = readFileSync(join(REPO_ROOT, ".github", "workflows", "deploy.yml"), "utf8");
    expect(workflow).toMatch(
      /\n {6}things_count:\n {8}description: .*\n {8}type: boolean\n {8}default: false\n/,
    );
    const at = workflow.indexOf("- name: Our Brain's things count (read only, numbers only)");
    expect(at).toBeGreaterThan(0);
    const step = workflow.slice(at, workflow.indexOf("- name:", at + 10));
    expect(step).toContain(`if: \${{ inputs.things_count }}`);
    // A report, not a gate: the status after it runs either way.
    expect(step).toContain("continue-on-error: true");
    expect(step).toContain("timeout-minutes: 3");
    expect(step).toContain("run: pnpm exec tsx scripts/deploy.ts things-count\n");
    // Nothing from the run or the input goes into the command.
    const run = step.slice(step.indexOf("run:"), step.indexOf("env:"));
    expect(run).not.toContain("${{");
    // No page for the run's summary: the repository is public, and so are its run summaries.
    expect(workflow).not.toContain("GITHUB_STEP_SUMMARY");
    // Only the two values the hq_access sign-in needs; no Cloudflare token, no model key.
    expect([...step.matchAll(/secrets\.(\w+)/g)].map((m) => m[1])).toEqual([
      "DATABASE_URL",
      "HQ_ACCESS_DB_PASSWORD",
    ]);
    expect(workflow).not.toContain("--apply");
    expect(workflow).not.toContain("engine:things");
    const script = readFileSync(join(REPO_ROOT, "scripts", "deploy.ts"), "utf8");
    expect(script).toContain('return engineThings(asAccess(), [OUR_BRAIN, "--numbers"], say);');
    expect(script).toContain('const OUR_BRAIN = "newworker";');
    expect(script).not.toContain("--apply");
    expect(script).not.toContain("--report");
    expect(script).not.toContain("--list");
  });
});

describe("the merge cards step (T8-5)", () => {
  it("runs only when ticked and never in a status-only run, makes cards for our own Brain, and never merges", () => {
    const workflow = readFileSync(join(REPO_ROOT, ".github", "workflows", "deploy.yml"), "utf8");
    expect(workflow).toMatch(
      /\n {6}merge_cards:\n {8}description: .*\n {8}type: boolean\n {8}default: false\n/,
    );
    const at = workflow.indexOf("- name: Our Brain's merge list as cards in Bekleyen");
    expect(at).toBeGreaterThan(0);
    // After the deploy steps, before the status.
    expect(at).toBeGreaterThan(workflow.indexOf("- name: Deploy the Worker"));
    expect(at).toBeLessThan(workflow.indexOf("- name: Status of the worker loop and the queues"));
    const step = workflow.slice(at, workflow.indexOf("- name:", at + 10));
    expect(step).toContain(`if: \${{ inputs.merge_cards && !inputs.status_only }}`);
    expect(step).toContain("continue-on-error: true");
    expect(step).toContain("run: pnpm exec tsx scripts/deploy.ts things-cards\n");
    expect(step.slice(step.indexOf("run:"), step.indexOf("env:"))).not.toContain("${{");
    expect([...step.matchAll(/secrets\.(\w+)/g)].map((m) => m[1])).toEqual([
      "DATABASE_URL",
      "HQ_ACCESS_DB_PASSWORD",
    ]);
    const script = readFileSync(join(REPO_ROOT, "scripts", "deploy.ts"), "utf8");
    expect(script).toContain('return engineThings(asAccess(), [OUR_BRAIN, "--suggest"], say);');
  });
});

describe("the relink step (S1.5)", () => {
  it("plans with status_only too, runs only after the deploy and never with status_only, our own Brain only", () => {
    const workflow = readFileSync(join(REPO_ROOT, ".github", "workflows", "deploy.yml"), "utf8");
    expect(workflow).toMatch(
      /\n {6}relink:\n {8}description: .*\n {8}type: choice\n {8}options:\n {10}- "off"\n {10}- plan\n {10}- run\n {8}default: "off"\n/,
    );
    expect(workflow).toMatch(
      /\n {6}relink_cap_usd:\n {8}description: .*\n {8}type: string\n {8}default: ""\n/,
    );
    const at = workflow.indexOf("- name: Our Brain's sources without links (relink, numbers only)");
    expect(at).toBeGreaterThan(workflow.indexOf("- name: Deploy the Worker"));
    expect(at).toBeGreaterThan(
      workflow.indexOf("- name: Check that Cloudflare Access stands in front"),
    );
    expect(at).toBeLessThan(workflow.indexOf("- name: Status of the worker loop and the queues"));
    const step = workflow.slice(at, workflow.indexOf("- name:", at + 10));
    expect(step).toContain(
      `if: \${{ inputs.relink == 'plan' || (inputs.relink == 'run' && !inputs.status_only) }}`,
    );
    expect(step).toContain(
      'run: pnpm exec tsx scripts/deploy.ts relink "$RELINK" "$RELINK_CAP_USD"\n',
    );
    // The inputs go through the environment, never into the command.
    expect(step.slice(step.indexOf("run:"), step.indexOf("env:"))).not.toContain("${{");
    expect([...step.matchAll(/secrets\.(\w+)/g)].map((m) => m[1])).toEqual([
      "DATABASE_URL",
      "HQ_ACCESS_DB_PASSWORD",
    ]);
    const script = readFileSync(join(REPO_ROOT, "scripts", "deploy.ts"), "utf8");
    expect(script).toContain('return engineRelink(asAccess(), [OUR_BRAIN, "--plan"], say);');
    expect(script).toContain(
      'return engineRelink(asAccess(), [OUR_BRAIN, "--run", "--cap", cap], say);',
    );
  });
});

describe("directOrigin", () => {
  it("takes Neon's direct address", () => {
    expect(directOrigin(NEON)).toEqual({
      host: "ep-ornek-123456.eu-central-1.aws.neon.tech",
      port: 5432,
      database: "neondb",
    });
  });

  it.each([
    ["not an address", "neondb", /not an address/],
    ["another scheme", "mysql://a:b@db.example.com/hq", /postgres:\/\//],
    ["this machine", "postgres://hq:hq@localhost:54329/hq", /this machine/],
    ["a second host", "postgres://a:b@db.example.com/hq?host=elsewhere.example.com", /twice/],
    [
      "Neon's pooled address",
      "postgres://a:b@ep-ornek-123456-pooler.eu-central-1.aws.neon.tech/neondb",
      /pooled address/,
    ],
    ["Hyperdrive's address", "postgres://a:b@abc.hyperdrive.local:5432/hq", /Hyperdrive/],
    ["no database", "postgres://a:b@db.example.com", /names no database/],
    ["no user", "postgres://db.example.com/hq", /names no user/],
  ])("refuses %s", (_, url, why) => {
    expect(() => directOrigin(url)).toThrow(why);
  });

  it("never puts the password in its message", () => {
    try {
      directOrigin("postgres://a:ornek-pass@ep-x-pooler.eu-central-1.aws.neon.tech/neondb");
    } catch (cause) {
      expect(String(cause)).not.toContain("ornek-pass");
    }
  });
});

type Call = { method: string; url: string; body: unknown; auth: string | null };

/** Cloudflare's Hyperdrive API, as far as the deploy uses it. */
function fakeCloudflare(start: { id: string; name: string }[], keep?: (body: never) => object) {
  const calls: Call[] = [];
  let stored: Record<string, unknown> | null = null;
  const reply = (result: unknown, status = 200) =>
    new Response(JSON.stringify({ success: status < 300, errors: [], result }), { status });
  const fetcher: Fetch = async (url, init) => {
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    const auth = new Headers(init?.headers).get("authorization");
    calls.push({ method, url, body, auth });
    if (method === "GET" && url.endsWith("/configs")) return reply(start);
    if (method === "POST") {
      stored = { id: ID, ...(keep ? keep(body as never) : body) };
      return reply(stored);
    }
    if (method === "PUT") {
      stored = { id: url.split("/").at(-1), ...(keep ? keep(body as never) : body) };
      return reply(stored);
    }
    if (method === "GET") {
      const { password: _, ...origin } = (stored?.origin ?? {}) as Record<string, unknown>;
      return reply({ ...stored, origin });
    }
    return reply(null, 404);
  };
  return { fetcher, calls };
}

const ensure = (fetcher: Fetch, lines: string[] = []) =>
  ensureHyperdrive({
    fetcher,
    token: "ornek-token",
    accountId: ACCOUNT,
    origin: directOrigin(NEON),
    accessPassword: PASSWORD,
    say: (line) => lines.push(line),
  });

describe("ensureHyperdrive", () => {
  it("makes the config when there is none: hq_access, the direct address, caching off", async () => {
    const cf = fakeCloudflare([{ id: "1".repeat(32), name: "another" }]);
    const lines: string[] = [];
    expect(await ensure(cf.fetcher, lines)).toBe(ID);
    expect(cf.calls.map((c) => c.method)).toEqual(["GET", "POST", "GET"]);
    expect(cf.calls.every((c) => c.auth === "Bearer ornek-token")).toBe(true);
    expect(cf.calls[0]?.url).toBe(
      `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/hyperdrive/configs`,
    );
    expect(cf.calls[1]?.body).toEqual({
      name: HYPERDRIVE_NAME,
      origin: {
        scheme: "postgres",
        host: "ep-ornek-123456.eu-central-1.aws.neon.tech",
        port: 5432,
        database: "neondb",
        user: "hq_access",
        password: PASSWORD,
      },
      caching: { disabled: true },
    });
    expect(lines.join("\n")).not.toContain(PASSWORD);
  });

  it("puts an existing config right, by its id, with the whole body", async () => {
    const cf = fakeCloudflare([{ id: ID, name: HYPERDRIVE_NAME }]);
    expect(await ensure(cf.fetcher)).toBe(ID);
    expect(cf.calls.map((c) => `${c.method} ${c.url.split("/configs")[1]}`)).toEqual([
      "GET ",
      `PUT /${ID}`,
      `GET /${ID}`,
    ]);
  });

  it("stops when Cloudflare kept caching on", async () => {
    const cf = fakeCloudflare([], (body: { caching: object }) => ({
      ...(body as object),
      caching: {},
    }));
    await expect(ensure(cf.fetcher)).rejects.toThrow(/caching is not off/);
  });

  it("stops when two configs carry the name", async () => {
    const cf = fakeCloudflare([
      { id: ID, name: HYPERDRIVE_NAME },
      { id: "1".repeat(32), name: HYPERDRIVE_NAME },
    ]);
    await expect(ensure(cf.fetcher)).rejects.toThrow(/2 Hyperdrive configs/);
  });

  it("says what Cloudflare refused, without the password", async () => {
    const fetcher: Fetch = async () =>
      new Response(
        JSON.stringify({
          success: false,
          errors: [{ code: 10000, message: "Authentication error" }],
        }),
        { status: 403 },
      );
    const error = await ensure(fetcher).catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(DeployError);
    expect(String(error)).toMatch(/10000 Authentication error.*Hyperdrive Edit/);
    expect(String(error)).not.toContain(PASSWORD);
    expect(String(error)).not.toContain("ornek-token");
  });

  it("refuses an account id that is not 32 hex letters, before it asks", async () => {
    const cf = fakeCloudflare([]);
    await expect(
      ensureHyperdrive({
        fetcher: cf.fetcher,
        token: "t",
        accountId: "my-account",
        origin: directOrigin(NEON),
        accessPassword: PASSWORD,
        say: () => {},
      }),
    ).rejects.toThrow(/CLOUDFLARE_ACCOUNT_ID/);
    expect(cf.calls).toEqual([]);
  });
});

const ensureGuest = (fetcher: Fetch, lines: string[] = []) =>
  ensureGuestHyperdrive({
    fetcher,
    token: "ornek-token",
    accountId: ACCOUNT,
    origin: directOrigin(NEON),
    guestPassword: GUEST_PASSWORD,
    say: (line) => lines.push(line),
  });

describe("ensureGuestHyperdrive (the share link's own config)", () => {
  it("makes hq-guest when there is none: hq_guest, the direct address, caching off", async () => {
    // The access config is there already, under its own name: the guest's is a second one.
    const cf = fakeCloudflare([{ id: "1".repeat(32), name: HYPERDRIVE_NAME }]);
    const lines: string[] = [];
    expect(await ensureGuest(cf.fetcher, lines)).toBe(ID);
    expect(cf.calls.map((c) => c.method)).toEqual(["GET", "POST", "GET"]);
    expect(cf.calls[1]?.body).toEqual({
      name: GUEST_HYPERDRIVE_NAME,
      origin: {
        scheme: "postgres",
        host: "ep-ornek-123456.eu-central-1.aws.neon.tech",
        port: 5432,
        database: "neondb",
        user: "hq_guest",
        password: GUEST_PASSWORD,
      },
      caching: { disabled: true },
    });
    // Nothing was sent to the hq_access config.
    expect(cf.calls.filter((c) => c.url.includes("1".repeat(32)))).toEqual([]);
    expect(lines.join("\n")).toContain("as hq_guest, caching off");
    expect(lines.join("\n")).not.toContain(GUEST_PASSWORD);
  });

  it("puts an existing hq-guest right, with caching off in the request", async () => {
    const cf = fakeCloudflare([
      { id: "1".repeat(32), name: HYPERDRIVE_NAME },
      { id: ID, name: GUEST_HYPERDRIVE_NAME },
    ]);
    expect(await ensureGuest(cf.fetcher)).toBe(ID);
    const put = cf.calls.find((c) => c.method === "PUT");
    if (!put) throw new Error("no PUT was sent");
    expect(put.url.endsWith(`/configs/${ID}`)).toBe(true);
    const body = put.body as { caching: unknown; origin: { user: string } };
    expect(body.caching).toEqual({ disabled: true });
    expect(body.origin.user).toBe("hq_guest");
  });

  it("stops when Cloudflare kept caching on", async () => {
    const cf = fakeCloudflare([], (body: { caching: object }) => ({
      ...(body as object),
      caching: { disabled: false },
    }));
    await expect(ensureGuest(cf.fetcher)).rejects.toThrow(/caching is not off/);
  });

  it("the deploy workflow hands the cloudflare step the guest's password", () => {
    const workflow = readFileSync(join(REPO_ROOT, ".github", "workflows", "deploy.yml"), "utf8");
    const step = workflow.slice(workflow.indexOf("- name: Hyperdrive and the Worker's settings"));
    const env = step.slice(0, step.indexOf("- name:", 10));
    expect(env).toContain("HQ_GUEST_DB_PASSWORD: ${{ secrets.HQ_GUEST_DB_PASSWORD }}");
  });

  it("stops when the config signs in as another login", async () => {
    const cf = fakeCloudflare([], (body: { origin: object }) => ({
      ...(body as object),
      origin: { ...(body as { origin: object }).origin, user: "hq_access" },
    }));
    await expect(ensureGuest(cf.fetcher)).rejects.toThrow(/it signs in as hq_access/);
  });
});

describe("the Worker's settings file", () => {
  const template = readFileSync(join(REPO_ROOT, "services", "access", "wrangler.jsonc"), "utf8");

  it("the file in the repository holds no account id, no real Hyperdrive id and no secret", () => {
    expect(template).not.toMatch(/account_id/);
    expect(template).toContain(`"id": "${PLACEHOLDER_ID}"`);
    expect(template).not.toMatch(/DEV_SIGN_IN_EMAIL"\s*:/);
    expect(template).toContain(`"HQ_ENV": "production"`);
    expect(template).toContain(`"workers_dev": false`);
  });

  it("the Worker runs next to the database in Frankfurt, and the deploy keeps that", () => {
    expect(template).toContain(`"placement": { "region": "aws:eu-central-1" }`);
    const text = deployConfig(template, {
      hyperdriveId: ID,
      guestHyperdriveId: GUEST_ID,
      teamDomain: "ornek.cloudflareaccess.com",
      audience: "ornek-aud",
    });
    expect(text).toContain(`"placement": { "region": "aws:eu-central-1" }`);
  });

  it("the deploy fills in the id and the two Access values, and changes nothing else", () => {
    const text = deployConfig(template, {
      hyperdriveId: ID,
      guestHyperdriveId: GUEST_ID,
      teamDomain: "ornek.cloudflareaccess.com",
      audience: "ornek-aud",
    });
    expect(text).toContain(`{ "binding": "HYPERDRIVE", "id": "${ID}" }`);
    expect(text).toContain(`{ "binding": "HYPERDRIVE_GUEST", "id": "${GUEST_ID}" }`);
    expect(text).toContain(`"CF_ACCESS_TEAM_DOMAIN": "ornek.cloudflareaccess.com"`);
    expect(text).toContain(`"CF_ACCESS_AUD": "ornek-aud"`);
    expect(text.split("\n").length).toBe(template.split("\n").length);
  });

  it("the deploy fills in the robot's two settings, in production and in staging", () => {
    for (const target of [PRODUCTION, STAGING]) {
      const text = deployConfig(
        template,
        {
          hyperdriveId: ID,
          guestHyperdriveId: GUEST_ID,
          teamDomain: "ornek.cloudflareaccess.com",
          audience: "ornek-aud",
          robotClientId: "ornek-robot.access",
          robotPersonEmail: "robot@example.com",
        },
        target,
      );
      expect(text).toContain(`"HQ_ROBOT_ACCESS_CLIENT_ID": "ornek-robot.access"`);
      expect(text).toContain(`"HQ_ROBOT_PERSON_EMAIL": "robot@example.com"`);
    }
  });

  it("holds the guest's binding, HYPERDRIVE_GUEST, in production and in staging", () => {
    const at = template.indexOf('"env": {');
    for (const part of [template.slice(0, at), template.slice(at)]) {
      expect(part).toContain(`{ "binding": "HYPERDRIVE", "id": "${PLACEHOLDER_ID}" }`);
      expect(part).toContain(`{ "binding": "HYPERDRIVE_GUEST", "id": "${PLACEHOLDER_ID}" }`);
    }
  });

  it("turns Cloudflare's invocation logs off in production and in staging, so a share token is never logged", () => {
    const at = template.indexOf('"env": {');
    for (const part of [template.slice(0, at), template.slice(at)]) {
      expect(part).toContain(
        '"observability": { "enabled": true, "logs": { "invocation_logs": false } }',
      );
      expect(part).not.toMatch(/"invocation_logs":\s*true/);
    }
  });

  it("stops when the guest's placeholder is missing", () => {
    expect(() =>
      deployConfig(template.replace('"binding": "HYPERDRIVE_GUEST"', '"binding": "OTHER"'), {
        hyperdriveId: ID,
        guestHyperdriveId: GUEST_ID,
        teamDomain: "a.b",
        audience: "c",
      }),
    ).toThrow(/HYPERDRIVE_GUEST.*once, not 0 times/);
  });

  it("stops when a placeholder is missing", () => {
    expect(() =>
      deployConfig(template.replace(PLACEHOLDER_ID, "x"), {
        hyperdriveId: ID,
        guestHyperdriveId: GUEST_ID,
        teamDomain: "a.b",
        audience: "c",
      }),
    ).toThrow(/once, not 0 times/);
  });

  it("an Access value cannot break out of its string", () => {
    const text = deployConfig(template, {
      hyperdriveId: ID,
      guestHyperdriveId: GUEST_ID,
      teamDomain: "ornek.cloudflareaccess.com",
      audience: 'x", "DEV_SIGN_IN_EMAIL": "ornek@example.com',
    });
    expect(text).toContain(
      String.raw`"CF_ACCESS_AUD": "x\", \"DEV_SIGN_IN_EMAIL\": \"ornek@example.com"`,
    );
  });

  it("checks the Access values the way the Worker does", () => {
    expect(
      checkWorkerSettings({
        CF_ACCESS_TEAM_DOMAIN: "https://Ornek.cloudflareaccess.com/",
        CF_ACCESS_AUD: "ornek-aud",
      }),
    ).toEqual({
      teamDomain: "ornek.cloudflareaccess.com",
      audience: "ornek-aud",
      robotClientId: "",
      robotPersonEmail: "",
    });
    expect(
      checkWorkerSettings({
        CF_ACCESS_TEAM_DOMAIN: "ornek.cloudflareaccess.com",
        CF_ACCESS_AUD: "ornek-aud",
        HQ_ROBOT_ACCESS_CLIENT_ID: "ornek-robot.access",
        HQ_ROBOT_PERSON_EMAIL: "Robot@Example.com",
      }),
    ).toMatchObject({ robotClientId: "ornek-robot.access", robotPersonEmail: "robot@example.com" });
    expect(() => checkWorkerSettings({ CF_ACCESS_TEAM_DOMAIN: "", CF_ACCESS_AUD: "" })).toThrow(
      /Worker would not start: HQ_ENV is production and Cloudflare Access is not configured/,
    );
    expect(() =>
      checkWorkerSettings({ CF_ACCESS_TEAM_DOMAIN: "not a host", CF_ACCESS_AUD: "a" }),
    ).toThrow(/plain address/);
  });
});

describe("checkAccessInFront", () => {
  const TEAM = "ornek.cloudflareaccess.com";
  const answering =
    (...answers: (Response | Error)[]): Fetch =>
    async () => {
      const next = answers.length > 1 ? answers.shift() : answers[0];
      if (next instanceof Error) throw next;
      return (next as Response).clone();
    };
  const redirect = (to: string) => new Response(null, { status: 302, headers: { location: to } });
  const run = (fetcher: Fetch) =>
    checkAccessInFront({ fetcher, teamDomain: TEAM, say: () => {}, tries: 3, waitMs: 1 });

  it("passes when the HQ sends a visitor to the Access sign-in", async () => {
    await expect(
      run(answering(redirect(`https://${TEAM}/cdn-cgi/access/login/hq.newworker.site?x=1`))),
    ).resolves.toBeUndefined();
  });

  it("stops at once when the HQ answers without a sign-in", async () => {
    await expect(run(answering(new Response("ok")))).rejects.toThrow(/Access is not in front/);
  });

  it("asks again while the address is new, then stops", async () => {
    await expect(run(answering(new Error("getaddrinfo ENOTFOUND")))).rejects.toThrow(
      /did not send .* \(last: getaddrinfo ENOTFOUND\)/,
    );
    await expect(
      run(answering(new Error("not yet"), redirect(`https://${TEAM}/cdn-cgi/access/login/x`))),
    ).resolves.toBeUndefined();
  });

  it("a redirect elsewhere does not count", async () => {
    await expect(run(answering(redirect("https://ornek.example.com/")))).rejects.toThrow(
      /last: 302 to https:\/\/ornek.example.com\//,
    );
  });
});

describe("the file reader's secrets", () => {
  const KEY_ID = "0123456789abcdef0123456789abcdef";
  const SECRET = "ab".repeat(32);
  const ENV = {
    DATABASE_URL: `${NEON}&channel_binding=require`,
    HQ_RECORD_DB_PASSWORD: "ornek/record pass",
    CLOUDFLARE_ACCOUNT_ID: ACCOUNT,
    R2_ACCESS_KEY_ID: KEY_ID,
    R2_SECRET_ACCESS_KEY: SECRET,
  };

  it("are the four the runner needs: hq_record on the direct address, and R2 in the EU", () => {
    expect(recordSecrets(ENV)).toEqual({
      RECORD_DATABASE_URL:
        "postgresql://hq_record:ornek%2Frecord%20pass@ep-ornek-123456.eu-central-1.aws.neon.tech/neondb" +
        "?sslmode=verify-full&sslrootcert=%2Fetc%2Fssl%2Fcerts%2Fca-certificates.crt",
      R2_ENDPOINT: `https://${ACCOUNT}.eu.r2.cloudflarestorage.com`,
      R2_ACCESS_KEY_ID: KEY_ID,
      R2_SECRET_ACCESS_KEY: SECRET,
    });
  });

  it("keep only the host, port and database of the owner's address", () => {
    const url = new URL(
      recordDatabaseUrl(
        "postgresql://neondb_owner:owner-pass@ep-ornek.neon.tech:6543/neondb?options=x&channel_binding=require",
        "p",
      ),
    );
    expect(url.username).toBe("hq_record");
    expect(url.host).toBe("ep-ornek.neon.tech:6543");
    expect([...url.searchParams.keys()]).toEqual(["sslmode", "sslrootcert"]);
    expect(url.toString()).not.toContain("owner-pass");
  });

  it("refuse the pooled address, as the rest of the deploy does", () => {
    expect(() =>
      recordSecrets({
        ...ENV,
        DATABASE_URL: NEON.replace("ep-ornek-123456", "ep-ornek-123456-pooler"),
      }),
    ).toThrow(/pooled/);
  });

  it("stop on a missing or wrong value, and never print one", () => {
    for (const [name, value] of [
      ["R2_ACCESS_KEY_ID", ""],
      ["R2_ACCESS_KEY_ID", `${KEY_ID.slice(1)}g`],
      ["R2_SECRET_ACCESS_KEY", SECRET.toUpperCase()],
      ["CLOUDFLARE_ACCOUNT_ID", "my-account"],
      ["HQ_RECORD_DB_PASSWORD", ""],
    ] as const) {
      let message = "";
      try {
        recordSecrets({ ...ENV, [name]: value });
      } catch (cause) {
        message = cause instanceof DeployError ? cause.message : "not a DeployError";
      }
      expect(message).toContain(name);
      expect(message).not.toContain(SECRET.toUpperCase());
    }
  });

  it("reach the Worker hq-record only through a file of the workflow's own, which it removes", () => {
    const workflow = readFileSync(join(REPO_ROOT, ".github", "workflows", "deploy.yml"), "utf8");
    const step = workflow.slice(workflow.indexOf("- name: Deploy the file reader"));
    const body = step.slice(0, step.indexOf("\n      - ", 1));
    expect(body).toContain("trap 'rm -rf \"$folder\"' EXIT");
    expect(body).toContain("scripts/deploy.ts record-secrets");
    expect(body).toContain("--config ../../infra/record/wrangler.jsonc --secrets-file");
    for (const name of ["R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "HQ_RECORD_DB_PASSWORD"]) {
      expect(body).toContain(`${name}: \${{ secrets.${name} }}`);
    }
    // wrangler and the docker build it starts never see the owner's address or the raw values.
    const wranglerLine = body.slice(body.indexOf("env -u"), body.indexOf("--secrets-file"));
    expect(body.indexOf("env -u")).toBeGreaterThan(body.indexOf("record-secrets"));
    expect(wranglerLine).toContain("wrangler deploy");
    for (const name of [
      "DATABASE_URL",
      "HQ_RECORD_DB_PASSWORD",
      "R2_ACCESS_KEY_ID",
      "R2_SECRET_ACCESS_KEY",
    ]) {
      expect(wranglerLine).toContain(`-u ${name}`);
    }
    const config = readFileSync(join(REPO_ROOT, "infra", "record", "wrangler.jsonc"), "utf8");
    expect(config).not.toMatch(/[0-9a-f]{32}/);
    expect(config).toContain('"constraints": { "jurisdiction": "eu" }');
    // A testing window: every day, all hours (services/access/test/house.test.ts holds the hours).
    expect(config).toContain('"crons": ["*/5 * * * *"]');
  });
});

describe("the drift check of migration 0012 in the deploy", () => {
  it("runs after the migrations and the logins, as hq_access, and before anything is deployed", () => {
    const workflow = readFileSync(join(REPO_ROOT, ".github", "workflows", "deploy.yml"), "utf8");
    const at = (name: string) => workflow.indexOf(`- name: ${name}`);
    const drift = workflow.indexOf("run: pnpm exec tsx scripts/deploy.ts seen-drift");
    expect(drift).toBeGreaterThan(at("Migrations, on the direct address"));
    expect(drift).toBeGreaterThan(at("The three service logins"));
    expect(drift).toBeLessThan(at("Deploy the Worker"));
    expect(drift).toBeLessThan(at("Deploy the file reader (a container in the EU)"));
    const step = workflow.slice(drift, workflow.indexOf("\n      - ", drift));
    expect(step).toContain(`HQ_ACCESS_DB_PASSWORD: \${{ secrets.HQ_ACCESS_DB_PASSWORD }}`);
    expect(step).not.toContain("continue-on-error");
  });
});

describe("the worker loop's secrets", () => {
  const ENV = {
    DATABASE_URL: `${NEON}&channel_binding=require`,
    HQ_ACCESS_DB_PASSWORD: "ornek/access pass",
    ANTHROPIC_API_KEY: "sk-ant-ornek-123",
  };
  const URL_OUT =
    "postgresql://hq_access:ornek%2Faccess%20pass@ep-ornek-123456.eu-central-1.aws.neon.tech/neondb" +
    "?sslmode=verify-full&sslrootcert=%2Fetc%2Fssl%2Fcerts%2Fca-certificates.crt";

  it("carry the R2 key and its EU address when GitHub gives both values (thread J), and refuse a malformed one", () => {
    const keys = {
      CLOUDFLARE_ACCOUNT_ID: "0123456789abcdef0123456789abcdef",
      R2_ACCESS_KEY_ID: "a".repeat(32),
      R2_SECRET_ACCESS_KEY: "b".repeat(64),
    };
    expect(workSecrets({ ...ENV, ...keys })).toMatchObject({
      R2_ENDPOINT: "https://0123456789abcdef0123456789abcdef.eu.r2.cloudflarestorage.com",
      R2_ACCESS_KEY_ID: "a".repeat(32),
      R2_SECRET_ACCESS_KEY: "b".repeat(64),
    });
    expect(() => workSecrets({ ...ENV, ...keys, R2_SECRET_ACCESS_KEY: "" })).toThrow(DeployError);
    expect(() => workSecrets({ ...ENV, ...keys, R2_ACCESS_KEY_ID: "Örnek" })).toThrow(DeployError);
  });

  it("are the address as hq_access and the Claude key, without a serper key when none is given", () => {
    expect(workSecrets(ENV)).toEqual({
      ACCESS_DATABASE_URL: URL_OUT,
      ANTHROPIC_API_KEY: "sk-ant-ornek-123",
    });
  });

  it("leave HQ_SERPER_KEY out of the file when it is empty, spaces or unset, never as an empty string", () => {
    for (const value of [undefined, "", "   ", "\n"]) {
      const secrets = workSecrets({ ...ENV, HQ_SERPER_KEY: value });
      expect(Object.keys(secrets)).not.toContain("HQ_SERPER_KEY");
      expect(JSON.stringify(secrets)).not.toContain("HQ_SERPER_KEY");
    }
  });

  it("include a good HQ_SERPER_KEY, trimmed", () => {
    expect(workSecrets({ ...ENV, HQ_SERPER_KEY: "  ornek0123abcd \n" }).HQ_SERPER_KEY).toBe(
      "ornek0123abcd",
    );
  });

  it("stop on a bad HQ_SERPER_KEY with its name and never its value", () => {
    for (const bad of ["ornek key with space", "örnek-anahtar"]) {
      let message = "";
      try {
        workSecrets({ ...ENV, HQ_SERPER_KEY: bad });
      } catch (cause) {
        message = cause instanceof DeployError ? cause.message : "not a DeployError";
      }
      expect(message).toContain("HQ_SERPER_KEY");
      expect(message).not.toContain("ornek");
      expect(message).not.toContain("nahtar");
    }
  });

  it("stop on a missing or wrong Claude key or password, and never print one", () => {
    for (const [name, value] of [
      ["ANTHROPIC_API_KEY", ""],
      ["ANTHROPIC_API_KEY", "sk-wrong-ornek"],
      ["HQ_ACCESS_DB_PASSWORD", ""],
      ["DATABASE_URL", ""],
    ] as const) {
      let message = "";
      try {
        workSecrets({ ...ENV, [name]: value });
      } catch (cause) {
        message = cause instanceof DeployError ? cause.message : "not a DeployError";
      }
      expect(message).toContain(name);
      expect(message).not.toContain("sk-wrong-ornek");
    }
  });

  it("the address keeps host, port and database, drops channel_binding, and refuses a pooled host", () => {
    const url = new URL(
      accessDatabaseUrl(
        "postgresql://neondb_owner:owner-pass@ep-ornek.neon.tech:6543/neondb?options=x&channel_binding=require",
        "p",
      ),
    );
    expect(url.username).toBe("hq_access");
    expect(url.host).toBe("ep-ornek.neon.tech:6543");
    expect([...url.searchParams.keys()]).toEqual(["sslmode", "sslrootcert"]);
    expect(url.toString()).not.toContain("owner-pass");
    expect(() =>
      workSecrets({
        ...ENV,
        DATABASE_URL: NEON.replace("ep-ornek-123456", "ep-ornek-123456-pooler"),
      }),
    ).toThrow(/pooled/);
  });

  it("reach the Worker hq-work only through a file of the workflow's own, which it removes", () => {
    for (const [file, prefix, flag] of [
      ["deploy.yml", "", ""],
      ["deploy-staging.yml", "STAGING_", " --env staging"],
    ] as const) {
      const workflow = readFileSync(join(REPO_ROOT, ".github", "workflows", file), "utf8");
      const step = workflow.slice(workflow.indexOf("- name: Deploy the worker loop"));
      const body = step.slice(0, step.indexOf("\n      - ", 1));
      expect(body).toContain("trap 'rm -rf \"$folder\"' EXIT");
      expect(body).toContain("scripts/deploy.ts work-secrets");
      expect(body).toContain(`--config ../../infra/work/wrangler.jsonc${flag} --secrets-file`);
      for (const name of ["HQ_ACCESS_DB_PASSWORD", "ANTHROPIC_API_KEY", "HQ_SERPER_KEY"]) {
        expect(body).toContain(`${name}: \${{ secrets.${prefix}${name} }}`);
      }
      const wranglerLine = body.slice(body.indexOf("env -u"), body.indexOf("--secrets-file"));
      expect(body.indexOf("env -u")).toBeGreaterThan(body.indexOf("work-secrets"));
      for (const name of [
        "DATABASE_URL",
        "HQ_ACCESS_DB_PASSWORD",
        "ANTHROPIC_API_KEY",
        "HQ_SERPER_KEY",
      ]) {
        expect(wranglerLine).toContain(`-u ${name}`);
      }
      // After the file reader, before the check that Access stands in front.
      expect(workflow.indexOf("- name: Deploy the worker loop")).toBeGreaterThan(
        workflow.indexOf("- name: Deploy the file reader"),
      );
      expect(workflow.indexOf("- name: Deploy the worker loop")).toBeLessThan(
        workflow.indexOf("- name: Check that Cloudflare Access stands in front"),
      );
    }
  });
});

describe("the status of the worker loop in the deploy workflow", () => {
  const workflow = readFileSync(join(REPO_ROOT, ".github", "workflows", "deploy.yml"), "utf8");
  const job = workflow.slice(workflow.indexOf("\n  deploy:\n"));
  const steps = job
    .slice(job.indexOf("\n    steps:\n") + "\n    steps:\n".length)
    .split(/\n(?= {6}- )/)
    .map((text) => ({
      name: /^ {6}- (?:name: )?(?:uses: |run: )?(.+)$/m.exec(text)?.[1] ?? "",
      text,
    }));
  const KEPT = [
    "Stop if a secret is missing",
    "Check the database address",
    "Status of the worker loop and the queues",
  ];

  it("has a boolean input status_only, off unless ticked", () => {
    expect(workflow).toMatch(
      /\n {6}status_only:\n {8}description: "Only print the status of the worker loop and the queues\. Changes nothing\."\n {8}type: boolean\n {8}default: false\n/,
    );
  });

  it("skips every step that changes or deploys anything when status_only is ticked", () => {
    const skipped = steps.filter((s) => /^ {8}if: \$\{\{ .*!inputs\.status_only/m.test(s.text));
    const names = skipped.map((s) => s.name);
    for (const name of [
      "Check that the R2 bucket is there",
      "Migrations, on the direct address",
      "Seed (safe to repeat; keeps routes and budgets as they are)",
      "The three service logins",
      "Add a person who may sign in, when one was given",
      "Add the robot's person, when the robot is set up",
      "Build the HQ page",
      "Hyperdrive and the Worker's settings",
      "Deploy the Worker",
      "Deploy the file reader (a container in the EU)",
      "Deploy the worker loop (a container in the EU)",
      "Check that Cloudflare Access stands in front",
      "One real test model call",
    ]) {
      expect(names).toContain(name);
    }
    // Every other step is checkout, the secret check, setup, the install, the address check, the things count when
    // ticked (read only, T8-5) or the status.
    const runs = steps.filter((s) => !skipped.includes(s)).map((s) => s.name);
    expect(
      runs.filter((n) => !/^(actions|pnpm)\/(checkout|action-setup|setup-node)@/.test(n)),
    ).toEqual([
      "Stop if a secret is missing",
      "pnpm install --frozen-lockfile",
      "Check the database address",
      "Our Brain's things count (read only, numbers only)",
      "Status of the worker loop and the queues",
    ]);
    for (const name of KEPT) expect(names).not.toContain(name);
  });

  it("is the last step, runs only when the steps before it passed, and gets only the two database values", () => {
    const last = steps[steps.length - 1];
    expect(last?.name).toBe("Status of the worker loop and the queues");
    expect(last?.text).not.toMatch(/^ {8}if:/m);
    // A report, not a gate: red only when the run was asked for the status alone.
    expect(last?.text).toContain("continue-on-error: ${{ !inputs.status_only }}");
    expect(last?.text).toContain("timeout-minutes: 3");
    expect(last?.text).not.toContain("always()");
    expect(last?.text).toContain("run: pnpm exec tsx scripts/deploy.ts status");
    const env = last?.text.slice(last.text.indexOf("env:")) ?? "";
    expect(env.match(/^ {10}(\w+):/gm)?.map((l) => l.trim())).toEqual([
      "DATABASE_URL:",
      "HQ_ACCESS_DB_PASSWORD:",
    ]);
  });

  it("keeps the main-only guard and the model try off in a status-only run", () => {
    expect(workflow).toContain("!cancelled() && github.ref == 'refs/heads/main' && (");
    expect(workflow).toContain(`if: \${{ inputs.model_try && !inputs.status_only }}`);
  });
});

describe("the press wake's order (task G7E)", () => {
  it("deploys hq-record, hq-work and the cards before the Worker, which binds the two, in both workflows", () => {
    for (const file of ["deploy.yml", "deploy-staging.yml"]) {
      const workflow = readFileSync(join(REPO_ROOT, ".github", "workflows", file), "utf8");
      const at = (name: string) => {
        const i = workflow.indexOf(`- name: ${name}`);
        expect(i, `${file}: ${name}`).toBeGreaterThan(0);
        return i;
      };
      const worker = at(
        file === "deploy.yml" ? "Deploy the Worker" : "Deploy the Worker hq-access-staging",
      );
      expect(at("Deploy the file reader (a container in the EU)"), file).toBeLessThan(worker);
      expect(at("Deploy the worker loop (a container in the EU)"), file).toBeLessThan(worker);
      expect(at("The worker cards (pnpm workers:sync)"), file).toBeLessThan(worker);
    }
  });

  it("the Worker binds hq-work and hq-record in production, and their staging twins in staging", () => {
    const config = readFileSync(join(REPO_ROOT, "services", "access", "wrangler.jsonc"), "utf8");
    const envAt = config.indexOf('\n  "env": {');
    const production = config.slice(0, envAt);
    const staging = config.slice(envAt);
    expect(production).toContain('{ "binding": "WORK_WAKE", "service": "hq-work" }');
    expect(production).toContain('{ "binding": "RECORD_WAKE", "service": "hq-record" }');
    expect(staging).toContain('{ "binding": "WORK_WAKE", "service": "hq-work-staging" }');
    expect(staging).toContain('{ "binding": "RECORD_WAKE", "service": "hq-record-staging" }');
    // Production has no timer while the HQ is paused (docs/deploy.md, "The pause").
    expect(production).toContain('"triggers": { "crons": [] }');
    expect(staging).toContain('"triggers": { "crons": ["*/5 * * * *"] }');
  });
});

describe("workerSecrets (the Worker's own secrets, task C2.1)", () => {
  const KEY = "re_ornek_0123abcd";
  const FROM = "newworker <davet@ornek.example>";
  const message = (env: NodeJS.ProcessEnv) => {
    try {
      workerSecrets(env);
    } catch (cause) {
      return cause instanceof DeployError ? cause.message : "not a DeployError";
    }
    return "";
  };

  it("is empty when GitHub gives nothing, and never an empty string", () => {
    for (const value of [undefined, "", "  ", "\n"]) {
      expect(
        workerSecrets({ MAIL_API_KEY: value, MAIL_FROM: value, HQ_SERPER_KEY: value }),
      ).toEqual({});
    }
  });

  it("carries a good pair and a serper key, trimmed", () => {
    expect(
      workerSecrets({
        MAIL_API_KEY: ` ${KEY}\n`,
        MAIL_FROM: ` ${FROM} `,
        HQ_SERPER_KEY: " ornek1 ",
      }),
    ).toEqual({ HQ_SERPER_KEY: "ornek1", MAIL_API_KEY: KEY, MAIL_FROM: FROM });
  });

  it("stops on a key with a space or a non-ASCII sign, naming it and never its value", () => {
    for (const name of ["MAIL_API_KEY", "HQ_SERPER_KEY"]) {
      for (const bad of ["ornek key", "örnek-anahtar"]) {
        const text = message({ [name]: bad, MAIL_FROM: FROM });
        expect(text).toContain(name);
        expect(text).not.toContain("ornek key");
        expect(text).not.toContain("nahtar");
      }
    }
  });

  it("stops when only one of the pair is set, and on a line break in the address", () => {
    expect(message({ MAIL_API_KEY: KEY })).toContain("MAIL_FROM");
    expect(message({ MAIL_FROM: FROM })).toContain("MAIL_API_KEY");
    expect(message({ MAIL_API_KEY: KEY, MAIL_FROM: "a@ornek.example\nBcc: x" })).toContain(
      "line break",
    );
    for (const env of [{ MAIL_API_KEY: KEY }, { MAIL_FROM: FROM }]) {
      expect(message(env)).not.toContain(KEY);
      expect(message(env)).not.toContain("davet@");
    }
  });
});

describe("main deploys itself, with a way back (task S2.4, ruling W19)", () => {
  const workflow = readFileSync(join(REPO_ROOT, ".github", "workflows", "deploy.yml"), "utf8");
  const job = (name: string) => {
    const at = workflow.indexOf(`\n  ${name}:\n`);
    expect(at).toBeGreaterThan(0);
    const next = workflow.slice(at + 3).search(/\n {2}[\w-]+:\n/);
    return next < 0 ? workflow.slice(at) : workflow.slice(at, at + 3 + next);
  };

  it("starts by itself only after a green check of a push to main from this repository, unless switched off", () => {
    const fresh = job("fresh");
    for (const line of [
      "github.event_name == 'workflow_run' &&",
      "github.event.workflow_run.conclusion == 'success' &&",
      "github.event.workflow_run.event == 'push' &&",
      "github.event.workflow_run.head_branch == 'main' &&",
      "github.event.workflow_run.head_repository.full_name == github.repository &&",
      "vars.HQ_AUTODEPLOY != 'off'",
    ]) {
      expect(fresh).toContain(line);
    }
    // No secret in the gate: it only reads the head of main.
    expect(fresh).not.toContain("secrets.");
    expect(fresh).not.toContain("environment:");
  });

  it("deploys the checked commit, and only while it is still the head of main", () => {
    const fresh = job("fresh");
    expect(fresh).toContain('now="$(gh api "repos/$GITHUB_REPOSITORY/commits/main" --jq .sha)"');
    expect(fresh).toContain('if [ "$now" = "$CHECKED" ]; then');
    expect(fresh).toContain("CHECKED: ${{ github.event.workflow_run.head_sha }}");
    // The value from the event goes in through the environment, never into the command.
    const run = fresh.slice(fresh.indexOf("run: |"), fresh.indexOf("env:"));
    expect(run).not.toContain("${{");
    const deploy = job("deploy");
    expect(deploy).toContain("needs: fresh");
    expect(deploy).toContain(
      "ref: ${{ github.event_name == 'workflow_run' && github.event.workflow_run.head_sha || github.sha }}",
    );
  });

  it("goes back fast by hand: hq-access only, from main, with no database value and no migration", () => {
    expect(workflow).toMatch(
      /\n {6}roll_back:\n {8}description: .*\n {8}type: boolean\n {8}default: false\n/,
    );
    const back = job("roll-back");
    expect(back).toContain(
      "if: github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/main' && inputs.roll_back",
    );
    expect(back).toContain(
      'pnpm exec wrangler rollback --name hq-access --message "way back, run ${GITHUB_RUN_ID}"',
    );
    expect([...back.matchAll(/secrets\.(\w+)/g)].map((m) => m[1])).toEqual([
      "CLOUDFLARE_API_TOKEN",
      "CLOUDFLARE_ACCOUNT_ID",
      "CF_ACCESS_TEAM_DOMAIN",
      "CF_ACCESS_AUD",
    ]);
    expect(back).not.toContain("db:migrate");
    expect(back).toContain("run: pnpm exec tsx scripts/deploy.ts front");
    // The deploy itself does not run on the way back.
    expect(job("deploy")).toContain(
      "(github.event_name == 'workflow_dispatch' && !inputs.roll_back) ||",
    );
  });
});
