// The parts of the staging deploy (.github/workflows/deploy-staging.yml) that are code: the
// refusal to run on the production database, the check that the workflow names nothing of
// production, and the reset of the Neon branch "staging" from its parent. docs/deploy.md,
// "Staging", is the same story for a person.
//
// Nothing here prints a secret. A database address is shown only by its host. Neon's answers
// are shown by their code and message.

import { DeployError, type Fetch } from "./deploy.js";
import { databaseHost, isLocalDatabase } from "./logins.js";

/** A host without case and without a trailing dot. */
function cleanHost(host: string): string {
  return host.trim().toLowerCase().replace(/\.+$/, "");
}

/**
 * Neon's endpoint id: the first label of the host, without "-pooler". The same compute answers on
 * "ep-x-123.eu-central-1.aws.neon.tech", "ep-x-123-pooler.eu-central-1.aws.neon.tech" and the
 * cell form "ep-x-123.c-2.eu-central-1.aws.neon.tech", so the id is what is compared.
 */
function endpointId(host: string): string {
  return (cleanHost(host).split(".")[0] ?? "").replace(/-pooler$/, "");
}

/** True when the address carries an "options" parameter (Neon reads options=endpoint%3D<id> there). */
function hasOptions(url: string): boolean {
  const query = url.split("#")[0]?.split("?").slice(1).join("?") ?? "";
  return query.split("&").some((pair) => {
    const key = pair.split("=")[0] ?? "";
    let decoded = key;
    try {
      decoded = decodeURIComponent(key);
    } catch {
      /* a key that is not valid text is compared as it is */
    }
    return decoded.trim().toLowerCase() === "options";
  });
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
 * only (the repository variable PRODUCTION_DB_HOST), compared without case, without a trailing
 * dot and by Neon's endpoint id (the first label, without "-pooler"), so the pooled, the direct
 * and the cell form of one database are the same database. An address with an options= parameter
 * is refused, because Neon takes the endpoint from there.
 */
export function refuseProductionHost(stagingUrl: string, productionHost: string): string {
  const production = cleanHost(hostOf(productionHost));
  const productionId = endpointId(production);
  if (!production || !productionId) {
    throw new DeployError(
      "PRODUCTION_DB_HOST is empty. Set it to the host of the production database (host only, no password).",
    );
  }
  let host: string;
  try {
    host = cleanHost(databaseHost(stagingUrl));
  } catch {
    throw new DeployError(
      "STAGING_DATABASE_URL is not an address like postgres://user:password@host/db.",
    );
  }
  if (!host || isLocalDatabase(stagingUrl)) {
    throw new DeployError("STAGING_DATABASE_URL names no host, or one on this machine.");
  }
  if (hasOptions(stagingUrl)) {
    throw new DeployError(
      "STAGING_DATABASE_URL has an options= parameter. Neon reads the compute named there, so it could point at another database than its host says. Use the plain address of the branch staging.",
    );
  }
  if (host === production || endpointId(host) === productionId) {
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
 * until it is "ready". The call answers the operations it started; each is polled at
 * GET /projects/{project_id}/operations/{operation_id} until its status is "finished".
 *
 * Refused before anything is sent: a branch that is the project's default, primary or protected
 * (that is production), a branch not named staging, a branch with no parent, and a parent that is not the default branch.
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
  // The parent must be the project's default branch: that is the real data staging starts from.
  const parent = (
    await neon<{ branch?: Branch }>(
      fetcher,
      key,
      "GET",
      `/projects/${options.projectId}/branches/${encodeURIComponent(now.parent_id)}`,
    )
  ).branch;
  if (!parent?.default) {
    throw new DeployError(
      "The parent of the branch staging is not the project's default branch. It is not reset.",
    );
  }
  const started = await neon<{ operations?: { id?: string; status?: string }[] }>(
    fetcher,
    key,
    "POST",
    `${base}/restore`,
    { source_branch_id: now.parent_id },
  );
  say("neon: staging reset from its parent, waiting until Neon has finished");
  const tries = options.tries ?? 60;
  // Each operation the call started, until it is finished (or has failed).
  const pending = (started.operations ?? []).map((o) => o.id ?? "").filter((id) => id !== "");
  for (const id of pending) {
    if (!/^[a-z0-9-]+$/i.test(id))
      throw new DeployError("Neon sent an operation id that is not plain.");
    let status = "?";
    for (let n = 1; n <= tries; n++) {
      status =
        (
          await neon<{ operation?: { status?: string } }>(
            fetcher,
            key,
            "GET",
            `/projects/${options.projectId}/operations/${id}`,
          )
        ).operation?.status ?? "?";
      if (status === "finished") break;
      if (status === "failed" || status === "cancelled" || status === "cancelling") {
        throw new DeployError(
          `A Neon operation of the reset ended as "${status}". Look at it in Neon.`,
        );
      }
      if (n < tries) await new Promise((r) => setTimeout(r, options.waitMs ?? 5_000));
    }
    if (status !== "finished") {
      throw new DeployError(
        `A Neon operation of the reset is still "${status}" after the wait. Look at it in Neon.`,
      );
    }
  }
  // Then the branch itself.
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
