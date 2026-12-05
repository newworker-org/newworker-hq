// The parts of the staging deploy (.github/workflows/deploy-staging.yml) that are code: the
// refusal to run on the production database, the check that the workflow names nothing of
// production, and the reset of the Neon branch "staging" from its parent. docs/deploy.md,
// "Staging", is the same story for a person.
//
// Nothing here prints a secret. A database address is shown only by its host. Neon's answers
// are shown by their code and message.

import { DeployError, type Fetch } from "./deploy.js";
import { databaseHost, isLocalDatabase } from "./logins.js";

/** The host of a Neon address as the branch's compute is reached: "-pooler" taken out, lower case. */
function plainHost(host: string): string {
  const [first = "", ...rest] = host.trim().toLowerCase().split(".");
  return [first.replace(/-pooler$/, ""), ...rest].join(".");
}

/** The host out of what was typed: a host, host:port, or a whole address (the part after "@"). */
function hostOf(typed: string): string {
  const text = typed.trim();
  if (/^[a-z]+:\/\//i.test(text)) {
    try {
      return new URL(text).hostname;
    } catch {
      return "";
    }
  }
  return text.split(/[/:?]/)[0] ?? "";
}

/**
 * Stops when the staging database address is the production one. productionHost is the host
 * only (the repository variable PRODUCTION_DB_HOST), compared without case and without Neon's
 * "-pooler", so the pooled and the direct address of one database are the same database.
 */
export function refuseProductionHost(stagingUrl: string, productionHost: string): string {
  const production = plainHost(hostOf(productionHost));
  if (!production) {
    throw new DeployError(
      "PRODUCTION_DB_HOST is empty. Set it to the host of the production database (host only, no password).",
    );
  }
  let host: string;
  try {
    host = plainHost(databaseHost(stagingUrl));
  } catch {
    throw new DeployError(
      "STAGING_DATABASE_URL is not an address like postgres://user:password@host/db.",
    );
  }
  if (!host || isLocalDatabase(stagingUrl)) {
    throw new DeployError("STAGING_DATABASE_URL names no host, or one on this machine.");
  }
  if (host === production) {
    throw new DeployError(
      `STAGING_DATABASE_URL points at the production database (${host}). The staging deploy stopped before it changed anything. ` +
        "Use the address of the Neon branch staging (docs/deploy.md, Staging, step S1).",
    );
  }
  return host;
}

/**
 * What the staging workflow may name: the environment staging only, and only STAGING_* secrets
 * (and the token GitHub gives every run). Answers the faults found, as plain lines, none empty
 * when the file is wrong. Comment lines are not read.
 */
export function workflowFaults(workflow: string): string[] {
  const faults: string[] = [];
  const lines = workflow.split("\n");
  lines.forEach((raw, i) => {
    const line = raw.replace(/(^|\s)#.*$/, "");
    const at = `line ${i + 1}`;
    // Only inside ${{ ... }}: "$folder/secrets.json" is a file, not a secret.
    const expressions = [...line.matchAll(/\$\{\{(.*?)\}\}/g)].map((m) => m[1] ?? "").join(" ");
    for (const m of expressions.matchAll(/\bsecrets\.([A-Za-z0-9_]+)/g)) {
      const name = m[1] ?? "";
      if (!name.startsWith("STAGING_") && name !== "GITHUB_TOKEN") {
        faults.push(`${at}: names the secret ${name}, which is not a STAGING_ secret`);
      }
    }
    for (const m of expressions.matchAll(/\bvars\.([A-Za-z0-9_]+)/g)) {
      const name = m[1] ?? "";
      if (!name.startsWith("STAGING_") && name !== "PRODUCTION_DB_HOST") {
        faults.push(`${at}: reads the variable ${name}, which is not a STAGING_ variable`);
      }
    }
    if (/\bproduction\b/i.test(line) && !/PRODUCTION_DB_HOST/.test(line)) {
      faults.push(`${at}: the word production (an environment or a secret of production?)`);
    }
    const env = /^\s*environment\s*:\s*(.*)$/.exec(line);
    if (env && (env[1] ?? "").trim().replace(/^["']|["']$/g, "") !== "staging") {
      faults.push(`${at}: the environment is not exactly staging`);
    }
  });
  if (!lines.some((l) => /^\s*environment\s*:\s*staging\s*$/.test(l))) {
    faults.push("no job uses the environment staging");
  }
  return faults;
}

type Branch = {
  id?: string;
  name?: string;
  parent_id?: string;
  current_state?: string;
  default?: boolean;
  primary?: boolean;
  protected?: boolean;
};

async function neon<T>(
  fetcher: Fetch,
  key: string,
  method: string,
  path: string,
  body?: unknown,
): Promise<T> {
  const url = `https://console.neon.tech/api/v2${path}`;
  const answer = await fetcher(url, {
    method,
    headers: {
      authorization: `Bearer ${key}`,
      accept: "application/json",
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  let parsed: unknown;
  try {
    parsed = await answer.json();
  } catch {
    throw new DeployError(`Neon answered ${method} ${path} with ${answer.status}, not JSON.`);
  }
  if (!answer.ok) {
    const e = parsed as { code?: string; message?: string };
    throw new DeployError(
      `Neon refused ${method} ${path} (${answer.status}): ${e.code ?? "?"} ${e.message ?? "no reason given"}.`,
    );
  }
  return parsed as T;
}

/**
 * Resets the Neon branch "staging" to the latest data of its parent, through Neon's API.
 *
 * The call (checked against api-docs.neon.tech/reference/restoreprojectbranch and
 * neon.com/docs/guides/reset-from-parent on 2026-12-05): POST
 * /projects/{project_id}/branches/{branch_id}/restore with { source_branch_id: the parent's id }.
 * With no source_lsn and no source_timestamp the branch is restored to the parent's head, which
 * is what "Reset from parent" does. The branch keeps its id and its connection address. The
 * reset replaces every database of the branch, roles included, so the workflow runs the
 * logins again afterwards. It is asynchronous: the branch shows current_state "resetting"
 * until it is "ready".
 *
 * Refused before anything is sent: a branch that is the project's default, primary or protected
 * (that is production), a branch not named staging, and a branch with no parent.
 */
export async function resetStaging(options: {
  fetcher: Fetch;
  apiKey: string;
  projectId: string;
  branchId: string;
  say: (line: string) => void;
  tries?: number;
  waitMs?: number;
}): Promise<void> {
  const { fetcher, apiKey: key, say } = options;
  for (const [name, value] of [
    ["STAGING_NEON_PROJECT_ID", options.projectId],
    ["STAGING_NEON_BRANCH_ID", options.branchId],
  ] as const) {
    if (!/^[a-z0-9-]+$/i.test(value)) throw new DeployError(`${name} is not a plain Neon id.`);
  }
  const base = `/projects/${options.projectId}/branches/${options.branchId}`;
  const now = (await neon<{ branch?: Branch }>(fetcher, key, "GET", base)).branch;
  if (!now) throw new DeployError("Neon sent no branch.");
  if (now.default || now.primary || now.protected) {
    throw new DeployError(
      "The branch in STAGING_NEON_BRANCH_ID is the default, primary or protected branch. It is not reset: that would be production.",
    );
  }
  if (now.name !== "staging") {
    throw new DeployError(
      `The branch in STAGING_NEON_BRANCH_ID is named "${now.name ?? "?"}", not "staging". It is not reset.`,
    );
  }
  if (!now.parent_id)
    throw new DeployError("The branch staging has no parent, so it cannot be reset.");
  await neon(fetcher, key, "POST", `${base}/restore`, { source_branch_id: now.parent_id });
  say("neon: staging reset from its parent, waiting until it is ready");
  const tries = options.tries ?? 60;
  let state = "resetting";
  for (let n = 1; n <= tries; n++) {
    state =
      (await neon<{ branch?: Branch }>(fetcher, key, "GET", base)).branch?.current_state ?? "?";
    if (state === "ready") {
      say("neon: staging is ready, with the parent's data of now");
      return;
    }
    if (n < tries) await new Promise((r) => setTimeout(r, options.waitMs ?? 5_000));
  }
  throw new DeployError(
    `The branch staging is still "${state}" after the wait. Look at it in Neon.`,
  );
}
