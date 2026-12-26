// Looks at the five keys of the test copy, before anything of it exists: is each one there, does its provider take it,
// and may it do what the test copy needs? docs/test-copy.md says where each comes from.
//
// It creates nothing, buys nothing and changes nothing. A right to write cannot be read anywhere without one more right,
// so it is tried on something that does not exist: "delete the Worker hq-test-key-look" answers "there is none" to a token
// that may, and "you may not" to one that may not.
//
// THE LOG OF THE JOB IS PUBLIC. No line holds a value, an address, a name or a word of a provider's answer: only the
// key's name, what is wrong in our own words, and at most two numbers.

import pg from "pg";
import type { Place } from "./test-copy-place.js";

export const KEYS = [
  "TEST_CLOUDFLARE_API_TOKEN",
  "TEST_DATABASE_URL",
  "TEST_ANTHROPIC_API_KEY",
  "TEST_PARALLEL_API_KEY",
  "TEST_PERSON_EMAIL",
] as const;
type Key = (typeof KEYS)[number];
/** Without these two the copy goes online and its page says why no new run starts. */
const LATER: readonly Key[] = ["TEST_ANTHROPIC_API_KEY", "TEST_PARALLEL_API_KEY"];

/** The words on the test copy's own database (comment on database). The deploy writes them, this only reads them. */
export const MARK = "hq-test";
/** What Neon gives a new project. The first fill sends over a copy made on the same one (test-copy-first.ts). */
const POSTGRES = 18;

/** The one branch that may use the keys, and the small file on it whose change starts the job. */
export const BRANCH = "claude/project-thread-1xk1os";
export const START = ".github/look-at-test-keys.txt";

export type DatabaseFacts = {
  /** server_version_num, such as 160004. */
  version: number;
  tables: number;
  mark: string | null;
  /** What the login may not do, in words that fit after "may not". */
  refused: string[];
};
export type Tools = {
  fetch: typeof fetch;
  database: (url: string) => Promise<DatabaseFacts>;
  /** The Claude models that config/models.yaml names. */
  models: readonly string[];
  /** Where the app stands and whether our own side is open (infra/test/address.yaml). */
  place: Pick<Place, "zone" | "container" | "ourSide">;
};

export type Reply = { status: number; code: number | null; result: unknown; body: unknown };
type Faults = string[];

/**
 * Whether the environment "test" is there and limited to our branch. Read first, by a job that is not in it: GitHub makes
 * an environment that a job names and that is not there, without any limit.
 */
export async function checkPlace(
  repository: string,
  token: string,
  fetcher: typeof fetch,
): Promise<{ there: boolean; lines: string[] }> {
  const url = `https://api.github.com/repos/${repository}/environments/test`;
  const headers = { ...bearer(token), accept: "application/vnd.github+json" };
  const unlimited = `wrong The environment test is not limited to our branch, so other branches could read the keys. In GitHub: Settings, Environments, test, "Deployment branches and tags": "Selected branches and tags", and there only ${BRANCH}`;
  const unclear = (r: Reply | null) => ({
    there: false,
    lines: [
      `wrong The environment test: could not tell, GitHub ${r === null ? "did not answer" : `answered ${r.status}`}. Run the job again`,
    ],
  });

  const environment = await ask({ fetch: fetcher }, url, headers);
  if (environment?.status === 404)
    return {
      there: false,
      lines: ["wrong The environment test is not there yet. In GitHub: Settings, Environments"],
    };
  if (environment?.status !== 200) return unclear(environment);
  const policy = (
    environment.body as { deployment_branch_policy?: { custom_branch_policies?: boolean } | null }
  ).deployment_branch_policy;
  if (!policy?.custom_branch_policies) return { there: true, lines: [unlimited] };

  const branches = await ask({ fetch: fetcher }, `${url}/deployment-branch-policies`, headers);
  if (branches?.status !== 200) return unclear(branches);
  const { branch_policies: allowed = [] } = branches.body as {
    branch_policies?: { name: string; type?: string }[];
  };
  const [only, ...more] = allowed;
  const right = only?.name === BRANCH && only.type !== "tag" && more.length === 0;
  return {
    there: true,
    lines: [right ? `ok    The environment test: only the branch ${BRANCH} may use it` : unlimited],
  };
}

export async function ask(
  tools: Pick<Tools, "fetch">,
  url: string,
  headers: Record<string, string>,
  method = "GET",
  send?: unknown,
) {
  let res: Response;
  const body = send === undefined ? {} : { body: JSON.stringify(send) };
  try {
    res = await tools.fetch(url, {
      ...{ method, headers, signal: AbortSignal.timeout(20_000) },
      ...body,
    });
  } catch {
    return null;
  }
  const said = (await res.json().catch(() => null)) as {
    errors?: { code?: unknown }[];
    result?: unknown;
  } | null;
  const code = said?.errors?.[0]?.code;
  return {
    status: res.status,
    code: typeof code === "number" ? code : null,
    result: said?.result,
    body: said,
  } satisfies Reply;
}
const denied = (r: Reply) => r.status === 401 || r.status === 403;
const cannotTell = (what: string, r: Reply | null) =>
  r === null
    ? `${what}: Cloudflare did not answer`
    : `${what}: could not tell, Cloudflare answered ${r.status}${r.code === null ? "" : `, number ${r.code}`}`;

/** Workers of the live HQ. An account that holds one of them is never touched. */
export const LIVE_WORKERS = ["hq-access", "hq-work", "hq-record"];
const NOBODY = "00000000-0000-4000-8000-000000000000";

async function cloudflare(token: string, tools: Tools): Promise<Faults> {
  const to = (path: string, method?: string) =>
    ask(tools, `https://api.cloudflare.com/client/v4/accounts${path}`, bearer(token), method);
  const accounts = await to("");
  if (accounts === null) return ["Cloudflare did not answer. Run the job again"];
  if (denied(accounts) || accounts.status === 400)
    return ["Cloudflare does not accept it. Make a new token with the link and paste it again"];
  const found = Array.isArray(accounts.result) ? (accounts.result as { id: string }[]) : [];
  if (accounts.status !== 200) return [cannotTell("the account", accounts)];
  if (found.length !== 1)
    return [
      `it opens ${found.length === 0 ? "no account" : `${found.length} accounts`}. It must be a token of the new account only, made with the link`,
    ];
  const account = `/${found[0]?.id}`;

  const workers = await to(`${account}/workers/scripts`);
  if (workers !== null && denied(workers)) return [missing("Workers Scripts, Edit")];
  if (workers?.status !== 200 || !Array.isArray(workers.result))
    return [cannotTell("what stands in the account", workers)];
  // Before anything is tried: this must not be the account with the live HQ in it.
  if ((workers.result as { id: string }[]).some((w) => LIVE_WORKERS.includes(w.id)))
    return [
      "it belongs to the account of the live HQ. Nothing was tried. Make one in the new account",
    ];

  /** Tries a right to write on something that does not exist. */
  const may = async (right: string, path: string): Promise<Faults> => {
    const r = await to(`${account}${path}`, "DELETE");
    if (r?.status === 404) return [];
    return [r !== null && denied(r) ? missing(right) : cannotTell(`the right "${right}"`, r)];
  };
  const containers = async (): Promise<Faults> => {
    const me = await to(`${account}/containers/me`);
    const faults = await may("Containers, Edit", `/containers/applications/${NOBODY}`);
    if (me?.status === 200 || faults.some((f) => f.includes("missing"))) return faults;
    return [
      ...faults,
      "containers are not open in this account. Is Workers Paid switched on there?",
    ];
  };
  const signIn = async (): Promise<Faults> => {
    const right = "Access: Organizations, Identity Providers, and Groups, Read";
    const r = await to(`${account}/access/organizations`);
    if (r !== null && denied(r)) return [missing(right)];
    const team = (r?.result as { auth_domain?: unknown } | null)?.auth_domain;
    if (r?.status === 200 && typeof team === "string" && team !== "") return [];
    return r === null
      ? [cannotTell(`the right "${right}"`, r)]
      : ["Zero Trust has no team name yet in this account"];
  };
  /** The rights on the domain. To write there is tried nowhere: a wrong guess would touch real records. */
  const domain = async (): Promise<Faults> => {
    const { zone } = tools.place;
    const zones = await ask(tools, zoneNamed(zone), bearer(token));
    if (zones !== null && denied(zones)) return [missing("Zone, Read")];
    const id = (zones?.result as { id: string }[] | undefined)?.[0]?.id;
    if (zones?.status !== 200) return [cannotTell("the domain", zones)];
    if (!id) return [`it does not see the domain ${zone}. Add the domain to the same token`];
    const sees = async (right: string, path: string): Promise<Faults> => {
      const r = await ask(tools, `${CLOUDFLARE}/zones/${id}${path}`, bearer(token));
      if (r?.status === 200) return [];
      return [r !== null && denied(r) ? missing(right) : cannotTell(`the right "${right}"`, r)];
    };
    return (
      await Promise.all([
        sees("DNS, Read", "/dns_records?per_page=1"),
        sees("Email Sending, Edit", "/email/sending/subdomains"),
      ])
    ).flat();
  };
  const all = await Promise.all([
    may("Workers Scripts, Edit", "/workers/scripts/hq-test-key-look"),
    // The small version has none, and the free plan does not open them.
    ...(tools.place.container ? [containers()] : []),
    domain(),
    ...(tools.place.ourSide === "open"
      ? [may("Access: Apps and Policies, Edit", `/access/apps/${NOBODY}`), signIn()]
      : []),
  ]);
  return all.flat();
}
export const CLOUDFLARE = "https://api.cloudflare.com/client/v4";
export const zoneNamed = (zone: string) => `${CLOUDFLARE}/zones?name=${encodeURIComponent(zone)}`;
export const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
const missing = (right: string) =>
  `the right "${right}" is missing. Add it to the same token, no new secret is needed`;

async function database(address: string, tools: Tools): Promise<Faults> {
  const url = URL.parse(address);
  if (url === null || !/^postgres(ql)?:$/.test(url.protocol) || !url.password)
    return ["not a whole address. It starts with postgresql:// and holds a password"];
  if (url.hostname.split(".")[0]?.endsWith("-pooler"))
    return ['the pooled address. Switch "Connection pooling" off in Neon and copy it again'];
  let facts: DatabaseFacts;
  try {
    facts = await tools.database(address);
  } catch (cause) {
    const code = (cause as { code?: unknown } | null)?.code;
    // 28P01 wrong password, 28000 no such login, 3D000 no such database.
    if (code === "28P01" || code === "28000")
      return ["the database does not take this name and password. Copy the whole address again"];
    if (code === "3D000") return ["there is no such database. Copy the whole address again"];
    return ["the database could not be reached. Is the address whole?"];
  }
  // One that is not ours is left at once. Nothing else about it is said.
  if (facts.tables > 0 && facts.mark !== MARK)
    return [
      "this database is not empty, and its tables are not the test copy's. Nothing was changed. Use a new project",
    ];
  const faults = facts.refused.map((what) => `its login may not ${what}`);
  const version = Math.floor(facts.version / 10_000);
  if (version !== POSTGRES)
    faults.push(`it runs Postgres ${version}. Make the project with Postgres ${POSTGRES}`);
  if (!url.hostname.includes(".eu-central-1.")) faults.push("it is not in Frankfurt");
  return faults;
}

async function anthropic(key: string, tools: Tools): Promise<Faults> {
  if (key.startsWith("sk-ant-admin"))
    return ["an admin key. Make a normal one in the workspace hq-test"];
  const headers = { "x-api-key": key, "anthropic-version": "2023-06-01" };
  const r = await ask(tools, "https://api.anthropic.com/v1/models?limit=1000", headers);
  if (r === null) return ["Claude did not answer. Run the job again"];
  if (denied(r)) return ["Claude does not accept it. Make a new key and paste it again"];
  if (r.status !== 200) return [`could not tell, Claude answered ${r.status}`];
  const seen = (r.body as { data?: { id: string }[] } | null)?.data?.map((m) => m.id) ?? [];
  return tools.models.filter((m) => !seen.includes(m)).map((m) => `it does not see ${m}`);
}

async function parallel(key: string, tools: Tools): Promise<Faults> {
  // Asking for a run that does not exist costs nothing. A key that is not theirs gets 401 before anything else.
  const url = "https://api.parallel.ai/v1/tasks/runs/trun_00000000000000000000000000000000";
  const r = await ask(tools, url, { "x-api-key": key });
  if (r === null) return ["Parallel did not answer. Run the job again"];
  if (denied(r)) return ["Parallel does not accept it. Make a new key and paste it again"];
  return r.status < 500 ? [] : [`could not tell, Parallel answered ${r.status}`];
}

const email = async (address: string): Promise<Faults> =>
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) ? [] : ["not an e-mail address"];

const LOOK: Record<Key, { at: (value: string, tools: Tools) => Promise<Faults>; good: string }> = {
  TEST_CLOUDFLARE_API_TOKEN: {
    at: cloudflare,
    good: "one account, the domain, every right it needs",
  },
  TEST_DATABASE_URL: {
    at: database,
    good: "it answers, it is ours to fill, Postgres 18, Frankfurt",
  },
  TEST_ANTHROPIC_API_KEY: { at: anthropic, good: "Claude takes it and it sees our models" },
  TEST_PARALLEL_API_KEY: { at: parallel, good: "Parallel takes it" },
  TEST_PERSON_EMAIL: { at: email, good: "it is written like an e-mail address" },
};

export async function checkKeys(
  env: Partial<Record<Key, string | undefined>>,
  tools: Tools,
): Promise<{ ok: boolean; lines: string[] }> {
  const each = await Promise.all(
    KEYS.map(async (key) => {
      const value = env[key] ?? "";
      if (value === "" && LATER.includes(key)) return [];
      if (value === "") return ["not there. Add it in GitHub: Settings, Environments, test"];
      if (value !== value.trim())
        return ["a space or a line break stands around it. Paste it again without"];
      return LOOK[key].at(value, tools);
    }),
  );
  const lines = ["The five keys of the test copy. Nothing is created, bought or changed.", ""];
  KEYS.forEach((key, i) => {
    const faults = each[i] ?? [];
    if (faults.length === 0)
      lines.push(
        env[key]
          ? `ok    ${key}: ${LOOK[key].good}`
          : `later ${key}: not there. The app goes online without it, and no new run starts`,
      );
    for (const f of faults) lines.push(`wrong ${key}: ${f}`);
  });
  const wrong = each.filter((f) => f.length > 0).length;
  lines.push(
    "",
    wrong === 0
      ? "Nothing is wrong. Whether money stands behind a research key shows only at the first paid call."
      : `${wrong} of 5 need a hand. Then run this job again: nothing else has to change.`,
  );
  return { ok: wrong === 0, lines };
}

/** What the deploy will do to the database, tried in one transaction that is always taken back. */
const TRIES: [what: string, sql: string][] = [
  ["make a login", "create role hq_test_key_look"],
  ["make a table", "create table hq_test_key_look (id int)"],
  ["add the extensions we use", "create extension if not exists vector"],
  ["write a note on the database", ""],
];

/** Reads a real database, and tries the four rights on it only when it is empty or our own. */
export async function lookAt(url: string): Promise<DatabaseFacts> {
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 20_000 });
  // A connection that breaks later must not end the job with an error of its own words.
  client.on("error", () => {});
  await client.connect();
  try {
    const { rows } = await client.query<{ version: number; tables: number; mark: string | null }>(
      `select current_setting('server_version_num')::int as version,
              (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
                where c.relkind in ('r', 'p', 'v', 'm', 'f') and n.nspname !~ '^(pg_|information_schema$)') as tables,
              (select shobj_description(oid, 'pg_database') from pg_database where datname = current_database()) as mark`,
    );
    const facts = { version: 0, tables: 0, mark: null, ...rows[0] };
    const refused: string[] = [];
    if (facts.tables > 0 && facts.mark !== MARK) return { ...facts, refused };
    await client.query("begin");
    try {
      const database = client.escapeIdentifier(client.database ?? "");
      for (const [what, sql] of TRIES) {
        await client.query("savepoint one");
        try {
          await client.query(
            sql || `comment on database ${database} is ${client.escapeLiteral(MARK)}`,
          );
        } catch {
          refused.push(what);
        }
        await client.query("rollback to savepoint one");
      }
    } finally {
      await client.query("rollback");
    }
    return { ...facts, refused };
  } finally {
    await client.end();
  }
}
